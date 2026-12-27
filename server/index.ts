import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import { fetchSafePublicUrl } from './safeFetch.js';
import {
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  ExternalJob,
  ImproveSection,
  JobInput,
  ResumeContent,
  SectionKey,
} from '../shared/types.js';
import { isTextLength } from '../shared/textLength.js';
import { isTextFormat } from '../shared/textFormat.js';
import { describeGeminiError } from '../shared/geminiResilience.js';
import type { GeminiKeySource } from '../shared/geminiResilience.js';
import { runGeminiOpWithKeyFallback } from './geminiKeyFallback.js';
import {
  adaptResumeWithGemini,
  analyzeResumeWithGemini,
  generateLetterWithGemini,
  improveSectionWithGemini,
  parseResumeWithGemini,
  resolveModel,
  testGeminiKey,
} from './geminiService.js';
import {
  fetchLinkedInJobDescription,
  searchAllExternalJobs,
} from './jobSearchService.js';
import {
  adaptResumeLocally,
  analyzeResumeLocally,
  generateCoverLetterLocally,
  improveSectionLocally,
  parseResumeLocally,
} from './localEngine.js';
import {
  optionalAuth,
  registerAuthRoutes,
  requireAuth,
  getEmailProvider,
  isAlertEmailConfigured,
} from './auth.js';
import { getAuthProvider } from './supabase.js';
import type { AuthedRequest } from './auth.js';
import { registerGoogleAuthRoutes, isGoogleConfigured } from './googleAuth.js';
import { registerJobsDataRoutes } from './jobsData.js';
import { registerUserDataRoutes } from './userData.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3001);

// CORS restrito: só as origens do próprio site (Render e o preview
// estático do GitHub Pages) e localhost em desenvolvimento. Qualquer outro
// site não pode chamar a API pelo navegador do usuário.
const ALLOWED_ORIGINS = new Set([
  'https://vagacerta-preview.onrender.com',
  'https://morgadoxss.github.io',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:5173',
]);
app.use(
  cors({
    origin: (origin, cb) => {
      // Sem Origin (curl, app nativo, server-to-server): permite.
      if (!origin || ALLOWED_ORIGINS.has(origin)) return cb(null, true);
      return cb(new Error('Origem não permitida pelo CORS.'));
    },
  }),
);

// Cabeçalhos de segurança (sem helmet, para não acrescentar dependência):
// CSP estrita, sem inline scripts, sem iframes de terceiros.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(self)',
  );
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://generativelanguage.googleapis.com https://api.remotar.com.br https://api.github.com https://remotive.com https://jobicy.com https://*.supabase.co",
      "worker-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self' https://accounts.google.com",
    ].join('; '),
  );
  next();
});
app.use(express.json({ limit: '2mb' }));

const FETCH_RATE_WINDOW_MS = 15 * 60 * 1000;
const fetchRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkFetchRateLimit(req: Request, bucketName: string, maxRequests = 25): boolean {
  const now = Date.now();
  if (fetchRateBuckets.size > 500) {
    for (const [k, b] of fetchRateBuckets.entries()) {
      if (now > b.resetAt) fetchRateBuckets.delete(k);
    }
  }
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || req.socket.remoteAddress || 'unknown';
  const key = `${bucketName}:${ip}`;
  const bucket = fetchRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    fetchRateBuckets.set(key, { count: 1, resetAt: now + FETCH_RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

// Login com código por e-mail + dados por usuário + painel do dono.
registerAuthRoutes(app);
registerGoogleAuthRoutes(app);
registerUserDataRoutes(app);
// Vagas salvas e alertas de vaga nova por e-mail.
registerJobsDataRoutes(app);

/**
 * Chave do Gemini para a requisição: a chave do próprio usuário (header)
 * sempre vale; a chave do servidor (env) só é usada quando o chamador
 * está autenticado (useEnvKey=true). Anônimo nunca gasta a chave do
 * servidor — é o que impedia o abuso das rotas de IA por qualquer um.
 */
function resolveRequestAi(req: Request, useEnvKey = true) {
  const headerKey = req.header('x-gemini-api-key')?.trim() ?? '';
  const envKey = useEnvKey ? (process.env.GEMINI_API_KEY?.trim() ?? '') : '';
  const apiKey = headerKey || envKey || '';
  const model = resolveModel(req.header('x-gemini-model')?.trim());
  return { apiKey, headerKey, envKey, model };
}

/**
 * Normaliza um currículo vindo do cliente: o tipo exige todos os campos,
 * mas um cliente pode mandar só parte deles — sem isso, o motor local
 * quebra (ex.: content.education undefined derrubava o servidor).
 */
function normalizeResumeContent(raw: unknown): ResumeContent {
  const c = (raw ?? {}) as Partial<ResumeContent>;
  // Migração: currículos salvos antes do campo Objetivo ganham a seção
  // no topo da ordem, sem perder nenhuma outra seção.
  const storedOrder: SectionKey[] = Array.isArray(c.sectionOrder)
    ? [...(c.sectionOrder as SectionKey[])]
    : [];
  const sectionOrder: SectionKey[] =
    storedOrder.length > 0
      ? storedOrder.includes('objective')
        ? storedOrder
        : ['objective', ...storedOrder]
      : [...DEFAULT_SECTION_ORDER];
  // Preferência de tamanho por campo (curto/médio/longo): só valores
  // válidos passam; currículo antigo sem o campo continua funcionando.
  const rawLengths = (c as Partial<ResumeContent>).textLengths;
  const textLengths =
    rawLengths && typeof rawLengths === 'object'
      ? {
          ...(isTextLength(rawLengths.objective)
            ? { objective: rawLengths.objective }
            : {}),
          ...(isTextLength(rawLengths.summary)
            ? { summary: rawLengths.summary }
            : {}),
          ...(isTextLength(rawLengths.bullets)
            ? { bullets: rawLengths.bullets }
            : {}),
        }
      : undefined;
  // Formato por campo (texto corrido / em tópicos): mesmo tratamento.
  const rawFormats = (c as Partial<ResumeContent>).textFormats;
  const textFormats =
    rawFormats && typeof rawFormats === 'object'
      ? {
          ...(isTextFormat(rawFormats.objective)
            ? { objective: rawFormats.objective }
            : {}),
          ...(isTextFormat(rawFormats.summary)
            ? { summary: rawFormats.summary }
            : {}),
          ...(isTextFormat(rawFormats.experiences)
            ? { experiences: rawFormats.experiences }
            : {}),
          ...(isTextFormat(rawFormats.education)
            ? { education: rawFormats.education }
            : {}),
          ...(isTextFormat(rawFormats.skills)
            ? { skills: rawFormats.skills }
            : {}),
        }
      : undefined;
  return {
    objective: typeof c.objective === 'string' ? c.objective : '',
    summary: typeof c.summary === 'string' ? c.summary : '',
    experiences: Array.isArray(c.experiences) ? c.experiences : [],
    education: Array.isArray(c.education) ? c.education : [],
    skills: Array.isArray(c.skills) ? c.skills : [],
    languages: Array.isArray(c.languages) ? c.languages : [],
    certifications: Array.isArray(c.certifications) ? c.certifications : [],
    sectionOrder,
    ...(typeof c.includeExperiences === 'boolean'
      ? { includeExperiences: c.includeExperiences }
      : {}),
    ...(textLengths && Object.keys(textLengths).length > 0
      ? { textLengths }
      : {}),
    ...(textFormats && Object.keys(textFormats).length > 0
      ? { textFormats }
      : {}),
  };
}

/** Mesmo motivo: o motor local lê job.title/company/description sem ?. */
function normalizeJobInput(raw: unknown): JobInput {
  const j = (raw ?? {}) as Partial<JobInput>;
  return {
    title: typeof j.title === 'string' ? j.title : '',
    company: typeof j.company === 'string' ? j.company : '',
    location: typeof j.location === 'string' ? j.location : '',
    workMode: j.workMode ?? '',
    url: typeof j.url === 'string' ? j.url : undefined,
    description: typeof j.description === 'string' ? j.description : '',
    language: j.language ?? 'pt-BR',
    tone: j.tone ?? 'equilibrado',
  };
}

function handleAiError(
  res: Response,
  error: unknown,
  keySource?: GeminiKeySource,
) {
  // A mensagem que o usuário vê é sempre em português claro. O texto
  // original do erro (em inglês, com detalhes técnicos) nunca vai para
  // a tela — é o que gerava o "503 gemini-4-hydrogen is currently
  // experiencing high demand..." cru na Adaptar. Para erro de
  // autenticação, `keySource` diz qual chave falhou para a mensagem
  // trazer a ação certa (remover a chave pessoal ou trocar a do
  // servidor); sem ele, cai na mensagem genérica antiga.
  const described = describeGeminiError(error, { keySource });
  if (described.code === 'auth') {
    return res.status(401).json({
      code: 'GEMINI_AUTH_ERROR',
      error: described.message,
    });
  }
  if (described.code === 'quota') {
    return res.status(429).json({
      code: 'GEMINI_QUOTA_ERROR',
      error: described.message,
    });
  }
  if (described.code === 'overload') {
    return res.status(503).json({
      code: 'GEMINI_OVERLOAD',
      error: described.message,
    });
  }
  return res.status(502).json({
    code: 'GEMINI_ERROR',
    error: described.message,
  });
}

function htmlToCleanText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(?:p|div|li|h1|h2|h3|h4|br|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  const lines = stripped
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 1);

  return {
    title,
    text: lines.join('\n').slice(0, 14000),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    envKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    googleConfigured: isGoogleConfigured(),
    // 'supabase' = o código de login é enviado/verificado pelo Supabase
    // Auth; 'custom' = código do app (SendGrid/SMTP). Sem segredos.
    authProvider: getAuthProvider(),
    // Provedor do código de login: 'supabase' | 'sendgrid' | 'smtp' |
    // 'none' — sem expor nenhum segredo.
    emailProvider: getEmailProvider(),
    // E-mails de alerta prontos para enviar de verdade (SendGrid
    // configurado; SMTP não conta em produção — é bloqueado no Render).
    alertsEmailConfigured: isAlertEmailConfigured(),
    // Verificação agendada (POST /api/alerts/run) configurada no servidor.
    alertsCheckConfigured: Boolean(process.env.ALERTS_CHECK_TOKEN?.trim()),
    defaultModel: resolveModel(),
  });
});

app.post('/api/ai/test-key', requireAuth, async (req, res) => {
  // Testar uma chave testa AQUELA chave: com chave no campo, testa a
  // chave pessoal; com o campo vazio, testa a chave automática do
  // servidor. A resposta diz qual foi testada (`keySource`) para a
  // tela mostrar a mensagem certa — antes, testar com o campo vazio
  // e a chave automática recusada mostrava a mesma mensagem de
  // "sua chave foi recusada", como se o usuário tivesse digitado
  // alguma chave.
  const { headerKey, envKey, model } = resolveRequestAi(req);
  const keyToTest = headerKey || envKey;
  const keySource: GeminiKeySource = headerKey ? 'personal' : 'server';
  if (!keyToTest) {
    return res.status(400).json({
      valid: false,
      error: 'Informe uma chave da API do Gemini para testar.',
    });
  }
  try {
    const result = await testGeminiKey(keyToTest, model);
    return res.json({ ...result, keySource });
  } catch (error) {
    return handleAiError(res, error, keySource);
  }
});

app.post('/api/fetch-job-url', async (req, res) => {
  if (!checkFetchRateLimit(req, 'fetch-job-url', 25)) {
    return res.status(429).json({
      error: 'Muitas consultas de link em sequência. Aguarde alguns minutos e tente novamente.',
    });
  }
  const url = String(req.body?.url ?? '').trim();
  if (!url) {
    return res.status(400).json({ error: 'Informe o link da vaga.' });
  }
  try {
    const response = await fetchSafePublicUrl(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
    });
    if (!response.ok) {
      return res.status(422).json({
        error: `O site respondeu com status ${response.status}. Cole o texto da vaga manualmente abaixo.`,
      });
    }
    const html = await response.text();
    const { title, text } = htmlToCleanText(html);
    if (text.length < 120) {
      return res.status(422).json({
        error:
          'Esse site carrega a vaga dinamicamente ou exige login. Copie e cole a descrição da vaga no campo abaixo.',
      });
    }
    return res.json({ title, text });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : 'Não foi possível acessar o link.';
    return res.status(422).json({
      error: `${msg} Caso o portal bloqueie leitura automática, cole o texto da vaga manualmente.`,
    });
  }
});

app.post('/api/ai/parse-resume', requireAuth, async (req, res) => {
  const rawText = String(req.body?.rawText ?? '').trim();
  if (rawText.length < 30) {
    return res.status(400).json({
      error: 'Envie um texto de currículo com pelo menos 30 caracteres.',
    });
  }
  const { headerKey, envKey, model } = resolveRequestAi(req);
  try {
    const { result } = await runGeminiOpWithKeyFallback({
      headerKey,
      envKey,
      run: (key) => parseResumeWithGemini(key, model, rawText),
      local: () => parseResumeLocally(rawText),
    });
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/analyze-resume', requireAuth, async (req, res) => {
  const rawContent = req.body?.content as ResumeContent | undefined;
  if (!rawContent) {
    return res.status(400).json({ error: 'Conteúdo do currículo não enviado.' });
  }
  const content = normalizeResumeContent(rawContent);
  const { headerKey, envKey, model } = resolveRequestAi(req);
  try {
    const { result } = await runGeminiOpWithKeyFallback({
      headerKey,
      envKey,
      run: (key) => analyzeResumeWithGemini(key, model, content),
      local: () => analyzeResumeLocally(content),
    });
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/adapt-resume', requireAuth, async (req, res) => {
  const rawContent = req.body?.content as ResumeContent | undefined;
  const rawJob = req.body?.job as JobInput | undefined;
  if (!rawContent || (!rawJob?.title?.trim() && !rawJob?.description?.trim())) {
    return res.status(400).json({
      error: 'Informe ao menos o cargo ou a descrição da vaga para gerar a adaptação.',
    });
  }
  const content = normalizeResumeContent(rawContent);
  const job = normalizeJobInput(rawJob);
  const { headerKey, envKey, model } = resolveRequestAi(req);
  try {
    const { result } = await runGeminiOpWithKeyFallback({
      headerKey,
      envKey,
      run: (key) => adaptResumeWithGemini(key, model, content, job),
      local: () => adaptResumeLocally(content, job),
    });
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/improve-section', requireAuth, async (req, res) => {
  const section: ImproveSection =
    req.body?.section === 'bullets'
      ? 'bullets'
      : req.body?.section === 'objective'
        ? 'objective'
        : 'summary';
  const text = String(req.body?.text ?? '');
  const instruction = req.body?.instruction ? String(req.body.instruction) : undefined;
  const length = isTextLength(req.body?.length) ? req.body.length : undefined;
  const content = req.body?.content
    ? normalizeResumeContent(req.body.content)
    : undefined;
  const { headerKey, envKey, model } = resolveRequestAi(req);
  try {
    const { result } = await runGeminiOpWithKeyFallback({
      headerKey,
      envKey,
      run: (key) => improveSectionWithGemini(key, model, section, text, instruction, length, content),
      local: () => improveSectionLocally(section, text, instruction, length, content),
    });
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/generate-letter', requireAuth, async (req, res) => {
  const rawContent = req.body?.content as ResumeContent | undefined;
  const rawJob = req.body?.job as Pick<JobInput, 'title' | 'company' | 'description' | 'language'> | undefined;
  const tone = (req.body?.tone as CoverLetter['tone']) || 'profissional';

  if (!rawContent || !rawJob?.title?.trim()) {
    return res.status(400).json({
      error: 'Informe ao menos o cargo da vaga e seu currículo para gerar a carta.',
    });
  }
  const content = normalizeResumeContent(rawContent);
  const job = normalizeJobInput(rawJob);
  const { headerKey, envKey, model } = resolveRequestAi(req);
  try {
    const { result } = await runGeminiOpWithKeyFallback({
      headerKey,
      envKey,
      run: (key) => generateLetterWithGemini(key, model, content, job, tone),
      local: () => generateCoverLetterLocally(content, job, tone),
    });
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/jobs/search', optionalAuth, async (req: AuthedRequest, res) => {
  const query = String(req.body?.query ?? '').trim();
  const location = String(req.body?.location ?? 'Brasil').trim();
  const workMode = (req.body?.workMode as ExternalJob['workMode']) || '';
  const rawLimit = Number(req.body?.limit);
  // Limite por fonte: padrão 40, "Carregar mais" pede 100. Travado entre
  // 5 e 100 para ninguém pedir um volume absurdo aos portais.
  const limit = Number.isFinite(rawLimit)
    ? Math.min(100, Math.max(5, Math.floor(rawLimit)))
    : 40;
  const rawResume = req.body?.resumeContent as ResumeContent | undefined;
  const resumeContent = rawResume ? normalizeResumeContent(rawResume) : undefined;

  // Busca vazia = navegar: mostra as vagas mais recentes de todas as
  // áreas, sem precisar digitar nada. Só 1 caractere é recusado.
  if (query.length === 1) {
    return res.status(400).json({
      error: 'Digite um cargo, área ou palavra-chave com pelo menos 2 caracteres.',
    });
  }

  // Visitante sem login continua buscando nos portais, mas SÓ usa a chave
  // do servidor se estiver autenticado; sem login, só vale a chave que
  // ele mesmo informar no header (ou nenhuma — busca sem IA). A busca
  // via Gemini recebe as duas chaves: se a pessoal for recusada, tenta
  // a automática antes de desistir (mesma regra das rotas de IA).
  const { headerKey, envKey, model } = resolveRequestAi(
    req,
    Boolean(req.authUser),
  );
  try {
    const results = await searchAllExternalJobs({
      query,
      location,
      workMode,
      resumeContent,
      apiKey: headerKey || envKey,
      keySource: headerKey ? 'personal' : 'server',
      fallbackApiKey:
        headerKey && envKey && envKey !== headerKey ? envKey : undefined,
      model,
      limit,
    });
    return res.json(results);
  } catch (error) {
    return res.status(502).json({
      error:
        error instanceof Error
          ? error.message
          : 'Erro ao consultar portais de vagas.',
    });
  }
});

app.post('/api/jobs/details', async (req, res) => {
  if (!checkFetchRateLimit(req, 'job-details', 25)) {
    return res.status(429).json({
      error: 'Muitas consultas de detalhes em sequência. Aguarde alguns minutos e tente novamente.',
    });
  }
  const source = String(req.body?.source ?? '');
  const externalId = String(req.body?.externalId ?? '');
  const url = String(req.body?.url ?? '').trim();

  try {
    if (source === 'linkedin' && /^\d+$/.test(externalId)) {
      const description = await fetchLinkedInJobDescription(externalId);
      return res.json({ description });
    }
    if (!url) {
      return res.status(400).json({ error: 'Link da vaga não informado.' });
    }
    const response = await fetchSafePublicUrl(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!response.ok) {
      return res.status(422).json({
        error: `Não foi possível ler os detalhes completos (HTTP ${response.status}).`,
      });
    }
    const html = await response.text();
    const { text } = htmlToCleanText(html);
    return res.json({ description: text });
  } catch (error) {
    return res.status(422).json({
      error:
        error instanceof Error
          ? error.message
          : 'Não foi possível carregar os detalhes completos da vaga.',
    });
  }
});

// Servir build de produção caso exista dist/
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        // index.html nunca em cache: publicação nova chega ao recarregar,
        // sem fechar a aba. Assets têm hash no nome: cache longo e seguro.
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`VagaCerta API rodando em http://localhost:${PORT}`);
});
