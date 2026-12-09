import { EducationItem } from './types';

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

export function dedupeEducationItem(edu: EducationItem): EducationItem {
  const degree = normalizeEduText(edu.degree);
  const institution = normalizeEduText(edu.institution);
  const period = normalizeEduText(edu.period);
  // Mantém o primeiro campo com cada texto; descarta só o que repete um
  // campo já mantido (ex.: institution = period mostra a linha uma vez,
  // não zero vezes).
  const keepInstitution = Boolean(institution) && institution !== degree;
  const keepPeriod =
    Boolean(period) &&
    period !== degree &&
    (!keepInstitution || period !== institution);
  return {
    ...edu,
    institution: keepInstitution ? edu.institution : '',
    period: keepPeriod ? edu.period : '',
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
