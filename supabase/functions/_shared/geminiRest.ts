/**
 * Chamada ao Gemini pela API REST (interactions), sem SDK.
 *
 * O SDK @google/genai é pensado para Node/navegador; nas Edge
 * Functions (Deno) o caminho seguro é o fetch direto no mesmo
 * endpoint que o SDK usa por baixo:
 *   POST https://generativelanguage.googleapis.com/v1/interactions
 *   header x-goog-api-key: <chave>
 *   corpo JSON igual ao do SDK (model, system_instruction, input,
 *   store: false, response_format, tools, generation_config)
 *
 * A resposta traz `steps[].content[]` com itens de texto; o texto
 * final é a junção dos itens da última etapa model_output (mesma
 * regra do `output_text` do SDK). Erros viram Error com o status HTTP
 * e o código do Google na mensagem — é o que a camada de resiliência
 * (geminiResilience.ts) usa para classificar 401/403/429/503. Essa
 * mensagem crua nunca vai para a tela: quem chama traduz para
 * português antes de responder.
 */

const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1/interactions';

export interface GeminiInteractionRequest {
  apiKey: string;
  model: string;
  input: string;
  systemInstruction?: string;
  /** Schema JSON da resposta (mesmo formato usado com o SDK). */
  schema?: Record<string, unknown>;
  /** Ferramentas, ex.: [{ type: 'google_search' }]. */
  tools?: Array<Record<string, unknown>>;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface GeminiInteractionResult {
  outputText: string;
  status: string;
}

interface InteractionStep {
  type?: string;
  content?: Array<{ type?: string; text?: string }>;
}

function extractOutputText(steps: InteractionStep[] | undefined): string {
  if (!Array.isArray(steps)) return '';
  const parts: string[] = [];
  let collecting = false;
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.type === 'user_input') break;
    if (step.type === 'thought') continue;
    if (step.type !== 'model_output') {
      if (collecting) break;
      continue;
    }
    const content = step.content ?? [];
    for (let j = content.length - 1; j >= 0; j--) {
      const item = content[j];
      if (item.type === 'text') {
        collecting = true;
        parts.push(item.text ?? '');
      } else if (collecting) {
        return parts.reverse().join('');
      }
    }
  }
  return parts.reverse().join('');
}

/** Uma chamada ao Gemini. Lança Error classificado em caso de falha. */
export async function createGeminiInteraction(
  request: GeminiInteractionRequest,
): Promise<GeminiInteractionResult> {
  const body: Record<string, unknown> = {
    model: request.model,
    input: request.input,
    store: false,
  };
  if (request.systemInstruction) {
    body.system_instruction = request.systemInstruction;
  }
  if (request.schema) {
    body.response_format = {
      type: 'text',
      mime_type: 'application/json',
      schema: request.schema,
    };
  }
  if (request.tools?.length) body.tools = request.tools;
  if (request.maxOutputTokens) {
    body.generation_config = { max_output_tokens: request.maxOutputTokens };
  }

  let response: Response;
  try {
    response = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': request.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(request.timeoutMs ?? 60_000),
    });
  } catch (error) {
    // Timeout/rede: vira erro transitório (503) para a resiliência
    // tentar de novo / cair para o Modo Local com aviso honesto.
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error('503 Gemini demorou demais para responder (timeout).');
    }
    throw new Error('503 Falha de rede ao falar com o Gemini.');
  }

  const raw = await response.text().catch(() => '');
  let parsed: Record<string, unknown> = {};
  try {
    parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }

  if (!response.ok) {
    const googleError = (parsed.error ?? {}) as {
      status?: string;
      message?: string;
    };
    // Só status + código/mensagem do Google (sem a chave, sem o corpo
    // inteiro). A classificação 401/403/429/503 depende disso.
    const detail = [googleError.status, googleError.message]
      .filter(Boolean)
      .join(' ')
      .slice(0, 300);
    throw new Error(
      `Gemini HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
    );
  }

  return {
    outputText: extractOutputText(parsed.steps as InteractionStep[]),
    status: typeof parsed.status === 'string' ? parsed.status : '',
  };
}
