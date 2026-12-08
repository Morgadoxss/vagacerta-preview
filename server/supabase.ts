/**
 * Supabase Auth como entrega do código por e-mail.
 *
 * Por que Supabase e por que desta forma?
 * No plano gratuito do Render a saída SMTP está bloqueada (todas as
 * tentativas de OTP falharam com "Connection timeout" nas portas 587 e
 * 465, 2026-12-08) e o SendGrid (HTTPS) foi adicionado depois, mas o
 * dono do site preferiu o Supabase. O Supabase Auth envia o e-mail a
 * partir dos servidores do Supabase (HTTPS), então funciona a partir
 * do Render gratuito.
 *
 * Escopo deliberado desta migração (só a entrega do e-mail):
 * - O Supabase Auth SÓ envia e verifica o código
 *   (signInWithOtp / verifyOtp). As senhas continuam guardadas no
 *   banco do app (bcrypt), as sessões continuam as do app (token
 *   HMAC) e os dados continuam no Postgres do Render, separados por
 *   usuário como antes. Migrar a identidade inteira para o Supabase
 *   Auth (tabela users, senhas) está fora deste passo: hashes bcrypt
 *   não podem ser importados para o Supabase Auth, então os usuários
 *   existentes teriam que recriar a senha — não vale a pena agora.
 * - O servidor NUNCA confia no que o navegador diz: quando o
 *   navegador verifica o código no Supabase, ele recebe um
 *   access_token e o envia ao servidor; o servidor valida esse token
 *   com a service role key (auth.getUser) e só então emite a sessão
 *   do app, conferindo que o e-mail do token é o mesmo do login.
 * - A vinculação é por e-mail verificado, igual ao login com Google:
 *   o primeiro login com código via Supabase marca a conta com
 *   auth_provider='supabase' (só um marcador, não muda nada no
 *   acesso). Sem as chaves do Supabase, tudo continua exatamente
 *   como antes (código do app via SendGrid/SMTP).
 *
 * Variáveis (nunca no código; só no .env / Render):
 * - SUPABASE_URL: URL do projeto (https://xxxx.supabase.co).
 * - SUPABASE_ANON_KEY: chave pública (anon) — o navegador a recebe
 *   via GET /api/auth/supabase/config; ela é pública por desenho do
 *   Supabase, não dá acesso a nada sozinha.
 * - SUPABASE_SERVICE_ROLE_KEY: SEGREDO — só no servidor, nunca vai
 *   para o navegador nem para o código. Com ela o servidor valida
 *   tokens de acesso do Supabase.
 *
 * Validade do código: o código do Supabase vale por padrão 1 hora
 * (configurável em Supabase > Authentication > Settings, "Email OTP
 * expiry") e tem o tamanho configurado em "Email OTP length"
 * (8 dígitos neste projeto, 2026-12-08) — por isso a tela aceita de
 * 6 a 8 dígitos no caminho do Supabase. O código do app vale 10
 * minutos e tem 6 dígitos — por isso a resposta do login informa
 * codeValidityMinutes, e a tela mostra o prazo certo.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Validade padrão do código de e-mail do Supabase (1 hora). */
export const SUPABASE_OTP_VALIDITY_MINUTES = 60;

export type AuthProvider = 'supabase' | 'custom';

/**
 * Caminho de autenticação ativo, sem expor nenhum segredo.
 * 'supabase' = o código é enviado e verificado pelo
 * Supabase Auth; 'custom' = o código é o do app (SendGrid/SMTP).
 */
export function getAuthProvider(
  env: NodeJS.ProcessEnv = process.env,
): AuthProvider {
  return isSupabaseConfigured(env) ? 'supabase' : 'custom';
}

export function isSupabaseConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

/** Chave pública (anon) do Supabase, para o navegador. */
export function getSupabaseAnonKey(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.SUPABASE_ANON_KEY?.trim() || '';
}

export function getSupabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.SUPABASE_URL?.trim() || '';
}

let adminClient: SupabaseClient | null = null;

/**
 * Cliente do Supabase com a service role key (só no servidor).
 * Aceita um fetch injetável para testes (o createClient aceita
 * `global.fetch`). Sem configuração, devolve null.
 */
export function getSupabaseAdmin(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: typeof fetch,
): SupabaseClient | null {
  if (!isSupabaseConfigured(env)) return null;
  if (fetchFn) {
    return createClient(getSupabaseUrl(env), env.SUPABASE_SERVICE_ROLE_KEY!.trim(), {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchFn },
    });
  }
  if (!adminClient) {
    adminClient = createClient(
      getSupabaseUrl(env),
      env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
  }
  return adminClient;
}

export interface SupabaseTokenUser {
  id: string;
  email: string;
}

/**
 * Valida um access_token do Supabase Auth (o que o navegador recebe
 * depois de verificar o código) e devolve o usuário dele — ou null se
 * o token for inválido/expirado. A validação é feita pelo servidor do
 * Supabase (auth.getUser), não por decodificação local do JWT.
 * Registra só o domínio do e-mail, nunca o token.
 */
export async function verifySupabaseToken(
  accessToken: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: typeof fetch,
): Promise<SupabaseTokenUser | null> {
  const admin = getSupabaseAdmin(env, fetchFn);
  if (!admin) return null;
  try {
    const { data, error } = await admin.auth.getUser(accessToken);
    if (error || !data?.user?.email) {
      console.error(
        `[auth] Token do Supabase recusado: ${error?.message ?? 'sem usuário'}.`,
      );
      return null;
    }
    return { id: data.user.id, email: data.user.email.trim().toLowerCase() };
  } catch (err) {
    console.error(
      '[auth] Falha ao validar token do Supabase:',
      err instanceof Error ? err.message : 'erro desconhecido',
    );
    return null;
  }
}
