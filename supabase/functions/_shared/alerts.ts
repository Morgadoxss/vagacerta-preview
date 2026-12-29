/**
 * Verificação de alertas de vagas novas (núcleo compartilhado entre
 * alerts-check, chamado pela tela, e alerts-run, chamado pelo cron).
 *
 * Desenho (mesmas regras do servidor antigo, com os ajustes da
 * migração):
 * - os alertas vivem em payload.alerts de vagacerta_user_data; o
 *   e-mail vem do Supabase Auth (listUsers paginado), nunca do payload;
 * - o payload é escrito pelo cliente, então é tratado como entrada
 *   não confiável: formato conferido e no máximo 5 alertas ativos por
 *   usuário são considerados;
 * - buscas iguais (mesmo termo + localidade) são agrupadas: 20
 *   usuários com o mesmo alerta = 1 busca nos portais;
 * - só as fontes diretas (sem Indeed/CIEE via Gemini): alerta diário
 *   não gasta a cota da chave do dono;
 * - cada (usuário, alerta, vaga) só é avisada uma vez
 *   (vagacerta_alert_notified), gravado DEPOIS que o SendGrid aceita;
 * - teto de 5 vagas por alerta, ~15 por e-mail e 1 e-mail por usuário
 *   por execução, com teto de e-mails por execução configurável
 *   (secret ALERTS_MAX_EMAILS_PER_RUN, padrão 10);
 * - conteúdo vindo dos portais é escapado no HTML e só entra link
 *   https://; a resposta devolve só contagens, nunca dado alheio.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { envValue } from './env.ts';
import {
  emailNotConfiguredError,
  escapeHtml,
  isAlertEmailConfigured,
  sendAlertEmail,
} from './email.ts';
import { jobMatchesAlert, normalizeText } from './jobFilters.ts';
import { searchAllExternalJobs } from './jobSearch.ts';
import type { ExternalJob, JobAlert } from './types.ts';

const MAX_JOBS_PER_ALERT = 5;
const MAX_JOBS_PER_EMAIL = 15;
const MAX_ACTIVE_ALERTS_PER_USER = 5;
const DEFAULT_MAX_EMAILS_PER_RUN = 10;
const SITE_URL = 'https://morgadoxss.github.io/vagacerta-preview/';
// Orçamento de tempo: a função tem 150 s de parede no plano gratuito;
// paramos de iniciar trabalho novo bem antes e registramos o corte.
const TIME_BUDGET_MS = 110_000;

export interface AlertsRunStats {
  /** Alertas ativos verificados. */
  checked: number;
  /** E-mails enviados. */
  sent: number;
  /** Vagas novas avisadas. */
  matches: number;
  /** Usuários com alerta ativo considerados. */
  users: number;
  /** Buscas distintas feitas nos portais. */
  searches: number;
  /** Buscas que falharam em todas as fontes. */
  searchErrors: number;
  /** true quando o teto de e-mails ou de tempo cortou a execução. */
  truncated: boolean;
}

interface UserAlerts {
  userId: string;
  email: string;
  alerts: JobAlert[];
}

function maxEmailsPerRun(): number {
  const raw = Number(envValue('ALERTS_MAX_EMAILS_PER_RUN'));
  if (Number.isFinite(raw) && raw >= 1) return Math.min(100, Math.floor(raw));
  return DEFAULT_MAX_EMAILS_PER_RUN;
}

/** Confere o formato de um alerta vindo do payload (não confiável). */
function validAlert(raw: unknown): JobAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (a.active !== true) return null;
  const id = typeof a.id === 'string' ? a.id.trim().slice(0, 80) : '';
  const query = typeof a.query === 'string' ? a.query.trim().slice(0, 120) : '';
  const location =
    typeof a.location === 'string' ? a.location.trim().slice(0, 80) : '';
  const minSalaryRaw = Number(a.minSalary);
  const minSalary =
    Number.isFinite(minSalaryRaw) && minSalaryRaw > 0
      ? Math.min(1_000_000, Math.round(minSalaryRaw))
      : 0;
  if (!id || query.length < 2) return null;
  return {
    id,
    query,
    location,
    minSalary,
    active: true,
    createdAt: typeof a.createdAt === 'string' ? a.createdAt : '',
    updatedAt: typeof a.updatedAt === 'string' ? a.updatedAt : '',
  };
}

function alertsFromPayload(payload: unknown): JobAlert[] {
  if (!payload || typeof payload !== 'object') return [];
  const raw = (payload as Record<string, unknown>).alerts;
  if (!Array.isArray(raw)) return [];
  const alerts: JobAlert[] = [];
  for (const item of raw) {
    const alert = validAlert(item);
    if (alert) alerts.push(alert);
    if (alerts.length >= MAX_ACTIVE_ALERTS_PER_USER) break;
  }
  return alerts;
}

/** E-mails de todos os usuários, paginando o Auth (100 por página). */
async function listAllUserEmails(
  admin: SupabaseClient,
): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 100,
    });
    if (error) {
      // A causa vai na mensagem: quem chama loga o erro inteiro, e sem
      // a causa o log do painel não diz onde quebrou.
      throw new Error(
        `Não foi possível listar os usuários: ${error.message} (${error.code ?? error.status ?? 'sem código'})`,
      );
    }
    const users = data?.users ?? [];
    for (const user of users) {
      if (user.email) emails.set(user.id, user.email);
    }
    if (users.length < 100) break;
  }
  return emails;
}

/** Linhas de vagacerta_user_data (só user_id + payload), paginadas. */
async function listUserDataRows(
  admin: SupabaseClient,
  onlyUserId?: string,
): Promise<Array<{ user_id: string; payload: unknown }>> {
  const rows: Array<{ user_id: string; payload: unknown }> = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    let query = admin
      .from('vagacerta_user_data')
      .select('user_id, payload')
      .order('user_id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (onlyUserId) query = query.eq('user_id', onlyUserId);
    const { data, error } = await query;
    if (error) {
      throw new Error(
        `Não foi possível ler os alertas salvos: ${error.message} (${error.code ?? 'sem código'})`,
      );
    }
    const page = (data ?? []) as Array<{ user_id: string; payload: unknown }>;
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

/**
 * Identidade estável da vaga entre dias: fonte + id externo quando
 * houver; senão hash da URL normalizada (o id de algumas fontes muda
 * a cada busca e não serve como chave de antiduplicação).
 */
async function stableJobId(job: ExternalJob): Promise<string> {
  if (job.externalId) return `${job.source}:${job.externalId}`;
  let normalized = (job.url ?? '').trim().toLowerCase();
  try {
    const url = new URL(normalized);
    normalized = `${url.origin}${url.pathname}`.toLowerCase();
  } catch {
    // URL estranha: usa o texto como veio.
  }
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${job.source}|${normalized}`),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${job.source}:url-${hex.slice(0, 32)}`;
}

function alertCriteria(alert: JobAlert): string {
  return [
    alert.query,
    alert.location,
    alert.minSalary > 0 ? `a partir de R$ ${alert.minSalary}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function safeJobUrl(job: ExternalJob): string {
  return /^https:\/\//i.test(job.url ?? '') ? job.url : SITE_URL;
}

function buildEmail(
  sections: Array<{ alert: JobAlert; jobs: ExternalJob[] }>,
): { subject: string; text: string; html: string } {
  const total = sections.reduce((sum, s) => sum + s.jobs.length, 0);
  const subject =
    sections.length === 1
      ? `VagaCerta — ${total} vaga(s) nova(s): ${sections[0].alert.query}`
      : `VagaCerta — ${total} vaga(s) nova(s) nos seus alertas`;
  const textSections = sections.map(({ alert, jobs }) => {
    const lines = jobs
      .map(
        (job) =>
          `• ${job.title} — ${job.company} (${job.location}${job.salary ? ` · ${job.salary}` : ''})\n  ${safeJobUrl(job)}`,
      )
      .join('\n\n');
    return `Alerta (${alertCriteria(alert)}):\n\n${lines}`;
  });
  const text = [
    'Olá!',
    '',
    `Encontramos ${total} vaga(s) nova(s) para você:`,
    '',
    textSections.join('\n\n'),
    '',
    `Abra o VagaCerta para adaptar seu currículo: ${SITE_URL}`,
    'Para parar de receber, desative o alerta na aba Alertas do site.',
    '',
    'Boa sorte!',
    'VagaCerta',
  ].join('\n');
  const htmlSections = sections
    .map(({ alert, jobs }) => {
      const items = jobs
        .map((job) => {
          const url = escapeHtml(safeJobUrl(job));
          const meta = escapeHtml(
            `${job.company} (${job.location}${job.salary ? ` · ${job.salary}` : ''})`,
          );
          return `<li><strong>${escapeHtml(job.title)}</strong> — ${meta}<br><a href="${url}">${url}</a></li>`;
        })
        .join('');
      return `<p>Alerta (${escapeHtml(alertCriteria(alert))}):</p><ul>${items}</ul>`;
    })
    .join('');
  const html = [
    '<p>Olá!</p>',
    `<p>Encontramos <strong>${total} vaga(s) nova(s)</strong> para você:</p>`,
    htmlSections,
    `<p><a href="${SITE_URL}">Abra o VagaCerta</a> para adaptar seu currículo. Boa sorte!</p>`,
    '<p>Para parar de receber, desative o alerta na aba Alertas do site.</p>',
    '<p>VagaCerta</p>',
  ].join('');
  return { subject, text, html };
}

/** Executa tarefas com concorrência limitada, sem derrubar o lote. */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        try {
          results[index] = { status: 'fulfilled', value: await task(items[index]) };
        } catch (reason) {
          results[index] = { status: 'rejected', reason };
        }
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/**
 * Verifica alertas e envia os e-mails.
 * - `onlyUser` definido: só os alertas dessa conta (tela do usuário);
 * - sem `onlyUser`: todos os usuários (dono ou cron).
 * O cliente `admin` (secret key) é criado por quem chama, depois da
 * checagem de identidade/segredo.
 */
export async function runAlerts(
  admin: SupabaseClient,
  onlyUser?: { id: string; email: string },
): Promise<AlertsRunStats> {
  const startedAt = Date.now();
  const stats: AlertsRunStats = {
    checked: 0,
    sent: 0,
    matches: 0,
    users: 0,
    searches: 0,
    searchErrors: 0,
    truncated: false,
  };

  const rows = await listUserDataRows(admin, onlyUser?.id);
  const emails = onlyUser
    ? new Map([[onlyUser.id, onlyUser.email]])
    : await listAllUserEmails(admin);

  const usersWithAlerts: UserAlerts[] = [];
  for (const row of rows) {
    const alerts = alertsFromPayload(row.payload);
    if (alerts.length === 0) continue;
    const email = emails.get(row.user_id);
    if (!email) continue;
    usersWithAlerts.push({ userId: row.user_id, email, alerts });
  }
  stats.users = usersWithAlerts.length;
  stats.checked = usersWithAlerts.reduce((sum, u) => sum + u.alerts.length, 0);
  if (usersWithAlerts.length === 0) return stats;

  // Sem provedor de e-mail, falha claro ANTES de buscar nos portais —
  // e sem gravar nada como "já avisado".
  if (!isAlertEmailConfigured()) throw emailNotConfiguredError();

  // Agrupa buscas iguais: (termo normalizado, localidade normalizada).
  interface SearchGroup {
    query: string;
    location: string;
  }
  const groups = new Map<string, SearchGroup>();
  const groupKey = (alert: JobAlert) =>
    `${normalizeText(alert.query)}|${normalizeText(alert.location || 'Brasil')}`;
  for (const user of usersWithAlerts) {
    for (const alert of user.alerts) {
      const key = groupKey(alert);
      if (!groups.has(key)) {
        groups.set(key, {
          query: alert.query,
          location: alert.location || 'Brasil',
        });
      }
    }
  }
  const groupList = [...groups.entries()];
  stats.searches = groupList.length;
  const jobsByGroup = new Map<string, ExternalJob[]>();
  const searchResults = await mapWithConcurrency(groupList, 4, async ([, group]) => {
    const result = await searchAllExternalJobs({
      query: group.query,
      location: group.location,
      apiKey: '',
      useGeminiSearch: false,
      limit: 20,
    });
    return result.jobs;
  });
  searchResults.forEach((settled, index) => {
    const key = groupList[index][0];
    if (settled.status === 'fulfilled') {
      jobsByGroup.set(key, settled.value);
    } else {
      stats.searchErrors += 1;
      console.error(
        `[alertas] Busca nos portais falhou (${groupList[index][1].query}): ${(settled.reason as Error)?.message ?? 'erro desconhecido'}`,
      );
      jobsByGroup.set(key, []);
    }
  });

  const emailCap = maxEmailsPerRun();
  for (const user of usersWithAlerts) {
    if (stats.sent >= emailCap || Date.now() - startedAt > TIME_BUDGET_MS) {
      stats.truncated = true;
      break;
    }
    // Vagas já avisadas para esta conta (todos os alertas de uma vez).
    const { data: notifiedRows, error: notifiedError } = await admin
      .from('vagacerta_alert_notified')
      .select('alert_id, job_key')
      .eq('user_id', user.userId);
    if (notifiedError) {
      console.error(`[alertas] Falha ao ler vagas já avisadas; usuário pulado: ${notifiedError.message}`);
      continue;
    }
    const notified = new Set(
      (notifiedRows ?? []).map(
        (r: { alert_id: string; job_key: string }) => `${r.alert_id}|${r.job_key}`,
      ),
    );

    const sections: Array<{ alert: JobAlert; jobs: ExternalJob[] }> = [];
    const toRecord: Array<{ alertId: string; jobId: string }> = [];
    let totalForUser = 0;
    for (const alert of user.alerts) {
      if (totalForUser >= MAX_JOBS_PER_EMAIL) break;
      const jobs = jobsByGroup.get(groupKey(alert)) ?? [];
      const fresh: ExternalJob[] = [];
      for (const job of jobs) {
        if (fresh.length >= MAX_JOBS_PER_ALERT) break;
        if (totalForUser + fresh.length >= MAX_JOBS_PER_EMAIL) break;
        if (!jobMatchesAlert(job, alert)) continue;
        const jobId = await stableJobId(job);
        if (notified.has(`${alert.id}|${jobId}`)) continue;
        // A mesma vaga não entra duas vezes no mesmo e-mail.
        if (toRecord.some((r) => r.alertId === alert.id && r.jobId === jobId)) {
          continue;
        }
        fresh.push(job);
        toRecord.push({ alertId: alert.id, jobId });
      }
      if (fresh.length > 0) {
        sections.push({ alert, jobs: fresh });
        totalForUser += fresh.length;
      }
    }
    if (sections.length === 0) continue;

    const mail = buildEmail(sections);
    try {
      await sendAlertEmail({ to: user.email, ...mail });
    } catch (error) {
      // Um usuário com envio falho não bloqueia os demais, e nada é
      // gravado como avisado — a vaga volta na próxima verificação.
      if ((error as { code?: string }).code === 'EMAIL_NOT_CONFIGURED') {
        throw error;
      }
      console.error(
        `[alertas] Envio de e-mail falhou; usuário pulado e nada gravado como avisado: ${(error as Error)?.message ?? 'erro desconhecido'}`,
      );
      continue;
    }
    stats.sent += 1;
    stats.matches += totalForUser;

    // Grava DEPOIS do aceite do SendGrid: se gravar falhar, no pior
    // caso a vaga repete uma vez — preferível a perder o aviso.
    await recordNotified(admin, user.userId, toRecord);
  }

  return stats;
}

/** Mensagem em português para a tela, a partir das contagens. */
export function alertsResultMessage(stats: AlertsRunStats, scope: 'mine' | 'all'): string {
  if (stats.sent > 0) {
    return scope === 'mine'
      ? `Verificação concluída: ${stats.matches} vaga(s) nova(s) em ${stats.sent} e-mail(s).`
      : `Verificação concluída para ${stats.users} usuário(s) com alertas: ${stats.matches} vaga(s) nova(s) em ${stats.sent} e-mail(s).`;
  }
  if (stats.checked === 0) {
    return scope === 'mine'
      ? 'Você não tem alertas ativos para verificar.'
      : 'Nenhum usuário com alertas ativos para verificar.';
  }
  return 'Verificação concluída: nenhuma vaga nova para os alertas.';
}

/**
 * Grava as vagas avisadas no antiduplicação, DEPOIS do aceite do
 * SendGrid. Não usa upsert/onConflict: a tabela real pode não ter a
 * constraint única (user_id, alert_id, job_key) que o onConflict
 * exige — sem ela o PostgREST recusa o lote inteiro. As vagas já
 * foram filtradas pela leitura prévia dos avisados; aqui é insert
 * simples, e se o lote falhar (ex.: corrida com outra execução),
 * tenta linha a linha, ignorando duplicada (23505). Nunca lança:
 * se gravar falhar, no pior caso a vaga repete uma vez.
 */
async function recordNotified(
  admin: SupabaseClient,
  userId: string,
  toRecord: Array<{ alertId: string; jobId: string }>,
): Promise<void> {
  const rows = toRecord.map((r) => ({
    user_id: userId,
    alert_id: r.alertId,
    job_key: r.jobId,
  }));
  try {
    const { error } = await admin.from('vagacerta_alert_notified').insert(rows);
    if (!error) return;
    console.error(
      `[alertas] E-mail enviado, mas o lote do antiduplicação falhou (${error.message} — ${error.code ?? 'sem código'}); tentando linha a linha.`,
    );
  } catch (error) {
    console.error(
      `[alertas] E-mail enviado, mas o lote do antiduplicação lançou exceção: ${(error as Error)?.message ?? 'erro desconhecido'}; tentando linha a linha.`,
    );
  }
  for (const row of rows) {
    try {
      const { error } = await admin.from('vagacerta_alert_notified').insert(row);
      // 23505 = já existia (corrida com outra execução): é o
      // antiduplicação funcionando, não é falha.
      if (error && error.code !== '23505') {
        console.error(
          `[alertas] Falha ao gravar vaga avisada no antiduplicação: ${error.message} (${error.code ?? 'sem código'})`,
        );
      }
    } catch (error) {
      console.error(
        `[alertas] Exceção ao gravar vaga avisada no antiduplicação: ${(error as Error)?.message ?? 'erro desconhecido'}`,
      );
    }
  }
}

/**
 * Registro da execução em vagacerta_alert_runs (colunas reais: id,
 * started_at, finished_at, users_scanned, alerts_checked,
 * emails_sent, jobs_found, errors jsonb). Registrar NUNCA pode
 * derrubar a verificação: qualquer falha — erro devolvido pelo
 * PostgREST ou exceção lançada (rede, schema divergente, id sem
 * default) — só vira log com a causa e a verificação continua.
 */
export async function startAlertRun(
  admin: SupabaseClient,
): Promise<number | string | null> {
  try {
    const { data, error } = await admin
      .from('vagacerta_alert_runs')
      .insert({ started_at: new Date().toISOString() })
      .select('id')
      .single();
    if (error) {
      console.error(
        `[alertas] Falha ao registrar início da execução: ${error.message} (${error.code ?? 'sem código'})`,
      );
      return null;
    }
    return (data as { id: number | string }).id;
  } catch (error) {
    console.error(
      `[alertas] Exceção ao registrar início da execução: ${(error as Error)?.message ?? 'erro desconhecido'}`,
    );
    return null;
  }
}

export async function finishAlertRun(
  admin: SupabaseClient,
  runId: number | string | null,
  stats: AlertsRunStats | null,
  errorCode?: string,
): Promise<void> {
  if (runId === null) return;
  // errors é jsonb na tabela real: grava lista de objetos, nunca
  // número solto (e nunca derruba a verificação se recusar).
  const errors = stats
    ? stats.searchErrors > 0
      ? [{ code: 'SEARCH_ERRORS', count: stats.searchErrors }]
      : []
    : [{ code: errorCode ?? 'ALERTS_FAILED' }];
  try {
    const { error } = await admin
      .from('vagacerta_alert_runs')
      .update({
        finished_at: new Date().toISOString(),
        users_scanned: stats?.users ?? 0,
        alerts_checked: stats?.checked ?? 0,
        emails_sent: stats?.sent ?? 0,
        jobs_found: stats?.matches ?? 0,
        errors,
      })
      .eq('id', runId);
    if (error) {
      console.error(
        `[alertas] Falha ao registrar fim da execução${errorCode ? ` (erro da verificação: ${errorCode})` : ''}: ${error.message} (${error.code ?? 'sem código'})`,
      );
    }
  } catch (error) {
    console.error(
      `[alertas] Exceção ao registrar fim da execução${errorCode ? ` (erro da verificação: ${errorCode})` : ''}: ${(error as Error)?.message ?? 'erro desconhecido'}`,
    );
  }
}
