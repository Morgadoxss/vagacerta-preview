/**
 * Candidatura por e-mail com 1 toque (cliente).
 *
 * O feed de vagas NÃO traz e-mail de candidatura — só a URL do anúncio.
 * Por isso o fluxo nunca inventa e-mail de recrutador: ele procura um
 * e-mail dentro da descrição da vaga (muitos anúncios trazem "envie seu
 * currículo para ...") e, quando não há, deixa o campo para o usuário
 * colar o e-mail do recrutador. O envio usa `mailto:` — abre o aplicativo
 * de e-mail do próprio usuário já com destinatário, assunto e carta
 * prontos. `mailto:` não anexa arquivos: o PDF é baixado ao lado, no
 * mesmo passo, para o usuário anexar com 1 toque.
 */

const EMAIL_RE =
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Domínios que nunca são e-mail de recrutador (exemplos, no-reply). */
const IGNORED_DOMAINS = new Set([
  'exemplo.com',
  'exemplo.com.br',
  'example.com',
  'email.com',
  'teste.com',
]);

export function isValidEmail(value: string): boolean {
  const v = (value || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return false;
  const domain = v.split('@')[1]?.toLowerCase() ?? '';
  return !IGNORED_DOMAINS.has(domain) && !domain.startsWith('noreply');
}

/**
 * Procura um e-mail de candidatura dentro do texto da vaga (título +
 * descrição). Retorna o primeiro e-mail válido ou '' quando não há nenhum
 * — nunca inventa um endereço.
 */
export function extractApplicationEmail(text: string): string {
  const matches = (text || '').match(EMAIL_RE) ?? [];
  for (const m of matches) {
    const lower = m.toLowerCase();
    const domain = lower.split('@')[1] ?? '';
    if (IGNORED_DOMAINS.has(domain)) continue;
    if (domain.startsWith('noreply') || domain.startsWith('no-reply')) continue;
    return lower;
  }
  return '';
}

/** Assunto do e-mail de candidatura. */
export function buildEmailSubject(jobTitle: string, userName: string): string {
  const role = jobTitle.trim() || 'Vaga';
  const name = userName.trim();
  return name ? `Candidatura – ${role} – ${name}` : `Candidatura – ${role}`;
}

/**
 * Corpo do e-mail a partir da carta gerada (ou de um texto base quando
 * ainda não há carta). Sempre termina com o nome do candidato, quando
 * conhecido — nunca assina com nome inventado.
 */
export function buildEmailBody(
  letterBody: string,
  userName: string,
  userPhone: string,
  userEmail: string,
): string {
  const body = (letterBody || '').trim();
  const signatureLines = [
    '',
    'Atenciosamente,',
    userName.trim() || '',
    [userEmail.trim(), userPhone.trim()].filter(Boolean).join(' · '),
  ].filter((line, idx) => idx !== 2 || line !== '');
  if (body) return `${body}\n\n${signatureLines.join('\n')}`.trim();
  return signatureLines.join('\n').trim();
}

/** Link `mailto:` com destinatário, assunto e corpo codificados. */
export function buildMailtoLink(to: string, subject: string, body: string): string {
  const params = new URLSearchParams({
    subject,
    body,
  });
  return `mailto:${to.trim()}?${params.toString()}`;
}
