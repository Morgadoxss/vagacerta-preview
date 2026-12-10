/**
 * Fidelidade prévia x PDF: o PDF baixado tem que ser o mesmo currículo
 * que aparece na tela — mesmo modelo, mesma ordem de seções, mesmo
 * formato de datas, mesmos marcadores e mesmo conteúdo.
 *
 * Regressão do caso do João Pedro (modelo Compacto Pro): na tela o
 * currículo mostrava "Excel • Pacote Office ...", "05/2026 – 10/2026"
 * e "Ensino Médio ... — Escola Luiz Bianconi", mas o PDF saía com
 * "Excel - Pacote Office ...", "05/2026 - 10/2026", "—" virando "-",
 * títulos de seção em azul claro COM régua (na tela não há régua e o
 * azul é escuro) e o contato todo numa linha só. E o subtítulo era um
 * fragmento de tarefa ("básica de planilhas, ...") guardado de uma
 * importação antiga.
 *
 * O teste gera o PDF de verdade (jsPDF em memória) e extrai o texto
 * com o pdfjs — sem abrir navegador.
 *
 * Uso: npx tsx scripts/test-pdf-preview-fidelity.mts
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error pdfjs legacy build sem tipos no Node
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseResumeLocally } from '../shared/localEngine.ts';
import { normalizeExperiences } from '../shared/experienceUtils.ts';
import { dedupeEducationList } from '../shared/educationUtils.ts';
import {
  groupPdfItemsIntoLines,
  orderPdfItemsForReading,
  type PdfTextItemLike,
} from '../src/utils/pdfReadingOrder.ts';
import { buildResumePdfDoc } from '../src/utils/pdfExport.ts';
import type { ResumeContent } from '../shared/types.ts';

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

async function extractSourceText(): Promise<string> {
  const data = new Uint8Array(readFileSync(PDF_PATH));
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageTexts: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items: PdfTextItemLike[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const t = item as any;
      const tr = Array.isArray(t.transform) ? t.transform : null;
      items.push({
        str: t.str,
        x: tr ? tr[4] : null,
        y: tr ? tr[5] : null,
        width: typeof t.width === 'number' ? t.width : 0,
        height: t.height || 0,
        hasEOL: Boolean(t.hasEOL),
        fontSize: tr ? Math.max(Math.abs(tr[0] || 0), Math.abs(tr[3] || 0)) : undefined,
      });
    }
    pageTexts.push(groupPdfItemsIntoLines(orderPdfItemsForReading(items)).join('\n'));
  }
  return pageTexts.join('\n\n').trim();
}

/** Texto do PDF gerado, um item por linha (preserva a quebra de linha do desenho). */
async function extractGeneratedText(doc: ReturnType<typeof buildResumePdfDoc>): Promise<string> {
  const bytes = doc.output('arraybuffer') as ArrayBuffer;
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const lines: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const tc = await page.getTextContent();
    for (const item of tc.items) {
      if ('str' in item && (item as any).str.trim()) {
        lines.push((item as any).str as string);
      }
    }
  }
  return lines.join('\n');
}

const sourceText = await extractSourceText();
const parsed = parseResumeLocally(sourceText);
const content: ResumeContent = {
  ...parsed.content,
  experiences: normalizeExperiences(parsed.content.experiences),
  education: dedupeEducationList(parsed.content.education),
  // Formato usado nos prints do usuário: texto corrido em tudo.
  textFormats: {
    objective: 'corrido',
    summary: 'corrido',
    experiences: 'corrido',
    education: 'corrido',
    skills: 'corrido',
  },
};
const contact = {
  ...parsed.contact,
  fullName: 'João Pedro',
  email: 'joaopedrossantos39@gmail.com',
  phone: '(11) 99923-0335',
  location: 'Suzano, SP',
  // Fragmento de tarefa guardado de importação antiga (o caso real).
  headline: 'básica de planilhas, Acompanhamento de chamados internos',
};

console.log('\n== 1. PDF Compacto Pro: mesmo conteúdo e marcadores da prévia ==');
const compacto = buildResumePdfDoc({
  contact,
  content,
  template: 'compacto',
  accent: 'azul',
});
const compactoText = await extractGeneratedText(compacto);
const compactoLines = compactoText.split('\n');

check('nome presente', compactoText.includes('João Pedro'));
check(
  'ordem das seções igual à prévia (objetivo, resumo, experiência, habilidades, formação)',
  ['OBJETIVO', 'RESUMO PROFISSIONAL', 'EXPERIÊNCIA PROFISSIONAL', 'HABILIDADES E FERRAMENTAS', 'FORMAÇÃO ACADÊMICA'].every(
    (label, i, arr) => i === 0 || compactoText.indexOf(label) > compactoText.indexOf(arr[i - 1]),
  ),
  compactoText.slice(0, 200).replace(/\n/g, ' | '),
);
check(
  'datas com travessão igual à prévia (05/2026 – 10/2026)',
  compactoText.includes('05/2026 – 10/2026'),
  compactoLines.find((l) => l.includes('2026')) ?? '',
);
check(
  'datas sem hífen no lugar do travessão',
  !compactoText.includes('05/2026 - 10/2026'),
);
check(
  'habilidades com "•" igual à prévia',
  compactoText.includes('Excel') && compactoText.includes('•'),
  compactoLines.find((l) => l.includes('Excel')) ?? '',
);
check(
  'habilidades sem "-" no lugar do "•"',
  !compactoText.includes('Excel - Pacote Office'),
);
check(
  'formação com "—" igual à prévia',
  compactoText.includes('Ensino Médio Técnico em Administração — Escola Luiz Bianconi'),
  compactoLines.find((l) => l.includes('Escola Luiz')) ?? '',
);
check(
  'contato empilhado (nenhuma linha junta E-mail e Telefone)',
  !compactoLines.some((l) => l.includes('E-mail:') && l.includes('Telefone:')),
  compactoLines.find((l) => l.includes('E-mail:')) ?? '',
);
check(
  'objetivo presente na íntegra',
  compactoText.includes('Busco oportunidade como Jovem Aprendiz/Estagiário'),
);
check(
  'experiências separadas (Subway, Obento, Aristech)',
  ['Subway', 'Obento do Japa', 'Aristech'].every((c) => compactoText.includes(c)),
);
check(
  'título da experiência com "·" igual à prévia (Atendente · Subway)',
  compactoText.includes('Atendente · Subway'),
);

console.log('\n== 2. Título fragmentado não vira subtítulo no PDF ==');
check(
  'fragmento "básica de planilhas" NÃO aparece no PDF',
  !compactoText.includes('básica de planilhas'),
);
const cleanContact = { ...contact, headline: 'Assistente Administrativo' };
const cleanDoc = buildResumePdfDoc({
  contact: cleanContact,
  content,
  template: 'compacto',
  accent: 'azul',
});
const cleanText = await extractGeneratedText(cleanDoc);
check(
  'título declarado aparece no PDF',
  cleanText.includes('Assistente Administrativo'),
);

console.log('\n== 3. Modelo respeitado: Sidebar Moderna usa a sidebar no PDF ==');
const lateral = buildResumePdfDoc({
  contact: cleanContact,
  content,
  template: 'lateral',
  accent: 'azul',
});
const lateralText = await extractGeneratedText(lateral);
check(
  'PDF lateral tem a sidebar (rótulos CONTATO e COMPETENCIAS)',
  lateralText.includes('CONTATO') && lateralText.includes('COMPETENCIAS'),
);
check(
  'PDF compacto NÃO tem sidebar',
  !compactoText.includes('CONTATO'),
);
check(
  'PDF lateral também respeita a ordem das seções',
  lateralText.indexOf('OBJETIVO') < lateralText.indexOf('EXPERIÊNCIA PROFISSIONAL'),
);
check(
  'PDF lateral também usa travessão nas datas',
  lateralText.includes('05/2026 – 10/2026'),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join(' | '));
  process.exit(1);
}
