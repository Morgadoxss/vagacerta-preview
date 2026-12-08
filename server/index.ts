import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import { CoverLetter, ExternalJob, JobInput, ResumeContent } from '../shared/types.js';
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
import { registerAuthRoutes } from './auth.js';
import { registerGoogleAuthRoutes, isGoogleConfigured } from './googleAuth.js';
import { registerJobsDataRoutes } from './jobsData.js';
import { registerUserDataRoutes } from './userData.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Login com código por e-mail + dados por usuário + painel do dono.
registerAuthRoutes(app);
registerGoogleAuthRoutes(app);
registerUserDataRoutes(app);
// Vagas salvas e alertas de vaga nova por e-mail.
registerJobsDataRoutes(app);

function resolveRequestAi(req: Request) {
  const headerKey = req.header('x-gemini-api-key')?.trim();
  const envKey = process.env.GEMINI_API_KEY?.trim();
  const apiKey = headerKey || envKey || '';
  const model = resolveModel(req.header('x-gemini-model')?.trim());
  return { apiKey, model };
}

function handleAiError(res: Response, error: unknown) {
  const message =
    error instanceof Error ? error.message : 'Erro inesperado ao consultar a IA.';
  const lower = message.toLowerCase();
  const isAuth =
    lower.includes('api key') ||
    lower.includes('unauthorized') ||
    lower.includes('permission') ||
    lower.includes('401') ||
    lower.includes('403');
  const isQuota = lower.includes('429') || lower.includes('quota') || lower.includes('rate');

  if (isAuth) {
    return res.status(401).json({
      code: 'GEMINI_AUTH_ERROR',
      error:
        'A chave da API do Gemini foi recusada ou está expirada. Verifique em "Configurar IA".',
      details: message,
    });
  }
  if (isQuota) {
    return res.status(429).json({
      code: 'GEMINI_QUOTA_ERROR',
      error: 'Limite de requisições da sua chave Gemini atingido no momento. Tente em instantes.',
      details: message,
    });
  }
  return res.status(502).json({
    code: 'GEMINI_ERROR',
    error: `Não foi possível concluir com o Gemini: ${message}`,
  });
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return (
      norm === '::1' ||
      norm === '::' ||
      norm.startsWith('fe80:') ||
      norm.startsWith('fc') ||
      norm.startsWith('fd')
    );
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Use apenas links iniciados por http:// ou https://.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0'
  ) {
    throw new Error('Endereços locais ou internos não são permitidos.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('IPs privados ou locais não são permitidos.');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('O endereço informado aponta para uma rede interna não permitida.');
  }
  return parsed;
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
    defaultModel: resolveModel(),
  });
});

app.post('/api/ai/test-key', async (req, res) => {
  const { apiKey, model } = resolveRequestAi(req);
  if (!apiKey) {
    return res.status(400).json({
      valid: false,
      error: 'Informe uma chave da API do Gemini para testar.',
    });
  }
  try {
    const result = await testGeminiKey(apiKey, model);
    return res.json(result);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/fetch-job-url', async (req, res) => {
  const url = String(req.body?.url ?? '').trim();
  if (!url) {
    return res.status(400).json({ error: 'Informe o link da vaga.' });
  }
  try {
    const safeUrl = await assertSafePublicUrl(url);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(safeUrl.toString(), {
        signal: controller.signal,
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
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : 'Não foi possível acessar o link.';
    return res.status(422).json({
      error: `${msg} Caso o portal bloqueie leitura automática, cole o texto da vaga manualmente.`,
    });
  }
});

app.post('/api/ai/parse-resume', async (req, res) => {
  const rawText = String(req.body?.rawText ?? '').trim();
  if (rawText.length < 30) {
    return res.status(400).json({
      error: 'Envie um texto de currículo com pelo menos 30 caracteres.',
    });
  }
  const { apiKey, model } = resolveRequestAi(req);
  if (!apiKey) {
    return res.json(parseResumeLocally(rawText));
  }
  try {
    const parsed = await parseResumeWithGemini(apiKey, model, rawText);
    return res.json(parsed);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/analyze-resume', async (req, res) => {
  const content = req.body?.content as ResumeContent | undefined;
  if (!content) {
    return res.status(400).json({ error: 'Conteúdo do currículo não enviado.' });
  }
  const { apiKey, model } = resolveRequestAi(req);
  if (!apiKey) {
    return res.json(analyzeResumeLocally(content));
  }
  try {
    const analysis = await analyzeResumeWithGemini(apiKey, model, content);
    return res.json(analysis);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/adapt-resume', async (req, res) => {
  const content = req.body?.content as ResumeContent | undefined;
  const job = req.body?.job as JobInput | undefined;
  if (!content || (!job?.title?.trim() && !job?.description?.trim())) {
    return res.status(400).json({
      error: 'Informe ao menos o cargo ou a descrição da vaga para gerar a adaptação.',
    });
  }
  const { apiKey, model } = resolveRequestAi(req);
  if (!apiKey) {
    return res.json(adaptResumeLocally(content, job));
  }
  try {
    const adapted = await adaptResumeWithGemini(apiKey, model, content, job);
    return res.json(adapted);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/improve-section', async (req, res) => {
  const section = req.body?.section === 'bullets' ? 'bullets' : 'summary';
  const text = String(req.body?.text ?? '');
  const instruction = req.body?.instruction ? String(req.body.instruction) : undefined;
  const { apiKey, model } = resolveRequestAi(req);

  if (!apiKey) {
    return res.json(improveSectionLocally(section, text, instruction));
  }
  try {
    const improved = await improveSectionWithGemini(apiKey, model, section, text, instruction);
    return res.json(improved);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/ai/generate-letter', async (req, res) => {
  const content = req.body?.content as ResumeContent | undefined;
  const job = req.body?.job as Pick<JobInput, 'title' | 'company' | 'description' | 'language'> | undefined;
  const tone = (req.body?.tone as CoverLetter['tone']) || 'profissional';

  if (!content || !job?.title?.trim()) {
    return res.status(400).json({
      error: 'Informe ao menos o cargo da vaga e seu currículo para gerar a carta.',
    });
  }
  const { apiKey, model } = resolveRequestAi(req);
  if (!apiKey) {
    return res.json(generateCoverLetterLocally(content, job, tone));
  }
  try {
    const letter = await generateLetterWithGemini(apiKey, model, content, job, tone);
    return res.json(letter);
  } catch (error) {
    return handleAiError(res, error);
  }
});

app.post('/api/jobs/search', async (req, res) => {
  const query = String(req.body?.query ?? '').trim();
  const location = String(req.body?.location ?? 'Brasil').trim();
  const workMode = (req.body?.workMode as ExternalJob['workMode']) || '';
  const resumeContent = req.body?.resumeContent as ResumeContent | undefined;

  if (query.length < 2) {
    return res.status(400).json({
      error: 'Digite um cargo, área ou palavra-chave com pelo menos 2 caracteres.',
    });
  }

  const { apiKey, model } = resolveRequestAi(req);
  try {
    const results = await searchAllExternalJobs({
      query,
      location,
      workMode,
      resumeContent,
      apiKey,
      model,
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
    const safeUrl = await assertSafePublicUrl(url);
    const response = await fetch(safeUrl.toString(), {
      signal: AbortSignal.timeout(7000),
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
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`VagaCerta API rodando em http://localhost:${PORT}`);
});
