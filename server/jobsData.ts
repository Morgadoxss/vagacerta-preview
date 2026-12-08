/**
 * Vagas salvas e alertas de vaga nova por e-mail.
 *
 * - GET/POST/DELETE /api/user/saved-jobs — favoritas da conta do token.
 * - GET/POST/PUT/DELETE /api/user/alerts — alertas da conta do token.
 * - POST /api/user/alerts/check — verifica os alertas da própria conta e
 *   envia e-mail com as vagas novas (via SMTP já configurado).
 * - POST /api/admin/alerts/check — o mesmo, para todos os usuários
 *   (só a conta dono). Devolve só contagens, nunca conteúdo alheio.
 * - POST /api/alerts/run — gatilho para agendador externo (cron):
 *   exige o cabeçalho x-alerts-token igual a ALERTS_CHECK_TOKEN.
 *
 * Isolamento: o user_id sempre vem do token da sessão; nenhuma rota
 * aceita user_id do cliente. Antispam: cada (alerta, vaga) só é avisada
 * uma vez (tabela alert_notified) e cada verificação é limitada a 5
 * vagas por alerta e 10 e-mails por execução.
 */
import type { Express, Request, Response } from 'express';
import type { ExternalJob } from '../shared/types.js';
import { locationMatchesForJob, normalizeText } from '../shared/jobFilters.js';
import { searchAllExternalJobs } from './jobSearchService.js';
import { getDb, newId, nowIso } from './db.js';
import {
  requireAdmin,
  requireAuth,
  sendEmail,
  type AuthUser,
  type AuthedRequest,
} from './auth.js';

const MAX_JOBS_PER_ALERT = 5;
const MAX_EMAILS_PER_RUN = 10;

interface SavedJobRow {
  id: string;
  user_id: string;
  job_id: string;
  job_json: string;
  saved_at: string;
}

interface AlertRow {
  id: string;
  user_id: string;
  query: string;
  location: string;
  min_salary: number;
  active: number;
  created_at: string;
  updated_at: string;
}

interface UserRow {
  id: string;
  email: string;
}

export interface JobAlertApi {
  id: string;
  query: string;
  location: string;
  minSalary: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

function toAlertApi(row: AlertRow): JobAlertApi {
  return {
    id: row.id,
    query: row.query,
    location: row.location,
    minSalary: row.min_salary,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJson(text: string): ExternalJob | null {
  try {
    return JSON.parse(text) as ExternalJob;
  } catch {
    return null;
  }
}

/** Menor salário numérico de "R$ 2.000 – R$ 3.000" (0 quando não há valor). */
export function parseSalaryMin(salary: string | undefined): number {
  if (!salary) return 0;
  const first = salary.split(/[–-]/)[0] ?? '';
  const digits = first.replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.');
  const value = Number(digits);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** true quando a vaga casa com os critérios do alerta. */
export function jobMatchesAlert(
  job: ExternalJob,
  alert: { query: string; location: string; minSalary: number },
): boolean {
  const haystack = normalizeText(
    `${job.title} ${job.company} ${job.description}`,
  );
  const terms = normalizeText(alert.query)
    .split(/\s+/)
    .filter((t) => t.length > 1);
  if (terms.length > 0 && !terms.every((t) => haystack.includes(t))) return false;
  if (alert.location.trim()) {
    if (!locationMatchesForJob(job.location, job.workMode, alert.location)) {
      return false;
    }
  }
  if (alert.minSalary > 0) {
    const salary = parseSalaryMin(job.salary);
    if (salary === 0 || salary < alert.minSalary) return false;
  }
  return true;
}

async function runAlertsForUser(
  userId: string,
  email: string,
): Promise<{ checked: number; sent: number; matches: number }> {
  const db = await getDb();
  const alerts = await db.all<AlertRow>(
    'SELECT * FROM job_alerts WHERE user_id = ? AND active = 1 ORDER BY created_at ASC',
    [userId],
  );
  let sent = 0;
  let matches = 0;
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  for (const alert of alerts) {
    if (sent >= MAX_EMAILS_PER_RUN) break;
    const query = alert.query.trim() || 'vagas';
    let jobs: ExternalJob[] = [];
    try {
      const result = await searchAllExternalJobs({
        query,
        location: alert.location.trim() || 'Brasil',
        apiKey,
      });
      jobs = result.jobs;
    } catch {
      continue; // portal fora do ar: pula este alerta sem quebrar os demais
    }
    const fresh = jobs.filter((job) =>
      jobMatchesAlert(job, {
        query: alert.query,
        location: alert.location,
        minSalary: alert.min_salary,
      }),
    );
    if (fresh.length === 0) continue;
    const notNotified: ExternalJob[] = [];
    for (const job of fresh) {
      const seen = await db.get<{ n: number }>(
        'SELECT COUNT(*) as n FROM alert_notified WHERE user_id = ? AND alert_id = ? AND job_id = ?',
        [userId, alert.id, job.id],
      );
      if ((seen?.n ?? 0) === 0) notNotified.push(job);
      if (notNotified.length >= MAX_JOBS_PER_ALERT) break;
    }
    if (notNotified.length === 0) continue;
    const lines = notNotified
      .map(
        (job) =>
          `• ${job.title} — ${job.company} (${job.location}${job.salary ? ` · ${job.salary}` : ''})\n  ${job.url}`,
      )
      .join('\n\n');
    const criteria = [
      alert.query.trim(),
      alert.location.trim(),
      alert.min_salary > 0 ? `a partir de R$ ${alert.min_salary}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    await sendEmail(
      email,
      `VagaCerta — ${notNotified.length} vaga(s) nova(s): ${alert.query.trim() || 'para você'}`,
      `Olá!\n\nEncontramos ${notNotified.length} vaga(s) nova(s) para o seu alerta (${criteria}):\n\n${lines}\n\nAbra o VagaCerta para adaptar seu currículo: boa sorte!\n\nVagaCerta`,
      `<p>Olá!</p><p>Encontramos <strong>${notNotified.length} vaga(s) nova(s)</strong> para o seu alerta (${criteria}):</p><ul>${notNotified
        .map(
          (job) =>
            `<li><strong>${job.title}</strong> — ${job.company} (${job.location}${job.salary ? ` · ${job.salary}` : ''})<br><a href="${job.url}">${job.url}</a></li>`,
        )
        .join('')}</ul><p>Abra o VagaCerta para adaptar seu currículo. Boa sorte!</p><p>VagaCerta</p>`,
    );
    for (const job of notNotified) {
      await db.run(
        'INSERT INTO alert_notified (user_id, alert_id, job_id, notified_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
        [userId, alert.id, job.id, nowIso()],
      );
    }
    sent += 1;
    matches += notNotified.length;
  }
  return { checked: alerts.length, sent, matches };
}

export function registerJobsDataRoutes(app: Express): void {
  // ---- Vagas salvas -------------------------------------------------------
  app.get('/api/user/saved-jobs', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const db = await getDb();
    const rows = await db.all<SavedJobRow>(
      'SELECT * FROM saved_jobs WHERE user_id = ? ORDER BY saved_at DESC',
      [user.id],
    );
    res.json({
      savedJobs: rows
        .map((r) => {
          const job = safeJson(r.job_json);
          return job ? { id: r.id, job, savedAt: r.saved_at } : null;
        })
        .filter(Boolean),
    });
  });

  app.post('/api/user/saved-jobs', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const job = req.body?.job as ExternalJob | undefined;
    if (!job || typeof job.id !== 'string' || !job.id || !job.title?.trim()) {
      res.status(400).json({ error: 'Vaga inválida para salvar.' });
      return;
    }
    const db = await getDb();
    const id = `svd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await db.run(
      'INSERT INTO saved_jobs (id, user_id, job_id, job_json, saved_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, job_id) DO UPDATE SET job_json = excluded.job_json, saved_at = excluded.saved_at',
      [id, user.id, job.id, JSON.stringify(job), nowIso()],
    );
    const row = await db.get<SavedJobRow>(
      'SELECT * FROM saved_jobs WHERE user_id = ? AND job_id = ?',
      [user.id, job.id],
    );
    res.status(201).json({
      savedJob: row
        ? { id: row.id, job: safeJson(row.job_json) ?? job, savedAt: row.saved_at }
        : { id, job, savedAt: nowIso() },
    });
  });

  app.delete('/api/user/saved-jobs/:jobId', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const db = await getDb();
    await db.run('DELETE FROM saved_jobs WHERE user_id = ? AND job_id = ?', [
      user.id,
      req.params.jobId,
    ]);
    res.json({ ok: true });
  });

  // ---- Alertas ------------------------------------------------------------
  app.get('/api/user/alerts', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const db = await getDb();
    const rows = await db.all<AlertRow>(
      'SELECT * FROM job_alerts WHERE user_id = ? ORDER BY created_at DESC',
      [user.id],
    );
    res.json({ alerts: rows.map(toAlertApi) });
  });

  app.post('/api/user/alerts', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const query = String(req.body?.query ?? '').trim();
    const location = String(req.body?.location ?? '').trim();
    const minSalary = Math.max(0, Math.round(Number(req.body?.minSalary) || 0));
    if (query.length < 2) {
      res.status(400).json({ error: 'Informe um cargo ou palavra-chave com ao menos 2 letras.' });
      return;
    }
    const db = await getDb();
    const id = newId('alr');
    await db.run(
      'INSERT INTO job_alerts (id, user_id, query, location, min_salary, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
      [id, user.id, query, location, minSalary, nowIso(), nowIso()],
    );
    const row = await db.get<AlertRow>('SELECT * FROM job_alerts WHERE id = ?', [id]);
    res.status(201).json({ alert: row ? toAlertApi(row) : null });
  });

  app.put('/api/user/alerts/:id', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const db = await getDb();
    const existing = await db.get<AlertRow>(
      'SELECT * FROM job_alerts WHERE id = ? AND user_id = ?',
      [req.params.id, user.id],
    );
    if (!existing) {
      res.status(404).json({ error: 'Alerta não encontrado.' });
      return;
    }
    const query = String(req.body?.query ?? existing.query).trim();
    const location = String(req.body?.location ?? existing.location).trim();
    const minSalary = Math.max(
      0,
      Math.round(Number(req.body?.minSalary ?? existing.min_salary) || 0),
    );
    const active = req.body?.active === undefined ? existing.active === 1 : Boolean(req.body.active);
    if (query.length < 2) {
      res.status(400).json({ error: 'Informe um cargo ou palavra-chave com ao menos 2 letras.' });
      return;
    }
    await db.run(
      'UPDATE job_alerts SET query = ?, location = ?, min_salary = ?, active = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [query, location, minSalary, active ? 1 : 0, nowIso(), req.params.id, user.id],
    );
    const row = await db.get<AlertRow>('SELECT * FROM job_alerts WHERE id = ?', [req.params.id]);
    res.json({ alert: row ? toAlertApi(row) : null });
  });

  app.delete('/api/user/alerts/:id', requireAuth, async (req, res) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    const db = await getDb();
    await db.run('DELETE FROM job_alerts WHERE id = ? AND user_id = ?', [
      req.params.id,
      user.id,
    ]);
    res.json({ ok: true });
  });

  // ---- Verificação de alertas ---------------------------------------------
  const checkOwn = async (req: Request, res: Response) => {
    const user = (req as AuthedRequest).authUser as AuthUser;
    try {
      const result = await runAlertsForUser(user.id, user.email);
      res.json({
        ...result,
        message:
          result.sent > 0
            ? `Verificação concluída: ${result.matches} vaga(s) nova(s) em ${result.sent} e-mail(s).`
            : result.checked === 0
              ? 'Você não tem alertas ativos para verificar.'
              : 'Verificação concluída: nenhuma vaga nova para seus alertas.',
      });
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'EMAIL_NOT_CONFIGURED') {
        res.status(503).json({
          code,
          error: 'O servidor ainda não está configurado para enviar e-mails (SMTP).',
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Falha ao verificar alertas.',
      });
    }
  };

  app.post('/api/user/alerts/check', requireAuth, checkOwn);

  app.post(
    '/api/admin/alerts/check',
    requireAuth,
    requireAdmin,
    async (_req: Request, res: Response) => {
      const db = await getDb();
      const users = await db.all<UserRow>(
        'SELECT id, email FROM users WHERE id IN (SELECT DISTINCT user_id FROM job_alerts WHERE active = 1)',
        [],
      );
      let sent = 0;
      let matches = 0;
      let checked = 0;
      for (const u of users) {
        try {
          const r = await runAlertsForUser(u.id, u.email);
          checked += r.checked;
          sent += r.sent;
          matches += r.matches;
        } catch {
          // um usuário com SMTP falho não bloqueia os demais
        }
      }
      res.json({
        checked,
        sent,
        matches,
        message: `Verificação concluída para ${users.length} usuário(s) com alertas: ${matches} vaga(s) nova(s) em ${sent} e-mail(s).`,
      });
    },
  );

  // Gatilho para agendador externo (ex.: cron-job.org): exige o token
  // secreto ALERTS_CHECK_TOKEN no cabeçalho x-alerts-token.
  app.post('/api/alerts/run', async (req: Request, res: Response) => {
    const configured = process.env.ALERTS_CHECK_TOKEN?.trim();
    if (!configured) {
      res.status(503).json({
        error: 'Verificação agendada não configurada no servidor (ALERTS_CHECK_TOKEN).',
      });
      return;
    }
    if (req.header('x-alerts-token') !== configured) {
      res.status(401).json({ error: 'Token inválido.' });
      return;
    }
    const db = await getDb();
    const users = await db.all<UserRow>(
      'SELECT id, email FROM users WHERE id IN (SELECT DISTINCT user_id FROM job_alerts WHERE active = 1)',
      [],
    );
    let sent = 0;
    let matches = 0;
    let checked = 0;
    for (const u of users) {
      try {
        const r = await runAlertsForUser(u.id, u.email);
        checked += r.checked;
        sent += r.sent;
        matches += r.matches;
      } catch {
        // segue com os demais
      }
    }
    res.json({ checked, sent, matches, users: users.length });
  });
}
