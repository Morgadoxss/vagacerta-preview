import type { ResumeContent } from './types';

/**
 * Título (headline) do currículo: guarda contra fragmentos de tarefa
 * que viraram subtítulo em importações antigas (ex.: "básica de
 * planilhas, Acompanhamento de chamados internos" — pedaço de um
 * tópico da Aristech, começando em minúscula). Um título declarado
 * ("Assistente Administrativo", "Atendente") passa intacto; fragmento
 * não aparece nem na prévia nem no PDF — sem título declarado, fica
 * sem subtítulo.
 */

/** Palavras que não carregam sentido sozinhas na comparação. */
const STOPWORDS = new Set([
  'de', 'em', 'para', 'com', 'e', 'na', 'no', 'nas', 'nos', 'do', 'da',
  'dos', 'das', 'a', 'o', 'as', 'os', 'por', 'ao', 'que', 'se', 'um',
  'uma', 'uns', 'umas',
]);

function normalizeForCompare(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantWords(value: string): string[] {
  return normalizeForCompare(value)
    .split(' ')
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * As palavras significativas de `fragment` aparecem, em ordem,
 * dentro de `text`? Detecta o título que é só um pedaço de um
 * tópico ("básica de planilhas, Acompanhamento de chamados
 * internos" dentro de "Controle e análise básica de planilhas e
 * Acompanhamento de chamados internos").
 */
function isWordSubsequence(fragment: string, text: string): boolean {
  const frag = significantWords(fragment);
  if (frag.length < 3) return false;
  const words = significantWords(text);
  let j = 0;
  for (const w of words) {
    if (w === frag[j]) j++;
    if (j === frag.length) return true;
  }
  return false;
}

/**
 * Devolve o título pronto para exibir (prévia e PDF) ou '' quando ele
 * é fragmento de tarefa: começa em minúscula, é frase completa, é
 * longo demais para um subtítulo, é o objetivo declarado, ou é pedaço
 * de um tópico de experiência. Nunca inventa um título: sem título
 * declarado, fica sem subtítulo.
 */
export function cleanHeadline(
  headline: string | undefined | null,
  content?: ResumeContent,
): string {
  const h = (headline || '').trim();
  if (!h) return '';
  // Título não começa com minúscula: fragmento de frase/tarefa.
  if (/^[a-zà-ú]/.test(h)) return '';
  // Frase completa (termina com ponto) não é título.
  if (/\.\s*$/.test(h)) return '';
  // Longo demais para um subtítulo.
  if (h.length > 80) return '';
  // Não pode ser o objetivo declarado nem parte dele.
  if (content?.objective?.trim()) {
    const obj = normalizeForCompare(content.objective);
    const hh = normalizeForCompare(h);
    if (hh && obj.includes(hh)) return '';
  }
  // Fragmento de tarefa: as palavras do título aparecem, em ordem,
  // dentro de um tópico de experiência.
  if (content?.experiences) {
    for (const exp of content.experiences) {
      for (const bullet of exp.bullets || []) {
        if (isWordSubsequence(h, bullet)) return '';
      }
    }
  }
  return h;
}
