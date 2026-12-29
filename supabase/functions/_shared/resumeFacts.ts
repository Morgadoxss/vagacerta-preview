/**
 * Cópia adaptada de shared/resumeFacts.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Fatos reais do currículo para orientar a IA.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Fatos reais do currículo, descritos em texto curto, para a IA usar
 * quando precisa expandir um texto (objetivo/resumo) até o tamanho
 * escolhido. Só entram dados que existem no currículo — nada inventado.
 */
import type { ResumeContent } from './types.ts';

/** Bloco de contexto para o prompt da IA (servidor ou navegador). */
export function describeResumeFacts(content: ResumeContent): string {
  const lines: string[] = [];
  const experiences = (content.experiences ?? []).filter(
    (e) => e.role?.trim() || e.company?.trim(),
  );
  for (const exp of experiences.slice(0, 3)) {
    const role = exp.role?.trim();
    const company = exp.company?.trim();
    const bullets = (exp.bullets ?? []).filter(Boolean).slice(0, 3);
    const detail = role && company ? `${role} — ${company}` : role || company;
    lines.push(
      `- Experiência: ${detail}${bullets.length > 0 ? ` (tarefas: ${bullets.join('; ')})` : ''}`,
    );
  }
  const skills = (content.skills ?? []).filter(Boolean).slice(0, 6);
  if (skills.length > 0) {
    lines.push(`- Habilidades: ${skills.join(', ')}`);
  }
  for (const edu of (content.education ?? []).slice(0, 3)) {
    const degree = edu.degree?.trim();
    if (!degree) continue;
    const institution = edu.institution?.trim();
    const period = edu.period?.trim();
    lines.push(
      `- Formação: ${degree}${institution ? ` — ${institution}` : ''}${period ? ` (${period})` : ''}`,
    );
  }
  return lines.join('\n');
}
