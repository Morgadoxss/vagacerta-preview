import {
  AdaptedResumeResult,
  AiSettings,
  ContactInfo,
  CoverLetter,
  ExternalJob,
  ImproveSection,
  JobInput,
  JobSearchResponse,
  ResumeAnalysis,
  ResumeContent,
} from '@shared/types';
import { type TextLength } from '@shared/textLength';
import {
  clientAdaptResume,
  clientAnalyzeResume,
  clientGenerateLetter,
  clientImproveSection,
  clientParseResume,
  clientSearchJobs,
  clientTestGeminiKey,
} from './clientEngine';
import { withTimeout } from '@shared/withTimeout';
import { apiUrl, getStoredToken, isStaticHost } from './auth';
import { cloudAiAction, cloudGetSession, cloudJobsAction } from './supabase';

/**
 * O /api/health é consultado uma única vez por carregamento da página.
 * Antes, checkApiHealth() chamava isBackendAvailable() (que já busca o
 * health) E depois buscava /api/health de novo com requestJson — a
 * abertura do site batia duas vezes no mesmo endpoint. Agora o payload
 * fica guardado numa única promise e todo mundo (checkApiHealth,
 * hasServerAi, etc.) reutiliza a mesma resposta.
 */
interface HealthPayload {
  ok?: boolean;
  envKeyConfigured?: boolean;
  googleConfigured?: boolean;
  defaultModel?: string;
  alertsEmailConfigured?: boolean;
  alertsCheckConfigured?: boolean;
}

let healthPromise: Promise<HealthPayload | null> | null = null;

function fetchHealth(): Promise<HealthPayload | null> {
  if (!healthPromise) {
    if (isStaticHost()) {
      healthPromise = Promise.resolve(null);
    } else {
      healthPromise = fetch(apiUrl('/api/health'), {
        method: 'GET',
        signal: AbortSignal.timeout(1800),
      })
        .then(async (res) => {
          if (!res.ok) return null;
          const data = (await res.json().catch(() => null)) as HealthPayload | null;
          return data && typeof data === 'object' ? data : null;
        })
        .catch(() => null);
    }
  }
  return healthPromise;
}

async function isBackendAvailable(): Promise<boolean> {
  const health = await fetchHealth();
  return Boolean(health?.ok);
}

function buildHeaders(aiSettings: AiSettings): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  // As rotas /api/ai/* exigem login: envia a sessão junto. Sem token,
  // o chamador usa o motor local em vez do servidor (ver hasServerAi).
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (aiSettings.apiKey.trim()) {
    headers['x-gemini-api-key'] = aiSettings.apiKey.trim();
  }
  if (aiSettings.model) {
    headers['x-gemini-model'] = aiSettings.model;
  }
  return headers;
}

/** true quando dá para usar a IA do servidor: backend no ar + logado. */
async function hasServerAi(): Promise<boolean> {
  return (await isBackendAvailable()) && Boolean(getStoredToken());
}

/**
 * true quando há sessão na nuvem (Supabase) para usar as Edge Functions
 * de IA/vagas. Sem sessão, o site segue no motor local/chave pessoal.
 */
async function hasCloudSession(): Promise<boolean> {
  if (!isStaticHost()) return false;
  try {
    return Boolean(await cloudGetSession());
  } catch {
    return false;
  }
}

/**
 * IA na nuvem com fallback: se a função ainda não foi publicada ou
 * falhar, usa o motor do navegador (chave pessoal ou Modo Local) —
 * o usuário nunca fica sem resposta por causa da migração.
 */
async function cloudAiOrFallback<T>(
  action: string,
  payload: Record<string, unknown>,
  aiSettings: AiSettings,
  fallback: () => Promise<T>,
): Promise<T> {
  if (!(await hasCloudSession())) return fallback();
  try {
    return await cloudAiAction<T>(action, payload, aiSettings);
  } catch {
    return fallback();
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit,
  timeout?: { ms: number; message: string },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url.startsWith('/') ? apiUrl(url) : url, {
      ...options,
      // Sem teto, uma busca pendurada deixava a tela carregando para
      // sempre (2026-12-15). Com teto, termina com mensagem clara.
      signal: timeout ? AbortSignal.timeout(timeout.ms) : options.signal,
    });
  } catch (err) {
    if (
      timeout &&
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError')
    ) {
      throw new Error(timeout.message);
    }
    throw err;
  }
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
  } & T;

  if (!response.ok) {
    throw new Error(data.error || `Erro na requisição (${response.status}).`);
  }
  return data;
}

/** Teto da busca de vagas no cliente: o servidor já limita cada fonte. */
const JOB_SEARCH_TIMEOUT_MS = 35_000;
const JOB_SEARCH_TIMEOUT_MESSAGE =
  'A busca demorou demais e foi interrompida. Sua lista anterior continua aí — tente de novo em instantes.';

export async function checkApiHealth(): Promise<{
  ok: boolean;
  envKeyConfigured: boolean;
  googleConfigured: boolean;
  defaultModel: string;
  alertsEmailConfigured?: boolean;
  alertsCheckConfigured?: boolean;
}> {
  // No GitHub Pages não há /api/health: quem responde é a função `ai`
  // do Supabase (só booleanos de configuração, sem consumir cota).
  // Sem sessão ou sem a função publicada, vale o estado desligado.
  if (isStaticHost()) {
    if (await hasCloudSession()) {
      try {
        const status = await cloudAiAction<HealthPayload>(
          'status',
          {},
          { apiKey: '', model: 'gemini-4-hydrogen' },
        );
        return {
          ok: true,
          envKeyConfigured: Boolean(status.envKeyConfigured),
          googleConfigured: false,
          defaultModel: status.defaultModel ?? 'gemini-4-hydrogen',
          alertsEmailConfigured: Boolean(status.alertsEmailConfigured),
          alertsCheckConfigured: Boolean(status.alertsCheckConfigured),
        };
      } catch {
        // função ainda não publicada: segue para o estado desligado
      }
    }
    return {
      ok: true,
      envKeyConfigured: false,
      googleConfigured: false,
      defaultModel: 'gemini-4-hydrogen',
      alertsEmailConfigured: false,
      alertsCheckConfigured: false,
    };
  }
  // Reutiliza a única consulta ao /api/health feita na abertura (ver
  // fetchHealth acima) — não busca o endpoint de novo.
  const health = await fetchHealth();
  if (!health) {
    return {
      ok: true,
      envKeyConfigured: false,
      googleConfigured: false,
      defaultModel: 'gemini-4-hydrogen',
      alertsEmailConfigured: false,
      alertsCheckConfigured: false,
    };
  }
  return {
    ok: Boolean(health.ok),
    envKeyConfigured: Boolean(health.envKeyConfigured),
    googleConfigured: Boolean(health.googleConfigured),
    defaultModel: health.defaultModel ?? 'gemini-4-hydrogen',
    alertsEmailConfigured: Boolean(health.alertsEmailConfigured),
    alertsCheckConfigured: Boolean(health.alertsCheckConfigured),
  };
}

export async function testGeminiConnection(aiSettings: AiSettings): Promise<{
  valid: boolean;
  model: string;
  /** Qual chave foi testada: a pessoal do campo ou a automática do site. */
  keySource?: 'personal' | 'server';
}> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/test-key', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({}),
    });
  }
  return cloudAiOrFallback('test-key', {}, aiSettings, () =>
    clientTestGeminiKey(aiSettings),
  );
}

export async function fetchJobFromUrl(url: string): Promise<{
  title: string;
  text: string;
}> {
  if (!(await isBackendAvailable())) {
    if (await hasCloudSession()) {
      try {
        return await cloudJobsAction<{ title: string; text: string }>(
          'fetch-url',
          { url },
        );
      } catch {
        // cai para a orientação manual abaixo
      }
    }
    throw new Error(
      'Abra o link da vaga e copie/cole a descrição no campo abaixo.',
    );
  }
  return requestJson('/api/fetch-job-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

export async function parseResumeText(
  rawText: string,
  aiSettings: AiSettings,
): Promise<{
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'gemini' | 'local';
  model?: string;
  notice?: string;
  personalKeyInvalid?: boolean;
}> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/parse-resume', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({ rawText }),
    });
  }
  return cloudAiOrFallback('parse-resume', { rawText }, aiSettings, () =>
    clientParseResume(rawText, aiSettings),
  );
}

export async function analyzeResume(
  content: ResumeContent,
  aiSettings: AiSettings,
): Promise<ResumeAnalysis> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/analyze-resume', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({ content }),
    });
  }
  return cloudAiOrFallback('analyze-resume', { content }, aiSettings, () =>
    clientAnalyzeResume(content, aiSettings),
  );
}

export async function adaptResumeForJob(
  content: ResumeContent,
  job: JobInput,
  aiSettings: AiSettings,
): Promise<Omit<AdaptedResumeResult, 'id' | 'createdAt'>> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/adapt-resume', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({ content, job }),
    });
  }
  return cloudAiOrFallback('adapt-resume', { content, job }, aiSettings, () =>
    clientAdaptResume(content, job, aiSettings),
  );
}

export async function improveResumeSection(
  section: ImproveSection,
  text: string,
  instruction: string,
  aiSettings: AiSettings,
  length?: TextLength,
  content?: ResumeContent,
): Promise<{
  improvedText: string;
  notes: string;
  engine: 'gemini' | 'local';
  model?: string;
  notice?: string;
  personalKeyInvalid?: boolean;
}> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/improve-section', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({ section, text, instruction, length, content }),
    });
  }
  return cloudAiOrFallback(
    'improve-section',
    { section, text, instruction, length, content },
    aiSettings,
    () => clientImproveSection(section, text, instruction, aiSettings, length, content),
  );
}

export async function generateCoverLetter(
  content: ResumeContent,
  job: Pick<JobInput, 'title' | 'company' | 'description' | 'language'>,
  tone: CoverLetter['tone'],
  aiSettings: AiSettings,
): Promise<Omit<CoverLetter, 'id' | 'createdAt'>> {
  if (await hasServerAi()) {
    return requestJson('/api/ai/generate-letter', {
      method: 'POST',
      headers: buildHeaders(aiSettings),
      body: JSON.stringify({ content, job, tone }),
    });
  }
  return cloudAiOrFallback(
    'generate-letter',
    { content, job, tone },
    aiSettings,
    () => clientGenerateLetter(content, job, tone, aiSettings),
  );
}

export async function searchExternalJobs(
  params: {
    query: string;
    location: string;
    workMode?: ExternalJob['workMode'];
    resumeContent?: ResumeContent;
    /** Máximo de vagas por fonte (padrão 40; "Carregar mais" pede 100). */
    limit?: number;
  },
  aiSettings: AiSettings,
): Promise<JobSearchResponse> {
  if (await isBackendAvailable()) {
    return requestJson(
      '/api/jobs/search',
      {
        method: 'POST',
        headers: buildHeaders(aiSettings),
        body: JSON.stringify(params),
      },
      { ms: JOB_SEARCH_TIMEOUT_MS, message: JOB_SEARCH_TIMEOUT_MESSAGE },
    );
  }
  // Na nuvem (logado), a busca completa roda na Edge Function; se ela
  // ainda não foi publicada ou falhar, cai para a busca do navegador.
  if (await hasCloudSession()) {
    try {
      return await withTimeout(
        cloudJobsAction<JobSearchResponse>('search', { ...params }, aiSettings),
        JOB_SEARCH_TIMEOUT_MS,
        JOB_SEARCH_TIMEOUT_MESSAGE,
      );
    } catch {
      // segue para a busca local abaixo
    }
  }
  // Modo local (sem servidor) também tem teto: nunca gira para sempre.
  return withTimeout(
    clientSearchJobs(params, aiSettings),
    JOB_SEARCH_TIMEOUT_MS,
    JOB_SEARCH_TIMEOUT_MESSAGE,
  );
}

export async function fetchExternalJobDetails(params: {
  source: ExternalJob['source'];
  externalId?: string;
  url: string;
}): Promise<{ description: string }> {
  if (!(await isBackendAvailable())) {
    if (await hasCloudSession()) {
      return cloudJobsAction<{ description: string }>('details', {
        ...params,
      });
    }
    throw new Error('Detalhes completos disponíveis no link oficial da vaga.');
  }
  return requestJson('/api/jobs/details', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}
