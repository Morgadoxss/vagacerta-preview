/**
 * Clientes Supabase e autenticação das Edge Functions.
 *
 * Regras de segurança (valem para todas as funções):
 * 1. O usuário é sempre o dono do JWT recebido — nunca um userId vindo
 *    do corpo da requisição.
 * 2. A identidade é confirmada com `auth.getUser()` usando a chave
 *    publishable + o Authorization recebido. O `verify_jwt = true` da
 *    plataforma sozinho não basta (ele aceita também a chave pública).
 * 3. O cliente com a secret key (que ignora RLS) só é criado DEPOIS da
 *    checagem de identidade — e, no painel do dono, depois da checagem
 *    de e-mail. A secret key é injetada pelo Supabase no ambiente da
 *    função; ela nunca vai para o navegador nem para este repositório.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import { envValue } from './env.ts';

/**
 * As chaves injetadas pelo Supabase mudaram de formato ao longo do
 * tempo: hoje são SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS (um
 * JSON com as chaves do projeto); projetos antigos têm
 * SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY. Aceitamos todos os
 * formatos para a função funcionar em qualquer um deles.
 */
function injectedKey(names: string[]): string {
  for (const name of names) {
    const raw = envValue(name);
    if (!raw) continue;
    if (!raw.startsWith('{') && !raw.startsWith('[')) return raw;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const first = parsed.find((v) => typeof v === 'string' && v);
        if (typeof first === 'string') return first;
      } else if (parsed && typeof parsed === 'object') {
        // Formato de dicionário JSON (chave "default") ou parecido:
        // prefere a chave "default", senão a primeira string.
        const record = parsed as Record<string, unknown>;
        if (typeof record.default === 'string' && record.default) {
          return record.default;
        }
        const first = Object.values(record).find(
          (v) => typeof v === 'string' && v,
        );
        if (typeof first === 'string') return first;
      }
    } catch {
      // Não era JSON: trata como a própria chave.
      return raw;
    }
  }
  return '';
}

export function supabaseUrl(): string {
  return envValue('SUPABASE_URL');
}

function publishableKey(): string {
  return injectedKey([
    'SUPABASE_PUBLISHABLE_KEYS',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_ANON_KEY',
  ]);
}

function secretKey(): string {
  return injectedKey([
    'SUPABASE_SECRET_KEYS',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
}

const CLIENT_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

/** Cliente comum (publishable) agindo como o usuário do JWT. */
export function userClient(req: Request): SupabaseClient {
  return createClient(supabaseUrl(), publishableKey(), {
    ...CLIENT_OPTIONS,
    global: {
      headers: {
        Authorization: req.headers.get('authorization') ?? '',
      },
    },
  });
}

/**
 * Cliente privilegiado (secret key, ignora RLS). Só chamar depois de
 * confirmar quem está pedindo — ver as regras no topo do arquivo.
 */
export function adminClient(): SupabaseClient {
  return createClient(supabaseUrl(), secretKey(), CLIENT_OPTIONS);
}

export interface AuthedUser {
  id: string;
  email: string;
}

/**
 * Confirma o usuário do JWT. Devolve null sem sessão válida (quem
 * chama responde 401). Nunca decodifica o JWT na mão: quem valida a
 * assinatura é o Supabase Auth.
 */
export async function requireUser(req: Request): Promise<AuthedUser | null> {
  const authorization = req.headers.get('authorization') ?? '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token || token === authorization.trim()) return null;
  try {
    // Token explícito: não depende de sessão guardada no cliente.
    const { data, error } = await userClient(req).auth.getUser(token);
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: (data.user.email ?? '').trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}

/**
 * O usuário é o dono do site? Compara o e-mail do token com o secret
 * ADMIN_EMAIL (cadastrado no painel). Sem o secret, ninguém é dono —
 * falha fechada, nunca aberta.
 */
export function isAdminUser(user: AuthedUser): boolean {
  const adminEmail = envValue('ADMIN_EMAIL').toLowerCase();
  return Boolean(adminEmail) && user.email === adminEmail;
}

/** Comparação em tempo constante (segredo do cron, por exemplo). */
export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  // Compara sempre o mesmo número de bytes: o tamanho do segredo não
  // vaza pelo tempo de resposta.
  const length = Math.max(bytesA.length, bytesB.length, 1);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < length; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}
