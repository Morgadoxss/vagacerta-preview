/**
 * Função `alerts-check` — verificar alertas agora, pela tela.
 *
 *   POST { scope: 'mine' | 'all' }
 *   Authorization: Bearer <JWT>
 *
 * 'mine' verifica os alertas da própria conta; 'all' (todos os
 * usuários) só para o dono (secret ADMIN_EMAIL). Devolve só
 * contagens e a mensagem em português — nunca conteúdo alheio.
 * A execução fica registrada em vagacerta_alert_runs com escopo
 * manual, sem bloquear a execução agendada do dia.
 */
import { alertsResultMessage, runAlerts } from '../_shared/alerts.ts';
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
  const runScope =
    scope === 'all'
      ? `manual-admin:${new Date().toISOString()}`
      : `manual:${user.id}:${new Date().toISOString()}`;
  const runDate = new Date().toISOString().slice(0, 10);
  await admin.from('vagacerta_alert_runs').insert({
    run_date: runDate,
    scope: runScope,
  });

  try {
    const stats = await runAlerts(
      admin,
      scope === 'mine' ? { id: user.id, email: user.email } : undefined,
    );
    await admin
      .from('vagacerta_alert_runs')
      .update({ finished_at: new Date().toISOString(), stats })
      .eq('run_date', runDate)
      .eq('scope', runScope);
    return jsonResponse(req, 200, {
      ...stats,
      message: alertsResultMessage(stats, scope),
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    await admin
      .from('vagacerta_alert_runs')
      .update({
        finished_at: new Date().toISOString(),
        stats: { error: code ?? 'ALERTS_FAILED' },
      })
      .eq('run_date', runDate)
      .eq('scope', runScope);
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
