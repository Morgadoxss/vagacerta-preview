import type {
  ContactInfo,
  EducationItem,
  ExperienceItem,
  ResumeContent,
} from './types';
import { normalizeExperiences } from './experienceUtils';

/**
 * Importação do LinkedIn — mescla com o currículo atual.
 *
 * O LinkedIn não permite que apps puxem o histórico de trabalho direto
 * (o login oficial só devolve nome/foto/e-mail), então a importação
 * usa o PDF que o próprio usuário exporta do perfil (LinkedIn → perfil
 * → "Mais" → "Salvar como PDF"). O PDF passa pelo mesmo parser do
 * currículo e o resultado é MESCLADO aqui com o currículo atual:
 *
 * - experiências, habilidades e formação que já existem NÃO são
 *   duplicadas (mesma empresa+cargo, mesma instituição+curso, mesma
 *   habilidade) — só entram os tópicos novos de uma experiência que
 *   já existe;
 * - cada empresa continua sendo um item separado (mesma regra da
 *   correção de empresas juntadas);
 * - NUNCA se inventa dado: só entra o que está no PDF do LinkedIn;
 * - o contato só é preenchido onde o currículo atual está vazio —
 *   nada que já existe é sobrescrito.
 */

export interface LinkedInMergeReport {
  addedExperiences: string[];
  mergedIntoExperiences: string[];
  addedBullets: number;
  addedSkills: string[];
  addedEducation: string[];
  addedLanguages: string[];
  addedCertifications: string[];
  filledContact: string[];
  filledSummary: boolean;
  filledObjective: boolean;
  /** Pontos que continuam faltando depois da mescla (para o usuário completar). */
  gaps: string[];
}

function normKey(value: string | undefined): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function expLabel(exp: ExperienceItem): string {
  const company = (exp.company || '').trim();
  const role = (exp.role || '').trim();
  return company && role ? `${role} — ${company}` : company || role || 'Experiência';
}

function sameExperience(a: ExperienceItem, b: ExperienceItem): boolean {
  const aCompany = normKey(a.company);
  const bCompany = normKey(b.company);
  const aRole = normKey(a.role);
  const bRole = normKey(b.role);
  return Boolean(aCompany && aCompany === bCompany && aRole && aRole === bRole);
}

function sameEducation(a: EducationItem, b: EducationItem): boolean {
  const aInst = normKey(a.institution);
  const bInst = normKey(b.institution);
  const aDegree = normKey(a.degree);
  const bDegree = normKey(b.degree);
  return Boolean(aInst && aInst === bInst && aDegree && aDegree === bDegree);
}

export function mergeLinkedInIntoResume(
  baseContent: ResumeContent,
  baseContact: ContactInfo,
  incomingContent: ResumeContent,
  incomingContact: Partial<ContactInfo>,
): {
  content: ResumeContent;
  contact: ContactInfo;
  report: LinkedInMergeReport;
} {
  const report: LinkedInMergeReport = {
    addedExperiences: [],
    mergedIntoExperiences: [],
    addedBullets: 0,
    addedSkills: [],
    addedEducation: [],
    addedLanguages: [],
    addedCertifications: [],
    filledContact: [],
    filledSummary: false,
    filledObjective: false,
    gaps: [],
  };

  const content: ResumeContent = {
    ...baseContent,
    experiences: normalizeExperiences(baseContent.experiences ?? []),
    education: [...(baseContent.education ?? [])],
    skills: [...(baseContent.skills ?? [])],
    languages: [...(baseContent.languages ?? [])],
    certifications: [...(baseContent.certifications ?? [])],
  };
  const contact: ContactInfo = { ...baseContact };

  const now = Date.now();

  // 1) Experiências: mesma empresa+cargo ganha só os tópicos novos;
  // empresa nova vira item próprio, nunca tópico de outra.
  const incomingExperiences = normalizeExperiences(
    incomingContent.experiences ?? [],
  );
  incomingExperiences.forEach((incoming, idx) => {
    const existing = content.experiences.find((e) =>
      sameExperience(e, incoming),
    );
    if (existing) {
      const knownBullets = new Set(
        (existing.bullets ?? []).map((b) => normKey(b)),
      );
      let added = 0;
      for (const bullet of incoming.bullets ?? []) {
        if (!bullet.trim() || knownBullets.has(normKey(bullet))) continue;
        existing.bullets = [...(existing.bullets ?? []), bullet];
        knownBullets.add(normKey(bullet));
        added += 1;
      }
      if (added > 0) {
        report.mergedIntoExperiences.push(expLabel(existing));
        report.addedBullets += added;
      }
      // Data que faltava no currículo e existe no LinkedIn: completa.
      if (!existing.startDate && incoming.startDate) {
        existing.startDate = incoming.startDate;
      }
      if (!existing.endDate && incoming.endDate) {
        existing.endDate = incoming.endDate;
        existing.current = Boolean(incoming.current);
      }
      // Localização é manual: nunca é preenchida sozinha pelo merge —
      // a localização do LinkedIn pode ser a cidade do candidato, não
      // a da empresa. O usuário digita a localização real no editor.
      return;
    }
    content.experiences.push({
      ...incoming,
      // Localização é manual (ver acima): uma experiência nova vinda do
      // LinkedIn nasce sem localização; o usuário digita no editor.
      location: '',
      id: `exp-li-${now}-${idx}`,
    });
    report.addedExperiences.push(expLabel(incoming));
  });
  content.experiences = normalizeExperiences(content.experiences);

  // 2) Habilidades: só entram as que ainda não existem.
  const knownSkills = new Set((content.skills ?? []).map((s) => normKey(s)));
  for (const skill of incomingContent.skills ?? []) {
    const clean = (skill || '').trim();
    if (!clean || knownSkills.has(normKey(clean))) continue;
    content.skills.push(clean);
    knownSkills.add(normKey(clean));
    report.addedSkills.push(clean);
  }

  // 3) Formação: mesma instituição+curso não duplica.
  (incomingContent.education ?? []).forEach((incoming, idx) => {
    if (content.education.some((e) => sameEducation(e, incoming))) return;
    content.education.push({
      ...incoming,
      id: `edu-li-${now}-${idx}`,
    });
    report.addedEducation.push(
      `${incoming.degree} — ${incoming.institution}`,
    );
  });

  // 4) Idiomas e certificações: só entram os novos.
  const knownLanguages = new Set(
    (content.languages ?? []).map((l) => normKey(l.name)),
  );
  (incomingContent.languages ?? []).forEach((incoming, idx) => {
    if (!incoming.name.trim() || knownLanguages.has(normKey(incoming.name))) {
      return;
    }
    content.languages.push({
      ...incoming,
      id: `lang-li-${now}-${idx}`,
    });
    knownLanguages.add(normKey(incoming.name));
    report.addedLanguages.push(incoming.name);
  });
  const knownCerts = new Set(
    (content.certifications ?? []).map((c) => normKey(c.title)),
  );
  (incomingContent.certifications ?? []).forEach((incoming, idx) => {
    if (!incoming.title.trim() || knownCerts.has(normKey(incoming.title))) {
      return;
    }
    content.certifications.push({
      ...incoming,
      id: `cert-li-${now}-${idx}`,
    });
    knownCerts.add(normKey(incoming.title));
    report.addedCertifications.push(incoming.title);
  });

  // 5) Contato: só preenche onde está vazio — nunca sobrescreve.
  // PCD fica fora daqui de propósito: é marcação manual da própria
  // pessoa e a importação nunca cria nem apaga essa escolha (o
  // spread de baseContact acima já preserva o que ela marcou).
  type ContactTextField =
    | 'fullName'
    | 'headline'
    | 'email'
    | 'phone'
    | 'location'
    | 'linkedin'
    | 'portfolio';
  const contactFields: Array<{ key: ContactTextField; label: string }> = [
    { key: 'fullName', label: 'Nome' },
    { key: 'headline', label: 'Título profissional' },
    { key: 'email', label: 'E-mail' },
    { key: 'phone', label: 'Telefone' },
    { key: 'location', label: 'Localização' },
    { key: 'linkedin', label: 'LinkedIn' },
    { key: 'portfolio', label: 'Portfólio' },
  ];
  for (const { key, label } of contactFields) {
    const incomingValue = (incomingContact[key] ?? '').trim();
    if (!contact[key]?.trim() && incomingValue) {
      contact[key] = incomingValue;
      report.filledContact.push(label);
    }
  }

  // 6) Resumo e objetivo: só preenchem se estiverem vazios.
  if (!content.summary?.trim() && incomingContent.summary?.trim()) {
    content.summary = incomingContent.summary;
    report.filledSummary = true;
  }
  if (!content.objective?.trim() && incomingContent.objective?.trim()) {
    content.objective = incomingContent.objective;
    report.filledObjective = true;
  }

  // 7) Lacunas que continuam: o usuário vê o que ainda falta completar.
  for (const exp of content.experiences) {
    if (!exp.startDate?.trim()) {
      report.gaps.push(`Sem data de início em ${expLabel(exp)}.`);
    }
  }
  if ((content.skills ?? []).length === 0) {
    report.gaps.push('Nenhuma habilidade listada.');
  }
  if ((content.education ?? []).length === 0) {
    report.gaps.push('Nenhuma formação cadastrada.');
  }
  if (!content.summary?.trim()) {
    report.gaps.push('Resumo profissional vazio.');
  }
  if (!contact.email?.trim()) report.gaps.push('E-mail não informado.');
  if (!contact.phone?.trim()) report.gaps.push('Telefone não informado.');

  return { content, contact, report };
}
