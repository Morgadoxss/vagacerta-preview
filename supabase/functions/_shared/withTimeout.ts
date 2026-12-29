/**
 * Cópia adaptada de shared/withTimeout.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Teto de tempo para promessas.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Teto de tempo para uma promise: se ela não responder dentro de
 * `ms`, rejeita com a mensagem dada em vez de esperar para sempre.
 *
 * Usado na busca de vagas (2026-12-15): o caminho Indeed/CIEE via
 * Gemini não tinha teto próprio e podia segurar a busca inteira —
 * com filtro ligado (o filtro vira termo de busca), a tela ficava
 * carregando infinitamente. Com o teto, a fonte lenta fica de fora
 * e as vagas das outras fontes aparecem (resultado parcial).
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}
