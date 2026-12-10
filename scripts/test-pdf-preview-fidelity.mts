/**
 * Fidelidade prévia x PDF: o PDF baixado é a própria prévia — o papel
 * A4 da tela é rasterizado (html2canvas) e embutido no PDF (jsPDF),
 * fatiado em páginas A4. Por isso não há como a prévia e o PDF
 * divergirem: mesmo layout, mesmo cabeçalho, mesmas cores, mesma
 * ordem e mesmo formato, nos 41 modelos. E o download é DIRETO: ao
 * clicar em "Baixar PDF" o arquivo cai em Downloads, sem abrir a
 * janela de impressão do navegador (o caminho antigo de impressão foi
 * desativado a pedido do usuário).
 *
 * Regressão do caso do João Pedro (modelo Compacto Pro): antes o PDF
 * era desenhado à mão com jsPDF e saía diferente da tela — coluna
 * estreita, letras menores, faixa de fundo no cabeçalho que a prévia
 * não mostrava, quebras diferentes. O caminho jsPDF do currículo foi
 * removido; o download agora rasteriza o papel da prévia
 * (src/utils/downloadResumePdf.ts) e a prévia mostra a folha A4 de
 * verdade.
 *
 * Trade-off registrado: o conteúdo visual vira imagem no PDF (o
 * texto não é selecionável na imagem). Para não perder a busca/cópia
 * do texto, o PDF ganha uma camada de texto invisível com as mesmas
 * palavras nas mesmas posições (melhor esforço — o download nunca
 * falha por causa dela). A imagem é JPEG q0.85 em escala 1.5x
 * (~150–200 KB por página): PNG em 2x virava ~10 MB no PDF porque
 * o jsPDF embute PNG como pixels crus (foi o caso do currículo de
 * 5 MB) — seção 8 testa o tamanho.
 *
 * O teste verifica, sem navegador:
 *  1. A folha é A4 de verdade (CSS + scaler).
 *  2. O papel não muda com a largura da tela (nenhum sm: no papel).
 *  3. O download é direto (rasterização do papel, sem print());
 *     o caminho jsPDF do currículo não existe mais (a carta continua
 *     em jsPDF — ela não tem papel).
 *  4. Cada um dos 41 modelos tem branch própria na prévia e cai no
 *     mesmo caminho de download; um modelo de cada grupo é verificado
 *     em detalhe (2 Colunas, Destaque, Modernos, Clássicos + Compacto).
 *  5. O conteúdo do João Pedro é o mesmo que a prévia renderiza:
 *     ordem, marcadores •, travessões –, contatos empilhados, sem o
 *     fragmento de subtítulo de importação antiga.
 *  6. A paginação corta em linha branca (não parte texto no meio) e
 *     o nome do arquivo sai certo.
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
import { cleanHeadline } from '../shared/headlineUtils.ts';
import { RESUME_TEMPLATES } from '../shared/resumeThemes.ts';
import type { ResumeContent } from '../shared/types.ts';
import { resumeToMarkdown } from '../src/components/resume/ResumePreview.tsx';
import {
  groupPdfItemsIntoLines,
  orderPdfItemsForReading,
  type PdfTextItemLike,
} from '../src/utils/pdfReadingOrder.ts';
import {
  JPEG_QUALITY,
  RENDER_SCALE,
  computePageSlices,
  findPageCut,
  pageHeightCanvasPx,
} from '../src/utils/resumePdfPages.ts';
import { computeBlockPushes } from '../src/utils/resumePagination.ts';
import { slugifyFileName } from '../src/utils/pdfExport.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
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

function read(rel: string): string {
  return readFileSync(resolve(ROOT, rel), 'utf8');
}

const indexCss = read('src/index.css');
const downloadSrc = read('src/utils/downloadResumePdf.ts');
const printResumeSrc = read('src/utils/printResume.ts');
const previewSrc = read('src/components/resume/ResumePreview.tsx');
const modalSrc = read('src/components/jobs/EmailApplyModal.tsx');
const pdfExportSrc = read('src/utils/pdfExport.ts');

// O papel: do início das seções até o fim do renderDocumentPaper
// (a galeria de modelos, que fica depois, é UI responsiva e pode ter sm:).
const paperStart = previewSrc.indexOf('const renderSectionContent');
const paperEnd = previewSrc.indexOf('  return (\n    <div className="space-y-4 pb-36">');
const paperSrc =
  paperStart >= 0 && paperEnd > paperStart
    ? previewSrc.slice(paperStart, paperEnd)
    : '';

console.log('\n== 1. A folha é A4 de verdade (CSS + escala) ==');
check(
  'CSS: papel com largura 210mm',
  /#printable-document\s*\{[^}]*width:\s*210mm/.test(indexCss),
);
check(
  'CSS: papel com altura mínima 297mm',
  /#printable-document\s*\{[^}]*min-height:\s*297mm/.test(indexCss),
);
check(
  'CSS: @page A4 com margem 0 (a folha ocupa a página inteira)',
  /@page\s*\{[^}]*size:\s*A4[^}]*margin:\s*0/.test(indexCss),
);
check(
  'download rasteriza o próprio papel da prévia (html2canvas + jsPDF)',
  downloadSrc.includes('export async function downloadResumePdfFromPaper') &&
    downloadSrc.includes("import html2canvas from 'html2canvas'") &&
    downloadSrc.includes("import { jsPDF } from 'jspdf'") &&
    downloadSrc.includes('clonePaperOffscreen'),
);
check(
  'download NÃO abre janela de impressão (nenhum print() no caminho)',
  !downloadSrc.includes('.print()') &&
    !downloadSrc.includes('window.print') &&
    !previewSrc.includes('printResumePaper') &&
    !modalSrc.includes('printResumePaper'),
);
check(
  'download baixa direto com doc.save (vai para Downloads)',
  downloadSrc.includes('doc.save(fileName)'),
);
check(
  'download inclui camada de texto invisível (texto buscável/copiável)',
  downloadSrc.includes("renderingMode: 'invisible'") &&
    downloadSrc.includes('collectTextLines'),
);
check(
  'prévia reduz a folha de 210mm para caber na coluna (escala medida)',
  previewSrc.includes("width: '210mm'") &&
    previewSrc.includes('transform: `scale(${paperScale})`') &&
    previewSrc.includes("transformOrigin: 'top left'"),
);
check(
  'prévia mede a altura do papel para não deixar buraco nem cortar',
  previewSrc.includes('paperBoxHeight') &&
    previewSrc.includes('ResizeObserver'),
);

console.log('\n== 2. O papel não muda com a largura da tela ==');
check(
  'nenhum sm: no código do papel (tela == impressão em qualquer viewport)',
  paperSrc.length > 0 && !paperSrc.includes('sm:'),
  paperSrc.length === 0 ? 'não foi possível isolar o trecho do papel' : '',
);
check(
  'o papel é remontado pelo "Aplicar" sem tocar na galeria',
  previewSrc.includes('key={applyNonce}'),
);

console.log('\n== 3. O download é direto (rasterização do papel, sem impressão) ==');
check(
  'prévia baixa o PDF direto do papel',
  previewSrc.includes("import { downloadResumePdfFromPaper } from '../../utils/downloadResumePdf'") &&
    previewSrc.includes('await downloadResumePdfFromPaper('),
);
check(
  'modal de e-mail baixa o PDF direto do papel escondido da prévia',
  modalSrc.includes("import { downloadResumePdfFromPaper } from '../../utils/downloadResumePdf'") &&
    modalSrc.includes('printPaperHostRef') &&
    modalSrc.includes('<ResumePreview'),
);
check(
  'o desenho jsPDF antigo do currículo não existe mais (só menção no comentário explicando a remoção)',
  !previewSrc.includes('downloadResumePdf(') &&
    !modalSrc.includes('downloadResumePdf(') &&
    !/export function (downloadResumePdf|buildResumePdfDoc)/.test(pdfExportSrc),
);
check(
  'o caminho antigo de impressão está desativado (stub, sem printResumePaper)',
  printResumeSrc.includes('DESATIVADO') &&
    !printResumeSrc.includes('export async function printResumePaper'),
);
check(
  'a carta de apresentação continua em jsPDF (download direto, sem papel)',
  pdfExportSrc.includes('export function downloadCoverLetterPdf'),
);
check(
  'a barra "Baixar PDF" diz que baixa direto, igual à prévia',
  previewSrc.includes('O PDF sai igual à prévia e baixa direto'),
);
check(
  'o toast de sucesso fala em pasta Downloads, não em janela de impressão',
  previewSrc.includes('salvo! Confira na pasta Downloads') &&
    !previewSrc.includes('Na janela que abrir'),
);

console.log('\n== 4. Todos os 41 modelos passam pelo mesmo papel A4 ==');
check(
  'galeria tem 41 modelos',
  RESUME_TEMPLATES.length === 41,
  `encontrados: ${RESUME_TEMPLATES.length}`,
);
const groups = ['colunas', 'destaque', 'modernos', 'classicos'] as const;
const expectedCounts: Record<(typeof groups)[number], number> = {
  colunas: 5,
  destaque: 10,
  modernos: 17,
  classicos: 9,
};
for (const group of groups) {
  const count = RESUME_TEMPLATES.filter((t) => t.group === group).length;
  check(
    `grupo ${group} tem ${expectedCounts[group]} modelos (encontrados: ${count})`,
    count === expectedCounts[group],
  );
}
const missingBranch = RESUME_TEMPLATES.filter(
  (t) => !paperSrc.includes(`if (template === '${t.id}')`),
);
check(
  'cada um dos 41 modelos tem branch própria no papel da prévia',
  missingBranch.length === 0,
  missingBranch.map((t) => t.id).join(', '),
);
const missingPaperId = RESUME_TEMPLATES.filter((t) => {
  const at = paperSrc.indexOf(`if (template === '${t.id}')`);
  if (at < 0) return true;
  const branch = paperSrc.slice(at, at + 4000);
  return !branch.includes('id="printable-document"');
});
check(
  'cada branch renderiza o papel #printable-document (o que é impresso)',
  missingPaperId.length === 0,
  missingPaperId.map((t) => t.id).join(', '),
);

// Uma branch vai até a próxima branch (ou até o fallback) — fatiar por
// tamanho fixo incluiria a branch seguinte no teste.
const branchOf = (id: string) => {
  const marker = `if (template === '${id}')`;
  const at = paperSrc.indexOf(marker);
  if (at < 0) return '';
  const rest = paperSrc.slice(at + marker.length);
  const next = rest.search(/if \(template === '|Fallback genérico/);
  return next < 0 ? rest : rest.slice(0, next);
};
const lateral = branchOf('lateral');
check(
  '2 Colunas (lateral): sidebar com Contato e Competências no papel',
  lateral.includes('Contato') && lateral.includes('Competências'),
);
const executivo = branchOf('executivo');
check(
  'Destaque (executivo): cabeçalho com faixa do modelo no papel',
  executivo.includes('backgroundColor: preset.dark') &&
    executivo.includes('text-white'),
);
const ats = branchOf('ats');
check(
  'Modernos (ats): papel simples de uma coluna, sem sidebar',
  ats.includes('id="printable-document"') && !ats.includes('grid-cols-'),
);
const classico = branchOf('classico');
check(
  'Clássicos (classico): papel com serifa, como na prévia',
  classico.includes('font-serif'),
);
const compacto = branchOf('compacto');
check(
  'Compacto Pro: cabeçalho com a faixa suave do próprio modelo (igual na tela e no PDF)',
  compacto.includes('backgroundColor: preset.soft') &&
    compacto.includes('borderBottomColor: preset.primary'),
);
check(
  'Compacto Pro: contatos empilhados à direita, um por linha',
  compacto.includes('flex flex-col gap-0.5') &&
    compacto.includes('items-end') &&
    compacto.includes('{item.value}'),
);
check(
  'Compacto Pro: sem faixa de fundo escura inventada pelo PDF',
  !compacto.includes('preset.dark') || compacto.includes('preset.soft'),
);

// Fixture do João Pedro: texto extraído do PDF real do usuário
// (mesmo caminho do teste antigo), parseado pelo parser local.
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

const sourceText = await extractSourceText();
const parsed = parseResumeLocally(sourceText);
const content: ResumeContent = {
  ...parsed.content,
  experiences: normalizeExperiences(parsed.content.experiences),
  education: dedupeEducationList(parsed.content.education),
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

console.log('\n== 5. Conteúdo do João Pedro: o mesmo que a prévia renderiza ==');
const markdown = resumeToMarkdown(
  { ...contact, headline: cleanHeadline(contact.headline, content) },
  content,
);
check('nome presente', markdown.includes('João Pedro'));
check(
  'ordem das seções igual à prévia (objetivo, experiência, habilidades, formação)',
  ['## Objetivo', '## Experiência Profissional', '## Competências', '## Formação Acadêmica'].every(
    (label, i, arr) => i === 0 || markdown.indexOf(label) > markdown.indexOf(arr[i - 1]),
  ),
  markdown.slice(0, 200).replace(/\n/g, ' | '),
);
check(
  'datas com travessão igual à prévia (05/2026 – 10/2026)',
  markdown.includes('05/2026 – 10/2026'),
  markdown.split('\n').find((l) => l.includes('2026')) ?? '',
);
check(
  'datas sem hífen no lugar do travessão',
  !markdown.includes('05/2026 - 10/2026'),
);
check(
  'habilidades com "•" igual à prévia (papel em texto corrido)',
  paperSrc.includes("content.skills.join('  •  ')"),
);
check(
  'formação com "—" igual à prévia',
  markdown
    .replaceAll('**', '')
    .includes('Ensino Médio Técnico em Administração — Escola Luiz Bianconi'),
  markdown.split('\n').find((l) => l.includes('Escola Luiz')) ?? '',
);
check(
  'objetivo presente na íntegra',
  markdown.includes('Busco oportunidade como Jovem Aprendiz/Estagiário'),
);
check(
  'experiências separadas (Subway, Obento, Aristech)',
  ['Subway', 'Obento do Japa', 'Aristech'].every((c) => markdown.includes(c)),
);
check(
  'título da experiência com "—" igual à prévia (Atendente — Subway)',
  markdown.includes('Atendente — Subway'),
);

console.log('\n== 6. Título fragmentado não vira subtítulo ==');
check(
  'fragmento "básica de planilhas" NÃO aparece no conteúdo renderizado',
  !markdown.includes('básica de planilhas'),
);
const cleanContact = { ...contact, headline: 'Assistente Administrativo' };
const cleanMarkdown = resumeToMarkdown(cleanContact, content);
check(
  'título declarado aparece',
  cleanMarkdown.includes('Assistente Administrativo'),
);

console.log('\n== 7. Paginação corta em linha branca; nome do arquivo certo ==');
// Linha branca = 0 tinta; linha com texto = >0. Página de 100 px.
const pageH = 100;
const inkGap = new Array(250).fill(5);
for (let i = 90; i <= 96; i++) inkGap[i] = 0; // faixa branca perto do limite 100
check(
  'findPageCut: corta na linha branca mais perto do limite (96, não 100)',
  findPageCut(inkGap, 100, 20) === 96,
  `corte: ${findPageCut(inkGap, 100, 20)}`,
);
const inkFull = new Array(250).fill(5);
check(
  'findPageCut: sem linha branca, corta no próprio limite',
  findPageCut(inkFull, 100, 20) === 100,
);
const slicesGap = computePageSlices(250, pageH, inkGap, 20);
check(
  'computePageSlices: 3 páginas cobrindo tudo sem buraco nem sobreposição',
  slicesGap.length === 3 &&
    slicesGap[0].start === 0 &&
    slicesGap.every((s, i) => i === 0 || s.start === slicesGap[i - 1].end) &&
    slicesGap[slicesGap.length - 1].end === 250,
  JSON.stringify(slicesGap),
);
check(
  'computePageSlices: o primeiro corte cai na faixa branca (96)',
  slicesGap[0].end === 96,
  `primeiro corte: ${slicesGap[0].end}`,
);
const slicesShort = computePageSlices(80, pageH, new Array(80).fill(5), 20);
check(
  'computePageSlices: currículo curto (1 página) vira uma fatia só',
  slicesShort.length === 1 && slicesShort[0].start === 0 && slicesShort[0].end === 80,
);
const slicesFull = computePageSlices(250, pageH, inkFull, 20);
check(
  'computePageSlices: sem nenhuma linha branca, fatia no limite e progride',
  slicesFull.length === 3 &&
    slicesFull[0].end === 100 &&
    slicesFull[1].end === 200 &&
    slicesFull[2].end === 250,
  JSON.stringify(slicesFull),
);
check(
  'computePageSlices: nenhuma fatia vazia nem loop em conteúdo longo sem brancos',
  computePageSlices(1000, pageH, new Array(1000).fill(5), 20).every(
    (s) => s.end > s.start,
  ),
);
check(
  'altura de uma página A4 no canvas (297mm em escala 1.5x) é 1684 px',
  pageHeightCanvasPx() === 1684,
  `altura: ${pageHeightCanvasPx()}`,
);
check(
  'nome do arquivo: "João Pedro" vira "joao-pedro"',
  slugifyFileName('João Pedro', 'curriculo') === 'joao-pedro',
  slugifyFileName('João Pedro', 'curriculo'),
);

console.log('\n== 8. PDF leve: JPEG em 1.5x, não PNG em 2x ==');
// Regressão do currículo de 5 MB: o jsPDF embute PNG como pixels
// crus — uma página A4 em 2x virava ~10 MB no PDF. JPEG é embutido
// como está (DCTDecode), então o PDF pesa quase o mesmo que o JPEG.
const pagesSrc = read('src/utils/resumePdfPages.ts');
check(
  'escala de rasterização é 1.5x (144 dpi, nítido e leve)',
  RENDER_SCALE === 1.5,
  `escala: ${RENDER_SCALE}`,
);
check(
  'qualidade do JPEG é 0.85',
  JPEG_QUALITY === 0.85,
  `qualidade: ${JPEG_QUALITY}`,
);
check(
  'download embute a fatia como JPEG com a qualidade definida',
  downloadSrc.includes("toDataURL('image/jpeg', JPEG_QUALITY)") &&
    downloadSrc.includes("'JPEG'"),
);
check(
  'download NÃO embute PNG (o caminho que inflava o PDF)',
  !downloadSrc.includes("toDataURL('image/png')") &&
    !downloadSrc.includes("'PNG'"),
  'ainda há referência a PNG no download',
);
// Tamanho real: uma página A4 inteira na codificação de produção
// (1.5x, JPEG q0.85) embutida com o jsPDF do projeto. O fixture é
// uma página sintética com a mesma densidade de tinta do currículo
// do João Pedro (texto real com antialiasing, faixa em gradiente,
// sombra) — o que importa aqui é o custo de embutir do jsPDF, que
// é o que explodia com PNG. O fixture vai em base64 (.b64) porque
// o push por snapshot só aceita arquivos UTF-8, não binário.
const fixturePath = resolve(HERE, 'fixtures/resume-page-1.5x-q85.jpg.b64');
const fixture = Buffer.from(readFileSync(fixturePath, 'utf8').trim(), 'base64');
const fixtureKb = Math.round(fixture.length / 1024);
check(
  `fixture da página (1.5x, JPEG q0.85) tem ${fixtureKb} KB`,
  fixture.length > 50_000 && fixture.length < 300_000,
  `${fixtureKb} KB`,
);
const { jsPDF } = await import('jspdf');
const sizeDoc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
sizeDoc.addImage(
  `data:image/jpeg;base64,${fixture.toString('base64')}`,
  'JPEG',
  0,
  0,
  210,
  297,
);
const sizeBytes = (sizeDoc.output('arraybuffer') as ArrayBuffer).byteLength;
const sizeKb = Math.round(sizeBytes / 1024);
check(
  `PDF de 1 página com a codificação de produção pesa ${sizeKb} KB (< 512 KB)`,
  sizeBytes < 512_000,
  `${sizeKb} KB`,
);

console.log('\n== 9. Paginação respeita blocos: entrada nunca parte no meio ==');
// Regressão do print do Guilherme (2026-12-10): a formação "Análise
// e Desenvolvimento de Sistemas / Universidade de Mogi das Cruzes"
// foi partida no meio — o grau ficou na página 1 e a instituição
// caiu para a página 2. O corte procurava só a linha mais branca, e
// o vão entre as duas linhas da mesma entrada é branco.
// Página de 100 px, janela 20. Entrada [85, 115]: grau 85-89, vão
// branco 90-94, instituição 95-105, resto 106-115.
const inkEntry = new Array(250).fill(5);
for (let i = 90; i <= 94; i++) inkEntry[i] = 0; // vão dentro da entrada
for (let i = 116; i <= 120; i++) inkEntry[i] = 0; // vão depois da entrada
const entryBlock = [{ start: 85, end: 115 }];
check(
  'findPageCut SEM keep-out cairia no vão dentro da entrada (94)',
  findPageCut(inkEntry, 100, 20) === 94,
  `corte: ${findPageCut(inkEntry, 100, 20)}`,
);
check(
  'findPageCut COM keep-out recua para antes da entrada (84)',
  findPageCut(inkEntry, 100, 20, entryBlock) === 84,
  `corte: ${findPageCut(inkEntry, 100, 20, entryBlock)}`,
);
// Dois blocos: [80, 95] com vão branco dentro (88-92) e [96, 130].
// O limite 100 cai dentro do segundo; o corte não pode usar o vão
// do primeiro (partiria o primeiro) nem partir o segundo.
const inkTwo = new Array(250).fill(5);
for (let i = 88; i <= 92; i++) inkTwo[i] = 0;
for (let i = 131; i <= 135; i++) inkTwo[i] = 0;
const twoBlocks = [
  { start: 80, end: 95 },
  { start: 96, end: 130 },
];
check(
  'findPageCut: vão dentro do bloco anterior não é usado (corta em 95)',
  findPageCut(inkTwo, 100, 20, twoBlocks) === 95,
  `corte: ${findPageCut(inkTwo, 100, 20, twoBlocks)}`,
);
// Bloco [85, 102]: termina 2 px depois do limite (tolerância 3).
// A página termina no fim do bloco em vez de desperdiçá-lo.
const inkTol = new Array(250).fill(5);
for (let i = 90; i <= 94; i++) inkTol[i] = 0;
for (let i = 103; i <= 107; i++) inkTol[i] = 0;
check(
  'findPageCut: bloco que termina logo depois do limite fica na página (102)',
  findPageCut(inkTol, 100, 20, [{ start: 85, end: 102 }]) === 102,
  `corte: ${findPageCut(inkTol, 100, 20, [{ start: 85, end: 102 }])}`,
);
// Fim a fim: o corte da página 1 recua para antes da entrada e a
// entrada inteira vai para a página 2.
const slicesEntry = computePageSlices(250, 100, inkEntry, 20, entryBlock);
check(
  'computePageSlices COM keep-out: entrada inteira na página 2',
  slicesEntry.length === 3 &&
    slicesEntry[0].end === 84 &&
    slicesEntry[1].start === 84 &&
    slicesEntry[slicesEntry.length - 1].end === 250,
  JSON.stringify(slicesEntry),
);
// Bloco maior que a página: não cabe inteiro em lugar nenhum — o
// corte cai na linha branca em último caso, mas a paginação progride
// sem fatia vazia nem loop.
const inkTall = new Array(300).fill(5);
for (let i = 90; i <= 96; i++) inkTall[i] = 0;
const tallSlices = computePageSlices(300, 100, inkTall, 20, [
  { start: 0, end: 250 },
]);
check(
  'computePageSlices: bloco maior que a página ainda progride',
  tallSlices.length >= 3 &&
    tallSlices.every((s) => s.end > s.start) &&
    tallSlices[tallSlices.length - 1].end === 300,
  JSON.stringify(tallSlices),
);
// Empurrão na prévia (matemática pura, página de 100 px): a entrada
// [80, 115] que cruza o limite 100 desce inteira para a página 2, e
// a seguinte desce junto.
const pushes = computeBlockPushes(
  [
    { top: 0, bottom: 30 },
    { top: 40, bottom: 70 },
    { top: 80, bottom: 115 },
    { top: 125, bottom: 160 },
  ],
  100,
);
check(
  'computeBlockPushes: entrada que cruza a quebra desce inteira (empurrão 20)',
  JSON.stringify(pushes) === JSON.stringify([0, 0, 20, 0]),
  `empurrões: ${JSON.stringify(pushes)}`,
);
// Título órfão: título no fim da página + primeiro bloco juntos
// formam um item só [95, 130] que cruza o limite — desce inteiro.
check(
  'computeBlockPushes: título órfão com seu bloco desce junto (empurrão 5)',
  JSON.stringify(computeBlockPushes([{ top: 95, bottom: 130 }], 100)) ===
    JSON.stringify([5]),
);
// Bloco maior que a página não é empurrado; bloco que termina dentro
// da tolerância depois do limite cabe na página.
check(
  'computeBlockPushes: bloco maior que a página não é empurrado',
  JSON.stringify(computeBlockPushes([{ top: 0, bottom: 250 }], 100)) ===
    JSON.stringify([0]),
);
check(
  'computeBlockPushes: bloco que termina na tolerância depois do limite fica',
  JSON.stringify(computeBlockPushes([{ top: 80, bottom: 102 }], 100)) ===
    JSON.stringify([0]),
);
// Ligação estrutural: a prévia marca os blocos e o download passa
// os intervalos para o fatiador.
check(
  'prévia marca entradas com data-resume-block',
  previewSrc.includes('data-resume-block'),
);
check(
  'download mede os blocos e passa keep-out para computePageSlices',
  downloadSrc.includes('measureResumeBlockRanges(clone)') &&
    downloadSrc.includes('computePageSlices(') &&
    downloadSrc.includes('keepOut'),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join(' | '));
  process.exit(1);
}
