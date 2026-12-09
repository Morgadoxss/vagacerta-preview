/**
 * Aprendizado leve por conta: o feed vazio (sem busca digitada) mostra mais
 * vagas do que a pessoa mais busca/clica — qualquer termo, nunca um termo
 * fixo no código. O histórico fica SÓ no navegador daquela conta
 * (chave por conta, como o tour) e nunca é enviado a ninguém nem mostrado
 * para outra pessoa. Só usa buscas e cliques reais daquela conta.
 *
 * Uso: npx tsx scripts/test-jobs-sources.mts
 */
import type { ExternalJob } from '@shared/types';

export const SEARCH_HISTORY_KEY = 'vc-search-history-v1';

export function searchHistoryKey(storageKey: string): string {
  // Uma chave por conta: trocar de conta nunca herda o aprendizado da outra.
  return `${SEARCH_HISTORY_KEY}:${storageKey}`;
}

export interface HistoryTerm {
  /** Termo normalizado (minúsculo, sem acento). */
  term: string;
  count: number;
  lastAt: number;
}

export interface SearchHistory {
  /** Termos buscados no formulário (peso base 1 por busca). */
  searches: HistoryTerm[];
  /** Palavras de títulos de vagas clicadas/salvas (peso base 0,5 por clique). */
  words: HistoryTerm[];
}

export const EMPTY_HISTORY: SearchHistory = { searches: [], words: [] };

const MAX_TERMS = 30;
const MAX_WORDS = 60;

type MiniStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function defaultStorage(): MiniStorage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

/** Minúsculo, sem acento, espaços colapsados. */
export function normalizeSearchText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'para', 'com', 'em', 'por', 'ao', 'aos',
  'e', 'o', 'a', 'os', 'as', 'que', 'se', 'um', 'uma', 'uns', 'umas', 'na',
  'no', 'nas', 'nos', 'vaga', 'vagas', 'emprego', 'empregos', 'trabalho',
  'area', 'areas', 'novo', 'nova', 'empresa', 'presencial', 'remoto',
  'remota', 'hibrido', 'hibrida', 'integral', 'meio', 'periodo', 'turno',
]);

/** Palavras relevantes de um título de vaga (para aprender com cliques). */
export function titleWords(title: string): string[] {
  return normalizeSearchText(title)
    .split(' ')
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

function upsert(
  list: HistoryTerm[],
  term: string,
  now: number,
  max: number,
): HistoryTerm[] {
  const found = list.find((t) => t.term === term);
  if (found) {
    found.count += 1;
    found.lastAt = now;
  } else {
    list.push({ term, count: 1, lastAt: now });
  }
  // Mantém só os termos de maior peso (contagem recente pesa mais).
  return list
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .slice(0, max);
}

export function loadSearchHistory(
  storageKey: string,
  storage: MiniStorage | undefined = defaultStorage(),
): SearchHistory {
  try {
    const raw = storage?.getItem(searchHistoryKey(storageKey));
    if (!raw) return { searches: [], words: [] };
    const parsed = JSON.parse(raw) as SearchHistory;
    if (!parsed || !Array.isArray(parsed.searches) || !Array.isArray(parsed.words)) {
      return { searches: [], words: [] };
    }
    return {
      searches: parsed.searches.filter((t) => t && typeof t.term === 'string'),
      words: parsed.words.filter((t) => t && typeof t.term === 'string'),
    };
  } catch {
    return { searches: [], words: [] };
  }
}

function saveSearchHistory(
  storageKey: string,
  history: SearchHistory,
  storage: MiniStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(searchHistoryKey(storageKey), JSON.stringify(history));
  } catch {
    // ignorar indisponibilidade de storage
  }
}

/** Registra uma busca manual (formulário ou sugestão). Termo curto é ignorado. */
export function recordSearch(
  storageKey: string,
  term: string,
  now: number = Date.now(),
  storage: MiniStorage | undefined = defaultStorage(),
): SearchHistory {
  const clean = normalizeSearchText(term);
  if (clean.length < 2) return loadSearchHistory(storageKey, storage);
  const history = loadSearchHistory(storageKey, storage);
  history.searches = upsert(history.searches, clean, now, MAX_TERMS);
  saveSearchHistory(storageKey, history, storage);
  return history;
}

/**
 * Registra interesse numa vaga clicada/salva/adaptada: as palavras do
 * título viram sinais fracos (peso 0,5) — a busca digitada continua sendo
 * o sinal forte.
 */
export function recordJobInterest(
  storageKey: string,
  job: Pick<ExternalJob, 'title'>,
  now: number = Date.now(),
  storage: MiniStorage | undefined = defaultStorage(),
): SearchHistory {
  const words = titleWords(job.title || '');
  if (words.length === 0) return loadSearchHistory(storageKey, storage);
  const history = loadSearchHistory(storageKey, storage);
  for (const word of words) {
    history.words = upsert(history.words, word, now, MAX_WORDS);
  }
  saveSearchHistory(storageKey, history, storage);
  return history;
}

/** Apaga todo o aprendizado desta conta (botão "Esquecer o que eu busco"). */
export function clearSearchHistory(
  storageKey: string,
  storage: MiniStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.removeItem(searchHistoryKey(storageKey));
  } catch {
    // ignorar indisponibilidade de storage
  }
}

export function hasSearchHistory(history: SearchHistory): boolean {
  return history.searches.length > 0 || history.words.length > 0;
}

/**
 * Peso de um termo: contagem com decaimento por recência (7 dias = cheio,
 * 30 dias = 0,6, mais velho = 0,3) vezes o peso base (busca = 1, clique = 0,5).
 */
export function termWeight(
  entry: HistoryTerm,
  baseWeight: number,
  now: number = Date.now(),
): number {
  const ageDays = Math.max(0, (now - entry.lastAt) / 86_400_000);
  const recency = ageDays <= 7 ? 1 : ageDays <= 30 ? 0.6 : 0.3;
  return entry.count * recency * baseWeight;
}

/** Termos de maior peso, para a notinha discreta ("mais de X porque..."). */
export function topInterestTerms(
  history: SearchHistory,
  limit = 2,
  now: number = Date.now(),
): string[] {
  const scored = history.searches.map((t) => ({
    term: t.term,
    weight: termWeight(t, 1, now),
  }));
  return scored
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .filter((t) => t.weight > 0)
    .map((t) => t.term);
}

function textContainsTerm(haystack: string, term: string): boolean {
  if (!term) return false;
  if (term.includes(' ')) return haystack.includes(term);
  return new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(
    haystack,
  );
}

export interface PersonalBoost {
  /** Quanto a vaga sobe no feed vazio (0 = sem relação com o histórico). */
  boost: number;
  /** Termo que mais contribuiu (para a notinha), ou vazio. */
  topTerm: string;
}

/**
 * Quanto uma vaga combina com o histórico real desta conta. Busca digitada
 * pesa mais que clique; título pesa mais que descrição. Nada é inventado:
 * sem histórico, o boost é sempre 0.
 */
export function personalBoostForJob(
  job: Pick<ExternalJob, 'title' | 'description'>,
  history: SearchHistory,
  now: number = Date.now(),
): PersonalBoost {
  const title = normalizeSearchText(job.title || '');
  const description = normalizeSearchText(job.description || '');
  if (!title && !description) return { boost: 0, topTerm: '' };

  let boost = 0;
  let topTerm = '';
  let topContribution = 0;

  const consider = (term: string, weight: number) => {
    if (!term) return;
    if (textContainsTerm(title, term)) {
      const contribution = weight * 3;
      boost += contribution;
      if (contribution > topContribution) {
        topContribution = contribution;
        topTerm = term;
      }
    } else if (textContainsTerm(description, term)) {
      const contribution = weight * 1;
      boost += contribution;
      if (contribution > topContribution) {
        topContribution = contribution;
        topTerm = term;
      }
    }
  };

  for (const entry of history.searches) {
    consider(entry.term, termWeight(entry, 1, now));
  }
  for (const entry of history.words) {
    consider(entry.term, termWeight(entry, 0.5, now));
  }

  return { boost: Math.min(12, boost), topTerm };
}
