/**
 * Cópia adaptada de shared/textFormat.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Formatos de texto do currículo (corrido/tópicos).
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Formato de apresentação dos textos do currículo: texto corrido ou
 * em tópicos.
 *
 * A escolha é por campo, salva junto com o currículo
 * (`ResumeContent.textFormats`) e vale na prévia e no PDF. A conversão
 * é só de formato: divide por frases/linhas para virar tópicos e junta
 * com espaços para virar texto — nunca muda as palavras nem inventa
 * conteúdo. Texto muito curto (1 tópico só) continua como texto
 * corrido, para não ficar estranho.
 */

/** Formato de apresentação de um campo de texto do currículo. */
export type TextFormat = 'corrido' | 'topicos';

export interface TextFormatMeta {
  id: TextFormat;
  /** Rótulo claro em português, sem jargão. */
  label: string;
  hint: string;
}

export const TEXT_FORMATS: TextFormatMeta[] = [
  {
    id: 'corrido',
    label: 'Texto corrido',
    hint: 'parágrafo contínuo',
  },
  {
    id: 'topicos',
    label: 'Em tópicos',
    hint: 'lista de marcadores',
  },
];

/** Padrão sensato por campo quando não há preferência salva. */
export const DEFAULT_TEXT_FORMATS: Record<
  'objective' | 'summary' | 'experiences' | 'education' | 'skills',
  TextFormat
> = {
  objective: 'corrido',
  summary: 'corrido',
  experiences: 'topicos',
  education: 'topicos',
  skills: 'topicos',
};

export function isTextFormat(value: unknown): value is TextFormat {
  return value === 'corrido' || value === 'topicos';
}

export function getTextFormat(
  value: unknown,
  fallback: TextFormat,
): TextFormat {
  return isTextFormat(value) ? value : fallback;
}

/** Remove marcador de lista do início de uma linha. */
function stripBulletMarker(line: string): string {
  return line.replace(/^[•●\-*▪◦–—]\s*/, '').trim();
}

/** Divide um texto em frases (mantém o ponto final em cada uma). */
function splitSentences(text: string): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const parts = cleaned.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [cleaned];
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * Divide um texto em tópicos: primeiro por linhas (o autor já separou),
 * e se for uma única linha, por frases. Devolve os tópicos limpos.
 */
export function splitIntoTopics(text: string): string[] {
  const cleaned = (text || '').trim();
  if (!cleaned) return [];
  const lines = cleaned
    .split(/\r?\n/)
    .map(stripBulletMarker)
    .filter(Boolean);
  if (lines.length >= 2) return lines;
  // Uma linha só: divide por frases; se for uma frase só, é 1 tópico.
  return splitSentences(cleaned).map(stripBulletMarker).filter(Boolean);
}

/** Garante ponto final numa frase (sem mudar as palavras). */
function ensurePeriod(sentence: string): string {
  const trimmed = sentence.trim();
  if (!trimmed) return trimmed;
  return /[.!?…:;]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Junta tópicos/itens num texto corrido, sem mudar as palavras: cada
 * item vira uma frase (com ponto final se não tiver).
 */
export function joinTopicsAsText(items: string[]): string {
  return items
    .map((item) => stripBulletMarker(item))
    .filter(Boolean)
    .map(ensurePeriod)
    .join(' ');
}

/**
 * Decide como um texto aparece: em tópicos só quando o formato é
 * 'topicos' E a divisão rende 2 ou mais tópicos; texto curto demais
 * (1 tópico só) continua como parágrafo — e `fellBack` avisa isso.
 */
export function formatText(
  text: string,
  format: TextFormat,
): {
  kind: 'paragraph' | 'topics';
  topics: string[];
  fellBack: boolean;
} {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return { kind: 'paragraph', topics: [], fellBack: false };
  if (format !== 'topicos') {
    return { kind: 'paragraph', topics: [], fellBack: false };
  }
  const topics = splitIntoTopics(cleaned);
  if (topics.length < 2) {
    return { kind: 'paragraph', topics: [], fellBack: true };
  }
  return { kind: 'topics', topics, fellBack: false };
}

/** Junta entradas de formação num texto corrido, sem perder nenhum dado. */
export function formatEducationAsText(
  education: Array<{
    degree: string;
    institution?: string;
    period?: string;
    details?: string;
  }>,
): string {
  return education
    .map((edu) => {
      const parts = [edu.degree.trim()];
      if (edu.institution?.trim()) parts.push(edu.institution.trim());
      const tail = [edu.period?.trim(), edu.details?.trim()]
        .filter(Boolean)
        .join(' ');
      const head = parts.join(' — ');
      return tail ? `${head} (${tail})` : head;
    })
    .filter(Boolean)
    .map(ensurePeriod)
    .join(' ');
}

/** Habilidades como texto corrido (mesmo separador do modelo clássico). */
export function formatSkillsAsText(skills: string[]): string {
  return skills.filter(Boolean).join('  •  ');
}
