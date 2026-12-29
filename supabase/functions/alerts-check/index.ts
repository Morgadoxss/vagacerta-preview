/**
 * Função `alerts-check` — verificar alertas agora, pela tela.
 *
 *   POST { scope: 'mine' | 'all' }
 *   Authorization: Bearer <JWT>
 *
 * 'mine' verifica os alertas da própria conta; 'all' (todos os
 * usuários) só para o dono (secret ADMIN_EMAIL). Devolve só
 * contagens e a mensagem em português — nunca conteúdo alheio.
 * A execução fica registrada em vagacerta_alert_runs; o
 * antiduplicação por vaga impede e-mail repetido entre execuções.
 */
import {
  alertsResultMessage,
  finishAlertRun,
  runAlerts,
  startAlertRun,
} from '../_shared/alerts.ts';
import { errorResponse, jsonResponse, preflightResponse, readJsonBody } from '../_shared/cors.ts';
import { serveFunction } from '../_shared/env.ts';
import {
  adminClient,
  isAdminUser,
  requireUser,
} from '../_shared/supabaseClients.ts';

serveFunction(async (req) => {
  const preflight = preflightResponse(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') {
    return errorResponse(req, 405, 'Método não permitido.');
  }
  const user = await requireUser(req);
  if (!user) {
    return errorResponse(
      req,
      401,
      'Entre na sua conta para verificar seus alertas.',
      'AUTH_REQUIRED',
    );
  }
  const body = await readJsonBody(req);
  const scope = body?.scope === 'all' ? 'all' : 'mine';
  if (scope === 'all' && !isAdminUser(user)) {
    return errorResponse(req, 403, 'Acesso negado.');
  }

  const admin = adminClient();
  const runId = await startAlertRun(admin);

  try {
    const stats = await runAlerts(
      admin,
      scope === 'mine' ? { id: user.id, email: user.email } : undefined,
    );
    await finishAlertRun(admin, runId, stats);
    return jsonResponse(req, 200, {
      ...stats,
      message: alertsResultMessage(stats, scope),
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    console.error(
      `[alertas] Verificação manual falhou (${scope}): ${(error as Error)?.message ?? code ?? 'erro desconhecido'}`,
      (error as Error)?.stack ?? '',
    );
    await finishAlertRun(admin, runId, null, code ?? 'ALERTS_FAILED');
    if (code === 'EMAIL_NOT_CONFIGURED') {
      return errorResponse(
        req,
        503,
        'O servidor ainda não está configurado para enviar e-mails. Configure os secrets SENDGRID_API_KEY e ALERTS_FROM_EMAIL nas Edge Functions do Supabase — veja a aba Alertas.',
        code,
      );
    }
    return errorResponse(
      req,
      500,
      'Falha ao verificar alertas. Tente de novo em instantes.',
    );
  }
});
