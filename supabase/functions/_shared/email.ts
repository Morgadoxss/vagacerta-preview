/**
 * Envio de e-mail dos alertas pela API HTTPS do SendGrid.
 *
 * É o único lugar que conhece o provedor: se um dia o SendGrid sair
 * (o trial gratuito dele termina — ver supabase/README.md), troca-se
 * só esta função. Secrets usados: SENDGRID_API_KEY (permissão só
 * "Mail Send") e ALERTS_FROM_EMAIL (remetente verificado como Single
 * Sender no SendGrid; sem verificação o SendGrid recusa com 403).
 *
 * Log só com o domínio do destinatário — nunca e-mail completo, chave
 * ou conteúdo.
 */
import { envValue } from './env.ts';

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Envio configurado? (chave + remetente presentes nos secrets) */
export function isAlertEmailConfigured(): boolean {
  return Boolean(envValue('SENDGRID_API_KEY') && envValue('ALERTS_FROM_EMAIL'));
}

/** Erro com código, para a tela mostrar a instrução certa. */
export function emailNotConfiguredError(): Error & { code: string } {
  const err = new Error(
    'O envio de e-mails de alerta ainda não está configurado (secrets SENDGRID_API_KEY e ALERTS_FROM_EMAIL nas Edge Functions do Supabase).',
  ) as Error & { code: string };
  err.code = 'EMAIL_NOT_CONFIGURED';
  return err;
}

function emailDomain(to: string): string {
  const at = to.lastIndexOf('@');
  return at >= 0 ? to.slice(at + 1) : 'inválido';
}

/**
 * Envia um e-mail. O SendGrid responde 202 quando aceita. Erro 401 =
 * chave inválida; 403 = remetente não verificado. A mensagem de erro
 * traz só o status HTTP — nunca a chave nem o corpo da resposta.
 */
export async function sendAlertEmail(mail: OutgoingMail): Promise<void> {
  if (!isAlertEmailConfigured()) throw emailNotConfiguredError();
  const res = await fetch(SENDGRID_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${envValue('SENDGRID_API_KEY')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: mail.to }] }],
      from: { email: envValue('ALERTS_FROM_EMAIL'), name: 'VagaCerta' },
      subject: mail.subject,
      content: [
        { type: 'text/plain', value: mail.text },
        { type: 'text/html', value: mail.html },
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    // Consome o corpo para liberar a conexão, sem logar o conteúdo.
    await res.text().catch(() => '');
    console.error(
      `[alertas] SendGrid recusou envio para domínio ${emailDomain(mail.to)} (HTTP ${res.status}) às ${new Date().toISOString()}.`,
    );
    throw new Error(`SendGrid recusou o envio (HTTP ${res.status}).`);
  }
  console.log(
    `[alertas] E-mail enviado para domínio ${emailDomain(mail.to)} (SendGrid) às ${new Date().toISOString()}.`,
  );
}

/** Escapa texto de terceiros (título/empresa da vaga) para o HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
