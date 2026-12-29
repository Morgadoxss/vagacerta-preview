/**
 * Busca segura de URLs públicas informadas pelo usuário (link de uma
 * vaga), reescrita para o runtime das Edge Functions (Deno).
 *
 * Defesas, nesta ordem:
 * - só https://, sem usuário/senha embutidos e só na porta padrão;
 * - hostname não pode ser localhost, *.local, *.internal, nome sem
 *   ponto (rede interna) nem IP privado/reservado (v4 ou v6);
 * - quando o runtime oferece resolução DNS (Deno.resolveDns), os IPs
 *   do hostname são conferidos e qualquer IP privado barra a busca;
 * - redirecionamentos são seguidos à mão (máx. 3) e CADA destino é
 *   revalidado antes de seguir — é onde o bypass por 302 morreria;
 * - teto de tempo total (8 s), teto de bytes lidos (2 MB, cortando o
 *   stream) e Content-Type de texto/HTML.
 *
 * Risco residual conhecido: se o runtime não expuser resolveDns, um
 * DNS malicioso poderia apontar um nome público para IP interno
 * (rebinding) entre a checagem e o fetch. Mitigado por exigir login,
 * limite diário de buscas e devolver só texto limpo da página — nunca
 * cabeçalhos, cookies ou corpo binário.
 */
import { denoGlobal } from './env.ts';

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // formato estranho: barra
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local (metadados cloud)
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reservado
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const norm = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (norm === '::1' || norm === '::') return true;
  // IPv4 mapeado (::ffff:192.168.0.1): vale a regra do IPv4.
  const mapped = norm.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  const first = norm.split(':')[0];
  const head = parseInt(first || '0', 16);
  if (Number.isNaN(head)) return true;
  if ((head & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((head & 0xfe00) === 0xfc00) return true; // fc00::/7 único local
  if ((head & 0xff00) === 0xff00) return true; // multicast
  if (norm.startsWith('2001:db8:') || norm === '2001:db8::') return true;
  return false;
}

function isIpLiteral(hostname: string): boolean {
  return /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.includes(':');
}

function isPrivateIp(ip: string): boolean {
  return ip.includes(':') ? isPrivateIpv6(ip) : isPrivateIpv4(ip);
}

/** Valida a URL; lança Error com mensagem em português quando barra. */
export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Link inválido. Confira o endereço copiado.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Use apenas links iniciados por https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Links com usuário e senha embutidos não são permitidos.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Links com porta fora do padrão não são permitidos.');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa') ||
    (!hostname.includes('.') && !hostname.includes(':'))
  ) {
    throw new Error('Endereços locais ou internos não são permitidos.');
  }
  if (isIpLiteral(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('IPs privados ou locais não são permitidos.');
    }
    return parsed;
  }
  // Conferência de DNS quando o runtime oferece: se o nome resolve
  // para IP privado, barra antes de qualquer fetch.
  const resolveDns = denoGlobal()?.resolveDns;
  if (resolveDns) {
    const [v4, v6] = await Promise.allSettled([
      resolveDns(hostname, 'A'),
      resolveDns(hostname, 'AAAA'),
    ]);
    const addresses = [
      ...(v4.status === 'fulfilled' ? v4.value : []),
      ...(v6.status === 'fulfilled' ? v6.value : []),
    ];
    if (addresses.some((address) => isPrivateIp(address))) {
      throw new Error(
        'O endereço informado aponta para uma rede interna não permitida.',
      );
    }
    // Sem nenhum endereço e com erro nos dois: deixa o fetch tentar e
    // falhar com a mensagem dele (o nome pode existir só em outro tipo
    // de registro). IP privado é o que barra aqui.
  }
  return parsed;
}

export interface SafeFetchResult {
  status: number;
  ok: boolean;
  /** Corpo já limitado a 2 MB e decodificado como texto. */
  text: string;
  finalUrl: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function readBodyCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      chunks.push(value.slice(0, value.byteLength - (total - MAX_BODY_BYTES)));
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(
    chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0),
  );
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Faz fetch de uma URL pública validada, seguindo no máximo 3
 * redirecionamentos revalidados, com teto de tempo e de bytes.
 * Devolve status + texto (quem chama decide o que fazer com !ok).
 */
export async function fetchSafePublicUrl(
  rawUrl: string,
  init: { headers?: Record<string, string> } = {},
): Promise<SafeFetchResult> {
  let current = await assertSafePublicUrl(rawUrl);
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  let redirects = 0;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new Error('O site demorou demais para responder.');
    }
    const response = await fetch(current.toString(), {
      method: 'GET',
      headers: init.headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
    });
    const location = response.headers.get('location');
    if (REDIRECT_STATUSES.has(response.status) && location) {
      redirects += 1;
      await response.body?.cancel().catch(() => undefined);
      if (redirects > MAX_REDIRECTS) {
        throw new Error('O link tem redirecionamentos demais.');
      }
      current = await assertSafePublicUrl(
        new URL(location, current).toString(),
      );
      continue;
    }
    const contentType = (response.headers.get('content-type') ?? '')
      .toLowerCase();
    if (
      contentType &&
      !/text\/html|text\/plain|application\/xhtml/.test(contentType)
    ) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Esse link não é uma página de vaga legível.');
    }
    const text = await readBodyCapped(response);
    return {
      status: response.status,
      ok: response.ok,
      text,
      finalUrl: current.toString(),
    };
  }
}

/** HTML -> texto limpo (título + linhas), igual ao servidor antigo. */
export function htmlToCleanText(html: string): { title: string; text: string } {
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
  return { title, text: lines.join('\n').slice(0, 14000) };
}
