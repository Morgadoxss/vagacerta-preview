import { GoogleGenAI } from '@google/genai';
import {
  ExternalJob,
  GeminiModelId,
  JobSearchResponse,
  JobSource,
  JobSourceStatus,
  PortalQuickLink,
  ResumeContent,
} from '../shared/types.js';
import { resolveModel } from './geminiService.js';
import { scoreJobMatch } from './localEngine.js';
import {
  enrichJobInfo,
  extractSalary,
  formatSalaryValue,
  locationMatchesForJob,
} from '../shared/jobFilters.js';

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
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

async function searchGupyJobs(query: string, limit = 10): Promise<ExternalJob[]> {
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
  const html = await res.text();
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
  limit = 10,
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

  const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html',
      'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
    },
  });
  if (!res.ok) {
    throw new Error(`LinkedIn retornou status ${res.status}`);
  }
  const html = await res.text();
  const blocks = html.split('<li>').slice(1);
  const results: ExternalJob[] = [];

  for (const block of blocks) {
    if (results.length >= limit) break;
    const id = block.match(/urn:li:jobPosting:(\d+)/)?.[1];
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
  const html = await res.text();
  const markupMatch =
    html.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/i) ??
    html.match(/description__text[^>]*>([\s\S]*?)<\/div>/i);

  const clean = stripHtmlToText(markupMatch?.[1] ?? html);
  if (clean.length < 80) {
    throw new Error('Descrição completa não disponível no HTML público desta vaga.');
  }
  return clean.slice(0, 12000);
}

async function searchRemotarJobs(query: string, limit = 8): Promise<ExternalJob[]> {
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
  const json = (await res.json()) as { data?: RemotarItem[] };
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

async function searchRemotiveJobs(query: string, limit = 6): Promise<ExternalJob[]> {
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
  const json = (await res.json()) as { jobs?: RemotiveItem[] };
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
  const ai = new GoogleGenAI({ apiKey });
  const locText = location.trim() || 'Brasil';
  const interaction = await ai.interactions.create({
    model,
    store: false,
    tools: [{ type: 'google_search' }],
    system_instruction:
      'Você pesquisa vagas de emprego reais e abertas no Brasil usando a ferramenta Google Search, priorizando Indeed Brasil (br.indeed.com) e CIEE (portal.ciee.org.br). Nunca invente links ou vagas. Retorne somente um array JSON válido.',
    input: `Pesquise até 6 vagas reais abertas recentemente para "${query}" em "${locText}" no Indeed Brasil (br.indeed.com) e no CIEE (ciee.org.br).
Responda APENAS com um array JSON neste formato:
[{"title":"...","company":"...","location":"...","portal":"indeed"|"ciee","workMode":"Remoto"|"Híbrido"|"Presencial"|"","salary":"R$ 2.000 ou R$ 2.000 – R$ 3.000 quando a vaga informar o valor, ou vazio quando não informar","summary":"Resumo curto dos requisitos encontrados","url":"https://..."}]`,
  });

  const raw = interaction.output_text ?? '';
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
  ];
}

export async function searchAllExternalJobs({
  query,
  location = 'Brasil',
  workMode = '',
  resumeContent,
  apiKey = '',
  model,
}: {
  query: string;
  location?: string;
  workMode?: ExternalJob['workMode'];
  resumeContent?: ResumeContent;
  apiKey?: string;
  model?: GeminiModelId;
}): Promise<JobSearchResponse> {
  const cleanQuery = query.trim();
  const cleanLocation = location.trim() || 'Brasil';

  const [gupyRes, linkedinRes, remotarRes, remotiveRes, webSearchRes] =
    await Promise.allSettled([
      searchGupyJobs(cleanQuery, 10),
      searchLinkedInJobs(cleanQuery, cleanLocation, 10),
      searchRemotarJobs(cleanQuery, 8),
      searchRemotiveJobs(cleanQuery, 6),
      apiKey
        ? searchIndeedAndCieeViaGemini(
            apiKey,
            resolveModel(model),
            cleanQuery,
            cleanLocation,
          )
        : Promise.resolve<ExternalJob[]>([]),
    ]);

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

  collect('gupy', 'Gupy', gupyRes);
  collect('linkedin', 'LinkedIn', linkedinRes);
  collect('remotar', 'Remotar', remotarRes);
  collect('remotive', 'Remotive', remotiveRes);

  if (!apiKey) {
    sources.push({
      source: 'indeed',
      label: 'Indeed & CIEE',
      count: 0,
      status: 'requires_gemini',
      note: 'Conecte uma chave Gemini para busca via Google Search ou use os atalhos diretos abaixo.',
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

  const scored = interleaved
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

  const hasScores = scored.some((j) => j.matchScore > 0);
  if (hasScores) {
    scored.sort((a, b) => b.matchScore - a.matchScore);
  }

  // Contadores por fonte refletem as vagas após o filtro de localidade —
  // antes, somavam os retornos brutos de cada fonte, e o total não batia
  // com as vagas exibidas.
  const displayedBySource = new Map<string, number>();
  for (const job of scored) {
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
    jobs: scored,
    sources: finalSources,
    portalLinks: buildPortalLinks(cleanQuery, cleanLocation),
    searchedAt: new Date().toISOString(),
  };
}
