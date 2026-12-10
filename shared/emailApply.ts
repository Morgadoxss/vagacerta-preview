/**
 * Candidatura por e-mail com 1 toque (cliente).
 *
 * O feed de vagas NÃO traz e-mail de candidatura — só a URL do anúncio.
 * Por isso o fluxo nunca inventa e-mail de recrutador: ele procura um
 * e-mail dentro da descrição da vaga (muitos anúncios trazem "envie seu
 * currículo para ...") e, quando não há, busca na página original da
 * vaga (a URL do feed) o e-mail perto de palavras de candidatura —
 * ignorando e-mails do próprio portal. Quando não há e-mail em lugar
 * nenhum, o campo fica para o usuário colar o e-mail do recrutador,
 * com um guia curto e o link para abrir a página da vaga. O envio usa
 * `mailto:` — abre o aplicativo de e-mail do próprio usuário já com
 * destinatário, assunto e carta prontos. `mailto:` não anexa arquivos:
 * o PDF é baixado ao lado, no mesmo passo, para o usuário anexar
 * com 1 toque.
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

/**
 * Domínios dos portais de vagas: um e-mail @catho.com.br ou
 * @vagas.com.br na PÁGINA do anúncio é contato do portal, não do
 * recrutador. Só vale para a busca na página — na descrição da vaga
 * o e-mail é do próprio anúncio, então não é filtrado aqui.
 */
const PORTAL_DOMAINS = new Set([
  'catho.com.br',
  'infojobs.com.br',
  'vagas.com.br',
  'empregos.com.br',
  'gupy.io',
  'linkedin.com',
  'remotar.com.br',
  'remotive.com',
  'indeed.com',
  'indeed.com.br',
  'ciee.org.br',
]);

/** Palavras que indicam candidatura/contato perto de um e-mail. */
const APPLICATION_KEYWORDS = [
  'currículo',
  'curriculo',
  'candidate-se',
  'candidatar',
  'candidatura',
  'envie',
  'enviar',
  'e-mail',
  'email',
  'contato',
  'recrutamento',
  'seleção',
  'selecao',
  'vaga',
  'rh',
];

function emailDomain(value: string): string {
  return value.split('@')[1]?.toLowerCase() ?? '';
}

function isUsableEmail(value: string, ignorePortalDomains: boolean): boolean {
  const domain = emailDomain(value);
  if (!domain || IGNORED_DOMAINS.has(domain)) return false;
  const local = value.split('@')[0]?.toLowerCase() ?? '';
  if (
    domain.startsWith('noreply') ||
    domain.startsWith('no-reply') ||
    local.startsWith('noreply') ||
    local.startsWith('no-reply')
  ) {
    return false;
  }
  if (ignorePortalDomains && PORTAL_DOMAINS.has(domain)) return false;
  return true;
}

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
    if (!isUsableEmail(lower, false)) continue;
    return lower;
  }
  return '';
}

/** De onde veio o e-mail de candidatura preenchido automaticamente. */
export type ApplicationEmailSource = 'descricao' | 'pagina';

/**
 * Procura um e-mail de candidatura no texto da PÁGINA original da
 * vaga (o que volta de /api/fetch-job-url). A página inteira pode
 * trazer e-mails que não são do recrutador (rodapé do portal,
 * "fale conosco"), então o e-mail escolhido é o que está perto de
 * palavras de candidatura ("envie seu currículo", "candidate-se",
 * "contato", "recrutamento") — e e-mails dos portais são ignorados.
 * Retorna '' quando não há nenhum candidato válido — nunca inventa.
 */
export function extractApplicationEmailFromPage(text: string): string {
  const lines = (text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  let best = '';
  let bestScore = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const matches = line.match(EMAIL_RE) ?? [];
    if (matches.length === 0) continue;
    const context = [
      lines[i - 1] ?? '',
      line,
      lines[i + 1] ?? '',
    ]
      .join(' ')
      .toLowerCase();
    const nearKeyword = APPLICATION_KEYWORDS.some((kw) =>
      context.includes(kw),
    );
    for (const m of matches) {
      const lower = m.toLowerCase();
      if (!isUsableEmail(lower, true)) continue;
      // E-mail na mesma linha de uma palavra de candidatura vale
      // mais; na linha vizinha, menos; sem palavra por perto, 0 —
      // ainda vale como último recurso, mas perde para qualquer um
      // com contexto de candidatura.
      const score = nearKeyword
        ? line.toLowerCase().includes('currículo') ||
          line.toLowerCase().includes('curriculo') ||
          line.toLowerCase().includes('candidate')
          ? 3
          : 2
        : 0;
      if (score > bestScore) {
        best = lower;
        bestScore = score;
      }
    }
  }
  return best;
}

/**
 * Procura o e-mail de candidatura primeiro na descrição da vaga e,
 * se não houver, no texto da página original da vaga. Retorna o
 * e-mail e de onde ele veio — ou vazio, quando não há em lugar
 * nenhum. Nunca inventa um endereço.
 */
export function findApplicationEmail(
  description: string,
  pageText = '',
): { email: string; source: ApplicationEmailSource | null } {
  const fromDescription = extractApplicationEmail(description);
  if (fromDescription) return { email: fromDescription, source: 'descricao' };
  const fromPage = extractApplicationEmailFromPage(pageText);
  if (fromPage) return { email: fromPage, source: 'pagina' };
  return { email: '', source: null };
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
