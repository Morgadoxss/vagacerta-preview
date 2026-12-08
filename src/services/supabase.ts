/**
 * Cliente do Supabase Auth no navegador — só para enviar e verificar
 * o código de 6 dígitos por e-mail (signInWithOtp / verifyOtp).
 *
 * O navegador busca a configuração no servidor
 * (GET /api/auth/supabase/config): URL do projeto + anon key. A anon
 * key é pública por desenho do Supabase. A service role key nunca
 * vem para o navegador.
 *
 * A sessão do Supabase NÃO é persistida (persistSession: false): o
 * app usa a própria sessão (token HMAC do servidor). Depois de
 * verificar o código, o access_token é enviado ao servidor, que o
 * valida com a service role key e emite a sessão do app — e a sessão
 * local do Supabase é descartada na hora.
 *
 * Sem Supabase configurado no servidor, estas funções lançam ApiError
 * e o login usa o caminho do app (código via SendGrid/SMTP).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ApiError, apiUrl, fetchWithTimeout } from './auth';

interface SupabaseConfig {
  configured: boolean;
  url: string;
  anonKey: string;
}

let configPromise: Promise<SupabaseConfig> | null = null;
let client: SupabaseClient | null = null;

export async function fetchSupabaseConfig(): Promise<SupabaseConfig> {
  if (!configPromise) {
    configPromise = (async () => {
      try {
        const res = await fetchWithTimeout(apiUrl('/api/auth/supabase/config'));
        return (await res.json()) as SupabaseConfig;
      } catch {
        return { configured: false, url: '', anonKey: '' };
      }
    })();
  }
  return configPromise;
}

export async function isSupabaseAuthAvailable(): Promise<boolean> {
  const cfg = await fetchSupabaseConfig();
  return cfg.configured && Boolean(cfg.url) && Boolean(cfg.anonKey);
}

async function getSupabaseClient(): Promise<SupabaseClient> {
  if (client) return client;
  const cfg = await fetchSupabaseConfig();
  if (!cfg.configured || !cfg.url || !cfg.anonKey) {
    throw new ApiError(
      'Login com código pelo Supabase ainda não configurado no servidor.',
    );
  }
  client = createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/**
 * Erros do Supabase Auth chegam em inglês e com detalhes técnicos —
 * traduz para pt-BR o que o usuário pode ver. Erro de limite de
 * envio (429) vira orientação de espera.
 */
export function translateSupabaseError(err: unknown): ApiError {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/rate limit|too many requests|429/i.test(msg)) {
    return new ApiError(
      'Você já pediu vários códigos. Aguarde alguns minutos e tente novamente.',
    );
  }
  if (/expired|expirado/i.test(msg)) {
    return new ApiError('Código expirado. Peça um novo código.');
  }
  if (/invalid|incorrect|token/i.test(msg)) {
    return new ApiError('Código incorreto ou expirado.');
  }
  if (/email.*not.*confirm|not confirmed/i.test(msg)) {
    return new ApiError(
      'Confirme seu e-mail antes de entrar. Verifique a caixa de entrada.',
    );
  }
  if (/user not found|not found/i.test(msg)) {
    return new ApiError('Não há conta com esse e-mail. Crie sua conta.');
  }
  return new ApiError(
    'Não foi possível enviar o código. Verifique a conexão e tente novamente.',
  );
}

/**
 * Pede ao Supabase Auth para enviar o código de 6 dígitos por e-mail.
 * Cria o usuário no Supabase Auth na primeira vez (shouldCreateUser
 * padrão) — o servidor já confirmou antes que a conta existe no app,
 * então nenhum e-mail sem conta no app ganha usuário no Supabase por
 * aqui. O e-mail é enviado pelos servidores do Supabase (HTTPS),
 * não pelo Render.
 */
export async function supabaseSendCode(email: string): Promise<void> {
  const sb = await getSupabaseClient();
  const { error } = await sb.auth.signInWithOtp({ email });
  if (error) throw translateSupabaseError(error);
}

/**
 * Verifica o código no Supabase Auth e devolve o access_token para o
 * servidor validar. A sessão local do Supabase é descartada logo
 * depois — o app usa a própria sessão.
 */
export async function supabaseVerifyCode(
  email: string,
  code: string,
): Promise<string> {
  const sb = await getSupabaseClient();
  const { data, error } = await sb.auth.verifyOtp({
    email,
    token: code,
    type: 'email',
  });
  if (error || !data?.session?.access_token) {
    // Descarta qualquer sessão parcial antes de falhar.
    await sb.auth.signOut().catch(() => undefined);
    throw translateSupabaseError(error ?? new Error('Sem sessão.'));
  }
  const accessToken = data.session.access_token;
  await sb.auth.signOut().catch(() => undefined);
  return accessToken;
}

/** Encerra a sessão local do Supabase (se houver) ao sair do app. */
export async function supabaseSignOut(): Promise<void> {
  if (!client) return;
  await client.auth.signOut().catch(() => undefined);
}
