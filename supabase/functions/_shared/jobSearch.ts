/**
 * Busca de vagas nos portais (Gupy, LinkedIn, Remotar, Remotive,
 * InfoJobs, Catho, Vagas.com, Empregos.com + Indeed/CIEE via Gemini
 * com Google Search), adaptada do servidor antigo
 * (server/jobSearchService.ts) para as Edge Functions.
 *
 * Diferenças para o original: Gemini pela REST (sem SDK), leitura das
 * páginas com teto de bytes e opção de desligar a busca via Gemini
 * (alertas diários usam só as fontes diretas, sem gastar a cota da
 * chave do dono todo dia). HTML de portal é frágil por natureza: se
 * uma fonte mudar o layout ou bloquear o IP, ela aparece como erro no
 * status e as demais continuam.
 */
import { createGeminiInteraction } from './geminiRest.ts';
import {
  ExternalJob,
  GeminiModelId,
  JobSearchResponse,
  JobSource,
  JobSourceStatus,
  PortalQuickLink,
  ResumeContent,
} from './types.ts';
import { resolveModel } from './geminiService.ts';
import {
  GEMINI_GENERIC_MESSAGE,
  GEMINI_QUOTA_MESSAGE,
  GeminiAuthError,
  GeminiOverloadError,
  attemptWithKeyFallback,
  callWithGeminiResilience,
  isGeminiAuthError,
  type GeminiKeySource,
} from './geminiResilience.ts';
import { scoreJobMatch } from './localEngine.ts';
import {
  enrichJobInfo,
  extractSalary,
  formatSalaryValue,
  isJobOlderThanMonths,
  locationMatchesForJob,
} from './jobFilters.ts';
import { pcdSearchVariants } from './pcdUtils.ts';
import { withTimeout } from './withTimeout.ts';

/**
 * Teto do caminho Indeed/CIEE via Gemini: sem ele, retentativas
 * (3 × 2 modelos, esperas de 2s/5s) podiam segurar a busca inteira
 * e a tela ficava carregando infinitamente ao buscar com filtro
 * (o filtro vira termo, e só com termo esse caminho roda).
 * Estourado o teto, a fonte fica de fora e as outras aparecem.
 */
const GEMINI_JOB_SEARCH_TIMEOUT_MS = 15_000;

/**
 * Lê o corpo com teto de bytes: página de portal pode ser enorme e o
 * parse com regex é o que mais consome CPU/memória na função. 1,5 MB
 * cobre os cartões de vagas das fontes atuais.
 */
async function readTextCapped(
  response: Response,
  maxBytes = 1_500_000,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      chunks.push(value.slice(0, value.byteLength - (total - maxBytes)));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(
    chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(?:p|div|li|h1|h2|h3|h4|br|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCharCode(parseInt(dec, 10)),
    )
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "auxiliar administrativo" -> "auxiliar-administrativo" (slug de busca). */
export function toSearchSlug(query: string): string {
  return (query || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "09/11/2026" -> "2026-11-09". */
export function brDateToIso(value: string): string | undefined {
  const m = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return undefined;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** "07/12" -> "2026-12-07" no ano corrente (volta um ano se ficar no futuro). */
export function dayMonthToIso(value: string, now: Date = new Date()): string {
  const m = value.trim().match(/^(\d{2})\/(\d{2})$/);
  const year = now.getFullYear();
  if (!m) return now.toISOString().slice(0, 10);
  const iso = `${year}-${m[2]}-${m[1]}`;
  return iso > now.toISOString().slice(0, 10)
    ? `${year - 1}-${m[2]}-${m[1]}`
    : iso;
}

/**
 * Datas em pt-BR como aparecem nos portais: "hoje", "ontem",
 * "há 3 dias", "Publicada em 07/12", "07/12", "09/11/2026".
 */
export function relativePtDateToIso(
  label: string,
  now: Date = new Date(),
): string | undefined {
  const text = (label || '').toLowerCase();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  };
  if (/hoje/.test(text)) return shift(0);
  if (/ontem/.test(text)) return shift(1);
  const daysAgo = text.match(/há\s+(\d+)\s+dias?/);
  if (daysAgo) return shift(parseInt(daysAgo[1], 10));
  const dm = text.match(/(\d{2})\/(\d{2})(?:\/(\d{4}))?/);
  if (dm) {
    if (dm[3]) return `${dm[3]}-${dm[2]}-${dm[1]}`;
    return dayMonthToIso(`${dm[1]}/${dm[2]}`, now);
  }
  return undefined;
}

/** "2026/12/08 10:08:00" (InfoJobs) -> "2026-12-08". */
export function infoJobsDateToIso(value: string): string | undefined {
  const m = value.trim().match(/^(\d{4})\/(\d{2})\/(\d{2})/);
  if (!m) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

async function fetchPortalHtml(
  url: string,
): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    },
  });
  if (!res.ok) {
    throw new Error(`Portal retornou status ${res.status}`);
  }
  return readTextCapped(res);
}

/**
 * Busca várias páginas de um portal em paralelo e junta os resultados
 * sem repetir vagas (por id). Páginas que falharem são ignoradas; se
 * todas falharem, o erro da primeira é lançado para o portal aparecer
 * como indisponível em vez de vazio silencioso.
 */
async function fetchPortalPages(
  buildUrl: (page: number) => string,
  parse: (html: string, limit: number) => ExternalJob[],
  limit: number,
  maxPages: number,
): Promise<ExternalJob[]> {
  const urls = Array.from({ length: maxPages }, (_, i) => buildUrl(i + 1));
  const settled = await Promise.allSettled(
    urls.map((u) => fetchPortalHtml(u)),
  );
  const seen = new Set<string>();
  const jobs: ExternalJob[] = [];
  let firstError: unknown = null;
  for (const s of settled) {
    if (s.status === 'rejected') {
      firstError ??= s.reason;
      continue;
    }
    for (const job of parse(s.value, limit)) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      jobs.push(job);
      if (jobs.length >= limit) return jobs;
    }
  }
  if (jobs.length === 0 && firstError) throw firstError;
  return jobs;
}

/**
 * InfoJobs — cartões server-rendered (`id="vacancy..."`, `js_vacancyLoad`).
 * URL com termo: /empregos.aspx?palabra=<termo>; sem termo: /empregos.aspx
 * (vagas recentes de todas as áreas).
 */
export function parseInfoJobsHtml(html: string, limit = 20): ExternalJob[] {
  const chunks = html.split(/id="vacancy\d+"/).slice(1);
  const jobs: ExternalJob[] = [];
  for (const chunk of chunks) {
    if (jobs.length >= limit) break;
    const href = chunk.match(/data-href="([^"]+)"/)?.[1];
    const id = chunk.match(/data-id="(\d+)"/)?.[1] ?? href?.match(/__(\d+)\.aspx/)?.[1];
    const title = decodeEntities(
      stripHtmlToText(chunk.match(/js_vacancyTitle">([^<]+)/)?.[1] ?? ''),
    );
    if (!title || !href) continue;
    const dateRaw = chunk.match(/js_date" data-value="([^"]+)"/)?.[1] ?? '';
    const companyMain = chunk.match(
      /href="https:\/\/www\.infojobs\.com\.br\/empresa-[^"]*">\s*([^<]+)/,
    )?.[1];
    const companySuffix = chunk.match(
      /class="text-nowrap">\s*([^<]+?)\s*</,
    )?.[1];
    const company = decodeEntities(
      `${companyMain ?? ''} ${companySuffix ?? ''}`.trim(),
    );
    // Localidade: primeiro "Cidade - UF" depois do bloco da empresa.
    // Decodifica as entidades numéricas antes (ex.: Vit&#xF3;ria -> Vitória).
    const companyPos = chunk.search(/empresa-[^"]*\.aspx/);
    const afterCompany = decodeEntities(
      companyPos >= 0 ? chunk.slice(companyPos) : chunk,
    );
    const location =
      afterCompany.match(/([A-ZÀ-Ú][A-Za-zÀ-ú ]{1,40} - [A-Z]{2})/)?.[1] ??
      'Brasil';
    const salaryRaw = chunk.match(
      /R\$\s*[\d.,]+(?:\s*a\s*R\$\s*[\d.,]+)?/,
    )?.[0];
    const text = stripHtmlToText(chunk);
    const modeIdx = text.search(/\b(Presencial|Remoto|Híbrido|Home Office)\b/);
    const summary =
      modeIdx >= 0
        ? text
            .slice(modeIdx)
            .replace(/^(Presencial|Remoto|Híbrido|Home Office)\s*/, '')
            .replace(/<[^>]*$/g, '')
            .trim()
            .slice(0, 400)
        : '';
    const description =
      summary || `Vaga para ${title} na empresa ${company || 'contratante'} (${location}).`;
    jobs.push({
      id: `infojobs-${id ?? jobs.length}`,
      source: 'infojobs',
      sourceLabel: 'InfoJobs',
      title,
      company: company || 'Empresa no InfoJobs',
      location,
      workMode: normalizeWorkMode('', text),
      url: `https://www.infojobs.com.br${href}`,
      publishedAt: infoJobsDateToIso(dateRaw),
      description,
      hasFullDescription: summary.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: id,
      ...enrichJobInfo(
        title,
        description,
        formatSalaryValue(salaryRaw),
      ),
    });
  }
  return jobs;
}

async function searchInfoJobsJobs(
  query: string,
  limit = 40,
): Promise<ExternalJob[]> {
  const clean = query.trim();
  const url = clean
    ? `https://www.infojobs.com.br/empregos.aspx?palabra=${encodeURIComponent(clean)}`
    : 'https://www.infojobs.com.br/empregos.aspx';
  const html = await fetchPortalHtml(url);
  return parseInfoJobsHtml(html, limit);
}

/**
 * Catho — cartões server-rendered (`<li data-offer-item="...">`).
 * URL com termo: /vagas/?q=<termo>; sem termo: /vagas/ (mais recentes).
 */
export function parseCathoHtml(html: string, limit = 20): ExternalJob[] {
  const chunks = html.split(/<li data-offer-item="/).slice(1);
  const jobs: ExternalJob[] = [];
  for (const chunk of chunks) {
    if (jobs.length >= limit) break;
    const id = chunk.match(/^(\d+)"/)?.[1];
    const link = chunk.match(
      /<h2 class="title_offer">\s*<a href="([^"]+)" title="([^"]*)"/,
    );
    if (!id || !link) continue;
    const title = decodeEntities(link[2] || stripHtmlToText(link[1]));
    const company = decodeEntities(
      chunk.match(/<span class="text-12">([^<]+)<\/span>/)?.[1] ?? '',
    );
    const location = decodeEntities(
      chunk.match(/i_job_location"[^>]*>\s*<\/span>\s*<strong>[^<]*<\/strong>\s*-\s*([^<]+)/)?.[1] ?? '',
    ) || 'Brasil';
    const salaryRaw = chunk.match(
      /i_salary"[^>]*>\s*<\/span>\s*<strong>([^<]+)<\/strong>/,
    )?.[1];
    const dateLabel = chunk.match(
      /<span class="tag (pub_\w+)[^>]*>([^<]+)<\/span>/,
    );
    const publishedAt = dateLabel
      ? relativePtDateToIso(dateLabel[2])
      : undefined;
    const description = `Vaga para ${title} na empresa ${company || 'contratante'} (${location}).`;
    jobs.push({
      id: `catho-${id}`,
      source: 'catho',
      sourceLabel: 'Catho',
      title,
      company: company || 'Empresa na Catho',
      location,
      workMode: normalizeWorkMode('', `${title} ${location}`),
      url: `https://www.catho.com.br${link[1]}`,
      publishedAt,
      description,
      hasFullDescription: false,
      matchScore: 0,
      matchedKeywords: [],
      externalId: id,
      ...enrichJobInfo(
        title,
        description,
        salaryRaw && !/a combinar/i.test(salaryRaw)
          ? formatSalaryValue(salaryRaw)
          : undefined,
      ),
    });
  }
  return jobs;
}

async function searchCathoJobs(
  query: string,
  limit = 40,
): Promise<ExternalJob[]> {
  const clean = query.trim();
  // Catho tem paginação (`?page=N`, 20 vagas por página, verificada).
  const pages = Math.min(3, Math.max(1, Math.ceil(limit / 20)));
  return fetchPortalPages(
    (page) => {
      const base = clean
        ? `https://www.catho.com.br/vagas/?q=${encodeURIComponent(clean)}`
        : 'https://www.catho.com.br/vagas/';
      return page <= 1 ? base : `${base}${base.includes('?') ? '&' : '?'}page=${page}`;
    },
    parseCathoHtml,
    limit,
    pages,
  );
}

/**
 * Vagas.com.br — cartões server-rendered (`<li class="vaga ...">`).
 * URL com termo: /vagas-de-<slug>?ordenar_por=mais_recentes; sem termo:
 * /vagas-de-emprego?ordenar_por=mais_recentes (mais recentes, todas áreas).
 */
export function parseVagasComHtml(html: string, limit = 20): ExternalJob[] {
  const chunks = html.split(/<li class="vaga /).slice(1);
  const jobs: ExternalJob[] = [];
  for (const chunk of chunks) {
    if (jobs.length >= limit) break;
    const id = chunk.match(/data-id-vaga="(\d+)"/)?.[1];
    const link = chunk.match(
      /<h2 class="cargo">[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/,
    );
    if (!id || !link) continue;
    const title = decodeEntities(stripHtmlToText(link[2]));
    if (!title) continue;
    const company = decodeEntities(
      chunk.match(/<span class="emprVaga">\s*([^<]+?)\s*<\/span>/)?.[1] ?? '',
    );
    const location = decodeEntities(
      chunk.match(/([A-ZÀ-Ú][A-Za-zÀ-ú ]+ \/ [A-Z]{2})/)?.[1] ?? '',
    ) || 'Brasil';
    const dateRaw = chunk.match(
      /<span class="data-publicacao">[^<]*<i[^>]*><\/i>\s*(\d{2}\/\d{2}\/\d{4})/,
    )?.[1];
    const description = decodeEntities(
      stripHtmlToText(
        chunk.match(/<div class="detalhes">\s*<p>([\s\S]*?)<\/p>/)?.[1] ?? '',
      ),
    ).slice(0, 600);
    jobs.push({
      id: `vagascom-${id}`,
      source: 'vagascom',
      sourceLabel: 'Vagas.com',
      title,
      company: company || 'Empresa no Vagas.com',
      location,
      workMode: normalizeWorkMode('', `${title} ${description}`),
      url: `https://www.vagas.com.br${link[1]}`,
      publishedAt: dateRaw ? brDateToIso(dateRaw) : undefined,
      description:
        description ||
        `Vaga para ${title} na empresa ${company || 'contratante'} (${location}).`,
      hasFullDescription: description.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: id,
      ...enrichJobInfo(title, description),
    });
  }
  return jobs;
}

async function searchVagasComJobs(
  query: string,
  limit = 40,
): Promise<ExternalJob[]> {
  const clean = query.trim();
  const slug = clean ? toSearchSlug(clean) : 'emprego';
  // Vagas.com traz ~40 vagas na 1ª página e mais algumas na 2ª (`&pagina=N`, verificada).
  const pages = Math.min(2, Math.max(1, Math.ceil(limit / 40)));
  return fetchPortalPages(
    (page) => {
      const base = `https://www.vagas.com.br/vagas-de-${slug}?ordenar_por=mais_recentes`;
      return page <= 1 ? base : `${base}&pagina=${page}`;
    },
    parseVagasComHtml,
    limit,
    pages,
  );
}

/**
 * Empregos.com.br — cartões SSR (`id="job-card"`).
 * URL com termo: /vagas/<slug>; sem termo: /vagas/ (mais recentes).
 */
export function parseEmpregosComHtml(html: string, limit = 20): ExternalJob[] {
  const chunks = html.split(/id="job-card"/).slice(1);
  const jobs: ExternalJob[] = [];
  for (const chunk of chunks) {
    if (jobs.length >= limit) break;
    const title = decodeEntities(
      chunk.match(/aria-label="Abrir detalhes da vaga ([^"]+)"/)?.[1] ?? '',
    );
    if (!title) continue;
    const company = decodeEntities(
      chunk.match(/<h3 class="text-sm[^"]*text-ciano100[^"]*">([^<]+)<\/h3>/)?.[1] ?? '',
    );
    const location = decodeEntities(
      chunk.match(/<h3 title="([^"]+, [A-Z]{2})">/)?.[1] ?? '',
    ) || 'Brasil';
    const workMode = normalizeWorkMode(
      chunk.match(/<span>(Presencial|Remoto|Híbrido)<\/span>/)?.[1] ?? '',
      title,
    );
    const dateLabel = chunk.match(
      /<h3>Publicada (hoje|ontem|há \d+ dias?)<\/h3>/i,
    )?.[1];
    const share = chunk.match(
      /body=%2Fvaga%2F(\d+)%2F([^"&]+)/,
    );
    const id = share?.[1];
    const slug = share?.[2]
      ? decodeURIComponent(share[2].replace(/%2F/g, '/'))
      : toSearchSlug(title);
    // Descrição: texto do cartão depois de "Publicada ...", sem o lixo do
    // modal de compartilhamento.
    let text = stripHtmlToText(chunk);
    text = text
      .replace(/Compartilhar vaga/g, ' ')
      .replace(/Que tal compartilhar esta vaga\?/g, ' ')
      .replace(/\b(Email|WhatsApp|LinkedIn|Facebook|X \(Twitter\)|Copiar link)\b/g, ' ')
      .replace(/<[^>]*$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const dateIdx = text.search(/Publicada (hoje|ontem|há \d+ dias?)/i);
    const description =
      (dateIdx >= 0
        ? text
            .slice(dateIdx)
            .replace(/^Publicada (hoje|ontem|há \d+ dias?)\s*/i, '')
            .trim()
            .slice(0, 600)
        : '') ||
      `Vaga para ${title} na empresa ${company || 'contratante'} (${location}).`;
    const salaryRaw = description.match(/R\$\s*[\d.,]+/)?.[0];
    jobs.push({
      id: `empregoscom-${id ?? jobs.length}`,
      source: 'empregoscom',
      sourceLabel: 'Empregos.com',
      title,
      company: company || 'Empresa no Empregos.com',
      location,
      workMode,
      url: id
        ? `https://www.empregos.com.br/vaga/${id}/${slug}`
        : 'https://www.empregos.com.br/vagas/',
      publishedAt: dateLabel
        ? relativePtDateToIso(dateLabel)
        : undefined,
      description,
      hasFullDescription: description.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: id,
      ...enrichJobInfo(
        title,
        description,
        formatSalaryValue(salaryRaw),
      ),
    });
  }
  return jobs;
}

async function searchEmpregosComJobs(
  query: string,
  limit = 40,
): Promise<ExternalJob[]> {
  const clean = query.trim();
  // Empregos.com tem paginação (`?pagina=N`, 20 vagas por página, verificada).
  const pages = Math.min(3, Math.max(1, Math.ceil(limit / 20)));
  return fetchPortalPages(
    (page) => {
      const base = clean
        ? `https://www.empregos.com.br/vagas/${toSearchSlug(clean)}`
        : 'https://www.empregos.com.br/vagas/';
      return page <= 1 ? base : `${base}?pagina=${page}`;
    },
    parseEmpregosComHtml,
    limit,
    pages,
  );
}

function normalizeWorkMode(
  raw?: string,
  textHint?: string,
): ExternalJob['workMode'] {
  const combined = `${raw ?? ''} ${textHint ?? ''}`.toLowerCase();
  if (/remote|remoto|home\s*office|teletrabalho/.test(combined)) return 'Remoto';
  if (/hybrid|h[íi]brido/.test(combined)) return 'Híbrido';
  if (/on[- ]?site|presencial/.test(combined)) return 'Presencial';
  return '';
}

async function searchGupyJobs(query: string, limit = 40): Promise<ExternalJob[]> {
  const url = `https://portal.gupy.io/job-search/term=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'pt-BR,pt;q=0.9',
    },
  });
  if (!res.ok) {
    throw new Error(`Gupy retornou status ${res.status}`);
  }
  const html = await readTextCapped(res);
  const match = html.match(
    /<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) {
    throw new Error('Estrutura de resultados da Gupy indisponível no momento.');
  }

  type GupyItem = {
    id: number | string;
    name?: string;
    description?: string;
    careerPageName?: string;
    publishedDate?: string;
    workplaceType?: string;
    city?: string;
    state?: string;
    salary?: string | number | null;
    jobUrl?: string;
  };

  const parsed = JSON.parse(match[1]) as {
    props?: { pageProps?: { initialJobList?: { data?: GupyItem[] } } };
  };
  const items = parsed?.props?.pageProps?.initialJobList?.data ?? [];

  return items.slice(0, limit).map((item) => {
    const cleanDesc = stripHtmlToText(item.description ?? '');
    const location = [item.city, item.state].filter(Boolean).join(', ') || 'Brasil';
    const workMode = normalizeWorkMode(item.workplaceType, `${location} ${cleanDesc}`);
    return {
      id: `gupy-${item.id}`,
      source: 'gupy',
      sourceLabel: 'Gupy',
      title: decodeEntities(item.name || 'Vaga Gupy'),
      company: decodeEntities(item.careerPageName || 'Empresa na Gupy'),
      location,
      workMode,
      url: item.jobUrl || `https://portal.gupy.io/job-search/term=${encodeURIComponent(query)}`,
      publishedAt: item.publishedDate?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: String(item.id),
      ...enrichJobInfo(
        item.name || 'Vaga Gupy',
        cleanDesc,
        formatSalaryValue(item.salary),
      ),
    };
  });
}

async function searchLinkedInJobs(
  query: string,
  location: string,
  limit = 20,
): Promise<ExternalJob[]> {
  const cleanLoc = location.trim();
  const isDefaultBrazil =
    !cleanLoc || /^(?:brasil|brazil)$/i.test(cleanLoc);

  const params = new URLSearchParams({
    keywords: query,
    location: isDefaultBrazil ? 'Brazil' : `${cleanLoc}, Brazil`,
    start: '0',
  });
  if (isDefaultBrazil) {
    params.set('geoId', '106057199');
  }

  // A API de convidados devolve 10 vagas por página (`start`): buscamos
  // até 4 páginas em paralelo e juntamos, para o limite por fonte valer.
  // Se uma página falhar (ex.: 429), as outras ainda valem; só erro se
  // todas falharem.
  const pageStarts = [0, 10, 20, 30].slice(
    0,
    Math.min(4, Math.max(1, Math.ceil(limit / 10))),
  );
  const fetchPage = (start: number) => {
    const pageParams = new URLSearchParams(params);
    pageParams.set('start', String(start));
    return fetch(
      `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${pageParams.toString()}`,
      {
        signal: AbortSignal.timeout(7000),
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
      },
    );
  };
  const pages = await Promise.allSettled(pageStarts.map(fetchPage));
  const blocks: string[] = [];
  let anyOk = false;
  for (const page of pages) {
    if (page.status !== 'fulfilled' || !page.value.ok) continue;
    anyOk = true;
    blocks.push(...(await readTextCapped(page.value)).split('<li>').slice(1));
  }
  if (!anyOk) {
    throw new Error('LinkedIn indisponível no momento.');
  }
  const results: ExternalJob[] = [];
  const seenIds = new Set<string>();

  for (const block of blocks) {
    if (results.length >= limit) break;
    const id = block.match(/urn:li:jobPosting:(\d+)/)?.[1];
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    const titleRaw = block.match(
      /base-search-card__title[^>]*>([\s\S]*?)<\/h3>/i,
    )?.[1];
    const companyRaw =
      block.match(
        /base-search-card__subtitle[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i,
      )?.[1] ??
      block.match(/base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/i)?.[1];
    const locationRaw = block.match(
      /job-search-card__location[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const linkMatch = block.match(
      /href="(https:\/\/[^"]*linkedin\.com\/jobs\/view\/[^"?\s]+)/i,
    )?.[1];
    const dateMatch = block.match(/datetime="(\d{4}-\d{2}-\d{2})"/i)?.[1];

    const title = decodeEntities(stripHtmlToText(titleRaw ?? ''));
    const company = decodeEntities(stripHtmlToText(companyRaw ?? ''));
    const jobLocation = decodeEntities(stripHtmlToText(locationRaw ?? 'Brasil'));

    if (!id || !title) continue;

    results.push({
      id: `linkedin-${id}`,
      source: 'linkedin',
      sourceLabel: 'LinkedIn',
      title,
      company: company || 'Empresa no LinkedIn',
      location: jobLocation || 'Brasil',
      workMode: normalizeWorkMode('', `${title} ${jobLocation}`),
      url: linkMatch || `https://www.linkedin.com/jobs/view/${id}/`,
      publishedAt: dateMatch,
      description: `Vaga para ${title} na empresa ${company || 'contratante'} (${jobLocation || 'Brasil'}).`,
      hasFullDescription: false,
      matchScore: 0,
      matchedKeywords: [],
      externalId: id,
      ...enrichJobInfo(title, ''),
    });
  }

  return results;
}

export async function fetchLinkedInJobDescription(
  externalId: string,
): Promise<string> {
  if (!/^\d+$/.test(externalId)) {
    throw new Error('Identificador de vaga do LinkedIn inválido.');
  }
  const url = `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${externalId}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html',
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    },
  });
  if (!res.ok) {
    throw new Error(`LinkedIn respondeu ${res.status} ao carregar detalhes da vaga.`);
  }
  const html = await readTextCapped(res);
  const markupMatch =
    html.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/i) ??
    html.match(/description__text[^>]*>([\s\S]*?)<\/div>/i);

  const clean = stripHtmlToText(markupMatch?.[1] ?? html);
  if (clean.length < 80) {
    throw new Error('Descrição completa não disponível no HTML público desta vaga.');
  }
  return clean.slice(0, 12000);
}

async function searchRemotarJobs(query: string, limit = 40): Promise<ExternalJob[]> {
  const url = `https://api.remotar.com.br/jobs?search=${encodeURIComponent(query)}&limit=${limit}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': 'VagaCerta/1.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Remotar retornou status ${res.status}`);
  }
  type RemotarItem = {
    id: number | string;
    title?: string;
    subtitle?: string;
    description?: string;
    companyDisplayName?: string | null;
    company?: { name?: string | null } | null;
    city?: string | null;
    state?: string | null;
    salary?: string | number | null;
    externalLink?: string | null;
    createdAt?: string | null;
  };
  const json = JSON.parse(await readTextCapped(res)) as { data?: RemotarItem[] };
  const items = json.data ?? [];

  return items.slice(0, limit).map((item) => {
    const cleanDesc = stripHtmlToText(
      [item.subtitle, item.description].filter(Boolean).join('\n\n'),
    );
    const company =
      item.companyDisplayName || item.company?.name || 'Empresa no Remotar';
    const location =
      [item.city, item.state].filter(Boolean).join(', ') || 'Remoto · Brasil';

    return {
      id: `remotar-${item.id}`,
      source: 'remotar',
      sourceLabel: 'Remotar',
      title: decodeEntities(item.title || 'Vaga Remota'),
      company: decodeEntities(company),
      location,
      workMode: 'Remoto',
      url: item.externalLink || `https://remotar.com.br/job/${item.id}`,
      publishedAt: item.createdAt?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: String(item.id),
      ...enrichJobInfo(
        item.title || 'Vaga Remota',
        cleanDesc,
        formatSalaryValue(item.salary),
      ),
    };
  });
}

async function searchRemotiveJobs(query: string, limit = 40): Promise<ExternalJob[]> {
  const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=${limit}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': 'VagaCerta/1.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Remotive retornou status ${res.status}`);
  }
  type RemotiveItem = {
    id: number | string;
    title?: string;
    company_name?: string;
    candidate_required_location?: string;
    url?: string;
    publication_date?: string;
    description?: string;
    salary_min?: number | null;
    salary_max?: number | null;
  };
  const json = JSON.parse(await readTextCapped(res)) as { jobs?: RemotiveItem[] };
  const items = json.jobs ?? [];

  return items.slice(0, limit).map((item) => {
    const cleanDesc = stripHtmlToText(item.description ?? '');
    return {
      id: `remotive-${item.id}`,
      source: 'remotive',
      sourceLabel: 'Remotive',
      title: decodeEntities(item.title || 'Remote Job'),
      company: decodeEntities(item.company_name || 'Empresa Internacional'),
      location: item.candidate_required_location || 'Remote',
      workMode: 'Remoto',
      url: item.url || 'https://remotive.com',
      publishedAt: item.publication_date?.slice(0, 10),
      description: cleanDesc,
      hasFullDescription: cleanDesc.length >= 100,
      matchScore: 0,
      matchedKeywords: [],
      externalId: String(item.id),
      ...enrichJobInfo(
        item.title || 'Remote Job',
        cleanDesc,
        item.salary_min
          ? item.salary_max && item.salary_max !== item.salary_min
            ? `US$ ${item.salary_min} – US$ ${item.salary_max}`
            : `US$ ${item.salary_min}`
          : undefined,
      ),
    };
  });
}

async function searchIndeedAndCieeViaGemini(
  apiKey: string,
  model: GeminiModelId,
  query: string,
  location: string,
): Promise<ExternalJob[]> {
  const locText = location.trim() || 'Brasil';
  // Resiliência: tenta de novo com espera e troca para o Flash-Lite se o
  // modelo escolhido estiver sobrecarregado. Se falhar de vez, o erro
  // final é em português — a nota da fonte na tela nunca mostra o texto
  // cru em inglês do Google.
  let interaction;
  try {
    ({ value: interaction } = await callWithGeminiResilience(
      (tryModel) =>
        createGeminiInteraction({
          apiKey,
          model: tryModel,
          tools: [{ type: 'google_search' }],
          timeoutMs: 12_000,
          systemInstruction:
            'Você pesquisa vagas de emprego reais e abertas no Brasil usando a ferramenta Google Search, priorizando Indeed Brasil (br.indeed.com) e CIEE (portal.ciee.org.br). Nunca invente links ou vagas. Retorne somente um array JSON válido.',
          input: `Pesquise até 6 vagas reais abertas recentemente para "${query}" em "${locText}" no Indeed Brasil (br.indeed.com) e no CIEE (ciee.org.br).
Responda APENAS com um array JSON neste formato:
[{"title":"...","company":"...","location":"...","portal":"indeed"|"ciee","workMode":"Remoto"|"Híbrido"|"Presencial"|"","salary":"R$ 2.000 ou R$ 2.000 – R$ 3.000 quando a vaga informar o valor, ou vazio quando não informar","summary":"Resumo curto dos requisitos encontrados","url":"https://..."}]`,
        }),
      { model, attemptsPerModel: 1 },
    ));
  } catch (error) {
    // Erro transitório já vem em português (GeminiOverloadError ou a
    // mensagem de cota); erro de autenticação passa direto para quem
    // chamou decidir (tentar a chave automática / mensagem por chave)
    // — nunca vira mensagem genérica aqui; qualquer outro erro vira
    // mensagem genérica em português — a nota da fonte na tela nunca
    // mostra texto cru em inglês.
    if (
      error instanceof GeminiOverloadError ||
      (error instanceof Error && error.message === GEMINI_QUOTA_MESSAGE)
    ) {
      throw error;
    }
    if (error instanceof GeminiAuthError || isGeminiAuthError(error)) {
      throw error;
    }
    throw new Error(GEMINI_GENERIC_MESSAGE);
  }

  const raw = interaction.outputText ?? '';
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  const arrMatch = cleaned.match(/\[[\s\S]*\]/);
  if (!arrMatch) return [];

  const parsed = JSON.parse(arrMatch[0]) as Array<{
    title?: string;
    company?: string;
    location?: string;
    portal?: string;
    workMode?: string;
    salary?: string;
    summary?: string;
    url?: string;
  }>;

  const jobs: ExternalJob[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const row = parsed[i];
    if (!row.title || !row.url || !/^https:\/\//i.test(row.url)) continue;
    const isCiee =
      row.portal === 'ciee' || /ciee\.org\.br/i.test(row.url);
    const source: JobSource = isCiee ? 'ciee' : 'indeed';
    jobs.push({
      id: `${source}-gemini-${Date.now()}-${i}`,
      source,
      sourceLabel: isCiee ? 'CIEE' : 'Indeed',
      title: row.title.trim(),
      company: row.company?.trim() || (isCiee ? 'Estágio / Aprendiz CIEE' : 'Empresa no Indeed'),
      location: row.location?.trim() || locText,
      workMode: normalizeWorkMode(row.workMode, row.summary),
      url: row.url.trim(),
      description: row.summary?.trim() || `${row.title} — ${row.company || ''}`,
      hasFullDescription: false,
      matchScore: 0,
      matchedKeywords: [],
      ...enrichJobInfo(
        row.title.trim(),
        row.summary ?? '',
        extractSalary(row.salary ?? '') || undefined,
      ),
    });
  }
  return jobs;
}

export function buildPortalLinks(
  query: string,
  location: string,
): PortalQuickLink[] {
  const q = query.trim();
  const loc = location.trim() || 'Brasil';
  return [
    {
      source: 'indeed',
      label: 'Indeed Brasil',
      url: `https://br.indeed.com/jobs?q=${encodeURIComponent(q)}&l=${encodeURIComponent(loc)}`,
      note: 'Abrir busca direta filtrada no Indeed',
    },
    {
      source: 'ciee',
      label: 'CIEE',
      url: `https://portal.ciee.org.br/quero-uma-vaga/`,
      note: 'Portal oficial de estágios e aprendiz CIEE',
    },
    {
      source: 'linkedin',
      label: 'LinkedIn',
      url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(q)}&location=${encodeURIComponent(loc)}`,
      note: 'Ver todas as vagas no LinkedIn',
    },
    {
      source: 'gupy',
      label: 'Gupy',
      url: `https://portal.gupy.io/job-search/term=${encodeURIComponent(q)}`,
      note: 'Ver todas as vagas na Gupy',
    },
    {
      source: 'infojobs',
      label: 'InfoJobs',
      url: q
        ? `https://www.infojobs.com.br/empregos.aspx?palabra=${encodeURIComponent(q)}`
        : 'https://www.infojobs.com.br/empregos.aspx',
      note: 'Ver todas as vagas no InfoJobs',
    },
    {
      source: 'catho',
      label: 'Catho',
      url: q
        ? `https://www.catho.com.br/vagas/?q=${encodeURIComponent(q)}`
        : 'https://www.catho.com.br/vagas/',
      note: 'Ver todas as vagas na Catho',
    },
    {
      source: 'vagascom',
      label: 'Vagas.com',
      url: `https://www.vagas.com.br/vagas-de-${q ? toSearchSlug(q) : 'emprego'}?ordenar_por=mais_recentes`,
      note: 'Ver as vagas mais recentes no Vagas.com',
    },
    {
      source: 'empregoscom',
      label: 'Empregos.com',
      url: q
        ? `https://www.empregos.com.br/vagas/${toSearchSlug(q)}`
        : 'https://www.empregos.com.br/vagas/',
      note: 'Ver todas as vagas no Empregos.com',
    },
  ];
}

export async function searchAllExternalJobs({
  query,
  location = 'Brasil',
  workMode = '',
  resumeContent,
  apiKey = '',
  keySource = 'server',
  fallbackApiKey,
  model,
  limit = 40,
  useGeminiSearch = true,
}: {
  query: string;
  location?: string;
  workMode?: ExternalJob['workMode'];
  resumeContent?: ResumeContent;
  apiKey?: string;
  /** Origem da chave em `apiKey` (pessoal ou automática do servidor). */
  keySource?: GeminiKeySource;
  /** Chave automática do servidor, para tentar quando a pessoal falha. */
  fallbackApiKey?: string;
  model?: GeminiModelId;
  /** Máximo de vagas por fonte (padrão 40; "Carregar mais" pede 100). */
  limit?: number;
  /**
   * Indeed/CIEE via Gemini ligado? Nos alertas diários fica desligado:
   * só as fontes diretas, sem gastar a cota da chave do dono todo dia.
   */
  useGeminiSearch?: boolean;
}): Promise<JobSearchResponse> {
  const cleanQuery = query.trim();
  const cleanLocation = location.trim() || 'Brasil';
  const isBrowse = cleanQuery.length === 0;

  // Busca PCD: segunda rodada com o termo alternativo ("PCD" <->
  // "pessoa com deficiência"). As fontes devolvem conjuntos bem
  // diferentes para cada termo, então buscar os dois e juntar sem
  // repetir traz muito mais vagas PCD reais do que um termo só
  // (medido em 2026-12-15). Só fontes brasileiras: Remotive é
  // internacional e só traz ruído para PCD. Falha numa fonte da
  // segunda rodada não derruba a primeira. As duas rodadas vão em
  // PARALELO: em sequência, somavam o tempo e a busca com filtro
  // demorava o dobro (2026-12-15).
  const pcdVariant = pcdSearchVariants(cleanQuery)[0];
  const mainSearches: Array<Promise<ExternalJob[]>> = [
    searchGupyJobs(cleanQuery, limit),
    searchLinkedInJobs(cleanQuery, cleanLocation, limit),
    searchRemotarJobs(cleanQuery, limit),
    searchRemotiveJobs(cleanQuery, limit),
    searchInfoJobsJobs(cleanQuery, limit),
    searchCathoJobs(cleanQuery, limit),
    searchVagasComJobs(cleanQuery, limit),
    searchEmpregosComJobs(cleanQuery, limit),
    // Sem termo digitado não há o que pesquisar via Google Search: o
    // feed vazio usa só as fontes públicas diretas (mais recentes).
    // Chave pessoal recusada: tenta a automática do servidor antes
    // de desistir; a nota da fonte mostra a mensagem certa para a
    // chave que falhou (pessoal ou automática).
    apiKey && useGeminiSearch && !isBrowse
      ? withTimeout(
          attemptWithKeyFallback({
            primaryKey: apiKey,
            primarySource: keySource,
            fallbackKey: fallbackApiKey,
            run: (key) =>
              searchIndeedAndCieeViaGemini(
                key,
                resolveModel(model),
                cleanQuery,
                cleanLocation,
              ),
          })
            .then((r) => r.value)
            .catch((error: unknown) => {
              if (error instanceof GeminiAuthError) throw new Error(error.message);
              throw error;
            }),
          GEMINI_JOB_SEARCH_TIMEOUT_MS,
          'Indeed & CIEE demorou demais e ficou de fora desta busca.',
        )
      : Promise.resolve<ExternalJob[]>([]),
  ];
  const variantSearches: Array<Promise<ExternalJob[]>> = pcdVariant
    ? [
        searchGupyJobs(pcdVariant, limit),
        searchLinkedInJobs(pcdVariant, cleanLocation, limit),
        searchRemotarJobs(pcdVariant, limit),
        searchInfoJobsJobs(pcdVariant, limit),
        searchCathoJobs(pcdVariant, limit),
        searchVagasComJobs(pcdVariant, limit),
        searchEmpregosComJobs(pcdVariant, limit),
      ]
    : [];
  const settledAll = await Promise.allSettled([
    ...mainSearches,
    ...variantSearches,
  ]);
  const [
    gupyRes,
    linkedinRes,
    remotarRes,
    remotiveRes,
    infoJobsRes,
    cathoRes,
    vagasComRes,
    empregosComRes,
    webSearchRes,
  ] = settledAll.slice(0, mainSearches.length);
  const variantJobs: ExternalJob[][] = settledAll
    .slice(mainSearches.length)
    .map((settled) => (settled.status === 'fulfilled' ? settled.value : []));
  const mergePcdVariant = (
    main: PromiseSettledResult<ExternalJob[]>,
    variantIndex: number,
  ): PromiseSettledResult<ExternalJob[]> => {
    const extra = variantJobs[variantIndex] ?? [];
    if (extra.length === 0) return main;
    const mainJobs = main.status === 'fulfilled' ? main.value : [];
    const seen = new Set<string>();
    const merged: ExternalJob[] = [];
    for (const job of [...mainJobs, ...extra]) {
      const key = `${job.source}|${job.externalId || job.url || job.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(job);
    }
    return { status: 'fulfilled', value: merged };
  };

  const sources: JobSourceStatus[] = [];
  const buckets: ExternalJob[][] = [];

  const collect = (
    source: JobSource,
    label: string,
    settled: PromiseSettledResult<ExternalJob[]>,
    noteOnEmpty?: string,
  ) => {
    if (settled.status === 'fulfilled') {
      buckets.push(settled.value);
      sources.push({
        source,
        label,
        count: settled.value.length,
        status: 'ok',
        note: settled.value.length === 0 ? noteOnEmpty : undefined,
      });
    } else {
      sources.push({
        source,
        label,
        count: 0,
        status: 'error',
        note:
          settled.reason instanceof Error
            ? settled.reason.message
            : 'Portal temporariamente indisponível',
      });
    }
  };

  collect('gupy', 'Gupy', mergePcdVariant(gupyRes, 0));
  collect('linkedin', 'LinkedIn', mergePcdVariant(linkedinRes, 1));
  collect('remotar', 'Remotar', mergePcdVariant(remotarRes, 2));
  collect('remotive', 'Remotive', remotiveRes);
  collect('infojobs', 'InfoJobs', mergePcdVariant(infoJobsRes, 3));
  collect('catho', 'Catho', mergePcdVariant(cathoRes, 4));
  collect('vagascom', 'Vagas.com', mergePcdVariant(vagasComRes, 5));
  collect('empregoscom', 'Empregos.com', mergePcdVariant(empregosComRes, 6));

  if (!apiKey || !useGeminiSearch) {
    sources.push({
      source: 'indeed',
      label: 'Indeed & CIEE',
      count: 0,
      status: 'requires_gemini',
      note: useGeminiSearch
        ? 'Conecte uma chave Gemini para busca via Google Search ou use os atalhos diretos abaixo.'
        : 'Busca via Google Search desligada nesta verificação.',
    });
  } else {
    collect('indeed', 'Indeed & CIEE (Google Search)', webSearchRes);
  }

  // Intercala fontes para diversidade e depois ordena por compatibilidade quando houver currículo
  const interleaved: ExternalJob[] = [];
  const maxLen = Math.max(0, ...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const bucket of buckets) {
      if (bucket[i]) interleaved.push(bucket[i]);
    }
  }

  const seenJobIds = new Set<string>();
  const deduped = interleaved.filter((job) => {
    if (seenJobIds.has(job.id)) return false;
    seenJobIds.add(job.id);
    return true;
  });

  const scored = deduped
    .filter((job) => !workMode || job.workMode === workMode)
    // A localidade digitada filtra as fontes públicas: vagas presenciais/
    // híbridas de outra cidade/UF saem; vagas remotas valem para qualquer lugar.
    .filter((job) =>
      locationMatchesForJob(job.location, job.workMode, cleanLocation),
    )
    .map((job) => {
      const { matchScore, matchedKeywords } = scoreJobMatch(
        `${job.title}\n${job.description}`,
        resumeContent,
      );
      return {
        ...job,
        matchScore,
        matchedKeywords,
      };
    });

  // Recência: vagas com data de publicação conhecida e mais de 3 meses
  // são descartadas — o feed só mostra vagas recentes. Sem data, a vaga
  // fica (não descartamos por falta de data). A contagem vai para o
  // cliente, que avisa quantas vagas antigas não aparecem. Vale para a
  // busca vazia, para buscas com termo, para o "Carregar mais" e para a
  // atualização automática — tudo passa por aqui.
  const discardedOld = scored.filter((job) =>
    isJobOlderThanMonths(job),
  ).length;
  const freshScored = scored.filter(
    (job) => !isJobOlderThanMonths(job),
  );

  const hasScores = freshScored.some((j) => j.matchScore > 0);
  if (isBrowse) {
    // Feed vazio: mais recentes primeiro, de todas as áreas. O boost
    // pessoal (o que a pessoa mais busca) é aplicado no cliente, por cima
    // desta ordem — nunca no lugar dela.
    const publishedMs = (job: ExternalJob) =>
      job.publishedAt ? Date.parse(job.publishedAt) || 0 : 0;
    freshScored.sort(
      (a, b) => publishedMs(b) - publishedMs(a) || b.matchScore - a.matchScore,
    );
  } else if (hasScores) {
    freshScored.sort((a, b) => b.matchScore - a.matchScore);
  }

  // Contadores por fonte refletem as vagas após o filtro de localidade —
  // antes, somavam os retornos brutos de cada fonte, e o total não batia
  // com as vagas exibidas.
  const displayedBySource = new Map<string, number>();
  for (const job of freshScored) {
    const key = `${job.source}|${job.sourceLabel}`;
    displayedBySource.set(key, (displayedBySource.get(key) ?? 0) + 1);
  }
  const finalSources: JobSourceStatus[] = sources.map((src) => {
    if (src.status === 'requires_gemini') return src;
    if (src.label.includes('Google Search')) {
      let total = 0;
      for (const [key, count] of displayedBySource) {
        if (key.startsWith('indeed|') || key.startsWith('ciee|')) {
          total += count;
        }
      }
      return { ...src, count: total };
    }
    return {
      ...src,
      count: displayedBySource.get(`${src.source}|${src.label}`) ?? 0,
    };
  });

  return {
    query: cleanQuery,
    location: cleanLocation,
    jobs: freshScored,
    sources: finalSources,
    portalLinks: buildPortalLinks(cleanQuery, cleanLocation),
    searchedAt: new Date().toISOString(),
    discardedOld,
  };
}
