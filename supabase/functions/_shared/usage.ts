/**
 * Limites diários anti-abuso (tabela vagacerta_ai_usage).
 *
 * A chave automática do Gemini é o recurso escasso: sem limite,
 * qualquer conta gratuita viraria um proxy grátis da chave do dono.
 * Os tetos contam SOMENTE o uso da chave do servidor — quem usa a
 * própria chave pessoal gasta a própria cota e não entra na conta.
 *
 * O incremento é atômico no banco (função vagacerta_consume_usage da
 * migration): duas chamadas paralelas da mesma conta não furam o teto.
 * Conta-se ANTES de chamar o Gemini e não se estorna em erro — mais
 * simples e anti-abuso; os tetos têm folga para 1–2 falhas.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

/** Operações de IA com a chave do servidor, por usuário/dia. */
export const AI_DAILY_LIMIT_PER_USER = 30;
/** Teto global de IA com a chave do servidor (todos os usuários/dia). */
export const AI_DAILY_LIMIT_GLOBAL = 300;
/** Testes da chave do servidor por usuário/dia. */
export const TEST_KEY_DAILY_LIMIT_PER_USER = 5;
/** Buscas de vagas por usuário/dia. */
export const JOB_SEARCH_DAILY_LIMIT_PER_USER = 60;

export type UsageKind = 'ai' | 'test-key' | 'job-search';

export interface UsageDecision {
  allowed: boolean;
  /** 'user' = teto da conta; 'global' = teto de todo mundo. */
  blockedBy?: 'user' | 'global';
  userCalls: number;
  globalCalls: number;
}

/** Erro lançado quando o teto diário já foi atingido. */
export class UsageLimitError extends Error {
  readonly code = 'AI_RATE_LIMIT';
  readonly blockedBy: 'user' | 'global';
  constructor(message: string, blockedBy: 'user' | 'global') {
    super(message);
    this.name = 'UsageLimitError';
    this.blockedBy = blockedBy;
  }
}

const LIMITS: Record<
  UsageKind,
  { perUser: number; global: number | null; userMessage: string }
> = {
  ai: {
    perUser: AI_DAILY_LIMIT_PER_USER,
    global: AI_DAILY_LIMIT_GLOBAL,
    userMessage:
      'Você atingiu o limite diário da IA automática do site. Continue no Modo Local ou configure sua própria chave do Gemini em "Configurar IA" — amanhã o limite renova.',
  },
  'test-key': {
    perUser: TEST_KEY_DAILY_LIMIT_PER_USER,
    global: AI_DAILY_LIMIT_GLOBAL,
    userMessage:
      'Você já testou a chave automática várias vezes hoje. Tente de novo amanhã ou teste uma chave pessoal.',
  },
  'job-search': {
    perUser: JOB_SEARCH_DAILY_LIMIT_PER_USER,
    global: null,
    userMessage:
      'Você atingiu o limite diário de buscas de vagas. Suas vagas salvas e alertas continuam valendo — amanhã o limite renova.',
  },
};

/** Janela dos tetos: 1 dia (window_start da tabela é o início dela). */
const WINDOW_SECONDS = 24 * 60 * 60;
/** Identidade do teto de todo mundo (bucket = tipo de uso). */
const GLOBAL_IDENTITY = 'global';

interface ConsumeRow {
  allowed?: boolean;
  used_count?: number;
  usage_limit?: number;
  resets_at?: string;
}

/**
 * Reserva 1 uso de um teto chamando a função do banco
 * vagacerta_consume_usage(p_identity, p_bucket, p_window_seconds,
 * p_limit) — assinatura da migration. Devolve null se o banco de
 * uso estiver indisponível.
 */
async function consumeBucket(
  admin: SupabaseClient,
  identity: string,
  kind: UsageKind,
  limit: number,
): Promise<ConsumeRow | null> {
  const { data, error } = await admin.rpc('vagacerta_consume_usage', {
    p_identity: identity,
    p_bucket: kind,
    p_window_seconds: WINDOW_SECONDS,
    p_limit: limit,
  });
  if (error || !data) {
    console.error(
      `[usage] Falha ao registrar uso (${kind}, identidade ${identity === GLOBAL_IDENTITY ? 'global' : 'usuário'}): ${error?.message ?? 'sem resposta'}`,
    );
    return null;
  }
  return (Array.isArray(data) ? data[0] : data) as ConsumeRow;
}

/**
 * Reserva 1 uso do teto do usuário e, quando houver, do teto global
 * (duas identidades no mesmo bucket: o id do usuário e 'global').
 * O teto do usuário é conferido primeiro: tentativa de conta já no
 * limite não drena o teto de todo mundo. Se o banco de uso estiver
 * indisponível, falha FECHADA para a chave do servidor
 * (allowed=false): é melhor o usuário cair para o Modo Local do que
 * a chave do dono ficar sem trava. Quem usa chave pessoal nem passa
 * por aqui.
 */
export async function consumeUsage(
  admin: SupabaseClient,
  userId: string,
  kind: UsageKind,
): Promise<UsageDecision> {
  const limits = LIMITS[kind];
  const userRow = await consumeBucket(admin, userId, kind, limits.perUser);
  if (!userRow) {
    return { allowed: false, blockedBy: 'global', userCalls: 0, globalCalls: 0 };
  }
  const userCalls = Number(userRow.used_count ?? 0);
  if (!userRow.allowed) {
    return { allowed: false, blockedBy: 'user', userCalls, globalCalls: 0 };
  }
  if (limits.global === null) {
    return { allowed: true, userCalls, globalCalls: 0 };
  }
  const globalRow = await consumeBucket(
    admin,
    GLOBAL_IDENTITY,
    kind,
    limits.global,
  );
  if (!globalRow) {
    return { allowed: false, blockedBy: 'global', userCalls, globalCalls: 0 };
  }
  const globalCalls = Number(globalRow.used_count ?? 0);
  if (!globalRow.allowed) {
    return { allowed: false, blockedBy: 'global', userCalls, globalCalls };
  }
  return { allowed: true, userCalls, globalCalls };
}

/** Como consumeUsage, mas lança UsageLimitError quando bloqueado. */
export async function consumeUsageOrThrow(
  admin: SupabaseClient,
  userId: string,
  kind: UsageKind,
): Promise<void> {
  const decision = await consumeUsage(admin, userId, kind);
  if (decision.allowed) return;
  const message =
    decision.blockedBy === 'global' && kind !== 'job-search'
      ? 'A IA automática do site atingiu o limite de hoje para todo mundo. Continue no Modo Local ou configure sua própria chave do Gemini em "Configurar IA".'
      : LIMITS[kind].userMessage;
  throw new UsageLimitError(message, decision.blockedBy ?? 'user');
}
