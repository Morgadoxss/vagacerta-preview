/**
 * Função `admin` — painel do dono do VagaCerta.
 *
 *   POST { action: 'users' | 'stats' }
 *   Authorization: Bearer <JWT do dono>
 *
 * Segurança em camadas, nesta ordem, antes de qualquer leitura ampla:
 * verify_jwt da plataforma -> auth.getUser() -> e-mail do token igual
 * ao secret ADMIN_EMAIL. Só então o cliente com a secret key é criado.
 *
 * Devolve SOMENTE metadados e contagens (e-mail, cadastro, último
 * login, quantidades). Nunca conteúdo de currículo/carta, senha,
 * código ou chave de ninguém — a função nem monta resposta com esses
 * campos; do payload só contam itens.
 */
import { errorResponse, jsonResponse, preflightResponse, readJsonBody } from '../_shared/cors.ts';
import { serveFunction } from '../_shared/env.ts';
import {
  adminClient,
  isAdminUser,
  requireUser,
} from '../_shared/supabaseClients.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

const MAX_USERS_IN_RESPONSE = 500;

interface AuthUserRow {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
}

async function listAllAuthUsers(admin: SupabaseClient): Promise<AuthUserRow[]> {
  const users: AuthUserRow[] = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 100,
    });
    if (error) throw new Error('Não foi possível listar os usuários.');
    const batch = data?.users ?? [];
    for (const user of batch) {
      users.push({
        id: user.id,
        email: user.email ?? '',
        createdAt: user.created_at ?? '',
        lastSignInAt: user.last_sign_in_at ?? null,
      });
    }
    if (batch.length < 100) break;
  }
  return users;
}

interface PayloadCounts {
  hasResume: boolean;
  adaptedCount: number;
  lettersCount: number;
  applicationsCount: number;
  savedJobsCount: number;
  alertsCount: number;
  activeAlertsCount: number;
  updatedAt: string | null;
}

function countArray(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

/** Só contagens do payload — nenhum texto de currículo sai daqui. */
function countsFromPayload(
  payload: unknown,
  updatedAt: string | null,
): PayloadCounts {
  const p =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : {};
  const resume =
    p.resume && typeof p.resume === 'object'
      ? (p.resume as Record<string, unknown>)
      : {};
  const contact =
    resume.contact && typeof resume.contact === 'object'
      ? (resume.contact as Record<string, unknown>)
      : {};
  const content =
    resume.content && typeof resume.content === 'object'
      ? (resume.content as Record<string, unknown>)
      : {};
  const hasResume = Boolean(
    (typeof contact.fullName === 'string' && contact.fullName.trim()) ||
      (typeof content.summary === 'string' && content.summary.trim()) ||
      (Array.isArray(content.experiences) && content.experiences.length > 0),
  );
  const alerts = Array.isArray(p.alerts) ? p.alerts : [];
  return {
    hasResume,
    adaptedCount: countArray(p.adaptedResumes),
    lettersCount: countArray(p.coverLetters),
    applicationsCount: countArray(p.applications),
    savedJobsCount: countArray(p.savedJobs),
    alertsCount: alerts.length,
    activeAlertsCount: alerts.filter(
      (a) =>
        a &&
        typeof a === 'object' &&
        (a as Record<string, unknown>).active === true,
    ).length,
    updatedAt,
  };
}

async function loadPayloadCounts(
  admin: SupabaseClient,
): Promise<Map<string, PayloadCounts>> {
  const counts = new Map<string, PayloadCounts>();
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from('vagacerta_user_data')
      .select('user_id, payload, updated_at')
      .order('user_id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error('Não foi possível ler os dados dos usuários.');
    const rows = (data ?? []) as Array<{
      user_id: string;
      payload: unknown;
      updated_at: string | null;
    }>;
    for (const row of rows) {
      counts.set(row.user_id, countsFromPayload(row.payload, row.updated_at));
    }
    if (rows.length < pageSize) break;
  }
  return counts;
}

const EMPTY_COUNTS: PayloadCounts = {
  hasResume: false,
  adaptedCount: 0,
  lettersCount: 0,
  applicationsCount: 0,
  savedJobsCount: 0,
  alertsCount: 0,
  activeAlertsCount: 0,
  updatedAt: null,
};

serveFunction(async (req) => {
  const preflight = preflightResponse(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'Método não permitido.');
  }
  const user = await requireUser(req);
  if (!user) {
    return errorResponse(req, 401, 'Entre na sua conta para continuar.', 'AUTH_REQUIRED');
  }
  if (!isAdminUser(user)) {
    // 403 genérico: não confirma nem nega a existência do painel.
    return errorResponse(req, 403, 'Acesso negado.');
  }
  const body = await readJsonBody(req);
  const action = String(body?.action ?? '');

  // Só depois das checagens acima o cliente privilegiado existe.
  const admin = adminClient();
  console.log(`[admin] Acesso ao painel (${action}) às ${new Date().toISOString()}.`);

  try {
    if (action === 'users') {
      const [authUsers, counts] = await Promise.all([
        listAllAuthUsers(admin),
        loadPayloadCounts(admin),
      ]);
      const users = authUsers
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, MAX_USERS_IN_RESPONSE)
        .map((u) => {
          const c = counts.get(u.id) ?? EMPTY_COUNTS;
          return {
            id: u.id,
            email: u.email,
            isAdmin: isAdminUser({ id: u.id, email: u.email.toLowerCase() }),
            createdAt: u.createdAt,
            lastLoginAt: u.lastSignInAt,
            hasResume: c.hasResume,
            adaptedCount: c.adaptedCount,
            lettersCount: c.lettersCount,
            applicationsCount: c.applicationsCount,
            savedJobsCount: c.savedJobsCount,
            alertsCount: c.alertsCount,
            activeAlertsCount: c.activeAlertsCount,
            updatedAt: c.updatedAt,
          };
        });
      return jsonResponse(req, 200, { users });
    }

    if (action === 'stats') {
      const [authUsers, counts] = await Promise.all([
        listAllAuthUsers(admin),
        loadPayloadCounts(admin),
      ]);
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const loginsLast7Days = authUsers.filter(
        (u) =>
          u.lastSignInAt && Date.parse(u.lastSignInAt) >= sevenDaysAgo,
      ).length;
      let activeAlerts = 0;
      for (const c of counts.values()) activeAlerts += c.activeAlertsCount;

      // Uso de IA de hoje e última execução de alertas (se as tabelas
      // da migration já existirem; sem elas, devolve zero).
      const todayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
      const { data: usageRows, error: usageError } = await admin
        .from('vagacerta_ai_usage')
        .select('identity, bucket, count')
        .gte('window_start', todayStart);
      if (usageError) {
        console.error(`[admin] Falha ao ler uso de hoje: ${usageError.message}`);
      }
      const usage = (usageRows ?? []) as Array<{
        identity: string;
        bucket: string;
        count: number;
      }>;
      // IA de hoje = contador global do bucket 'ai'; buscas = soma
      // dos contadores por usuário do bucket 'job-search'.
      const aiCallsToday = usage
        .filter((r) => r.bucket === 'ai' && r.identity === 'global')
        .reduce((sum, r) => sum + Number(r.count ?? 0), 0);
      const jobSearchesToday = usage
        .filter((r) => r.bucket === 'job-search' && r.identity !== 'global')
        .reduce((sum, r) => sum + Number(r.count ?? 0), 0);
      const { data: lastRunRows, error: lastRunError } = await admin
        .from('vagacerta_alert_runs')
        .select(
          'id, started_at, finished_at, users_scanned, alerts_checked, emails_sent, jobs_found, errors',
        )
        .order('started_at', { ascending: false })
        .limit(1);
      if (lastRunError) {
        console.error(
          `[admin] Falha ao ler última execução de alertas: ${lastRunError.message}`,
        );
      }
      const lastRun = lastRunRows?.[0] ?? null;

      return jsonResponse(req, 200, {
        totalUsers: authUsers.length,
        loginsLast7Days,
        usersWithData: counts.size,
        activeAlerts,
        aiCallsToday,
        jobSearchesToday,
        lastAlertRun: lastRun
          ? {
              runDate: String(lastRun.started_at ?? '').slice(0, 10),
              startedAt: lastRun.started_at,
              finishedAt: lastRun.finished_at,
              stats: {
                users: lastRun.users_scanned,
                checked: lastRun.alerts_checked,
                sent: lastRun.emails_sent,
                matches: lastRun.jobs_found,
                errors: lastRun.errors,
              },
            }
          : null,
      });
    }

    return errorResponse(req, 400, 'Ação do painel desconhecida.');
  } catch (error) {
    console.error(
      `[admin] Falha na função: ${(error as Error)?.message ?? 'erro desconhecido'}`,
    );
    return errorResponse(
      req,
      502,
      'Não foi possível carregar o painel agora. Tente de novo em instantes.',
    );
  }
});
