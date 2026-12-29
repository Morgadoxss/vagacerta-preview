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
import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { ApiError, apiUrl, fetchWithTimeout, type AuthUserClient } from './auth';

const viteEnv =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});

/**
 * Configuração pública do projeto Supabase usada quando o app roda em modo
 * estático (GitHub Pages) ou quando o backend Express local não está ativo.
 * A chave publishable é pública por desenho do Supabase; a tabela
 * `public.vagacerta_user_data` é protegida por RLS (`auth.uid() = user_id`)
 * com acesso `anon` revogado. Nenhuma service_role/secret key entra aqui.
 */
export const CLOUD_SUPABASE_URL =
  viteEnv.VITE_SUPABASE_URL?.trim() || 'https://igyzounaknumtjqaxhjj.supabase.co';
export const CLOUD_SUPABASE_PUBLISHABLE_KEY =
  viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  'sb_publishable_qgJFyQ2JhUTzqp_tbLfuEQ_L8IlF6ax';

export const CLOUD_USER_DATA_TABLE = 'vagacerta_user_data';

let cloudClient: SupabaseClient | null = null;

function getCloudSupabaseClient(): SupabaseClient {
  if (!cloudClient) {
    cloudClient = createClient(CLOUD_SUPABASE_URL, CLOUD_SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cloudClient;
}

function getEmailRedirectUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}${window.location.pathname}`;
}

/**
 * E-mail da conta dona do site. Serve só para mostrar a aba "Usuários"
 * e o selo "dono" para a pessoa certa: nenhum dado de outro usuário é
 * liberado por isto — a proteção real é o RLS no Postgres (cada conta
 * só lê a própria linha) e a listagem de usuários exige a função de
 * servidor com service role (ver supabase/functions/admin).
 */
export const OWNER_EMAIL = 'guibroggio@gmail.com';

function mapSupabaseSessionUser(session: Session): AuthUserClient {
  const email = session.user.email ?? '';
  return {
    id: session.user.id,
    email,
    isAdmin: email.trim().toLowerCase() === OWNER_EMAIL,
  };
}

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
  if (/invalid login credentials|invalid credentials/i.test(msg)) {
    return new ApiError('E-mail ou senha incorretos.');
  }
  if (/user already registered|already exists|email already/i.test(msg)) {
    return new ApiError(
      'Este e-mail já tem conta. Tente entrar ou recuperar a senha.',
    );
  }
  if (/password should be at least|weak password|password.*characters/i.test(msg)) {
    return new ApiError('A senha deve ter pelo menos 8 caracteres.');
  }
  if (/new password should be different/i.test(msg)) {
    return new ApiError('A nova senha precisa ser diferente da atual.');
  }
  if (/unable to validate email|invalid email/i.test(msg)) {
    return new ApiError('Informe um endereço de e-mail válido.');
  }
  if (/signup is disabled|signups not allowed/i.test(msg)) {
    return new ApiError('O cadastro de novas contas está desativado no momento.');
  }
  if (/rate limit|too many requests|429/i.test(msg)) {
    return new ApiError(
      'Você fez várias tentativas seguidas. Aguarde alguns minutos e tente novamente.',
    );
  }
  if (/expired|expirado/i.test(msg)) {
    return new ApiError('Código ou link expirado. Solicite um novo.');
  }
  if (/invalid|incorrect|token/i.test(msg)) {
    return new ApiError('Código incorreto ou expirado.');
  }
  if (/email.*not.*confirm|not confirmed/i.test(msg)) {
    return new ApiError(
      'Confirme seu e-mail antes de entrar. Verifique a caixa de entrada (e o spam).',
    );
  }
  if (/user not found|not found/i.test(msg)) {
    return new ApiError('Não há conta com esse e-mail. Crie sua conta.');
  }
  if (/failed to fetch|network|timeout/i.test(msg)) {
    return new ApiError(
      'Não foi possível conectar ao serviço de autenticação. Verifique sua internet e tente novamente.',
    );
  }
  return new ApiError(
    'Não foi possível concluir a autenticação. Verifique os dados e tente novamente.',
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

// ===========================================================================
// Modo estático / nuvem direta via Supabase Auth + Postgres RLS
// (usado no GitHub Pages ou quando o backend Express local não responde)
// ===========================================================================

export interface CloudAuthSession {
  user: AuthUserClient;
  token: string;
}

export interface CloudSignUpResult {
  user: AuthUserClient | null;
  token: string | null;
  needsEmailConfirmation: boolean;
  alreadyExistsHint: boolean;
  message: string;
}

export async function cloudGetSession(): Promise<CloudAuthSession | null> {
  const sb = getCloudSupabaseClient();
  const { data, error } = await sb.auth.getSession();
  if (error || !data.session) return null;
  return {
    user: mapSupabaseSessionUser(data.session),
    token: data.session.access_token,
  };
}

export function cloudOnAuthStateChange(
  callback: (event: AuthChangeEvent, session: CloudAuthSession | null) => void,
): () => void {
  const sb = getCloudSupabaseClient();
  const { data } = sb.auth.onAuthStateChange((event, session) => {
    callback(
      event,
      session
        ? { user: mapSupabaseSessionUser(session), token: session.access_token }
        : null,
    );
  });
  return () => data.subscription.unsubscribe();
}

export async function cloudSignInWithPassword(
  email: string,
  password: string,
): Promise<CloudAuthSession> {
  const sb = getCloudSupabaseClient();
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw translateSupabaseError(error);
  if (!data.session) {
    throw new ApiError(
      'Confirme seu e-mail antes de entrar. Verifique a caixa de entrada (e o spam).',
    );
  }
  return {
    user: mapSupabaseSessionUser(data.session),
    token: data.session.access_token,
  };
}

export async function cloudSignUp(
  email: string,
  password: string,
): Promise<CloudSignUpResult> {
  const cleanEmail = email.trim();
  const sb = getCloudSupabaseClient();
  const { data, error } = await sb.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      emailRedirectTo: getEmailRedirectUrl(),
    },
  });
  if (error) throw translateSupabaseError(error);

  if (data.session) {
    return {
      user: mapSupabaseSessionUser(data.session),
      token: data.session.access_token,
      needsEmailConfirmation: false,
      alreadyExistsHint: false,
      message: 'Conta criada e conectada com sucesso!',
    };
  }

  const identities = data.user?.identities;
  if (Array.isArray(identities) && identities.length === 0) {
    return {
      user: null,
      token: null,
      needsEmailConfirmation: true,
      alreadyExistsHint: true,
      message:
        'Se esse e-mail ainda não estiver cadastrado, enviamos um link de confirmação. Se já tiver conta, tente entrar ou recuperar a senha.',
    };
  }

  return {
    user: null,
    token: null,
    needsEmailConfirmation: true,
    alreadyExistsHint: false,
    message: `Conta criada! Enviamos um link de confirmação para ${cleanEmail}. Abra seu e-mail (confira também o spam) e clique no link antes de entrar.`,
  };
}

export async function cloudRequestPasswordReset(
  email: string,
): Promise<{ message: string }> {
  const cleanEmail = email.trim();
  const sb = getCloudSupabaseClient();
  const { error } = await sb.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: getEmailRedirectUrl(),
  });
  if (error) throw translateSupabaseError(error);
  return {
    message:
      `Se houver uma conta para ${cleanEmail} nesta versão do VagaCerta, ` +
      'enviamos um link de redefinição para o seu e-mail — confira a ' +
      'caixa de entrada e o spam. Se nada chegar em alguns minutos, ' +
      'provavelmente esse e-mail ainda não tem conta aqui (contas da ' +
      'versão antiga do site não vieram automaticamente): crie sua ' +
      'conta com o mesmo e-mail no botão abaixo.',
  };
}

export async function cloudUpdatePassword(newPassword: string): Promise<void> {
  const sb = getCloudSupabaseClient();
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) throw translateSupabaseError(error);
}

export async function cloudSignOut(): Promise<void> {
  const sb = getCloudSupabaseClient();
  await sb.auth.signOut().catch(() => undefined);
}

export interface CloudUserDataPayload {
  resume: Record<string, unknown>;
  adaptedResumes: unknown[];
  coverLetters: unknown[];
  applications: unknown[];
  savedJobs?: unknown[];
  alerts?: unknown[];
  aiSettings?: {
    model?: string;
    apiKey?: '';
  };
}

/**
 * Remove qualquer chave secreta do Gemini antes de enviar o estado à nuvem.
 * A chave pessoal fica exclusivamente no localStorage do navegador.
 */
export function stripSecretsFromCloudPayload(
  payload: CloudUserDataPayload,
): CloudUserDataPayload {
  const clean: CloudUserDataPayload = {
    resume: payload.resume ?? {},
    adaptedResumes: Array.isArray(payload.adaptedResumes) ? payload.adaptedResumes : [],
    coverLetters: Array.isArray(payload.coverLetters) ? payload.coverLetters : [],
    applications: Array.isArray(payload.applications) ? payload.applications : [],
    ...(Array.isArray(payload.savedJobs) ? { savedJobs: payload.savedJobs } : {}),
    ...(Array.isArray(payload.alerts) ? { alerts: payload.alerts } : {}),
  };
  if (payload.aiSettings?.model) {
    clean.aiSettings = { model: payload.aiSettings.model, apiKey: '' };
  }
  return clean;
}

function translateSupabaseDataError(err: unknown): ApiError {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/jwt|session|auth|401/i.test(msg)) {
    return new ApiError(
      'Sua sessão expirou. Entre novamente para sincronizar seus dados na nuvem.',
    );
  }
  return new ApiError(
    'Não foi possível sincronizar seus dados na nuvem agora. Eles continuam salvos neste navegador.',
  );
}

export async function loadCloudUserData(
  userId: string,
): Promise<CloudUserDataPayload | null> {
  const sb = getCloudSupabaseClient();
  const { data, error } = await sb
    .from(CLOUD_USER_DATA_TABLE)
    .select('payload')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw translateSupabaseDataError(error);
  const raw = data?.payload;
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CloudUserDataPayload>;
  return {
    resume: obj.resume && typeof obj.resume === 'object' ? obj.resume : {},
    adaptedResumes: Array.isArray(obj.adaptedResumes) ? obj.adaptedResumes : [],
    coverLetters: Array.isArray(obj.coverLetters) ? obj.coverLetters : [],
    applications: Array.isArray(obj.applications) ? obj.applications : [],
    savedJobs: Array.isArray(obj.savedJobs) ? obj.savedJobs : [],
    alerts: Array.isArray(obj.alerts) ? obj.alerts : [],
    ...(obj.aiSettings?.model
      ? { aiSettings: { model: obj.aiSettings.model, apiKey: '' } }
      : {}),
  };
}

export async function saveCloudUserData(
  userId: string,
  payload: CloudUserDataPayload,
): Promise<{ ok: boolean; updatedAt: string }> {
  const sb = getCloudSupabaseClient();
  const updatedAt = new Date().toISOString();
  const cleanPayload = stripSecretsFromCloudPayload(payload);
  const { error } = await sb
    .from(CLOUD_USER_DATA_TABLE)
    .upsert(
      {
        user_id: userId,
        payload: cleanPayload,
        updated_at: updatedAt,
      },
      { onConflict: 'user_id' },
    );
  if (error) throw translateSupabaseDataError(error);
  return { ok: true, updatedAt };
}

// ===========================================================================
// Edge Functions (substituem o servidor antigo sem depender dele)
// ===========================================================================

/**
 * Chama uma Edge Function do projeto Supabase com a sessão do usuário.
 * Se a função ainda não foi publicada (ou falhar), lança ApiError e quem
 * chama cai para o comportamento local — o site nunca quebra por isso.
 */
export async function invokeEdgeFunction<T>(
  name: string,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): Promise<T> {
  const sb = getCloudSupabaseClient();
  const { data, error } = await sb.functions.invoke(name, {
    body,
    ...(headers ? { headers } : {}),
  });
  if (error) {
    // Erro HTTP da função: tenta aproveitar a mensagem em pt-BR dela.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const payload = (await ctx.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (payload?.error) throw new ApiError(payload.error);
    }
    throw new ApiError('Serviço na nuvem indisponível no momento.');
  }
  return data as T;
}

/** IA automática na nuvem (chave do site) com fallback para a chave pessoal. */
export async function cloudAiAction<T>(
  action: string,
  payload: Record<string, unknown>,
  aiSettings: { apiKey: string; model: string },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (aiSettings.apiKey.trim()) {
    headers['x-gemini-api-key'] = aiSettings.apiKey.trim();
  }
  if (aiSettings.model) headers['x-gemini-model'] = aiSettings.model;
  return invokeEdgeFunction<T>('ai', { action, ...payload }, headers);
}

/** Busca/detalhes de vagas na nuvem (portais brasileiros). */
export async function cloudJobsAction<T>(
  action: string,
  payload: Record<string, unknown>,
  aiSettings?: { apiKey: string; model: string },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (aiSettings?.apiKey.trim()) {
    headers['x-gemini-api-key'] = aiSettings.apiKey.trim();
  }
  if (aiSettings?.model) headers['x-gemini-model'] = aiSettings.model;
  return invokeEdgeFunction<T>('jobs', { action, ...payload }, headers);
}

export interface CloudAdminUserRow {
  id: string;
  email: string;
  isAdmin: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  hasResume: boolean;
  adaptedCount: number;
  lettersCount: number;
  applicationsCount: number;
  savedJobsCount?: number;
  alertsCount?: number;
  activeAlertsCount?: number;
}

export async function cloudAdminUsers(): Promise<{
  users: CloudAdminUserRow[];
}> {
  return invokeEdgeFunction('admin', { action: 'users' });
}

export async function cloudAdminStats(): Promise<{
  totalUsers: number;
  loginsLast7Days: number;
  usersWithData: number;
}> {
  return invokeEdgeFunction('admin', { action: 'stats' });
}

/** Verifica os alertas do próprio usuário (ou de todos, se for o dono). */
export async function cloudCheckAlerts(
  scope: 'mine' | 'all' = 'mine',
): Promise<{ message: string }> {
  return invokeEdgeFunction('alerts-check', { scope });
}
