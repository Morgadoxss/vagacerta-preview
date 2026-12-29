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
 * Idempotência: a linha do dia em vagacerta_alert_runs (escopo
 * 'scheduled') é inserida antes de começar; se o cron disparar duas
 * vezes, a segunda sai sem enviar nada. Se uma execução morrer no
 * meio, a linha fica sem finished_at — para rodar de novo no mesmo
 * dia, apague essa linha no SQL Editor (ver supabase/README.md).
 */
import { runAlerts } from '../_shared/alerts.ts';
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
  const runDate = new Date().toISOString().slice(0, 10);
  const { error: insertError } = await admin
    .from('vagacerta_alert_runs')
    .insert({ run_date: runDate, scope: 'scheduled' });
  if (insertError) {
    // Conflito de chave = já rodou (ou está rodando) hoje.
    if (insertError.code === '23505') {
      return jsonResponse(req, 200, {
        checked: 0,
        sent: 0,
        matches: 0,
        users: 0,
        skippedReason: 'already-ran-today',
      });
    }
    return errorResponse(
      req,
      500,
      'Não foi possível registrar a execução dos alertas.',
    );
  }

  try {
    const stats = await runAlerts(admin);
    await admin
      .from('vagacerta_alert_runs')
      .update({ finished_at: new Date().toISOString(), stats })
      .eq('run_date', runDate)
      .eq('scope', 'scheduled');
    console.log(
      `[alertas] Execução agendada concluída: ${stats.checked} alerta(s), ${stats.sent} e-mail(s), ${stats.matches} vaga(s).`,
    );
    return jsonResponse(req, 200, stats);
  } catch (error) {
    const code = (error as { code?: string }).code;
    await admin
      .from('vagacerta_alert_runs')
      .update({
        finished_at: new Date().toISOString(),
        stats: { error: code ?? 'ALERTS_FAILED' },
      })
      .eq('run_date', runDate)
      .eq('scope', 'scheduled');
    return errorResponse(req, 500, 'Falha na verificação agendada de alertas.');
  }
});
