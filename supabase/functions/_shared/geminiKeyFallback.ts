/**
 * Cópia adaptada de server/geminiKeyFallback.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Fallback de chave pessoal recusada para a automática.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Fallback de chave nas rotas de IA do servidor.
 *
 * A resolução de chaves é: chave pessoal do usuário (header) sempre
 * vence; a chave automática do servidor (env) só vale quando não há
 * chave pessoal. Antes, uma chave pessoal recusada (401/403) travava
 * a operação com erro — mesmo com a chave automática configurada e
 * válida. E uma chave automática recusada travava do mesmo jeito.
 *
 * Agora nenhuma operação de IA trava por chave recusada:
 * 1. chave pessoal recusada + automática existe → tenta de novo com
 *    a automática e avisa honestamente (com `personalKeyInvalid`
 *    para a tela saber que a chave pessoal morreu);
 * 2. as duas recusadas, ou só a automática recusada → completa no
 *    Modo Local e avisa honestamente qual chave falhou;
 * 3. sem chave nenhuma → Modo Local direto, como antes.
 *
 * Erros que não são de autenticação (sobrecarga, cota, genérico)
 * passam direto para o tratamento normal da rota (handleAiError).
 *
 * Não sabe nada de HTTP: recebe as chaves e dois callbacks (a
 * operação com o Gemini e o equivalente local) e devolve o resultado.
 * Testável sem servidor — ver scripts/test-gemini-resilience.mts.
 */
import {
  GEMINI_BOTH_KEYS_INVALID_NOTICE,
  GEMINI_ENV_KEY_LOCAL_NOTICE,
  GEMINI_PERSONAL_KEY_FALLBACK_NOTICE,
  GEMINI_PERSONAL_KEY_LOCAL_NOTICE,
  GeminiAuthError,
  attemptWithKeyFallback,
  type GeminiKeySource,
} from './geminiResilience.ts';

export interface GeminiOpFallbackOutcome<T> {
  result: T & { notice?: string; personalKeyInvalid?: boolean };
  /** true quando a chave pessoal do usuário foi recusada. */
  personalKeyInvalid: boolean;
}

function joinNotice(existing: string | undefined, extra: string): string {
  return existing ? `${existing} ${extra}` : extra;
}

export async function runGeminiOpWithKeyFallback<
  T extends { notice?: string },
>(args: {
  /** Chave pessoal do usuário (header); vazia quando não há. */
  headerKey: string;
  /** Chave automática do servidor (env); vazia quando não há. */
  envKey: string;
  /**
   * Chamado antes de gastar a chave automática como reserva (ex.:
   * limite diário). Se lançar (teto atingido), o erro sobe para quem
   * chamou responder — não vira Modo Local silencioso.
   */
  beforeServerFallback?: () => Promise<void>;
  /** A operação com o Gemini, recebendo a chave a usar. */
  run: (key: string) => Promise<T>;
  /** O equivalente local, usado sem chave ou quando as chaves falham. */
  local: () => T;
}): Promise<GeminiOpFallbackOutcome<T>> {
  const { headerKey, envKey, beforeServerFallback, run, local } = args;
  const primaryKey = headerKey || envKey;
  if (!primaryKey) {
    return { result: local(), personalKeyInvalid: false };
  }
  const primarySource: GeminiKeySource = headerKey ? 'personal' : 'server';
  const fallbackKey =
    headerKey && envKey && envKey !== headerKey ? envKey : undefined;

  try {
    const { value, usedFallback } = await attemptWithKeyFallback({
      primaryKey,
      primarySource,
      fallbackKey,
      beforeFallback: beforeServerFallback,
      run,
    });
    if (!usedFallback) {
      return { result: value, personalKeyInvalid: false };
    }
    return {
      result: {
        ...value,
        notice: joinNotice(value.notice, GEMINI_PERSONAL_KEY_FALLBACK_NOTICE),
        personalKeyInvalid: true,
      },
      personalKeyInvalid: true,
    };
  } catch (error) {
    if (error instanceof GeminiAuthError) {
      // A chave pessoal foi recusada e a automática também.
      if (headerKey && error.keySource === 'server') {
        return {
          result: {
            ...local(),
            notice: GEMINI_BOTH_KEYS_INVALID_NOTICE,
            personalKeyInvalid: true,
          },
          personalKeyInvalid: true,
        };
      }
      // A chave pessoal foi recusada e não há automática para tentar.
      if (headerKey) {
        return {
          result: {
            ...local(),
            notice: GEMINI_PERSONAL_KEY_LOCAL_NOTICE,
            personalKeyInvalid: true,
          },
          personalKeyInvalid: true,
        };
      }
      // A chave automática do servidor foi recusada (sem chave pessoal).
      return {
        result: {
          ...local(),
          notice: GEMINI_ENV_KEY_LOCAL_NOTICE,
          personalKeyInvalid: false,
        },
        personalKeyInvalid: false,
      };
    }
    throw error;
  }
}
