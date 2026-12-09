/**
 * Autenticação do VagaCerta: conta única por e-mail, senha com hash
 * (bcryptjs), login em 2 passos com código por e-mail (OTP — 6 dígitos
 * no caminho do app, 6 a 8 dígitos no Supabase, conforme a
 * configuração "Email OTP length" do projeto), sessão por token HMAC
 * e isolamento total por usuário.
 *
 * Regras de privacidade aplicadas aqui:
 * - Senha errada usa mensagem genérica ("E-mail ou senha incorretos.").
 *   Já o login e a recuperação com um e-mail SEM conta respondem com o
 *   código ACCOUNT_NOT_FOUND, para a tela poder direcionar o usuário para
 *   criar a conta — o cadastro já revela a existência do e-mail (409), então
 *   esse comportamento é consistente com o que o site já faz.
 * - Senhas e códigos nunca aparecem em logs, respostas ou e-mails além do
 *   próprio código OTP enviado ao dono do e-mail. O código é guardado
 *   apenas como hash SHA-256 no banco.
 * - O dono de cada dado sempre vem do token da sessão, nunca do corpo
 *   da requisição enviado pelo cliente.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Express, NextFunction, Request, Response } from 'express';
import nodemailer, { type Transporter } from 'nodemailer';
import { getDb, newId, nowIso } from './db.js';
import {
  SUPABASE_OTP_VALIDITY_MINUTES,
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
  verifySupabaseToken,
} from './supabase.js';

export interface AuthUser {
  id: string;
  email: string;
  isAdmin: boolean;
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const BCRYPT_ROUNDS = 12;

const GENERIC_LOGIN_ERROR = 'E-mail ou senha incorretos.';
const GENERIC_CODE_ERROR = 'Código incorreto ou expirado.';

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  is_admin: number;
  created_at: string;
  last_login_at: string | null;
  google_id?: string | null;
  auth_provider?: string | null;
}

interface OtpRow {
  id: string;
  user_id: string;
  purpose: string;
  code_hash: string;
  expires_at: string;
  attempts: number;
  used: number;
  created_at: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
}

// ---------------------------------------------------------------------------
// Segredo da sessão (nunca commitar; vem de .env)
// ---------------------------------------------------------------------------
let authSecret = process.env.AUTH_SECRET?.trim() || '';
if (!authSecret) {
  authSecret = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[auth] AUTH_SECRET não configurado: usando segredo temporário gerado nesta execução. Sessões não sobreviverão a reinícios — configure AUTH_SECRET no .env.',
  );
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signToken(payload: Record<string, unknown>): string {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', authSecret).update(body).digest();
  return `${body}.${b64url(sig)}`;
}

function verifyTokenSignature(
  token: string,
): { uid: string; sid: string; exp: number } | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto
    .createHmac('sha256', authSecret)
    .update(body)
    .digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(given, expected)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as { uid?: unknown; sid?: unknown; exp?: unknown };
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    return { uid: parsed.uid, sid: parsed.sid, exp: parsed.exp };
  } catch {
    return null;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

// ---------------------------------------------------------------------------
// Rate limit simples em memória (por e-mail/IP)
// ---------------------------------------------------------------------------
const rateBuckets = new Map<string, number[]>();
function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= max) {
    rateBuckets.set(key, hits);
    return true;
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  return false;
}

function clientIp(req: Request): string {
  const forwarded = req.header('x-forwarded-for');
  return (forwarded?.split(',')[0]?.trim() || req.ip || 'unknown').slice(0, 80);
}

function normalizeEmail(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function randomCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function publicUser(row: UserRow): AuthUser {
  return { id: row.id, email: row.email, isAdmin: row.is_admin === 1 };
}

// ---------------------------------------------------------------------------
// E-mail (API HTTPS do SendGrid primeiro; SMTP como fallback local)
// ---------------------------------------------------------------------------
//
// Por que SendGrid (HTTPS) e não só SMTP?
// No plano gratuito do Render a saída SMTP está bloqueada: TODAS as
// tentativas de OTP falharam com "Connection timeout" na porta 587 do
// Gmail, e o fallback para a porta 465 (commit 101ccaeb, IPv4 forçado)
// também falhou nas duas portas (15:45 BRT de 2026-12-08). O servidor
// nem chegava a conectar — não era senha errada nem endereço errado.
// HTTPS (porta 443) não é bloqueado, então o envio agora vai pela API
// do SendGrid quando SENDGRID_API_KEY está configurada. O SMTP
// (nodemailer, com o fallback 587 <-> 465) continua como fallback
// quando não há chave do SendGrid — para desenvolvimento local e para
// quem hospeda o servidor onde a saída SMTP funciona.
// O remetente é SMTP_FROM (ou SMTP_USER) e PRECISA estar verificado no
// SendGrid como Single Sender — o SendGrid recusa o envio (403) com
// remetente não verificado. Nenhuma chave, senha ou credencial vai para
// o código: tudo vem de variáveis de ambiente.
export type EmailProvider = 'supabase' | 'sendgrid' | 'smtp' | 'none';

/**
 * Provedor de e-mail do código de login, sem expor nenhum segredo.
 * Quando o Supabase está configurado, o código é enviado e verificado
 * pelo Supabase Auth (ver server/supabase.ts) — o SendGrid/SMTP nem é
 * chamado para o código. Os alertas de vagas continuam usando
 * SendGrid/SMTP (sendEmail), porque o Supabase Auth não envia e-mails
 * arbitrários — só os códigos de autenticação.
 */
export function getEmailProvider(
  env: NodeJS.ProcessEnv = process.env,
): EmailProvider {
  if (isSupabaseConfigured(env)) return 'supabase';
  if (sendgridConfigured(env)) return 'sendgrid';
  if (smtpConfigured(env)) return 'smtp';
  return 'none';
}

export function sendgridConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(env.SENDGRID_API_KEY?.trim());
}

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';

export interface ApiMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Envia um e-mail pela API HTTPS do SendGrid (sem SMTP). O SendGrid
 * responde 202 quando aceita o envio. Erro 401 = chave inválida;
 * 403 = remetente não verificado (Single Sender). A mensagem de erro
 * traz só o status HTTP — nunca a chave nem o corpo da resposta.
 * Exportada para teste (com fetch injetável).
 */
export async function sendViaSendGrid(
  mail: ApiMail,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const apiKey = env.SENDGRID_API_KEY!.trim();
  const from = env.SMTP_FROM?.trim() || env.SMTP_USER?.trim() || '';
  if (!from) {
    throw new Error(
      'SendGrid configurado sem remetente: defina SMTP_FROM (e-mail verificado no SendGrid).',
    );
  }
  const res = await fetchFn(SENDGRID_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: mail.to }] }],
      from: { email: from },
      subject: mail.subject,
      content: [
        { type: 'text/plain', value: mail.text },
        { type: 'text/html', value: mail.html },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`SendGrid recusou o envio (HTTP ${res.status}).`);
  }
}

// Por que existe fallback de porta (587 -> 465)?
// Nos logs do Render, TODAS as tentativas de envio de OTP falharam com
// "Connection timeout" na porta 587 do Gmail — o servidor nem chegava a
// conectar, então não era senha errada nem endereço errado. Causas
// prováveis no plano gratuito do Render: (a) smtp.gmail.com resolve
// primeiro em IPv6 e a saída IPv6 pode travar a conexão até o timeout;
// (b) a saída SMTP na porta 587 é instável/bloqueada nesse ambiente.
// Por isso o envio tenta a porta configurada primeiro e, se a conexão
// falhar, tenta a outra porta padrão do Gmail (587 STARTTLS <-> 465 TLS
// implícito). As variáveis SMTP_PORT/SMTP_SECURE do Render continuam
// mandando na porta principal — o fallback só muda a segunda tentativa.
// SMTP customizado (porta fora de 587/465, ex.: servidor local de teste)
// usa só a porta configurada, sem fallback.
// ATENÇÃO: em 2026-12-08 a 465 também falhou no Render gratuito — o
// SMTP não é viável nessa hospedagem, por isso o SendGrid (HTTPS) é o
// caminho principal e o SMTP fica só como fallback local.
interface SmtpCandidate {
  host: string;
  port: number;
  secure: boolean;
}

export function getSmtpCandidates(
  env: NodeJS.ProcessEnv = process.env,
): SmtpCandidate[] {
  const host = env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(env.SMTP_PORT || 587);
  const secure = env.SMTP_SECURE === 'true';
  const primary: SmtpCandidate = { host, port, secure };
  if (port === 587) return [primary, { host, port: 465, secure: true }];
  if (port === 465) return [primary, { host, port: 587, secure: false }];
  return [primary];
}

function createSmtpTransport(
  cfg: SmtpCandidate,
  user: string,
  pass: string,
): Transporter {
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    // STARTTLS obrigatório só na porta 587 (a porta de submissão, onde
    // o STARTTLS é esperado): sem ele o nodemailer aceitaria seguir sem
    // criptografia e a falha só apareceria depois, sem diagnóstico.
    // Em porta customizada (ex.: servidor local de teste) o STARTTLS é
    // oportunista como antes — exigir aqui quebrava esses servidores.
    requireTLS: !cfg.secure && cfg.port === 587,
    auth: { user, pass },
    // IPv4 explícito: smtp.gmail.com resolve primeiro em IPv6 e a saída
    // IPv6 do Render gratuito pode travar a conexão até o timeout.
    // 'family' não existe no tipo do nodemailer, mas o smtp-connection
    // repassa para net.connect — por isso vai via spread com cast.
    ...({ family: 4 } as unknown as Record<string, unknown>),
    // Sem estes timeouts, um SMTP lento/travado deixava o login pendurado
    // no "Enviando código..." para sempre. O cliente também tem timeout
    // próprio (90s), mas o servidor não deve ficar preso num envio.
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
}

function smtpConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.SMTP_HOST?.trim() &&
      env.SMTP_USER?.trim() &&
      env.SMTP_PASS?.trim(),
  );
}

export function isEmailConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    isSupabaseConfigured(env) || sendgridConfigured(env) || smtpConfigured(env)
  );
}

/** Erro de conexão (vale tentar a outra porta) x erro de credencial (não vale). */
export function isRetryableSmtpError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const code = (err as { code?: string } | null)?.code ?? '';
  const haystack = `${code} ${msg}`;
  // Senha/credencial errada: outra porta não vai resolver.
  if (/EAUTH|535|Invalid login|Username and Password not accepted/i.test(haystack)) {
    return false;
  }
  return /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ESOCKET|EPIPE|timeout|Connection timeout|wrong version number|Greeting never received/i.test(
    haystack,
  );
}

/**
 * Envia um e-mail: primeiro pela API HTTPS do SendGrid (quando
 * SENDGRID_API_KEY está configurada — o caminho que funciona no Render
 * gratuito, onde a saída SMTP é bloqueada); sem a chave, pelo SMTP
 * (porta configurada, depois o fallback 587 <-> 465). Registra cada
 * tentativa com data/hora, provedor/porta e só o domínio do
 * destinatário — nunca o código, a senha ou credenciais. Lança o
 * último erro se todas falharem.
 */
async function deliverMail(
  mail: { to: string; subject: string; text: string; html: string },
  successPrefix: string,
  failurePrefix: string,
): Promise<void> {
  if (sendgridConfigured()) {
    try {
      await sendViaSendGrid(mail);
      console.log(
        `[auth] ${successPrefix} para domínio ${emailDomain(mail.to)} (SendGrid) às ${new Date().toISOString()}.`,
      );
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'erro desconhecido';
      console.error(
        `[auth] ${failurePrefix} para domínio ${emailDomain(mail.to)} (SendGrid) às ${new Date().toISOString()}: ${msg}`,
      );
      throw err instanceof Error ? err : new Error('Falha ao enviar e-mail.');
    }
  }
  const user = process.env.SMTP_USER!.trim();
  const pass = process.env.SMTP_PASS!.trim();
  const from = process.env.SMTP_FROM?.trim() || user;
  let lastErr: unknown = null;
  for (const cfg of getSmtpCandidates()) {
    const mailer = createSmtpTransport(cfg, user, pass);
    try {
      await mailer.sendMail({
        from: `VagaCerta <${from}>`,
        ...mail,
      });
      console.log(
        `[auth] ${successPrefix} para domínio ${emailDomain(mail.to)} (porta ${cfg.port}) às ${new Date().toISOString()}.`,
      );
      return;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : 'erro desconhecido';
      console.error(
        `[auth] ${failurePrefix} para domínio ${emailDomain(mail.to)} (porta ${cfg.port}) às ${new Date().toISOString()}: ${msg}`,
      );
      if (!isRetryableSmtpError(err)) break;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Falha ao enviar e-mail.');
}

/**
 * E-mail de alertas pronto para enviar de verdade: a API do SendGrid
 * (HTTPS). O SMTP não conta em produção — no Render gratuito a saída
 * SMTP é bloqueada (timeout nas portas 587 e 465) — e o Supabase Auth
 * só envia códigos de login, não e-mails arbitrários. Em desenvolvimento
 * local o SMTP continua valendo como fallback.
 */
export function isAlertEmailConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (sendgridConfigured(env)) return true;
  if (env.NODE_ENV === 'production') return false;
  return smtpConfigured(env);
}

/**
 * Envio genérico de e-mail pelo provedor configurado (API do SendGrid
 * ou SMTP). Usado pelos alertas de vagas. Sem nenhum provedor, lança
 * EMAIL_NOT_CONFIGURED em vez de falhar silenciosamente. Em produção
 * sem SendGrid, falha rápido com a instrução de ativação em vez de
 * travar no timeout do SMTP (bloqueado no Render gratuito).
 */
export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  html: string,
): Promise<void> {
  if (!isAlertEmailConfigured()) {
    const err = new Error(
      'Envio de e-mail não configurado no servidor. Ative o SendGrid gratuito no Render (SENDGRID_API_KEY + remetente verificado) — veja a aba Alertas.',
    ) as Error & { code?: string };
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }
  await deliverMail(
    { to, subject, text, html },
    'E-mail enviado',
    'Falha ao enviar e-mail',
  );
}

/** Só o domínio do destinatário — nunca o e-mail completo, o código ou senhas. */
function emailDomain(to: string): string {
  const at = to.lastIndexOf('@');
  return at >= 0 ? to.slice(at + 1) : 'inválido';
}

async function sendOtpEmail(
  to: string,
  code: string,
  purpose: 'login' | 'reset',
): Promise<void> {
  if (!isEmailConfigured()) {
    // Sem nenhum provedor de e-mail: em desenvolvimento local, registra
    // o código no log do servidor para teste e recusa o envio com erro
    // claro. Em produção, nunca registra o código em lugar nenhum.
    if (process.env.NODE_ENV !== 'production') {
      console.log(
        `[auth-dev] Código OTP para ${to} (${purpose}): ${code} — apenas em desenvolvimento local, sem e-mail configurado.`,
      );
    }
    console.error(
      `[auth] Falha ao enviar OTP (${purpose}) para domínio ${emailDomain(to)} às ${new Date().toISOString()}: nenhum provedor de e-mail configurado (EMAIL_NOT_CONFIGURED).`,
    );
    const err = new Error(
      'Envio de e-mail não configurado no servidor. Configure o Supabase (recomendado no Render, ver README), SENDGRID_API_KEY ou SMTP_HOST, SMTP_USER e SMTP_PASS no .env.',
    ) as Error & { code?: string };
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }
  const subject =
    purpose === 'reset'
      ? 'VagaCerta — código para redefinir sua senha'
      : 'VagaCerta — seu código de login';
  const intro =
    purpose === 'reset'
      ? 'Você pediu para redefinir a senha da sua conta VagaCerta.'
      : 'Você está entrando na sua conta VagaCerta.';
  // O envio em si (com fallback de porta) e o log de sucesso/falha ficam
  // em deliverMail, com data/hora e só o domínio do destinatário — nunca
  // o código, a senha ou credenciais SMTP. Sem este log, um login travado
  // no "Enviando código..." não deixava nenhum rastro nos logs do Render
  // para diagnosticar.
  await deliverMail(
    {
      to,
      subject,
      text: `${intro}\n\nSeu código é: ${code}\n\nEle vale por 10 minutos e só pode ser usado uma vez. Se não foi você, ignore este e-mail.\n\nVagaCerta`,
      html: `<p>${intro}</p><p style="font-size:28px;letter-spacing:6px;font-weight:bold;">${code}</p><p>Ele vale por 10 minutos e só pode ser usado uma vez. Se não foi você, ignore este e-mail.</p><p>VagaCerta</p>`,
    },
    `OTP enviado (${purpose})`,
    `Falha ao enviar OTP (${purpose})`,
  );
}

// ---------------------------------------------------------------------------
// OTP
// ---------------------------------------------------------------------------
async function issueOtp(
  userId: string,
  email: string,
  purpose: 'login' | 'reset',
): Promise<void> {
  const db = await getDb();
  // Invalida códigos anteriores não usados do mesmo propósito.
  await db.run(
    'UPDATE otps SET used = 1 WHERE user_id = ? AND purpose = ? AND used = 0',
    [userId, purpose],
  );
  const code = randomCode();
  await db.run(
    'INSERT INTO otps (id, user_id, purpose, code_hash, expires_at, attempts, used, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)',
    [
      newId('otp'),
      userId,
      purpose,
      sha256Hex(code),
      new Date(Date.now() + OTP_TTL_MS).toISOString(),
      nowIso(),
    ],
  );
  await sendOtpEmail(email, code, purpose);
}

async function verifyOtpCode(
  userId: string,
  purpose: 'login' | 'reset',
  code: string,
): Promise<{ ok: boolean; error?: string }> {
  const db = await getDb();
  const rows = await db.all<OtpRow>(
    'SELECT * FROM otps WHERE user_id = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC LIMIT 1',
    [userId, purpose],
  );
  const otp = rows[0];
  if (!otp) return { ok: false, error: GENERIC_CODE_ERROR };
  if (new Date(otp.expires_at).getTime() <= Date.now()) {
    await db.run('UPDATE otps SET used = 1 WHERE id = ?', [otp.id]);
    return { ok: false, error: GENERIC_CODE_ERROR };
  }
  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    await db.run('UPDATE otps SET used = 1 WHERE id = ?', [otp.id]);
    return { ok: false, error: GENERIC_CODE_ERROR };
  }
  const given = sha256Hex(code.trim());
  const expected = Buffer.from(otp.code_hash, 'hex');
  const actual = Buffer.from(given, 'hex');
  const match =
    actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  if (!match) {
    await db.run('UPDATE otps SET attempts = attempts + 1 WHERE id = ?', [otp.id]);
    return { ok: false, error: GENERIC_CODE_ERROR };
  }
  await db.run('UPDATE otps SET used = 1 WHERE id = ?', [otp.id]);
  return { ok: true };
}

/** Primeira conta criada vira dono/admin; depois, só o ADMIN_EMAIL. */
export async function computeIsAdmin(
  db: Awaited<ReturnType<typeof getDb>>,
  email: string,
): Promise<boolean> {
  const adminCount = await db.get<{ n: number }>(
    'SELECT COUNT(*) as n FROM users WHERE is_admin = 1',
    [],
  );
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return (adminCount?.n ?? 0) === 0 || (adminEmail ? email === adminEmail : false);
}

export async function createSession(userId: string): Promise<string> {
  const db = await getDb();
  const sid = newId('ses');
  const exp = Date.now() + SESSION_TTL_MS;
  const token = signToken({ uid: userId, sid, exp });
  await db.run(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [sid, userId, sha256Hex(token), new Date(exp).toISOString(), nowIso()],
  );
  return token;
}

async function resolveSession(
  token: string,
): Promise<AuthUser | null> {
  const parsed = verifyTokenSignature(token);
  if (!parsed || parsed.exp <= Date.now()) return null;
  const db = await getDb();
  const session = await db.get<SessionRow>(
    'SELECT * FROM sessions WHERE id = ? AND token_hash = ? AND expires_at > ?',
    [parsed.sid, sha256Hex(token), nowIso()],
  );
  if (!session) return null;
  const user = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', [
    parsed.uid,
  ]);
  if (!user) return null;
  return publicUser(user);
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: 'Faça login para continuar.' });
    return;
  }
  const user = await resolveSession(token).catch(() => null);
  if (!user) {
    res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login novamente.' });
    return;
  }
  req.authUser = user;
  next();
}

/**
 * Auth opcional: se houver um token válido, preenche req.authUser; sem
 * token (ou com token inválido), segue sem usuário em vez de dar 401.
 * Usado pela busca de vagas, que funciona para visitantes mas só usa a
 * chave do servidor quando o chamador está autenticado.
 */
export async function optionalAuth(
  req: AuthedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token) {
    const user = await resolveSession(token).catch(() => null);
    if (user) req.authUser = user;
  }
  next();
}

export function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.authUser?.isAdmin) {
    res
      .status(403)
      .json({ error: 'Acesso negado: só a conta dono do site pode ver esta página.' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------
const DUMMY_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeOqq.Kb8y1x3q7Kz8YvGzR6ZJvKzKzKzK';

export function registerAuthRoutes(app: Express): void {
  const post = (
    path: string,
    handler: (req: Request, res: Response) => Promise<void>,
  ) => {
    app.post(path, (req: Request, res: Response) => {
      handler(req, res).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Erro inesperado.';
        const code = (err as Error & { code?: string }).code;
        if (code === 'EMAIL_NOT_CONFIGURED') {
          res.status(503).json({ code, error: msg });
          return;
        }
        res.status(500).json({ error: msg });
      });
    });
  };
  const get = (
    path: string,
    ...handlers: Array<
      (req: Request, res: Response, next: NextFunction) => Promise<void> | void
    >
  ) => {
    app.get(
      path,
      ...handlers.map(
        (h) => (req: Request, res: Response, next: NextFunction) => {
          const out = h(req, res, next) as Promise<void> | void;
          if (out && typeof out.catch === 'function') {
            out.catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : 'Erro inesperado.';
              res.status(500).json({ error: msg });
            });
          }
        },
      ),
    );
  };

  post('/api/auth/register', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password ?? '');
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'A senha precisa ter pelo menos 8 caracteres.' });
      return;
    }
    const db = await getDb();
    const existing = await db.get<UserRow>(
      'SELECT id FROM users WHERE email = ?',
      [email],
    );
    if (existing) {
      res.status(409).json({
        error: 'Já existe uma conta com esse e-mail. Faça login.',
      });
      return;
    }
    const isAdmin = await computeIsAdmin(db, email);
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const id = newId('usr');
    await db.run(
      'INSERT INTO users (id, email, password_hash, is_admin, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, NULL)',
      [id, email, hash, isAdmin ? 1 : 0, nowIso()],
    );
    res.status(201).json({
      user: { id, email, isAdmin },
      message: 'Conta criada! Agora faça login: enviaremos um código para o seu e-mail.',
    });
  });

  post('/api/auth/login', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password ?? '');
    if (rateLimited(`login:${clientIp(req)}:${email}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.',
      });
      return;
    }
    if (!isValidEmail(email) || !password) {
      res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      return;
    }
    const db = await getDb();
    const user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    // Compara sempre (mesmo sem usuário) para não vazar existência por tempo.
    let ok = false;
    try {
      ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    } catch {
      ok = false;
    }
    if (!user) {
      // E-mail sem conta: sinal distinto para a tela direcionar o usuário
      // para criar a conta, em vez de fingir que um código foi enviado.
      res.status(404).json({
        code: 'ACCOUNT_NOT_FOUND',
        error: 'Não há conta com esse e-mail. Crie sua conta.',
      });
      return;
    }
    if (!ok) {
      res.status(401).json({ error: GENERIC_LOGIN_ERROR });
      return;
    }
    if (isSupabaseConfigured()) {
      // Com Supabase, o código é enviado e verificado pelo Supabase
      // Auth (o navegador chama signInWithOtp e depois devolve o
      // token em /api/auth/verify-code) — o app não gera nem envia
      // código nenhum aqui. Ver server/supabase.ts.
      console.log(
        `[auth] Login (${emailDomain(user.email)}) vai verificar o código pelo Supabase às ${new Date().toISOString()}.`,
      );
      res.json({
        step: 'code',
        email: user.email,
        authProvider: 'supabase',
        codeValidityMinutes: SUPABASE_OTP_VALIDITY_MINUTES,
        message: `Enviamos um código para ${user.email}. Ele vale por 1 hora. Digite todos os dígitos do e-mail.`,
      });
      return;
    }
    try {
      await issueOtp(user.id, user.email, 'login');
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'EMAIL_NOT_CONFIGURED') {
        res.status(503).json({
          code,
          error:
            'O servidor ainda não está configurado para enviar e-mails. Configure o Supabase (ver README) ou o SMTP no .env e tente novamente.',
        });
        return;
      }
      throw err;
    }
    res.json({
      step: 'code',
      email: user.email,
      authProvider: 'custom',
      codeValidityMinutes: 10,
      message: `Enviamos um código de 6 dígitos para ${user.email}. Ele vale por 10 minutos.`,
    });
  });

  post('/api/auth/verify-code', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const code = String(req.body?.code ?? '').trim();
    // Com Supabase, o navegador já verificou o código no Supabase Auth
    // e devolve o access_token — o servidor valida o token (e não um
    // código do app). Sem token, vale o código de 6 dígitos do app.
    const supabaseToken = String(req.body?.supabaseToken ?? '').trim();
    if (!isValidEmail(email) || (!supabaseToken && !/^\d{6}$/.test(code))) {
      res.status(400).json({ error: GENERIC_CODE_ERROR });
      return;
    }
    if (rateLimited(`verify-code:${clientIp(req)}:${email}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Muitas tentativas de código. Aguarde 15 minutos e tente novamente.',
      });
      return;
    }
    const db = await getDb();
    const user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    if (!user) {
      // Mensagem genérica: não revela se o e-mail existe.
      res.status(400).json({ error: GENERIC_CODE_ERROR });
      return;
    }
    if (supabaseToken) {
      if (!isSupabaseConfigured()) {
        res.status(400).json({ error: GENERIC_CODE_ERROR });
        return;
      }
      const sbUser = await verifySupabaseToken(supabaseToken);
      if (!sbUser || sbUser.email !== email) {
        res.status(400).json({ error: GENERIC_CODE_ERROR });
        return;
      }
      // Vincula a conta ao Supabase (só um marcador — o acesso e os
      // dados continuam os do app, separados por usuário).
      if (user.auth_provider === 'email') {
        await db.run(
          "UPDATE users SET auth_provider = 'supabase' WHERE id = ?",
          [user.id],
        );
      }
    } else {
      const result = await verifyOtpCode(user.id, 'login', code);
      if (!result.ok) {
        res.status(400).json({ error: result.error ?? GENERIC_CODE_ERROR });
        return;
      }
    }
    const token = await createSession(user.id);
    await db.run('UPDATE users SET last_login_at = ? WHERE id = ?', [
      nowIso(),
      user.id,
    ]);
    res.json({ token, user: publicUser(user) });
  });

  post('/api/auth/resend-code', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) {
      res.status(400).json({ error: GENERIC_CODE_ERROR });
      return;
    }
    if (rateLimited(`resend:${clientIp(req)}:${email}`, 5, 60 * 60 * 1000)) {
      res.status(429).json({
        error: 'Você já pediu vários códigos. Aguarde uma hora e tente novamente.',
      });
      return;
    }
    const db = await getDb();
    const user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    if (!user) {
      // Resposta genérica para não revelar existência do e-mail.
      res.json({ message: 'Se houver uma conta com esse e-mail, um novo código foi enviado.' });
      return;
    }
    if (isSupabaseConfigured()) {
      // O navegador reenvia o código pelo Supabase Auth
      // (signInWithOtp) — o app só confirma que a conta existe e que
      // o limite de reenvios não estourou.
      res.json({
        authProvider: 'supabase',
        message: `Novo código enviado para ${user.email}.`,
      });
      return;
    }
    try {
      await issueOtp(user.id, user.email, 'login');
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'EMAIL_NOT_CONFIGURED') {
        res.status(503).json({
          code,
          error: 'O servidor ainda não está configurado para enviar e-mails.',
        });
        return;
      }
      throw err;
    }
    res.json({ authProvider: 'custom', message: `Novo código enviado para ${user.email}.` });
  });

  post('/api/auth/forgot-password', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    // Resposta sempre genérica: não revela se o e-mail existe.
    const generic = {
      message:
        'Se houver uma conta com esse e-mail, enviamos um código para redefinir a senha.',
    };
    if (!isValidEmail(email)) {
      res.json(generic);
      return;
    }
    if (rateLimited(`forgot:${clientIp(req)}:${email}`, 5, 60 * 60 * 1000)) {
      res.status(429).json({
        error: 'Você já pediu vários códigos de redefinição. Aguarde uma hora e tente novamente.',
      });
      return;
    }
    const db = await getDb();
    const user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    if (!user) {
      // E-mail sem conta: mesmo sinal do login, para a tela oferecer criar
      // a conta em vez de fingir que um código foi enviado.
      res.status(404).json({
        code: 'ACCOUNT_NOT_FOUND',
        error: 'Não há conta com esse e-mail. Crie sua conta.',
      });
      return;
    }
    if (isSupabaseConfigured()) {
      // O navegador pede o código ao Supabase Auth (signInWithOtp) —
      // o app só confirma que a conta existe e que o limite não
      // estourou. O código de redefinição também vale 1 hora.
      res.json({
        ...generic,
        authProvider: 'supabase',
        codeValidityMinutes: SUPABASE_OTP_VALIDITY_MINUTES,
      });
      return;
    }
    try {
      await issueOtp(user.id, user.email, 'reset');
    } catch {
      // Mesmo sem SMTP, a resposta continua genérica.
    }
    res.json({ ...generic, authProvider: 'custom', codeValidityMinutes: 10 });
  });

  post('/api/auth/reset-password', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const code = String(req.body?.code ?? '').trim();
    const password = String(req.body?.password ?? '');
    // Com Supabase, o navegador já verificou o código no Supabase Auth
    // e devolve o access_token — o servidor valida o token (e não um
    // código do app). Sem token, vale o código de 6 dígitos do app.
    const supabaseToken = String(req.body?.supabaseToken ?? '').trim();
    if (!isValidEmail(email) || (!supabaseToken && !/^\d{6}$/.test(code))) {
      res.status(400).json({ error: GENERIC_CODE_ERROR });
      return;
    }
    if (rateLimited(`reset-password:${clientIp(req)}:${email}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Muitas tentativas de redefinição. Aguarde 15 minutos e tente novamente.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'A nova senha precisa ter pelo menos 8 caracteres.' });
      return;
    }
    const db = await getDb();
    const user = await db.get<UserRow>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    if (!user) {
      res.status(400).json({ error: GENERIC_CODE_ERROR });
      return;
    }
    if (supabaseToken) {
      if (!isSupabaseConfigured()) {
        res.status(400).json({ error: GENERIC_CODE_ERROR });
        return;
      }
      const sbUser = await verifySupabaseToken(supabaseToken);
      if (!sbUser || sbUser.email !== email) {
        res.status(400).json({ error: GENERIC_CODE_ERROR });
        return;
      }
    } else {
      const result = await verifyOtpCode(user.id, 'reset', code);
      if (!result.ok) {
        res.status(400).json({ error: result.error ?? GENERIC_CODE_ERROR });
        return;
      }
    }
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
    // Encerra todas as sessões antigas da conta.
    await db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
    res.json({ message: 'Senha redefinida! Faça login com a nova senha.' });
  });

  post('/api/auth/logout', async (req, res) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const parsed = token ? verifyTokenSignature(token) : null;
    if (parsed) {
      const db = await getDb();
      await db.run('DELETE FROM sessions WHERE id = ?', [parsed.sid]);
    }
    res.json({ ok: true });
  });

  // Configuração do Supabase para o navegador: URL + anon key. A anon
  // key é pública por desenho do Supabase — sozinha, ela não dá acesso
  // a nada; o acesso aos dados continua exigindo a sessão do app. A
  // service role key NUNCA sai do servidor. Sem Supabase configurado,
  // o navegador usa o caminho do app (código via SendGrid/SMTP).
  get('/api/auth/supabase/config', async (_req, res) => {
    const configured = isSupabaseConfigured();
    res.json({
      configured,
      url: configured ? getSupabaseUrl() : '',
      anonKey: configured ? getSupabaseAnonKey() : '',
    });
  });

  get('/api/auth/me', async (req, res) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
      res.status(401).json({ error: 'Sem sessão.' });
      return;
    }
    const user = await resolveSession(token).catch(() => null);
    if (!user) {
      res.status(401).json({ error: 'Sessão inválida ou expirada.' });
      return;
    }
    res.json({ user, emailConfigured: isEmailConfigured() });
  });
}
