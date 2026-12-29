/**
 * Cópia adaptada de shared/educationUtils.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Utilidades da seção de formação.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
import { EducationItem } from './types.ts';

/**
 * Dedupe de itens de formação: os dados importados/gerados às vezes
 * guardam o MESMO texto em dois campos de um item (ex.: institution =
 * period = "1º Ano Início em 2027", ou degree = institution =
 * "Ensino Fundamental II Concluído em 2026"). Os renderizadores imprimem
 * todos os campos, então a duplicação aparecia na prévia e no PDF.
 * A limpeza aqui é na hora de exibir/exportar, sem tocar nos dados
 * guardados.
 */

export function normalizeEduText(value: string | undefined): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Rótulos placeholder que às vezes ocupam o lugar da instituição (ou do
 * grau) no currículo de origem — "Instituição de ensino" não é o nome
 * de uma escola, é o rótulo vazio do campo. Comparação normalizada
 * exata: "Escola Luiz Bianconi" nunca é placeholder, só o rótulo
 * sozinho.
 */
export const EDU_PLACEHOLDER_VALUES = new Set([
  'instituicao de ensino',
  'instituicao',
  'nome da instituicao',
  'a definir',
  'nao informado',
  'nao informada',
  'n/a',
]);

export function isPlaceholderEduText(value: string | undefined): boolean {
  // Comparação sem acento: "Instituição de ensino" casa com
  // "instituicao de ensino" do conjunto.
  const norm = (value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return EDU_PLACEHOLDER_VALUES.has(norm);
}

/**
 * Colapsa anos repetidos dentro de um mesmo campo ("2025 2025" →
 * "2025"): remove as ocorrências seguintes do mesmo token de 4 dígitos,
 * mantendo a primeira. Anos diferentes ("2024 2025") ficam intactos.
 */
function collapseRepeatedYears(value: string): string {
  const seenYears = new Set<string>();
  return value
    .split(/\s+/)
    .filter((token) => {
      if (/^\d{4}$/.test(token)) {
        if (seenYears.has(token)) return false;
        seenYears.add(token);
      }
      return true;
    })
    .join(' ');
}

export function dedupeEducationItem(edu: EducationItem): EducationItem {
  const degree = normalizeEduText(edu.degree);
  const institution = normalizeEduText(edu.institution);
  const period = normalizeEduText(edu.period);
  // Um grau que é só um rótulo placeholder também é descartado — nunca
  // exibido como formação.
  const keepDegree = Boolean(degree) && !isPlaceholderEduText(edu.degree);
  // Mantém o primeiro campo com cada texto; descarta só o que repete um
  // campo já mantido (ex.: institution = period mostra a linha uma vez,
  // não zero vezes) ou o que é só um rótulo placeholder.
  const keepInstitution =
    Boolean(institution) &&
    institution !== degree &&
    !isPlaceholderEduText(edu.institution);
  const keepPeriod =
    Boolean(period) &&
    period !== degree &&
    (!keepInstitution || period !== institution);
  return {
    ...edu,
    degree: keepDegree ? collapseRepeatedYears(edu.degree) : '',
    institution: keepInstitution
      ? collapseRepeatedYears(edu.institution)
      : '',
    period: keepPeriod ? collapseRepeatedYears(edu.period) : '',
  };
}

export function dedupeEducationList(list: EducationItem[]): EducationItem[] {
  const seen = new Set<string>();
  const out: EducationItem[] = [];
  for (const edu of list) {
    const item = dedupeEducationItem(edu);
    const key = [
      normalizeEduText(item.degree),
      normalizeEduText(item.institution),
      normalizeEduText(item.period),
    ].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
