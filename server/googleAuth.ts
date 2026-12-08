/**
 * Login com Google (OAuth 2.0, fluxo authorization-code, no servidor).
 *
 * - GET /api/auth/google/config → { configured: boolean }.
 * - GET /api/auth/google/start → redireciona para o Google.
 * - GET /api/auth/google/callback → troca o código por tokens, lê o perfil
 *   do Google e cria ou vincula a conta (mesmo e-mail = mesma conta), e
 *   emite a mesma sessão do login por código. O token volta na URL só
 *   como fragmento (#google=...), que o navegador não envia ao servidor
 *   em requisições — o app lê o fragmento e limpa a URL na hora.
 *
 * Credenciais (nunca no código): GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
 * GOOGLE_REDIRECT_URI e, opcional, GOOGLE_FRONTEND_URL (origem do site
 * quando o servidor e o site não estão no mesmo endereço, ex.: dev local).
 * Sem elas, o botão do site mostra um aviso honesto em vez de falhar.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Express, Request } from 'express';
import { computeIsAdmin, createSession } from './auth.js';
import { getDb, newId, nowIso } from './db.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const STATE_TTL_MS = 10 * 60 * 1000;

export function isGoogleConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

function googleSecret(): string | null {
  // O state é assinado com AUTH_SECRET. Sem ele, o login com Google é
  // recusado (503) em vez de cair num segredo fixo fraco — um segredo
  // conhecido permitiria forjar o state (CSRF no login).
  return process.env.AUTH_SECRET?.trim() || null;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signState(): string | null {
  const secret = googleSecret();
  if (!secret) return null;
  const body = b64url(
    JSON.stringify({ n: crypto.randomBytes(16).toString('hex'), exp: Date.now() + STATE_TTL_MS }),
  );
  const sig = crypto.createHmac('sha256', secret).update(body).digest();
  return `${body}.${b64url(sig)}`;
}

function verifyState(state: string): boolean {
  const secret = googleSecret();
  if (!secret) return false;
  const [body, sig] = state.split('.');
  if (!body || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(given, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function getRedirectUri(req: Request): string {
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (configured) return configured;
  const proto = req.header('x-forwarded-proto') || req.protocol || 'https';
  return `${proto}://${req.get('host')}/api/auth/google/callback`;
}

function getFrontendBase(): string {
  const configured = process.env.GOOGLE_FRONTEND_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return '';
}

interface GoogleProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
}

async function exchangeCodeForProfile(
  req: Request,
  code: string,
): Promise<GoogleProfile> {
  const params = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
    client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
    redirect_uri: getRedirectUri(req),
    grant_type: 'authorization_code',
  });
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!tokenRes.ok) {
    throw new Error('O Google recusou o código de autorização. Tente novamente.');
  }
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) {
    throw new Error('O Google não devolveu um token de acesso.');
  }
  const profileRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!profileRes.ok) {
    throw new Error('Não foi possível ler seu perfil do Google.');
  }
  const profile = (await profileRes.json()) as GoogleProfile;
  if (!profile.sub || !profile.email || profile.email_verified === false) {
    throw new Error('O Google não confirmou seu e-mail. Use uma conta verificada.');
  }
  return profile;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  is_admin: number;
  google_id: string | null;
  auth_provider: string;
}

export function registerGoogleAuthRoutes(app: Express): void {
  app.get('/api/auth/google/config', (_req, res) => {
    res.json({ configured: isGoogleConfigured() });
  });

  app.get('/api/auth/google/start', (req, res) => {
    if (!isGoogleConfigured()) {
      res.status(503).json({
        error:
          'Login com Google ainda não configurado no servidor. Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (ver README).',
      });
      return;
    }
    const state = signState();
    if (!state) {
      res.status(503).json({
        error:
          'Login com Google indisponível: configure AUTH_SECRET no servidor.',
      });
      return;
    }
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
      redirect_uri: getRedirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`);
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const frontend = getFrontendBase();
    const fail = (message: string) => {
      res.redirect(
        `${frontend}/#google_error=${encodeURIComponent(message)}`,
      );
    };
    const code = String(req.query.code ?? '');
    const state = String(req.query.state ?? '');
    const googleError = String(req.query.error ?? '');
    if (googleError) {
      fail('Login com Google cancelado.');
      return;
    }
    if (!code || !verifyState(state)) {
      fail('Sessão do login com Google expirada. Tente novamente.');
      return;
    }
    try {
      const profile = await exchangeCodeForProfile(req, code);
      const email = profile.email.trim().toLowerCase();
      const db = await getDb();
      let user = await db.get<UserRow>(
        'SELECT * FROM users WHERE google_id = ?',
        [profile.sub],
      );
      if (!user) {
        user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [email]);
      }
      if (user) {
        // Vincula a conta existente ao Google (mesmo e-mail = mesma conta).
        if (!user.google_id) {
          await db.run(
            "UPDATE users SET google_id = ?, auth_provider = 'google' WHERE id = ?",
            [profile.sub, user.id],
          );
          user = { ...user, google_id: profile.sub, auth_provider: 'google' };
        }
      } else {
        // Conta nova: hash aleatório inutilizável — login por senha é
        // impossível; só o Google entra. Primeira conta vira dono/admin.
        const unusableHash = await bcrypt.hash(
          crypto.randomBytes(48).toString('hex'),
          12,
        );
        const isAdmin = await computeIsAdmin(db, email);
        const id = newId('usr');
        await db.run(
          'INSERT INTO users (id, email, password_hash, is_admin, created_at, last_login_at, google_id, auth_provider) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
          [id, email, unusableHash, isAdmin ? 1 : 0, nowIso(), profile.sub, 'google'],
        );
        user = {
          id,
          email,
          password_hash: unusableHash,
          is_admin: isAdmin ? 1 : 0,
          google_id: profile.sub,
          auth_provider: 'google',
        };
      }
      const token = await createSession(user.id);
      await db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [
        nowIso(),
        user.id,
      ]);
      // Token no fragmento (#...): o navegador não o envia ao servidor.
      res.redirect(`${frontend}/#google=${encodeURIComponent(token)}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha no login com Google.';
      fail(message);
    }
  });
}
