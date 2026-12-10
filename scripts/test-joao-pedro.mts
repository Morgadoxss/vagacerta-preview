/**
 * Parse do PDF real do João Pedro (candidato a Jovem Aprendiz) —
 * regressão dos defeitos do pipeline de geração de currículos:
 *
 * - a linha "- Busco oportunidade como Jovem Aprendiz/Estagiário"
 *   virava headline (com o "- " grudado) e o objetivo ficava vazio;
 * - as empresas vinham com a data grudada no nome ("Obento do Japa-
 *   Delivery Out/2025") e sem startDate/endDate, porque o parser não
 *   reconhecia mês por nome com barra ("Out/2025 - Jan/2026");
 * - cada experiência tinha UM único tópico com todas as tarefas
 *   separadas por vírgula (com duplicata dentro, ex. "Atendimentos a
 *   chamados" + "Atendimento a chamados");
 * - a formação vinha quebrada (grau com "- " grudado, instituição
 *   "Período: Manhã", período "- Pacote Office 2025", item solto com
 *   grau "2025");
 * - as habilidades vinham vazias: a lista corrida "Excel Pacote Office
 *   Organização ..." (87 caracteres) era descartada pelo limite de 72.
 *
 * Este teste usa o PDF REAL dele (nunca enviado a lugar nenhum, só
 * lido localmente) e verifica o pipeline completo: extração -> parse
 * -> normalização.
 *
 * Uso: npx tsx scripts/test-joao-pedro.mts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
// @ts-expect-error pdfjs legacy build sem tipos no Node
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseResumeLocally } from '../shared/localEngine.ts';
import {
  normalizeExperiences,
  normalizeExpText,
} from '../shared/experienceUtils.ts';
import { dedupeEducationList } from '../shared/educationUtils.ts';
import {
  groupPdfItemsIntoLines,
  orderPdfItemsForReading,
  type PdfTextItemLike,
} from '../src/utils/pdfReadingOrder.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PDF_PATH = resolve(HERE, '../../user/files/joao-pedro-1.pdf');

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

console.log('\n== 1. Extração do PDF real ==');
const text = await extractPdfText();
check('texto extraído tem conteúdo', text.length > 200, `${text.length} chars`);
check('texto traz o nome', text.includes('João Pedro'));
check('texto traz o e-mail', text.includes('joaopedrossantos39@gmail.com'));

console.log('\n== 2. Contato, objetivo e resumo ==');
const parsed = parseResumeLocally(text);
check('nome', parsed.contact.fullName === 'João Pedro', parsed.contact.fullName);
check(
  'e-mail',
  parsed.contact.email === 'joaopedrossantos39@gmail.com',
  parsed.contact.email,
);
check(
  'telefone formatado',
  parsed.contact.phone === '(11) 99923-0335',
  parsed.contact.phone,
);
check(
  'localização',
  parsed.contact.location === 'Suzano, SP',
  parsed.contact.location,
);
check(
  'objetivo é a linha do cabeçalho',
  parsed.content.objective ===
    'Busco oportunidade como Jovem Aprendiz/Estagiário',
  parsed.content.objective,
);
check(
  'headline não contém a frase do objetivo',
  !parsed.contact.headline.includes(
    'Busco oportunidade como Jovem Aprendiz/Estagiário',
  ),
  parsed.contact.headline,
);
check(
  'headline não começa com marcador',
  !/^[-•●*]\s/.test(parsed.contact.headline),
  parsed.contact.headline,
);
check(
  'headline vazia: não há título declarado no cabeçalho (nada de outra seção vira título)',
  parsed.contact.headline === '',
  JSON.stringify(parsed.contact.headline),
);
// Título declarado no cabeçalho continua sendo headline; fragmento
// de tarefa no corpo nunca vira título.
const withTitle = parseResumeLocally(
  'Maria Silva\nAssistente Administrativo\nmaria@email.com | (11) 99999-0000 | São Paulo, SP\nRESUMO PROFISSIONAL\nProfissional organizada.',
);
check(
  'título declarado no cabeçalho vira headline',
  withTitle.contact.headline === 'Assistente Administrativo',
  JSON.stringify(withTitle.contact.headline),
);
const withFragment = parseResumeLocally(
  'João Pedro\n- Busco oportunidade como Jovem Aprendiz/Estagiário\njoao@email.com | (11) 99999-0000 | Suzano, SP\nRESUMO PROFISSIONAL\nAcostumado a trabalhar em equipe.\nEXPERIÊNCIA PROFISSIONAL\nAtendente · Subway Mai/2026 - Out/2026\nAtendimento a clientes, Operação de caixa, Controle e análise básica de planilhas e Acompanhamento de chamados internos.',
);
check(
  'fragmento de tarefa no corpo não vira headline',
  withFragment.contact.headline === '',
  JSON.stringify(withFragment.contact.headline),
);
check(
  'resumo mantém o typo do usuário ("lindando") sem alteração',
  parsed.content.summary.includes('lindando'),
  parsed.content.summary,
);

console.log('\n== 3. Experiências: empresas, datas e ordem ==');
const experiences = normalizeExperiences(parsed.content.experiences);
check(
  '3 experiências',
  experiences.length === 3,
  JSON.stringify(experiences.map((e) => e.company)),
);
const companies = experiences.map((e) => e.company);
check(
  'ordem cronológica reversa (Subway, Obento, Aristech)',
  companies[0] === 'Subway' &&
    companies[1] === 'Obento do Japa- Delivery' &&
    companies[2] === 'Aristech',
  companies.join(' | '),
);
check(
  'nenhuma empresa tem data no nome',
  experiences.every((e) => !/\b(?:19|20)\d{2}\b/.test(e.company)),
  companies.join(' | '),
);
const subway = experiences.find((e) => e.company === 'Subway');
const obento = experiences.find((e) => e.company === 'Obento do Japa- Delivery');
const aristech = experiences.find((e) => e.company === 'Aristech');
check(
  'Subway: início 05/2026 e fim 10/2026',
  subway?.startDate === '05/2026' && subway?.endDate === '10/2026',
  `${subway?.startDate} - ${subway?.endDate}`,
);
check(
  'Obento: início 10/2025 e fim 01/2026',
  obento?.startDate === '10/2025' && obento?.endDate === '01/2026',
  `${obento?.startDate} - ${obento?.endDate}`,
);
check(
  'Aristech: início 07/2024 e fim 01/2025',
  aristech?.startDate === '07/2024' && aristech?.endDate === '01/2025',
  `${aristech?.startDate} - ${aristech?.endDate}`,
);

console.log('\n== 4. Tópicos divididos e sem duplicata ==');
// "Atendimentos a chamados" e "Atendimento a chamados" contam como um só.
const singularKey = (s: string): string =>
  normalizeExpText(s)
    .split(/\s+/)
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');
const atendimentoCount = (aristech?.bullets ?? []).filter(
  (b) => singularKey(b) === 'atendimento a chamado',
).length;
check(
  '"Atendimento a chamados" aparece exatamente uma vez no Aristech',
  atendimentoCount === 1,
  `${atendimentoCount} — ${(aristech?.bullets ?? []).join(' | ')}`,
);
check(
  'Aristech tem 4 tópicos (lista dividida e duplicata removida)',
  (aristech?.bullets.length ?? 0) === 4,
  `${aristech?.bullets.length ?? 0} — ${(aristech?.bullets ?? []).join(' | ')}`,
);
check(
  'Obento tem 6 tópicos separados',
  (obento?.bullets.length ?? 0) === 6,
  `${obento?.bullets.length ?? 0} — ${(obento?.bullets ?? []).join(' | ')}`,
);
check(
  'Subway tem 7 tópicos separados',
  (subway?.bullets.length ?? 0) === 7,
  `${subway?.bullets.length ?? 0} — ${(subway?.bullets ?? []).join(' | ')}`,
);

console.log('\n== 5. Habilidades em lista corrida ==');
const skills = parsed.content.skills;
check(
  'habilidade "Excel" como item separado',
  skills.includes('Excel'),
  skills.join(' | '),
);
check(
  'habilidade "Pacote Office" como item separado',
  skills.includes('Pacote Office'),
  skills.join(' | '),
);
check(
  'nenhum item contém "Excel Pacote Office"',
  !skills.some((s) => s.includes('Excel Pacote Office')),
  skills.join(' | '),
);

console.log('\n== 6. Formação agrupada ==');
const education = dedupeEducationList(parsed.content.education);
check(
  'nenhuma formação tem instituição "Instituição de ensino"',
  !education.some((e) => e.institution === 'Instituição de ensino'),
  JSON.stringify(education),
);
check(
  'nenhum campo tem "2025 2025"',
  !education.some((e) =>
    [e.degree, e.institution, e.period].some((f) => f.includes('2025 2025')),
  ),
  JSON.stringify(education),
);
check(
  'nenhum grau começa com "- "',
  !education.some((e) => e.degree.startsWith('- ')),
  JSON.stringify(education.map((e) => e.degree)),
);
check(
  'Ensino Médio Técnico em Administração presente',
  education.some((e) =>
    e.degree.includes('Ensino Médio Técnico em Administração'),
  ),
  JSON.stringify(education.map((e) => e.degree)),
);
check(
  'Escola Luiz Bianconi é a instituição do Ensino Médio',
  education.some(
    (e) =>
      e.degree.includes('Ensino Médio') &&
      e.institution.includes('Escola Luiz Bianconi'),
  ),
  JSON.stringify(education),
);
check(
  'Ensino Médio tem período "Cursando (2º ano)"',
  education.some(
    (e) =>
      e.degree.includes('Ensino Médio') &&
      e.period.includes('Cursando (2º ano)'),
  ),
  JSON.stringify(education),
);
check(
  'Curso de Excel 40h presente, sem instituição placeholder',
  education.some(
    (e) => e.degree.includes('Curso de Excel 40h') && !e.institution,
  ),
  JSON.stringify(education),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
