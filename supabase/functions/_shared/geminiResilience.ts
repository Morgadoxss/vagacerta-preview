/**
 * Cópia adaptada de shared/geminiResilience.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Resiliência às falhas do Gemini (503/429/chave recusada).
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Resiliência às falhas do Gemini (503 de sobrecarga, 429 de cota).
 *
 * O Google devolve 503 ("high demand") quando o modelo está sobrecarregado
 * — é transitório e não tem nada a ver com a conta ou a chave do usuário.
 * Antes, a primeira falha já derrubava a operação com a mensagem crua em
 * inglês. Agora, toda chamada ao Gemini passa por aqui:
 *
 * 1. tenta de novo sozinha, com espera crescente;
 * 2. se o modelo escolhido continuar recusando, tenta o modelo mais leve
 *    (Flash-Lite) como rota de emergência — sem trocar a escolha salva do
 *    usuário e sem nunca usar o Carbon pago como fallback;
 * 3. se nem o modelo leve responder, quem chama cai para o Modo Local e
 *    avisa honestamente (ver GEMINI_LOCAL_FALLBACK_NOTICE);
 * 4. se nada resolver, o erro final é em português claro, sem texto cru
 *    em inglês e sem detalhe técnico da chave.
 *
 * Determinístico e sem chamada de rede — serve ao servidor, ao navegador
 * e aos testes (o `sleep` pode ser injetado).
 */
import type { GeminiModelId } from './types.ts';

export const GEMINI_PRIMARY_MODEL: GeminiModelId = 'gemini-4-hydrogen';
/** Modelo leve usado só como rota de emergência quando o escolhido falha. */
export const GEMINI_FALLBACK_MODEL: GeminiModelId = 'gemini-3.5-flash-lite';
/** Modelo pago — nunca é usado como fallback automático. */
export const GEMINI_PAID_MODEL: GeminiModelId = 'gemini-4-carbon';

/** Mensagem final quando o Gemini segue sobrecarregado após as tentativas. */
export const GEMINI_OVERLOAD_MESSAGE =
  'O Google está sobrecarregado agora — o Gemini está recebendo muitas solicitações ao mesmo tempo. Não é problema da sua conta nem da sua chave. Tente de novo em alguns minutos.';

/** Mensagem final quando a cota da chave foi atingida. */
export const GEMINI_QUOTA_MESSAGE =
  'O limite de uso da sua chave do Gemini foi atingido no momento. Tente de novo em alguns minutos.';

/** Mensagem genérica final (nunca inclui o texto cru do erro). */
export const GEMINI_GENERIC_MESSAGE =
  'Não foi possível concluir com o Gemini agora. Tente de novo em alguns minutos.';

/** Aviso quando a operação foi completada no Modo Local por sobrecarga. */
export const GEMINI_LOCAL_FALLBACK_NOTICE =
  'O Gemini está sobrecarregado agora, então completei com o modo local — tente de novo mais tarde para a versão com IA.';

/** Aviso quando a operação só concluiu depois de tentar de novo. */
export const GEMINI_RETRIED_NOTICE =
  'O Google estava sobrecarregado agora — tentei de novo e consegui concluir.';

/** Aviso quando a operação concluiu pelo modelo leve de emergência. */
export const GEMINI_MODEL_FALLBACK_NOTICE =
  'O modelo recomendado estava sobrecarregado — concluí com o modelo mais leve (Flash-Lite), sem mudar a sua escolha.';

/** Origem da chave do Gemini que foi usada numa chamada. */
export type GeminiKeySource = 'personal' | 'server';

/** Chave pessoal recusada — e existe chave automática do site. */
export const GEMINI_PERSONAL_KEY_INVALID_MESSAGE =
  'Sua chave pessoal do Gemini foi recusada ou expirou. Toque na lixeira em "Configurar IA" para removê-la e usar a chave automática do site.';

/** Chave pessoal recusada — e não há chave automática do site. */
export const GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE =
  'Sua chave pessoal do Gemini foi recusada ou expirou. Remova-a em "Configurar IA" para continuar no Modo Local.';

/** Chave automática do servidor recusada. */
export const GEMINI_ENV_KEY_INVALID_MESSAGE =
  'A chave automática do Gemini no servidor foi recusada ou expirou. O site continua no Modo Local — a chave do servidor precisa ser trocada nas configurações do site (secrets das Edge Functions no Supabase).';

/** Aviso quando a operação concluiu com a chave automática após a pessoal falhar. */
export const GEMINI_PERSONAL_KEY_FALLBACK_NOTICE =
  'Sua chave pessoal foi recusada ou expirou — estamos usando a chave automática do site. Se quiser, apague sua chave em "Configurar IA" ou cole uma nova.';

/** Aviso quando a operação caiu no modo local porque a chave pessoal falhou e não há chave automática. */
export const GEMINI_PERSONAL_KEY_LOCAL_NOTICE =
  'Sua chave pessoal foi recusada ou expirou — completei com o modo local. Remova-a em "Configurar IA" para voltar a usar a IA do Google.';

/** Aviso quando a operação caiu no modo local porque a chave automática falhou. */
export const GEMINI_ENV_KEY_LOCAL_NOTICE =
  'A chave automática do Gemini no servidor foi recusada — completei com o modo local. A chave do servidor precisa ser trocada nas configurações.';

/** Aviso quando as duas chaves falharam e a operação caiu no modo local. */
export const GEMINI_BOTH_KEYS_INVALID_NOTICE =
  'Sua chave pessoal e a chave automática do site foram recusadas — completei com o modo local. Remova sua chave em "Configurar IA"; a chave do servidor também precisa ser trocada nas configurações.';

/**
 * Texto do botão/mensagem de remover a chave pessoal: com chave
 * automática do site, remover a chave volta para ela (não para o
 * Modo Local); sem chave automática, remover cai no Modo Local.
 */
export function removePersonalKeyMessage(envKeyConfigured: boolean): string {
  return envKeyConfigured
    ? 'Chave removida. O site continua usando a chave automática do Gemini.'
    : 'Chave removida do navegador. O app continuará usando o Modo Local.';
}

export function removePersonalKeyLabel(envKeyConfigured: boolean): string {
  return envKeyConfigured
    ? 'Remover chave e usar a chave automática'
    : 'Remover chave e voltar ao Modo Local';
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || '';
  if (typeof error === 'string') return error;
  try {
    return String(error ?? '');
  } catch {
    return '';
  }
}

/** 503 / demanda alta / serviço temporariamente indisponível. */
export function isGeminiOverloadError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  return (
    /\b503\b/.test(text) ||
    text.includes('overload') ||
    text.includes('high demand') ||
    text.includes('temporar') ||
    text.includes('sobrecarregad') ||
    text.includes('service unavailable')
  );
}

/** 429 / cota ou limite de requisições atingido. */
export function isGeminiQuotaError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  return (
    /\b429\b/.test(text) ||
    text.includes('quota') ||
    text.includes('rate limit') ||
    text.includes('limite de requisi')
  );
}

/** Erros transitórios de capacidade: vale tentar de novo (com espera). */
export function isGeminiRetryableError(error: unknown): boolean {
  return isGeminiOverloadError(error) || isGeminiQuotaError(error);
}

/** Chave recusada/expirada ou sem permissão — tentar de novo não adianta. */
export function isGeminiAuthError(error: unknown): boolean {
  const text = errorText(error).toLowerCase();
  return (
    /\b401\b/.test(text) ||
    /\b403\b/.test(text) ||
    text.includes('api key') ||
    text.includes('unauthenticated') ||
    text.includes('permission denied') ||
    text.includes('api_key_invalid') ||
    text.includes('invalid key')
  );
}

export type GeminiErrorKind = 'overload' | 'quota' | 'auth' | 'generic';

/** Erro de autenticação com a origem da chave que falhou. */
export class GeminiAuthError extends Error {
  readonly code = 'GEMINI_AUTH_ERROR';
  readonly keySource: GeminiKeySource;
  constructor(keySource: GeminiKeySource, message: string) {
    super(message);
    this.name = 'GeminiAuthError';
    this.keySource = keySource;
  }
}

/**
 * Classifica um erro do Gemini e devolve a mensagem em português que o
 * usuário pode ver. O texto original (em inglês, com detalhes técnicos)
 * nunca volta para a tela.
 *
 * Para erro de autenticação, `keySource` diz qual chave falhou e a
 * mensagem traz a ação certa: chave pessoal recusada manda remover a
 * chave (e usar a automática, quando ela existe); chave do servidor
 * recusada diz que o problema é no servidor. Sem `keySource`, mantém
 * a mensagem genérica antiga ("Verifique em Configurar IA").
 */
export function describeGeminiError(
  error: unknown,
  options?: {
    keySource?: GeminiKeySource;
    /** false quando se sabe que não há chave automática do site. */
    serverKeyAvailable?: boolean;
  },
): {
  code: GeminiErrorKind;
  message: string;
} {
  if (error instanceof GeminiAuthError) {
    return { code: 'auth', message: error.message };
  }
  if (isGeminiAuthError(error)) {
    const source = options?.keySource;
    if (source === 'personal') {
      return {
        code: 'auth',
        message:
          options?.serverKeyAvailable === false
            ? GEMINI_PERSONAL_KEY_INVALID_NO_SERVER_MESSAGE
            : GEMINI_PERSONAL_KEY_INVALID_MESSAGE,
      };
    }
    if (source === 'server') {
      return { code: 'auth', message: GEMINI_ENV_KEY_INVALID_MESSAGE };
    }
    return {
      code: 'auth',
      message:
        'A chave da API do Gemini foi recusada ou está expirada. Verifique em "Configurar IA".',
    };
  }
  if (isGeminiOverloadError(error)) {
    return { code: 'overload', message: GEMINI_OVERLOAD_MESSAGE };
  }
  if (isGeminiQuotaError(error)) {
    return { code: 'quota', message: GEMINI_QUOTA_MESSAGE };
  }
  return { code: 'generic', message: GEMINI_GENERIC_MESSAGE };
}

/** Erro final de sobrecarga — carrega só a mensagem em português. */
export class GeminiOverloadError extends Error {
  readonly code = 'GEMINI_OVERLOAD';
  constructor(message: string = GEMINI_OVERLOAD_MESSAGE) {
    super(message);
    this.name = 'GeminiOverloadError';
  }
}

export interface GeminiAttemptResult<T> {
  value: T;
  modelUsed: GeminiModelId;
  /** true quando a chamada só concluiu no modelo leve de emergência. */
  fellBack: boolean;
  /** Quantas tentativas extras (com espera) foram feitas. */
  retries: number;
}

/**
 * Executa `attempt` com resiliência: tenta de novo com espera crescente
 * quando o erro é transitório (503/429) e, se o modelo escolhido continuar
 * recusando, tenta o Flash-Lite antes de desistir. Erro de autenticação
 * ou qualquer outro erro não transitório falha na hora, sem retentativa.
 * Nunca usa o modelo pago (Carbon) como fallback.
 */
export async function callWithGeminiResilience<T>(
  attempt: (model: GeminiModelId) => Promise<T>,
  options?: {
    model?: GeminiModelId;
    /** Tentativas por modelo (padrão 3). */
    attemptsPerModel?: number;
    /** Espera entre as tentativas de um mesmo modelo (padrão 2s, 5s). */
    backoffMs?: number[];
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (info: {
      model: GeminiModelId;
      attempt: number;
      waitMs: number;
      nextModel: GeminiModelId;
    }) => void;
  },
): Promise<GeminiAttemptResult<T>> {
  const requested = options?.model ?? GEMINI_PRIMARY_MODEL;
  const attemptsPerModel = options?.attemptsPerModel ?? 3;
  const backoff = options?.backoffMs ?? [2000, 5000];
  const sleep =
    options?.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const models: GeminiModelId[] =
    requested === GEMINI_FALLBACK_MODEL
      ? [requested]
      : [requested, GEMINI_FALLBACK_MODEL];

  let retries = 0;
  let lastError: unknown = null;

  for (let m = 0; m < models.length; m++) {
    const model = models[m];
    for (let a = 1; a <= attemptsPerModel; a++) {
      try {
        const value = await attempt(model);
        return { value, modelUsed: model, fellBack: m > 0, retries };
      } catch (error) {
        lastError = error;
        if (!isGeminiRetryableError(error)) throw error;
        const lastAttemptOfModel = a === attemptsPerModel;
        const nextModel: GeminiModelId | null = lastAttemptOfModel
          ? (models[m + 1] ?? null)
          : model;
        if (!nextModel) break;
        const waitMs = lastAttemptOfModel
          ? 0
          : backoff[Math.min(a - 1, backoff.length - 1)];
        retries++;
        options?.onRetry?.({ model, attempt: a, waitMs, nextModel });
        if (waitMs > 0) await sleep(waitMs);
      }
    }
  }

  // Todas as tentativas falharam com erro transitório: o erro final é
  // em português, sem o texto cru em inglês.
  const described = describeGeminiError(lastError);
  if (described.code === 'overload') {
    throw new GeminiOverloadError(described.message);
  }
  if (described.code === 'quota') {
    const error = new Error(described.message);
    (error as Error & { code?: string }).code = 'GEMINI_QUOTA';
    throw error;
  }
  throw lastError;
}

/** Aviso honesto a mostrar quando a operação concluiu após dificuldade. */
export function noticeForGeminiAttempt(result: {
  fellBack: boolean;
  retries: number;
}): string | undefined {
  if (result.fellBack) return GEMINI_MODEL_FALLBACK_NOTICE;
  if (result.retries > 0) return GEMINI_RETRIED_NOTICE;
  return undefined;
}

/**
 * Tenta `run` com a chave principal; se o Google recusar a chave
 * (401/403) e houver uma chave reserva diferente, tenta de novo com
 * ela. Erros que não são de autenticação falham na hora, sem tentar
 * a reserva. Quando a última chave tentada também é recusada, lança
 * GeminiAuthError com a origem da chave que falhou e a mensagem em
 * português certa para ela — nunca o texto cru em inglês.
 *
 * Não sabe nada de Modo Local: quem chama decide o que fazer quando
 * a autenticação falha de vez (ver server/geminiKeyFallback.ts).
 */
export async function attemptWithKeyFallback<T>(args: {
  primaryKey: string;
  primarySource: GeminiKeySource;
  /** Chave reserva (a automática do servidor); omitida quando não há. */
  fallbackKey?: string;
  /**
   * Chamado ANTES de gastar a chave reserva (ex.: registrar no limite
   * diário). Se lançar, o erro sobe sem tentar a reserva.
   */
  beforeFallback?: () => Promise<void>;
  run: (key: string) => Promise<T>;
}): Promise<{
  value: T;
  usedFallback: boolean;
  keySource: GeminiKeySource;
}> {
  const { primaryKey, primarySource, fallbackKey, beforeFallback, run } = args;
  try {
    const value = await run(primaryKey);
    return { value, usedFallback: false, keySource: primarySource };
  } catch (error) {
    if (!isGeminiAuthError(error)) throw error;
    if (fallbackKey && fallbackKey !== primaryKey) {
      await beforeFallback?.();
      try {
        const value = await run(fallbackKey);
        return { value, usedFallback: true, keySource: 'server' };
      } catch (retryError) {
        if (!isGeminiAuthError(retryError)) throw retryError;
        throw new GeminiAuthError(
          'server',
          describeGeminiError(retryError, { keySource: 'server' }).message,
        );
      }
    }
    throw new GeminiAuthError(
      primarySource,
      describeGeminiError(error, {
        keySource: primarySource,
        serverKeyAvailable:
          primarySource === 'personal' ? Boolean(fallbackKey) : undefined,
      }).message,
    );
  }
}
