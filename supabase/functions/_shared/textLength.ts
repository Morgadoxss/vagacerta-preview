/**
 * Cópia adaptada de shared/textLength.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Tamanhos de texto do currículo (curto/médio/longo).
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Tamanho dos textos do currículo (curto / médio / longo).
 *
 * Usado pelo editor manual ("Montar manualmente") nos campos com ajuda
 * da IA — Objetivo, Resumo profissional e Conquistas — e passado como
 * parâmetro para a melhoria, para a IA gerar no tamanho escolhido.
 * A preferência por campo é salva junto com o currículo
 * (`ResumeContent.textLengths`).
 */

/** Tamanho escolhido para um texto gerado/melhorado pela IA. */
export type TextLength = 'curto' | 'medio' | 'longo';

export interface TextLengthMeta {
  id: TextLength;
  label: string;
  /** Máximo de palavras aceito no tamanho. */
  maxWords: number;
  /** Mínimo desejado (só para orientar a IA; o local não inventa texto). */
  minWords: number;
  /** Linhas aproximadas no currículo. */
  lines: string;
  /** Frase curta mostrada ao usuário (ex.: "até ~40 palavras"). */
  hint: string;
}

export const TEXT_LENGTHS: TextLengthMeta[] = [
  {
    id: 'curto',
    label: 'Curto',
    maxWords: 40,
    minWords: 0,
    lines: '1–2 linhas',
    hint: 'até ~40 palavras',
  },
  {
    id: 'medio',
    label: 'Médio',
    maxWords: 90,
    minWords: 60,
    lines: '3–4 linhas',
    hint: '60–90 palavras',
  },
  {
    id: 'longo',
    label: 'Longo',
    maxWords: 120,
    minWords: 100,
    lines: '5–6 linhas',
    hint: '100–120 palavras',
  },
];

/** Tamanho padrão quando o currículo ainda não tem preferência salva. */
export const DEFAULT_TEXT_LENGTH: TextLength = 'medio';

export function isTextLength(value: unknown): value is TextLength {
  return value === 'curto' || value === 'medio' || value === 'longo';
}

export function getTextLengthMeta(id?: string | null): TextLengthMeta {
  return (
    TEXT_LENGTHS.find((meta) => meta.id === id) ??
    TEXT_LENGTHS.find((meta) => meta.id === DEFAULT_TEXT_LENGTH)!
  );
}

/** Conta palavras de um texto (separação por espaços; vazios não contam). */
export function countWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Instrução de tamanho para o prompt da IA (Gemini ou local).
 * Não pede conteúdo novo: só o tamanho do texto resultante.
 */
export function lengthGuidance(length: TextLength): string {
  const meta = getTextLengthMeta(length);
  if (length === 'curto') {
    return `Tamanho curto: escreva em até ${meta.maxWords} palavras (${meta.lines}).`;
  }
  return `Tamanho ${meta.label.toLowerCase()}: escreva entre ${meta.minWords} e ${meta.maxWords} palavras (${meta.lines}).`;
}

/**
 * Encurta um texto até o tamanho, sem inventar nada: mantém frases
 * inteiras até o limite de palavras; se a primeira frase sozinha já
 * passa do limite, corta no limite de palavras. Devolve também se
 * houve corte, para a nota ao usuário ser honesta.
 */
export function trimTextToLength(
  text: string,
  length: TextLength,
): { text: string; trimmed: boolean } {
  const maxWords = getTextLengthMeta(length).maxWords;
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || countWords(cleaned) <= maxWords) {
    return { text: cleaned, trimmed: false };
  }
  // Frases inteiras enquanto couberem no limite.
  const sentences = cleaned.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [cleaned];
  const kept: string[] = [];
  let words = 0;
  for (const sentence of sentences) {
    const sentenceWords = countWords(sentence);
    if (words + sentenceWords > maxWords) break;
    kept.push(sentence.trim());
    words += sentenceWords;
  }
  if (kept.length > 0) {
    return { text: kept.join(' '), trimmed: true };
  }
  // Uma única frase longa: corta no limite de palavras.
  return {
    text: cleaned.split(/\s+/).slice(0, maxWords).join(' '),
    trimmed: true,
  };
}
