/**
 * Função `alerts-run` — verificação diária agendada dos alertas.
 *
 * Quem chama é o pg_cron + pg_net dentro do Supabase (1x/dia, ver a
 * migration), com o cabeçalho:
 *   x-cron-secret: <secret ALERTS_CRON_SECRET>
 *
 * Esta é a única função com verify_jwt = false (o cron não tem JWT de
 * usuário); em troca, o segredo é conferido em tempo constante antes
 * de tocar em qualquer dado, e o corpo da requisição é ignorado para
 * fins privilegiados. O segredo do cron só dispara alertas — não é a
 * secret key do banco.
 *
 * Idempotência: a tabela de execuções não distingue escopo, então
 * quem impede e-mail repetido se o cron disparar duas vezes é o
 * antiduplicação por vaga (vagacerta_alert_notified) — a segunda
 * execução não encontra vaga nova para avisar. Cada execução fica
 * registrada em vagacerta_alert_runs.
 */
import {
  finishAlertRun,
  runAlerts,
  startAlertRun,
} from '../_shared/alerts.ts';
import { errorResponse, jsonResponse, preflightResponse } from '../_shared/cors.ts';
import { envValue, serveFunction } from '../_shared/env.ts';
import { isAlertEmailConfigured } from '../_shared/email.ts';
import { adminClient, timingSafeEqual } from '../_shared/supabaseClients.ts';

serveFunction(async (req) => {
  const preflight = preflightResponse(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'Método não permitido.');
  }
  const configured = envValue('ALERTS_CRON_SECRET');
  if (!configured) {
    return errorResponse(
      req,
      503,
      'Verificação agendada não configurada (secret ALERTS_CRON_SECRET).',
    );
  }
  const provided = req.headers.get('x-cron-secret') ?? '';
  if (!timingSafeEqual(provided, configured)) {
    return errorResponse(req, 401, 'Segredo inválido.');
  }
  // Sem provedor de e-mail, nem marca o dia como executado: depois de
  // configurar os secrets, a próxima chamada ainda roda.
  if (!isAlertEmailConfigured()) {
    return errorResponse(
      req,
      503,
      'Envio de e-mails não configurado (SENDGRID_API_KEY / ALERTS_FROM_EMAIL).',
      'EMAIL_NOT_CONFIGURED',
    );
  }

  const admin = adminClient();
  const runId = await startAlertRun(admin);

  try {
    const stats = await runAlerts(admin);
    await finishAlertRun(admin, runId, stats);
    console.log(
      `[alertas] Execução agendada concluída: ${stats.checked} alerta(s), ${stats.sent} e-mail(s), ${stats.matches} vaga(s).`,
    );
    return jsonResponse(req, 200, stats);
  } catch (error) {
    const code = (error as { code?: string }).code;
    console.error(
      `[alertas] Verificação agendada falhou: ${(error as Error)?.message ?? code ?? 'erro desconhecido'}`,
      (error as Error)?.stack ?? '',
    );
    await finishAlertRun(admin, runId, null, code ?? 'ALERTS_FAILED');
    return errorResponse(req, 500, 'Falha na verificação agendada de alertas.');
  }
});
