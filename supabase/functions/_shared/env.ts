/**
 * Leitura de variáveis de ambiente das Edge Functions.
 *
 * Os secrets (GEMINI_API_KEY, SENDGRID_API_KEY etc.) são cadastrados no
 * painel do Supabase (Edge Functions > Secrets) e chegam aqui pelo
 * ambiente do Deno. Nenhum valor de segredo mora neste repositório —
 * só os nomes.
 *
 * O acesso ao global `Deno` é feito via `globalThis` para o arquivo
 * também passar na checagem de tipos fora do runtime do Supabase.
 */

interface DenoLike {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
  resolveDns?(
    hostname: string,
    recordType: 'A' | 'AAAA',
  ): Promise<string[]>;
}

/** O objeto Deno do runtime, quando ele existe. */
export function denoGlobal(): DenoLike | undefined {
  return (globalThis as { Deno?: DenoLike }).Deno;
}

/** Valor de uma variável de ambiente (secret), sem espaços nas pontas. */
export function envValue(name: string): string {
  return denoGlobal()?.env.get(name)?.trim() ?? '';
}

/** Registra o handler HTTP da função (equivalente ao Deno.serve). */
export function serveFunction(
  handler: (req: Request) => Response | Promise<Response>,
): void {
  const deno = denoGlobal();
  if (!deno) throw new Error('Runtime Deno não encontrado.');
  deno.serve(handler);
}
