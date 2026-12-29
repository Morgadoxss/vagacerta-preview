/**
 * CORS e respostas JSON das Edge Functions.
 *
 * Só as origens do próprio site podem chamar as funções pelo navegador
 * (GitHub Pages em produção, localhost em desenvolvimento). CORS não é
 * controle de acesso — quem protege é o JWT conferido em cada função —
 * mas evita que outro site use o navegador do usuário como ponte.
 *
 * Toda resposta (inclusive erro) sai com os cabeçalhos CORS, senão o
 * navegador esconde o corpo do erro e a tela perde a mensagem em
 * português que a função mandou.
 */

const ALLOWED_ORIGINS = new Set([
  'https://morgadoxss.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const ALLOWED_HEADERS =
  'authorization, apikey, content-type, x-client-info, x-gemini-api-key, x-gemini-model, x-cron-secret';

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

/** Resposta do preflight (OPTIONS) ou null quando não é preflight. */
export function preflightResponse(req: Request): Response | null {
  if (req.method !== 'OPTIONS') return null;
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

/** JSON com CORS e sem cache (resposta de função nunca é cacheável). */
export function jsonResponse(
  req: Request,
  status: number,
  body: unknown,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Erro em português no formato que o frontend já entende: { error }. */
export function errorResponse(
  req: Request,
  status: number,
  error: string,
  code?: string,
): Response {
  return jsonResponse(req, status, code ? { code, error } : { error });
}

/**
 * Lê o corpo JSON com teto de tamanho. Currículo em texto cabe com
 * folga em 512 KB; acima disso é abuso ou erro do cliente. Devolve
 * null quando o corpo não é um objeto JSON válido (quem chama responde
 * 400 com a mensagem da ação).
 */
export async function readJsonBody(
  req: Request,
  maxBytes = 512 * 1024,
): Promise<Record<string, unknown> | null> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const text = await req.text().catch(() => '');
  if (!text || text.length > maxBytes) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
