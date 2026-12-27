/**
 * Busca segura de URLs públicas informadas pelo usuário (ex.: link de uma
 * vaga). Protege contra SSRF:
 * - só http(s), sem localhost / redes internas / IPs privados (validação
 *   por DNS no momento da checagem);
 * - redirecionamentos NÃO são seguidos às cegas: o fetch usa
 *   redirect: 'manual' e cada destino de Location é revalidado com
 *   assertSafePublicUrl antes de seguir (máx. 3 redirecionamentos).
 *
 * Risco residual conhecido: TOCTOU de DNS — o hostname é validado e o
 * fetch resolve o DNS novamente; um DNS malicioso poderia trocar o IP
 * entre as duas resoluções. Mitigado em parte pela revalidação a cada
 * redirecionamento; não há pin de IP nesta implementação.
 */
import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 8000;

function stripIpv6Brackets(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseMappedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase();
  const dotted = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted && net.isIPv4(dotted[1])) return dotted[1];
  const hex = lower.match(/^(?:::ffff:|(?:0+:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isPrivateIpv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIp(rawIp: string): boolean {
  const ip = stripIpv6Brackets(rawIp);
  if (net.isIPv4(ip)) {
    return isPrivateIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    const mapped = parseMappedIpv4(ip);
    if (mapped) return isPrivateIpv4(mapped);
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

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Use apenas links iniciados por http:// ou https://.');
  }
  const hostname = stripIpv6Brackets(parsed.hostname);
  if (
    !hostname ||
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

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Faz fetch de uma URL pública validada, seguindo no máximo
 * MAX_REDIRECTS redirecionamentos — cada destino é revalidado antes de
 * seguir. Devolve a resposta final (o chamador verifica response.ok).
 */
export async function fetchSafePublicUrl(
  rawUrl: string,
  init: RequestInit = {},
): Promise<Response> {
  let current = await assertSafePublicUrl(rawUrl);
  let redirects = 0;
  for (;;) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        ...init,
        signal: controller.signal,
        redirect: 'manual',
      });
    } finally {
      clearTimeout(timeout);
    }
    const location = response.headers.get('location');
    if (REDIRECT_STATUSES.has(response.status) && location) {
      redirects += 1;
      if (redirects > MAX_REDIRECTS) {
        throw new Error('O link tem redirecionamentos demais.');
      }
      // Revalida o destino do redirecionamento (relativo ou absoluto)
      // antes de seguir — é aqui que o bypass de SSRF por 302 morria.
      current = await assertSafePublicUrl(new URL(location, current).toString());
      continue;
    }
    return response;
  }
}
