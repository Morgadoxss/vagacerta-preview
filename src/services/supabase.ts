/**
 * Cliente do Supabase Auth no navegador — só para enviar e verificar
 * o código por e-mail (signInWithOtp / verifyOtp).
 *
 * O tamanho do código é o configurado no projeto no Supabase
 * ("Email OTP length" — 6 a 8 dígitos, conforme a configuração do
 * projeto). A tela aceita de 6 a 8 dígitos quando o provedor é o
 * Supabase; o caminho do app (sem Supabase) continua com 6 dígitos
 * e 10 minutos.
 *
 * O navegador busca a configuração no servidor
 * (GET /api/auth/supabase/config): URL do projeto + anon key. A anon
 * key é pública por desenho do Supabase. A service role key nunca
 * vem para o navegador.
 *
 * A sessão do Supabase NÃO é persistida (persistSession: false): o
 * app usa a própria sessão (token HMAC do servidor). Depois de
 * verificar o código, o access_token é enviado ao servidor, que o
 * valida com a service role key e emite a sessão do app.
 *
 * ATENÇÃO — nunca chamar signOut() depois de um verifyOtp com
 * sucesso: o signOut() chama POST /auth/v1/logout, que REVOGA a
 * sessão no Supabase. O servidor depois validaria esse mesmo token
 * com auth.getUser e receberia "Auth session missing!" — foi
 * exatamente o que quebrou login e reset em 2026-12-08 17:10, com
 * o Supabase aceitando o código (POST /verify 200) e o site mesmo
 * assim mostrando "Código incorreto ou expirado". Como
 * persistSession é false, nada fica guardado no navegador: basta
 * descartar a referência ao cliente em memória (client = null), sem
 * revogar nada no servidor. O signOut() só é permitido no caminho
 * de ERRO (não há sessão válida para revogar) e no logout explícito
 * do app (useAuth.signOut, depois que a sessão do app já existe).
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
 * Pede ao Supabase Auth para enviar o código por e-mail. Cria o
 * usuário no Supabase Auth na primeira vez (shouldCreateUser
 * padrão) — o servidor já confirmou antes que a conta existe no app,
 * então nenhum e-mail sem conta no app ganha usuário no Supabase por
 * aqui. O e-mail é enviado pelos servidores do Supabase (HTTPS),
 * não pelo Render. O código tem o tamanho configurado no projeto
 * ("Email OTP length" — 6 a 8 dígitos) e vale 1 hora.
 */
export async function supabaseSendCode(email: string): Promise<void> {
  const sb = await getSupabaseClient();
  const { error } = await sb.auth.signInWithOtp({ email });
  if (error) throw translateSupabaseError(error);
}

/**
 * Tipos de verificação do Supabase Auth (GoTrue):
 * - 'email': código enviado por signInWithOtp — é o tipo documentado
 *   para o login com código. Usado no fluxo de login.
 * - 'recovery': código de redefinição de senha — os logs do Auth do
 *   projeto mostram os OTPs do fluxo de reset como 'recovery'
 *   ("User recovery requested"). Usado no fluxo de redefinir a senha.
 *
 * Os dois fluxos pedem o código do mesmo jeito (signInWithOtp), então
 * o tipo real pode variar conforme a configuração do projeto. Por
 * isso, se o tipo principal falhar com expirado/inválido, tenta uma
 * vez o outro tipo antes de desistir — uma tentativa falha não consome
 * o código, só a verificação bem-sucedida invalida ele. Erros que não
 * são de código (ex.: limite de envio) não tentam de novo.
 */
export type SupabaseOtpType = 'email' | 'recovery';

function isOtpMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /expired|invalid|incorrect|token/i.test(msg);
}

/**
 * Verifica o código no Supabase Auth e devolve o access_token para o
 * servidor validar. NÃO chama signOut() no caminho de sucesso: o
 * signOut() revoga a sessão no Supabase (POST /auth/v1/logout) e o
 * servidor depois recusaria esse mesmo token com "Auth session
 * missing!" — ver o comentário no topo do arquivo. Como
 * persistSession é false, basta descartar a referência ao cliente
 * em memória (client = null). No caminho de erro não há sessão
 * válida, então o signOut() continua lá (não revoga nada).
 */
export async function supabaseVerifyCode(
  email: string,
  code: string,
  type: SupabaseOtpType = 'email',
): Promise<string> {
  const sb = await getSupabaseClient();
  const fallback: SupabaseOtpType = type === 'email' ? 'recovery' : 'email';
  let lastError: unknown = null;
  for (const attemptType of [type, fallback]) {
    const { data, error } = await sb.auth.verifyOtp({
      email,
      token: code,
      type: attemptType,
    });
    if (!error && data?.session?.access_token) {
      const accessToken = data.session.access_token;
      // NÃO revogar: signOut() aqui apagaria a sessão no Supabase e
      // o servidor recusaria este token no getUser. Só descarta a
      // referência em memória; persistSession: false já garante que
      // nada fica guardado no navegador.
      client = null;
      return accessToken;
    }
    lastError = error ?? new Error('Sem sessão.');
    // Só vale tentar o outro tipo se o erro for de código
    // expirado/inválido — qualquer outro erro desiste na hora.
    if (!isOtpMismatchError(lastError)) break;
  }
  // Descarta qualquer sessão parcial antes de falhar.
  await sb.auth.signOut().catch(() => undefined);
  throw translateSupabaseError(lastError);
}

/** Encerra a sessão local do Supabase (se houver) ao sair do app. */
export async function supabaseSignOut(): Promise<void> {
  if (!client) return;
  await client.auth.signOut().catch(() => undefined);
}
