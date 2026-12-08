/**
 * Dados por usuário e painel do dono.
 *
 * - GET/PUT /api/user/data: lê e salva currículo, adaptações, cartas e
 *   candidaturas SOMENTE do usuário dono do token da sessão. O userId
 *   nunca vem do cliente: vem do token validado.
 * - GET /api/user/data/:userId: existe para provar o isolamento — qualquer
 *   tentativa de ler dados de outro usuário (inclusive do admin) dá 403.
 *   O dono NUNCA vê o conteúdo do currículo de outros usuários.
 * - GET /api/admin/users e /api/admin/stats: só para a conta dona/admin.
 *   Mostram apenas metadados de uso (e-mail, cadastro, último login,
 *   quantidades). Nunca senha, hash ou código OTP.
 */
import type { Express, Request, Response } from 'express';
import { getDb, nowIso } from './db.js';
import { requireAdmin, requireAuth } from './auth.js';
import type { AuthUser, AuthedRequest } from './auth.js';

interface UserRow {
  id: string;
  email: string;
  is_admin: number;
  created_at: string;
  last_login_at: string | null;
}

interface UserDataRow {
  user_id: string;
  resume_json: string;
  adapted_json: string;
  letters_json: string;
  applications_json: string;
  updated_at: string;
}

interface UserDataPayload {
  resume?: unknown;
  adaptedResumes?: unknown;
  coverLetters?: unknown;
  applications?: unknown;
}

function safeJson(text: string, fallback: unknown): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function countItems(json: string): number {
  const parsed = safeJson(json, []);
  return Array.isArray(parsed) ? parsed.length : 0;
}

function hasResumeContent(json: string): boolean {
  const parsed = safeJson(json, {}) as Record<string, unknown>;
  const contact = (parsed.contact ?? {}) as Record<string, unknown>;
  const content = (parsed.content ?? {}) as Record<string, unknown>;
  return Boolean(
    (typeof contact.fullName === 'string' && contact.fullName.trim()) ||
      (typeof content.summary === 'string' && content.summary.trim()) ||
      (Array.isArray(content.experiences) && content.experiences.length > 0),
  );
}

export function registerUserDataRoutes(app: Express): void {
  app.get(
    '/api/user/data',
    requireAuth,
    async (req: Request, res: Response) => {
      const user = (req as AuthedRequest).authUser as AuthUser;
      const db = await getDb();
      const row = await db.get<UserDataRow>(
        'SELECT * FROM user_data WHERE user_id = ?',
        [user.id],
      );
      if (!row) {
        res.json({
          resume: {},
          adaptedResumes: [],
          coverLetters: [],
          applications: [],
          updatedAt: null,
        });
        return;
      }
      res.json({
        resume: safeJson(row.resume_json, {}),
        adaptedResumes: safeJson(row.adapted_json, []),
        coverLetters: safeJson(row.letters_json, []),
        applications: safeJson(row.applications_json, []),
        updatedAt: row.updated_at,
      });
    },
  );

  app.put(
    '/api/user/data',
    requireAuth,
    async (req: Request, res: Response) => {
      const user = (req as AuthedRequest).authUser as AuthUser;
      const body = (req.body ?? {}) as UserDataPayload;
      if (
        (body.resume !== undefined && typeof body.resume !== 'object') ||
        (body.adaptedResumes !== undefined && !Array.isArray(body.adaptedResumes)) ||
        (body.coverLetters !== undefined && !Array.isArray(body.coverLetters)) ||
        (body.applications !== undefined && !Array.isArray(body.applications))
      ) {
        res.status(400).json({ error: 'Formato dos dados inválido.' });
        return;
      }
      const db = await getDb();
      const existing = await db.get<UserDataRow>(
        'SELECT * FROM user_data WHERE user_id = ?',
        [user.id],
      );
      const resume = JSON.stringify(body.resume ?? safeJson(existing?.resume_json ?? '{}', {}));
      const adapted = JSON.stringify(
        body.adaptedResumes ?? safeJson(existing?.adapted_json ?? '[]', []),
      );
      const letters = JSON.stringify(
        body.coverLetters ?? safeJson(existing?.letters_json ?? '[]', []),
      );
      const applications = JSON.stringify(
        body.applications ?? safeJson(existing?.applications_json ?? '[]', []),
      );
      if (existing) {
        await db.run(
          'UPDATE user_data SET resume_json = ?, adapted_json = ?, letters_json = ?, applications_json = ?, updated_at = ? WHERE user_id = ?',
          [resume, adapted, letters, applications, nowIso(), user.id],
        );
      } else {
        await db.run(
          'INSERT INTO user_data (user_id, resume_json, adapted_json, letters_json, applications_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          [user.id, resume, adapted, letters, applications, nowIso()],
        );
      }
      res.json({ ok: true, updatedAt: nowIso() });
    },
  );

  // Prova de isolamento: ler dados de outro usuário sempre dá 403,
  // mesmo para a conta dona. O dono não vê conteúdo de ninguém.
  app.get(
    '/api/user/data/:userId',
    requireAuth,
    async (req: Request, res: Response) => {
      const user = (req as AuthedRequest).authUser as AuthUser;
      if (req.params.userId !== user.id) {
        res.status(403).json({ error: 'Acesso negado: esses dados pertencem a outra conta.' });
        return;
      }
      const db = await getDb();
      const row = await db.get<UserDataRow>(
        'SELECT * FROM user_data WHERE user_id = ?',
        [user.id],
      );
      if (!row) {
        res.json({
          resume: {},
          adaptedResumes: [],
          coverLetters: [],
          applications: [],
          updatedAt: null,
        });
        return;
      }
      res.json({
        resume: safeJson(row.resume_json, {}),
        adaptedResumes: safeJson(row.adapted_json, []),
        coverLetters: safeJson(row.letters_json, []),
        applications: safeJson(row.applications_json, []),
        updatedAt: row.updated_at,
      });
    },
  );

  app.get(
    '/api/admin/users',
    requireAuth,
    requireAdmin,
    async (_req: Request, res: Response) => {
      const db = await getDb();
      const users = await db.all<UserRow>(
        'SELECT id, email, is_admin, created_at, last_login_at FROM users ORDER BY created_at ASC',
        [],
      );
      const dataRows = await db.all<UserDataRow>('SELECT * FROM user_data', []);
      const byUser = new Map(dataRows.map((r) => [r.user_id, r]));
      res.json({
        users: users.map((u) => {
          const d = byUser.get(u.id);
          return {
            id: u.id,
            email: u.email,
            isAdmin: u.is_admin === 1,
            createdAt: u.created_at,
            lastLoginAt: u.last_login_at,
            hasResume: d ? hasResumeContent(d.resume_json) : false,
            adaptedCount: d ? countItems(d.adapted_json) : 0,
            lettersCount: d ? countItems(d.letters_json) : 0,
            applicationsCount: d ? countItems(d.applications_json) : 0,
          };
        }),
      });
    },
  );

  app.get(
    '/api/admin/stats',
    requireAuth,
    requireAdmin,
    async (_req: Request, res: Response) => {
      const db = await getDb();
      const total = await db.get<{ n: number }>(
        'SELECT COUNT(*) as n FROM users',
        [],
      );
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const recent = await db.get<{ n: number }>(
        'SELECT COUNT(*) as n FROM users WHERE last_login_at IS NOT NULL AND last_login_at >= ?',
        [sevenDaysAgo],
      );
      const withResume = await db.get<{ n: number }>(
        'SELECT COUNT(*) as n FROM user_data',
        [],
      );
      res.json({
        totalUsers: total?.n ?? 0,
        loginsLast7Days: recent?.n ?? 0,
        usersWithData: withResume?.n ?? 0,
      });
    },
  );
}
