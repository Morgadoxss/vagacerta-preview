/**
 * Função `jobs` — busca de vagas nos portais brasileiros.
 *
 * Substitui /api/jobs/search, /api/jobs/details e /api/fetch-job-url:
 *   POST { action: 'search', query, location, workMode, limit,
 *          resumeContent }
 *   POST { action: 'details', source, externalId, url }
 *   POST { action: 'fetch-url', url }
 *
 * Exige login nas três ações (antes details/fetch-url eram abertos e
 * virariam proxy de raspagem grátis). Visitante sem login continua com
 * a busca do navegador (Remotar etc.) e os atalhos aos portais.
 *
 * Limites: 60 buscas/dia por usuário; busca com termo usando a chave
 * automática também conta 1 no teto diário de IA (Indeed/CIEE via
 * Gemini). Descrições na lista vão truncadas (detalhe completo só no
 * `details`) para economizar transferência.
 */
import { errorResponse, jsonResponse, preflightResponse, readJsonBody } from '../_shared/cors.ts';
import { envValue, serveFunction } from '../_shared/env.ts';
import { resolveModel } from '../_shared/geminiService.ts';
import {
  fetchLinkedInJobDescription,
  searchAllExternalJobs,
} from '../_shared/jobSearch.ts';
import { normalizeResumeContent } from '../_shared/resumeNormalize.ts';
import { fetchSafePublicUrl, htmlToCleanText } from '../_shared/safeFetch.ts';
import { adminClient, requireUser } from '../_shared/supabaseClients.ts';
import type { ExternalJob, ResumeContent } from '../_shared/types.ts';
import { consumeUsageOrThrow, UsageLimitError } from '../_shared/usage.ts';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
};

/** Descrição curta na lista; o texto completo vem pelo `details`. */
function truncateDescriptions(jobs: ExternalJob[]): ExternalJob[] {
  return jobs.map((job) =>
    job.description.length > 600
      ? {
          ...job,
          description: `${job.description.slice(0, 600).trimEnd()}…`,
          hasFullDescription: false,
        }
      : job,
  );
}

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
      'Entre na sua conta para buscar vagas nos portais.',
      'AUTH_REQUIRED',
    );
  }
  const body = await readJsonBody(req);
  if (!body) {
    return errorResponse(req, 400, 'Pedido inválido ou grande demais.');
  }
  const action = String(body.action ?? '');
  const admin = adminClient();

  try {
    if (action === 'search') {
      const query = String(body.query ?? '').trim().slice(0, 200);
      const location = String(body.location ?? 'Brasil').trim().slice(0, 100);
      const workModeRaw = String(body.workMode ?? '');
      const workMode: ExternalJob['workMode'] =
        workModeRaw === 'Remoto' ||
        workModeRaw === 'Híbrido' ||
        workModeRaw === 'Presencial'
          ? workModeRaw
          : '';
      const rawLimit = Number(body.limit);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(100, Math.max(5, Math.floor(rawLimit)))
        : 40;
      const resumeContent = body.resumeContent
        ? normalizeResumeContent(body.resumeContent as ResumeContent)
        : undefined;

      // Busca vazia = navegar (vagas recentes de todas as áreas).
      // Só 1 caractere é recusado, como no servidor antigo.
      if (query.length === 1) {
        return errorResponse(
          req,
          400,
          'Digite um cargo, área ou palavra-chave com pelo menos 2 caracteres.',
        );
      }

      await consumeUsageOrThrow(admin, user.id, 'job-search');

      const headerKey = req.headers.get('x-gemini-api-key')?.trim() ?? '';
      const envKey = envValue('GEMINI_API_KEY');
      // Indeed/CIEE via Gemini com a chave automática conta no teto
      // de IA. Com chave pessoal, a cota é do próprio usuário (a
      // reserva automática, se a pessoal for recusada, fica limitada
      // pelo teto de buscas acima).
      if (query && !headerKey && envKey) {
        try {
          await consumeUsageOrThrow(admin, user.id, 'ai');
        } catch (error) {
          if (!(error instanceof UsageLimitError)) throw error;
          // Teto de IA atingido: busca segue só nas fontes diretas.
          const results = await searchAllExternalJobs({
            query,
            location,
            workMode,
            resumeContent,
            apiKey: '',
            useGeminiSearch: false,
            limit,
          });
          return jsonResponse(req, 200, {
            ...results,
            jobs: truncateDescriptions(results.jobs),
          });
        }
      }

      const results = await searchAllExternalJobs({
        query,
        location,
        workMode,
        resumeContent,
        apiKey: headerKey || envKey,
        keySource: headerKey ? 'personal' : 'server',
        fallbackApiKey:
          headerKey && envKey && envKey !== headerKey ? envKey : undefined,
        model: resolveModel(req.headers.get('x-gemini-model')?.trim()),
        limit,
      });
      return jsonResponse(req, 200, {
        ...results,
        jobs: truncateDescriptions(results.jobs),
      });
    }

    if (action === 'details') {
      const source = String(body.source ?? '');
      const externalId = String(body.externalId ?? '');
      const url = String(body.url ?? '').trim();
      try {
        if (source === 'linkedin' && /^\d+$/.test(externalId)) {
          const description = await fetchLinkedInJobDescription(externalId);
          return jsonResponse(req, 200, { description });
        }
        if (!url) {
          return errorResponse(req, 400, 'Link da vaga não informado.');
        }
        const response = await fetchSafePublicUrl(url, {
          headers: BROWSER_HEADERS,
        });
        if (!response.ok) {
          return errorResponse(
            req,
            422,
            `Não foi possível ler os detalhes completos (HTTP ${response.status}).`,
          );
        }
        const { text } = htmlToCleanText(response.text);
        return jsonResponse(req, 200, { description: text });
      } catch (error) {
        return errorResponse(
          req,
          422,
          error instanceof Error
            ? error.message
            : 'Não foi possível carregar os detalhes completos da vaga.',
        );
      }
    }

    if (action === 'fetch-url') {
      const url = String(body.url ?? '').trim();
      if (!url) {
        return errorResponse(req, 400, 'Informe o link da vaga.');
      }
      try {
        const response = await fetchSafePublicUrl(url, {
          headers: BROWSER_HEADERS,
        });
        if (!response.ok) {
          return errorResponse(
            req,
            422,
            `O site respondeu com status ${response.status}. Cole o texto da vaga manualmente abaixo.`,
          );
        }
        const { title, text } = htmlToCleanText(response.text);
        if (text.length < 120) {
          return errorResponse(
            req,
            422,
            'Esse site carrega a vaga dinamicamente ou exige login. Copie e cole a descrição da vaga no campo abaixo.',
          );
        }
        return jsonResponse(req, 200, { title, text });
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : 'Não foi possível acessar o link.';
        return errorResponse(
          req,
          422,
          `${msg} Caso o portal bloqueie leitura automática, cole o texto da vaga manualmente.`,
        );
      }
    }

    return errorResponse(req, 400, 'Ação de vagas desconhecida.');
  } catch (error) {
    if (error instanceof UsageLimitError) {
      return errorResponse(req, 429, error.message, error.code);
    }
    console.error(
      `[jobs] Falha na função: ${(error as Error)?.message ?? 'erro desconhecido'}`,
    );
    return errorResponse(
      req,
      502,
      'Erro ao consultar portais de vagas. Tente de novo em instantes.',
    );
  }
});
