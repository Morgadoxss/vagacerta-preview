/**
 * Função `ai` — IA automática do VagaCerta para usuários logados.
 *
 * Substitui as rotas /api/ai/* do servidor antigo, com o mesmo formato
 * de pedido/resposta (a ação vai no corpo):
 *   POST { action: 'parse-resume' | 'analyze-resume' | 'adapt-resume'
 *        | 'improve-section' | 'generate-letter' | 'test-key', ... }
 *   Authorization: Bearer <JWT do Supabase> (obrigatório)
 *   x-gemini-api-key: chave pessoal (opcional)
 *   x-gemini-model: modelo (opcional, conferido contra a lista)
 *
 * Chaves: sem chave pessoal, usa a automática do site (secret
 * GEMINI_API_KEY) — é o caso de quase todo mundo. Com chave pessoal,
 * tenta ela primeiro (não gasta a cota do dono); se for recusada,
 * tenta a automática e avisa (personalKeyInvalid). Sem nenhuma chave
 * válida, completa no Modo Local com aviso honesto.
 *
 * Limites: o uso da chave do servidor conta no teto diário
 * (vagacerta_ai_usage); chave pessoal não conta. Modelo fora da lista
 * nunca é aceito do cliente.
 */
import { errorResponse, jsonResponse, preflightResponse, readJsonBody } from '../_shared/cors.ts';
import { envValue, serveFunction } from '../_shared/env.ts';
import {
  describeGeminiError,
  type GeminiKeySource,
} from '../_shared/geminiResilience.ts';
import { runGeminiOpWithKeyFallback } from '../_shared/geminiKeyFallback.ts';
import {
  adaptResumeWithGemini,
  analyzeResumeWithGemini,
  generateLetterWithGemini,
  improveSectionWithGemini,
  parseResumeWithGemini,
  resolveModel,
  testGeminiKey,
} from '../_shared/geminiService.ts';
import {
  adaptResumeLocally,
  analyzeResumeLocally,
  generateCoverLetterLocally,
  improveSectionLocally,
  parseResumeLocally,
} from '../_shared/localEngine.ts';
import {
  normalizeJobInput,
  normalizeResumeContent,
} from '../_shared/resumeNormalize.ts';
import {
  adminClient,
  requireUser,
  type AuthedUser,
} from '../_shared/supabaseClients.ts';
import { isTextLength } from '../_shared/textLength.ts';
import type {
  CoverLetter,
  ImproveSection,
  JobInput,
  ResumeContent,
} from '../_shared/types.ts';
import { consumeUsageOrThrow, UsageLimitError } from '../_shared/usage.ts';

/** Erros do Gemini viram código + mensagem em português (como antes). */
function aiErrorResponse(
  req: Request,
  error: unknown,
  keySource?: GeminiKeySource,
): Response {
  if (error instanceof UsageLimitError) {
    return errorResponse(req, 429, error.message, error.code);
  }
  const described = describeGeminiError(error, { keySource });
  if (described.code === 'auth') {
    return errorResponse(req, 401, described.message, 'GEMINI_AUTH_ERROR');
  }
  if (described.code === 'quota') {
    return errorResponse(req, 429, described.message, 'GEMINI_QUOTA_ERROR');
  }
  if (described.code === 'overload') {
    return errorResponse(req, 503, described.message, 'GEMINI_OVERLOAD');
  }
  return errorResponse(req, 502, described.message, 'GEMINI_ERROR');
}

interface AiContext {
  user: AuthedUser;
  headerKey: string;
  envKey: string;
  model: ReturnType<typeof resolveModel>;
}

/**
 * Roda uma operação de IA com fallback de chave e limite diário.
 * O teto só é consumido quando a chave do servidor vai ser gasta:
 * direto (sem chave pessoal) ou como reserva (pessoal recusada).
 */
async function runAiOp<T extends { notice?: string }>(
  ctx: AiContext,
  run: (key: string) => Promise<T>,
  local: () => T,
): Promise<T> {
  const admin = adminClient();
  if (!ctx.headerKey && ctx.envKey) {
    await consumeUsageOrThrow(admin, ctx.user.id, 'ai');
  }
  const { result } = await runGeminiOpWithKeyFallback({
    headerKey: ctx.headerKey,
    envKey: ctx.envKey,
    beforeServerFallback: () => consumeUsageOrThrow(admin, ctx.user.id, 'ai'),
    run,
    local,
  });
  return result;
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
      'Entre na sua conta para usar a IA automática do site.',
      'AUTH_REQUIRED',
    );
  }
  const body = await readJsonBody(req);
  if (!body) {
    return errorResponse(req, 400, 'Pedido inválido ou grande demais.');
  }
  const ctx: AiContext = {
    user,
    headerKey: req.headers.get('x-gemini-api-key')?.trim() ?? '',
    envKey: envValue('GEMINI_API_KEY'),
    model: resolveModel(req.headers.get('x-gemini-model')?.trim()),
  };
  const action = String(body.action ?? '');

  try {
    switch (action) {
      case 'status': {
        // Só booleanos de configuração: nenhum valor de secret sai daqui.
        return jsonResponse(req, 200, {
          ok: true,
          envKeyConfigured: Boolean(ctx.envKey),
          alertsEmailConfigured: Boolean(
            envValue('SENDGRID_API_KEY') && envValue('ALERTS_FROM_EMAIL'),
          ),
          alertsCheckConfigured: Boolean(envValue('ALERTS_CRON_SECRET')),
          defaultModel: ctx.model,
        });
      }

      case 'test-key': {
        // Testar testa AQUELA chave: com chave no campo, a pessoal;
        // com o campo vazio, a automática do site. A resposta diz
        // qual foi testada (keySource).
        const keyToTest = ctx.headerKey || ctx.envKey;
        const keySource: GeminiKeySource = ctx.headerKey
          ? 'personal'
          : 'server';
        if (!keyToTest) {
          return jsonResponse(req, 400, {
            valid: false,
            error: 'Informe uma chave da API do Gemini para testar.',
          });
        }
        if (keySource === 'server') {
          await consumeUsageOrThrow(adminClient(), user.id, 'test-key');
        }
        try {
          const result = await testGeminiKey(keyToTest, ctx.model);
          return jsonResponse(req, 200, { ...result, keySource });
        } catch (error) {
          return aiErrorResponse(req, error, keySource);
        }
      }

      case 'parse-resume': {
        const rawText = String(body.rawText ?? '').trim();
        if (rawText.length < 30) {
          return errorResponse(
            req,
            400,
            'Envie um texto de currículo com pelo menos 30 caracteres.',
          );
        }
        if (rawText.length > 60_000) {
          return errorResponse(
            req,
            400,
            'Texto do currículo grande demais. Envie só o conteúdo do currículo.',
          );
        }
        const result = await runAiOp<Awaited<ReturnType<typeof parseResumeWithGemini>>>(
          ctx,
          (key) => parseResumeWithGemini(key, ctx.model, rawText),
          () => ({ ...parseResumeLocally(rawText), notice: undefined as string | undefined }),
        );
        return jsonResponse(req, 200, result);
      }

      case 'analyze-resume': {
        if (!body.content) {
          return errorResponse(req, 400, 'Conteúdo do currículo não enviado.');
        }
        const content = normalizeResumeContent(body.content);
        const result = await runAiOp(
          ctx,
          (key) => analyzeResumeWithGemini(key, ctx.model, content),
          () => analyzeResumeLocally(content),
        );
        return jsonResponse(req, 200, result);
      }

      case 'adapt-resume': {
        const rawJob = body.job as JobInput | undefined;
        if (
          !body.content ||
          (typeof rawJob?.title !== 'string' || !rawJob.title.trim()) &&
            (typeof rawJob?.description !== 'string' ||
              !rawJob.description.trim())
        ) {
          return errorResponse(
            req,
            400,
            'Informe ao menos o cargo ou a descrição da vaga para gerar a adaptação.',
          );
        }
        const content = normalizeResumeContent(body.content);
        const job = normalizeJobInput(rawJob);
        const result = await runAiOp(
          ctx,
          (key) => adaptResumeWithGemini(key, ctx.model, content, job),
          () => adaptResumeLocally(content, job),
        );
        return jsonResponse(req, 200, result);
      }

      case 'improve-section': {
        const section: ImproveSection =
          body.section === 'bullets'
            ? 'bullets'
            : body.section === 'objective'
              ? 'objective'
              : 'summary';
        const text = String(body.text ?? '');
        const instruction = body.instruction
          ? String(body.instruction)
          : undefined;
        const length = isTextLength(body.length) ? body.length : undefined;
        const content = body.content
          ? normalizeResumeContent(body.content)
          : undefined;
        const result = await runAiOp<Awaited<ReturnType<typeof improveSectionWithGemini>>>(
          ctx,
          (key) =>
            improveSectionWithGemini(
              key,
              ctx.model,
              section,
              text,
              instruction,
              length,
              content,
            ),
          () => ({
            ...improveSectionLocally(section, text, instruction, length, content),
            notice: undefined as string | undefined,
          }),
        );
        return jsonResponse(req, 200, result);
      }

      case 'generate-letter': {
        const rawJob = body.job as
          | Pick<JobInput, 'title' | 'company' | 'description' | 'language'>
          | undefined;
        const tone = (body.tone as CoverLetter['tone']) || 'profissional';
        if (!body.content || typeof rawJob?.title !== 'string' || !rawJob.title.trim()) {
          return errorResponse(
            req,
            400,
            'Informe ao menos o cargo da vaga e seu currículo para gerar a carta.',
          );
        }
        const content: ResumeContent = normalizeResumeContent(body.content);
        const job = normalizeJobInput(rawJob);
        const result = await runAiOp(
          ctx,
          (key) => generateLetterWithGemini(key, ctx.model, content, job, tone),
          () => generateCoverLetterLocally(content, job, tone),
        );
        return jsonResponse(req, 200, result);
      }

      default:
        return errorResponse(req, 400, 'Ação de IA desconhecida.');
    }
  } catch (error) {
    console.error(
      `[ai] Falha na função: ${(error as Error)?.message ?? 'erro desconhecido'}`,
    );
    return aiErrorResponse(req, error);
  }
});
