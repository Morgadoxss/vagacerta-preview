/**
 * Qualidade do currículo — regressão do bug relatado pelo Guilherme.
 *
 * O print dele mostrava um currículo ruim: nome vazio ("Seu Nome
 * Completo"), e-mail "guilhermeroberto2727familia" (sem @), telefone
 * solto sem rótulo, resumo de um "Guilherme Roberto, 15 anos, primeiro
 * emprego", e formações (Ensino Médio/Fundamental, Robótica) sob
 * "Projetos e Certificações".
 *
 * Este teste usa o PDF REAL dele (nunca enviado a lugar nenhum, só
 * lido localmente) e verifica o pipeline completo: extração com ordem
 * de leitura de 2 colunas -> parse -> adaptação para 3 vagas.
 *
 * Uso: npx tsx scripts/test-resume-quality.mts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
// @ts-expect-error pdfjs legacy build sem tipos no Node
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  adaptResumeLocally,
  improveSectionLocally,
  looksLikeEducationLine,
  parseResumeLocally,
  sanitizeAdaptedContent,
} from '../shared/localEngine.ts';
import {
  formatPhoneBr,
  isValidEmail,
  sanitizeParsedContact,
} from '../shared/contactUtils.ts';
import {
  groupPdfItemsIntoLines,
  orderPdfItemsForReading,
  type PdfTextItemLike,
} from '../src/utils/pdfReadingOrder.ts';
import { normalizeBullets, normalizeExperiences } from '../shared/experienceUtils.ts';
import { mergeLinkedInIntoResume } from '../shared/linkedinMerge.ts';
import { EMPTY_RESUME } from '../src/data/samples.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PDF_PATH = resolve(
  HERE,
  '../../user/files/Guilherme_0_roen.pdf',
);

const FORBIDDEN = [
  'Roberto',
  'roberto',
  '15 anos',
  'guilhermeroberto',
  '97722-0483',
  '977220483',
  'Seu Nome Completo',
  'Empresa informada',
  'Experiência importada',
  'primeira oportunidade',
  'primeiro emprego',
];

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function assertNoForbidden(name: string, text: string) {
  const found = FORBIDDEN.filter((f) => text.includes(f));
  check(`${name}: sem dados inventados`, found.length === 0, found.join(', '));
}

async function extractPdfText(): Promise<string> {
  const data = new Uint8Array(readFileSync(PDF_PATH));
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageTexts: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items: PdfTextItemLike[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const t = item as {
        str: string;
        width?: number;
        height?: number;
        hasEOL?: boolean;
        transform?: number[];
      };
      const tr = Array.isArray(t.transform) ? t.transform : null;
      items.push({
        str: t.str,
        x: tr ? tr[4] : null,
        y: tr ? tr[5] : null,
        width: typeof t.width === 'number' ? t.width : 0,
        height: t.height || 0,
        hasEOL: Boolean(t.hasEOL),
        fontSize: tr
          ? Math.max(Math.abs(tr[0] || 0), Math.abs(tr[3] || 0))
          : undefined,
      });
    }
    pageTexts.push(
      groupPdfItemsIntoLines(orderPdfItemsForReading(items)).join('\n'),
    );
  }
  return pageTexts.join('\n\n').trim();
}

const job = (title: string, company = '') => ({
  title,
  company,
  location: 'Mogi das Cruzes, SP',
  workMode: '' as const,
  description: `Vaga de ${title} em ${company || 'empresa da região'}.`,
  language: 'pt-BR' as const,
  tone: 'equilibrado' as const,
});

console.log('\n== 1. Extração do PDF real (2 colunas) ==');
const text = await extractPdfText();
check('texto extraído tem conteúdo', text.length > 500, `${text.length} chars`);
check('texto traz o nome', text.includes('Guilherme Broggio Sousa'));
check('texto traz o e-mail', text.includes('guibroggio@gmail.com'));

console.log('\n== 2. Parse do currículo real ==');
const parsed = parseResumeLocally(text);
const parsedJson = JSON.stringify(parsed);
check('nome', parsed.contact.fullName === 'Guilherme Broggio Sousa', parsed.contact.fullName);
check('e-mail completo', parsed.contact.email === 'guibroggio@gmail.com', parsed.contact.email);
check('telefone formatado', parsed.contact.phone === '(11) 99269-0636', parsed.contact.phone);
check('localização', parsed.contact.location === 'Suzano, SP', parsed.contact.location);
check(
  'portfólio com URL completa',
  parsed.contact.portfolio === 'https://bold.pro/my/guilhermebroggio-desousa/157r',
  parsed.contact.portfolio,
);
check(
  'objetivo extraído',
  parsed.content.objective.includes('oportunidade de estágio na área de TI') &&
    parsed.content.objective.includes('recolocação'),
  parsed.content.objective.slice(0, 80),
);
check(
  'objetivo é seção da ordem',
  parsed.content.sectionOrder[0] === 'objective',
  parsed.content.sectionOrder.join(','),
);
check('resumo não inventado', parsed.content.summary === '', JSON.stringify(parsed.content.summary));
check('2 experiências', parsed.content.experiences.length === 2);
const nadir = parsed.content.experiences.find((e) => e.company === 'Nadir');
const sniper = parsed.content.experiences.find((e) =>
  e.company.includes('Sniper'),
);
check('Nadir: cargo + período', nadir?.role === 'Assistente administrativo' && nadir?.startDate === '08/2022' && nadir?.endDate === '07/2024');
check('Nadir tem seus 6 tópicos', (nadir?.bullets.length ?? 0) === 6, `${nadir?.bullets.length ?? 0} tópicos`);
check('Nadir: 1º tópico é de documentos', (nadir?.bullets[0] ?? '').startsWith('Organização de documentos'));
check('Sniper: cargo + período', sniper?.role === 'Assistente técnico' && sniper?.startDate === '02/2025' && sniper?.endDate === '07/2025');
check('Sniper tem seus 4 tópicos', (sniper?.bullets.length ?? 0) === 4, `${sniper?.bullets.length ?? 0} tópicos`);
check('Sniper: 1º tópico é suporte técnico', (sniper?.bullets[0] ?? '').startsWith('Suporte técnico para instalação'));
check('3 formações', parsed.content.education.length === 3, JSON.stringify(parsed.content.education.map((e) => e.degree)));
check(
  'UMC presente',
  parsed.content.education.some((e) =>
    e.institution.includes('Mogi das Cruzes') && e.degree.includes('Desenvolvimento de Sistemas'),
  ),
);
check(
  'Exército presente',
  parsed.content.education.some((e) => e.institution.includes('Exercito')),
);
check(
  'Guarda Mirim presente',
  parsed.content.education.some((e) => e.institution.includes('Guarda Mirim')),
);
check('5 habilidades', parsed.content.skills.length === 5, parsed.content.skills.join(' | '));
check(
  'habilidade "Rapidez e eficiência..." intacta',
  parsed.content.skills.includes('Rapidez e eficiência na tomada de decisões'),
  parsed.content.skills.join(' | '),
);
assertNoForbidden('parse do PDF real', parsedJson);

console.log('\n== 3. Adaptação (Estágio em TI / Assistente Administrativo / Jovem Aprendiz) ==');
for (const target of [
  job('Estágio em TI'),
  job('Assistente Administrativo'),
  job('Jovem Aprendiz'),
]) {
  const adapted = adaptResumeLocally(parsed.content, target);
  const out = JSON.stringify(adapted.tailoredContent);
  check(
    `adaptar p/ ${target.title}: objetivo preservado`,
    adapted.tailoredContent.objective === parsed.content.objective,
  );
  check(
    `adaptar p/ ${target.title}: resumo usa o objetivo`,
    adapted.tailoredContent.summary.includes('estágio na área de TI'),
    adapted.tailoredContent.summary.slice(0, 120),
  );
  check(
    `adaptar p/ ${target.title}: Nadir e Sniper intactos`,
    adapted.tailoredContent.experiences.some((e) => e.company === 'Nadir') &&
      adapted.tailoredContent.experiences.some((e) => e.company.includes('Sniper')),
  );
  assertNoForbidden(`adaptar p/ ${target.title}`, out);
  check(
    `adaptar p/ ${target.title}: sem "Git" falso ("digitalizando" não é Git)`,
    !adapted.matchedKeywords.some((k) => k.toLowerCase() === 'git'),
    adapted.matchedKeywords.join(', '),
  );
}

console.log('\n== 4. Currículo vazio não vira persona ==');
const emptyAdapted = adaptResumeLocally(EMPTY_RESUME.content, job('Jovem Aprendiz'));
check(
  'currículo vazio: resumo vazio (nada inventado)',
  emptyAdapted.tailoredContent.summary === '',
  JSON.stringify(emptyAdapted.tailoredContent.summary),
);
assertNoForbidden('currículo vazio adaptado', JSON.stringify(emptyAdapted.tailoredContent));
check(
  'melhorar seção vazia devolve vazio',
  improveSectionLocally('summary', '').improvedText === '',
);

console.log('\n== 5. Sanitização do adaptado (modelo Gemini) ==');
const nadirOriginal = parsed.content.experiences.find(
  (e) => e.company === 'Nadir',
);
const poisoned = sanitizeAdaptedContent(parsed.content, {
  tailoredSummary: 'Resumo reescrito.',
  tailoredSkills: ['Python', 'Trabalho em equipe para a eficiência do serviço'],
  tailoredExperiences: [
    {
      id: nadirOriginal?.id ?? parsed.content.experiences[0].id,
      role: 'Gerente de Projetos',
      company: 'Empresa Inventada',
      location: 'São Paulo',
      startDate: '01/2020',
      endDate: '12/2024',
      current: false,
      bullets: ['Fiz coisas.'],
    },
  ],
});
const nadirPoisoned = poisoned.experiences.find((e) => e.company === 'Nadir');
check(
  'cargo/empresa do modelo descartados, originais mantidos',
  nadirPoisoned?.role === 'Assistente administrativo' &&
    nadirPoisoned?.company === 'Nadir',
  `${nadirPoisoned?.role} @ ${nadirPoisoned?.company}`,
);
check(
  'habilidade inventada (Python) descartada',
  !poisoned.skills.includes('Python') &&
    poisoned.skills.includes('Trabalho em equipe para a eficiência do serviço'),
);
check('objetivo intacto no sanitizado', poisoned.objective === parsed.content.objective);

console.log('\n== 6. Contato: e-mail e telefone ==');
check('fragmento sem @ não é e-mail', !isValidEmail('guilhermeroberto2727familia'));
check('e-mail real é válido', isValidEmail('guibroggio@gmail.com'));
check('telefone formatado', formatPhoneBr('11992690636') === '(11) 99269-0636');
check('telefone com 10 dígitos', formatPhoneBr('1133334444') === '(11) 3333-4444');
const dirty = sanitizeParsedContact({
  fullName: '  Guilherme Broggio Sousa ',
  email: 'guilhermeroberto2727familia',
  phone: '11992690636',
});
check('parse descarta e-mail sem @', dirty.email === '', dirty.email ?? '');
check('parse formata o telefone', dirty.phone === '(11) 99269-0636', dirty.phone ?? '');
check(
  'parse sem nome deixa nome vazio (sem "Seu Nome Completo")',
  parseResumeLocally('Histórico profissional\nNadir - Assistente administrativo\n08/2022 - 07/2024').contact.fullName === '',
);

console.log('\n== 7. Separação de seções ==');
check('Ensino Médio é formação', looksLikeEducationLine('Ensino Médio - 1º Ano Início em 2027'));
check('Ensino Fundamental é formação', looksLikeEducationLine('Ensino Fundamental II Concluído em 2026'));
check('Curso de Robótica é formação', looksLikeEducationLine('Curso de Robótica Concluído'));
check('AWS não é formação escolar', !looksLikeEducationLine('AWS Certified Cloud Practitioner'));
const mixed = parseResumeLocally(
  [
    'Maria Silva',
    'Projetos e Certificações',
    'Ensino Médio - 1º Ano Início em 2027',
    'Ensino Fundamental II Concluído em 2026',
    'Curso de Robótica Concluído',
    'AWS Certified Cloud Practitioner',
  ].join('\n'),
);
check(
  'formações não caem em certificações',
  mixed.content.certifications.length === 1 &&
    mixed.content.certifications[0].title.includes('AWS'),
  JSON.stringify(mixed.content.certifications.map((c) => c.title)),
);
check(
  'formações vão para Formação Acadêmica',
  mixed.content.education.length === 3,
  JSON.stringify(mixed.content.education.map((e) => e.degree)),
);

console.log('\n== 8. Ordem de leitura (2 colunas, sintético) ==');
const items: PdfTextItemLike[] = [
  { str: 'Nadir', x: 28, y: 652, width: 30, height: 10, hasEOL: false },
  { str: 'Formação acadêmica', x: 372, y: 530, width: 100, height: 10, hasEOL: false },
  { str: '●', x: 28, y: 604, width: 8, height: 10, hasEOL: false },
  { str: 'Organização de documentos', x: 41, y: 604, width: 150, height: 10, hasEOL: true },
  { str: 'guibroggio@gmail.com', x: 394, y: 679, width: 120, height: 10, hasEOL: false },
  { str: 'Sniper', x: 28, y: 389, width: 40, height: 10, hasEOL: false },
  { str: '02/2025 - 11/2025', x: 372, y: 506, width: 90, height: 10, hasEOL: false },
  { str: 'Suporte técnico', x: 41, y: 341, width: 100, height: 10, hasEOL: true },
  { str: 'Exercito Brasileiro', x: 372, y: 491, width: 110, height: 10, hasEOL: false },
  { str: 'Histórico profissional', x: 28, y: 676, width: 120, height: 10, hasEOL: false },
  { str: '08/2022 - 07/2024', x: 28, y: 622, width: 90, height: 10, hasEOL: false },
  { str: 'Universidade de Mogi das Cruzes', x: 372, y: 396, width: 160, height: 10, hasEOL: false },
  { str: 'Rua Gato Cinzento 999, Suzano, SP', x: 394, y: 639, width: 150, height: 10, hasEOL: false },
  { str: 'Analise & Desenvolvimento de Sistemas:', x: 372, y: 366, width: 170, height: 10, hasEOL: false },
  { str: 'Serviço Militar Obrigatório', x: 372, y: 461, width: 130, height: 10, hasEOL: false },
];
const ordered = orderPdfItemsForReading(items);
const orderedStrs = ordered.map((i) => i.str);
check(
  'coluna esquerda vem antes da direita',
  orderedStrs.indexOf('Suporte técnico') < orderedStrs.indexOf('guibroggio@gmail.com') &&
    orderedStrs.indexOf('Nadir') < orderedStrs.indexOf('Formação acadêmica'),
  orderedStrs.join(' | '),
);
const lines = groupPdfItemsIntoLines(ordered);
check(
  'linhas agrupadas mantêm tópico com o cargo certo',
  lines.indexOf('Nadir') < lines.findIndex((l) => l.includes('Organização de documentos')) &&
    lines.findIndex((l) => l.includes('Organização de documentos')) < lines.indexOf('Sniper'),
  lines.join(' / '),
);

console.log('\n== 9. Tópico partido no " e " volta a ser um só ==');
// Regressão do print do Guilherme (2026-12-10): os dois últimos
// tópicos do Nadir eram uma frase só partida — "verificação de
// faturas e notas fiscais" e "e conferência documental de cargas"
// (o segundo começa com "e" minúsculo e o primeiro não termina com
// ponto). O artefato veio de uma reescrita do Gemini na importação;
// a defesa é determinística: fragmento que começa com conjunção ou
// preposição minúscula volta para o tópico anterior.
check(
  'caso do print: dois fragmentos viram um tópico só',
  JSON.stringify(
    normalizeBullets([
      'verificação de faturas e notas fiscais',
      'e conferência documental de cargas',
    ]),
  ) ===
    JSON.stringify([
      'Verificação de faturas e notas fiscais e conferência documental de cargas',
    ]),
  JSON.stringify(
    normalizeBullets([
      'verificação de faturas e notas fiscais',
      'e conferência documental de cargas',
    ]),
  ),
);
check(
  'lista separada por vírgula continua separando (não desfaz o certo)',
  JSON.stringify(
    normalizeBullets([
      'Atendimento a clientes, operação de caixa, organização de loja',
    ]),
  ) ===
    JSON.stringify([
      'Atendimento a clientes',
      'operação de caixa',
      'organização de loja',
    ]),
);
check(
  'tópicos que começam com palavra de conteúdo não são juntados',
  JSON.stringify(
    normalizeBullets([
      'Suporte técnico, instalação de software, manutenção de hardware',
    ]),
  ) ===
    JSON.stringify([
      'Suporte técnico',
      'instalação de software',
      'manutenção de hardware',
    ]),
);
check(
  'fragmentos encadeados voltam todos para o mesmo tópico',
  JSON.stringify(
    normalizeBullets([
      'Elaboração de relatórios',
      'e planilhas de controle',
      'e suporte aos setores da empresa',
    ]),
  ) ===
    JSON.stringify([
      'Elaboração de relatórios e planilhas de controle e suporte aos setores da empresa',
    ]),
);
check(
  'fragmento sozinho no início (sem tópico anterior) fica como está',
  JSON.stringify(normalizeBullets(['e conferência documental de cargas'])) ===
    JSON.stringify(['e conferência documental de cargas']),
);
check(
  'fragmento com "com" / "para" minúsculo também volta',
  JSON.stringify(
    normalizeBullets(['Gestão de estoque', 'com controle de entradas e saídas']),
  ) === JSON.stringify(['Gestão de estoque com controle de entradas e saídas']),
);

console.log('\n== 10. Localização da experiência é manual, nunca automática ==');
// O PDF real do Guilherme traz a cidade dele ("Suzano, São Paulo" /
// "Suzano , Brasil") numa linha logo após o cabeçalho de cada vaga: é a
// cidade do candidato, não a localização da empresa. O parser não pode
// mais atribuir essa linha à experiência (era o que fazia a B4B Imports
// mostrar "Suzano" sendo que a empresa não é de Suzano).
const nadirParsed = parsed.content.experiences.find((e) => e.company === 'Nadir');
const sniperParsed = parsed.content.experiences.find(
  (e) => e.company === 'Sniper Segurança E Serviços',
);
check('parse não atribui a cidade do candidato à Nadir', nadirParsed?.location === '', nadirParsed?.location ?? '');
check('parse não atribui a cidade do candidato à Sniper', sniperParsed?.location === '', sniperParsed?.location ?? '');
check(
  'linha de cidade não vira tópico da experiência',
  !parsed.content.experiences.some((e) => e.bullets.some((b) => /Suzano/.test(b))),
  JSON.stringify(parsed.content.experiences.map((e) => e.bullets).flat().slice(0, 3)),
);
// Normalização de exibição: entrada sem nenhuma data com localização
// guardada (caso da B4B: sem Início/Fim) não exibe a localização — ela
// só pode ter vindo de preenchimento automático. Entrada com data mantém
// a localização guardada, e localização digitada no editor (manual)
// nunca é escondida, mesmo sem data.
const undatedAuto = normalizeExperiences([
  {
    id: 'exp-b4b',
    role: 'Assistente de Operações e dados',
    company: 'B4B Imports',
    location: 'Suzano, São Paulo',
    startDate: '',
    endDate: '',
    current: false,
    bullets: ['Dashboards em Power BI.'],
  },
]);
check(
  'B4B sem datas para de mostrar "Suzano"',
  undatedAuto.find((e) => e.company === 'B4B Imports')?.location === '',
  undatedAuto.find((e) => e.company === 'B4B Imports')?.location ?? '',
);
const datedKept = normalizeExperiences([
  {
    id: 'exp-nadir',
    role: 'Assistente administrativo',
    company: 'Nadir',
    location: 'Suzano, Brasil',
    startDate: '08/2022',
    endDate: '07/2024',
    current: false,
    bullets: ['Rotinas administrativas.'],
  },
]);
check(
  'Nadir com datas mantém a localização correta',
  datedKept.find((e) => e.company === 'Nadir')?.location === 'Suzano, Brasil',
  datedKept.find((e) => e.company === 'Nadir')?.location ?? '',
);
const manualKept = normalizeExperiences([
  {
    id: 'exp-manual',
    role: 'Assistente de Operações e dados',
    company: 'B4B Imports',
    location: 'Barueri, SP',
    locationManual: true,
    startDate: '',
    endDate: '',
    current: false,
    bullets: ['Dashboards em Power BI.'],
  },
]);
check(
  'localização digitada no editor nunca é escondida, mesmo sem datas',
  manualKept.find((e) => e.company === 'B4B Imports')?.location === 'Barueri, SP',
  manualKept.find((e) => e.company === 'B4B Imports')?.location ?? '',
);
// Merge do LinkedIn nunca preenche localização sozinho.
const baseContent = {
  ...parsed.content,
  experiences: [
    {
      id: 'exp-b4b',
      role: 'Assistente de Operações e dados',
      company: 'B4B Imports',
      location: '',
      startDate: '',
      endDate: '',
      current: true,
      bullets: ['Dashboards em Power BI.'],
    },
  ],
};
const merged = mergeLinkedInIntoResume(
  baseContent,
  parsed.contact,
  {
    ...parsed.content,
    experiences: [
      {
        id: 'exp-li',
        role: 'Assistente de Operações e dados',
        company: 'B4B Imports',
        location: 'Suzano, São Paulo',
        startDate: 'Jan/2025',
        endDate: 'Atual',
        current: true,
        bullets: ['Gestão de marketplaces.'],
      },
    ],
  },
  {},
);
check(
  'merge do LinkedIn não preenche a localização vazia',
  merged.content.experiences.find((e) => e.company === 'B4B Imports')?.location === '',
  merged.content.experiences.find((e) => e.company === 'B4B Imports')?.location ?? '',
);
const mergedNew = mergeLinkedInIntoResume(
  { ...parsed.content, experiences: [] },
  parsed.contact,
  {
    ...parsed.content,
    experiences: [
      {
        id: 'exp-li',
        role: 'Analista de Suporte',
        company: 'Empresa Nova',
        location: 'São Paulo, SP',
        startDate: 'Jan/2025',
        endDate: 'Atual',
        current: true,
        bullets: ['Suporte técnico.'],
      },
    ],
  },
  {},
);
check(
  'experiência nova vinda do LinkedIn nasce sem localização',
  mergedNew.content.experiences.find((e) => e.company === 'Empresa Nova')?.location === '',
  mergedNew.content.experiences.find((e) => e.company === 'Empresa Nova')?.location ?? '',
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
