/**
 * Download DIRETO do currículo como PDF: clicar em "Baixar PDF" baixa
 * o arquivo na pasta Downloads, sem abrir janela de impressão.
 *
 * Fidelidade: o PDF é a imagem da própria prévia — o papel A4 da tela
 * (#printable-document) é rasterizado com html2canvas e embutido no
 * PDF via jsPDF, fatiado em páginas A4. Por isso prévia e PDF são
 * idênticos em todos os 41 modelos: mesmo layout, mesmo cabeçalho,
 * mesmas cores, mesma ordem e mesmo formato.
 *
 * Trade-off honesto: o conteúdo visual vira imagem (o texto não é
 * selecionável na imagem). Para não perder a busca/cópia do texto —
 * importante num currículo, para o recrutador e para o ATS — o PDF
 * ganha também uma camada de texto invisível por baixo da imagem, com
 * as mesmas palavras nas mesmas posições (aproximadas, fonte
 * helvetica). A camada é "melhor esforço": se ela falhar, o download
 * continua só com a imagem, nunca falha por causa dela.
 *
 * Tamanho: a imagem é JPEG (qualidade 0.85) em escala 1.5x — cerca
 * de 150–200 KB por página, leve para enviar em vagas. PNG não serve
 * aqui: o jsPDF embute PNG como pixels crus e uma página A4 em 2x
 * virava ~10 MB no PDF (foi o caso do currículo de 5 MB). A escala
 * 1.5x (144 dpi) mantém o texto nítido na tela e na impressão.
 *
 * Paginação: cada página é cortada numa linha branca perto do limite
 * de 297 mm (ver resumePdfPages.ts), para não partir uma linha de
 * texto no meio — e o corte nunca atravessa um bloco atômico do
 * currículo (entrada de experiência/formação ou título de seção com
 * seu primeiro bloco): o bloco inteiro desce para a próxima página
 * (ver resumePagination.ts). A prévia aplica a mesma regra no layout,
 * então prévia e PDF concordam sobre onde cada página termina.
 */
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { slugifyFileName } from './pdfExport';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  JPEG_QUALITY,
  PX_PER_MM,
  RENDER_SCALE,
  computePageSlices,
  pageHeightCanvasPx,
} from './resumePdfPages';
import {
  measureResumeBlockRanges,
  paginateResumePaper,
  rangesToCanvasPx,
} from './resumePagination';

function buildFileName(base: string): string {
  return `${slugifyFileName(base || 'curriculo', 'curriculo')}.pdf`;
}

/** Prepara um clone do papel fora da tela, em tamanho natural (sem a escala da tela). */
function clonePaperOffscreen(paper: HTMLElement): {
  host: HTMLDivElement;
  clone: HTMLElement;
} {
  const host = document.createElement('div');
  host.style.cssText =
    'position:fixed;left:-10000px;top:0;width:210mm;background:#ffffff;';
  const clone = paper.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.style.margin = '0';
  clone.style.borderRadius = '0';
  clone.style.boxShadow = 'none';
  // Nada que só existe na tela (ex.: botões) vai para o PDF.
  clone.querySelectorAll('.no-print').forEach((el) => el.remove());
  host.appendChild(clone);
  document.body.appendChild(host);
  return { host, clone };
}

/**
 * Tinta por linha do canvas (amostra reduzida): quantos pixels da
 * linha não são brancos. Linha branca = 0. Serve para achar o corte
 * de cada página.
 */
function inkPerRowOf(canvas: HTMLCanvasElement): number[] {
  const sampleWidth = 200;
  const scan = document.createElement('canvas');
  scan.width = sampleWidth;
  scan.height = canvas.height;
  const sctx = scan.getContext('2d');
  if (!sctx) return new Array(canvas.height).fill(1);
  sctx.drawImage(canvas, 0, 0, sampleWidth, canvas.height);
  const data = sctx.getImageData(0, 0, sampleWidth, canvas.height).data;
  const ink: number[] = new Array(canvas.height).fill(0);
  for (let y = 0; y < canvas.height; y++) {
    let count = 0;
    for (let x = 0; x < sampleWidth; x++) {
      const i = (y * sampleWidth + x) * 4;
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) count++;
    }
    ink[y] = count;
  }
  return ink;
}

interface TextLine {
  text: string;
  /** Posição em mm, relativa ao topo/esquerda do papel. */
  topMm: number;
  leftMm: number;
  /** Tamanho da fonte em px (CSS). */
  fontSizePx: number;
  bold: boolean;
  /** Índice da página (0-based) onde a linha cai. */
  page: number;
}

/**
 * Linhas de texto do papel, com posição aproximada — para a camada
 * de texto invisível do PDF. Cada nó de texto vira uma linha (a da
 * primeira linha do nó): nós de uma linha só, que são a maioria,
 * ficam exatos; parágrafos de várias linhas viram uma linha invisível
 * na altura da primeira linha — o texto continua buscável/copiável.
 */
function collectTextLines(
  clone: HTMLElement,
  slicesCssPx: Array<{ start: number; end: number }>,
): TextLine[] {
  const lines: TextLine[] = [];
  const paperRect = clone.getBoundingClientRect();
  const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const raw = node.textContent || '';
    if (!raw.trim()) continue;
    const parent = node.parentElement;
    if (!parent) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    const style = getComputedStyle(parent);
    const fontSizePx = parseFloat(style.fontSize) || 12;
    const bold = parseInt(style.fontWeight, 10) >= 600 || style.fontWeight === 'bold';
    // Só o primeiro retângulo: um nó de várias linhas vira uma linha
    // invisível na altura da primeira — o texto continua buscável e
    // não é duplicado (cada retângulo com o texto inteiro repetiria
    // o parágrafo no copiar/colar).
    const rect = rects[0];
    if (rect && rect.width >= 1 && rect.height >= 1) {
      const topCssPx = rect.top - paperRect.top;
      const leftCssPx = rect.left - paperRect.left;
      let page = slicesCssPx.findIndex(
        (s) => topCssPx >= s.start && topCssPx < s.end,
      );
      if (page < 0) page = slicesCssPx.length - 1;
      lines.push({
        text: raw.replace(/\s+/g, ' ').trim(),
        topMm: topCssPx / PX_PER_MM,
        leftMm: leftCssPx / PX_PER_MM,
        fontSizePx,
        bold,
        page: Math.max(0, page),
      });
    }
  }
  return lines;
}

/** Rasteriza o clone do papel; se os ícones SVG travarem a renderização, tenta sem eles. Devolve também o elemento de fato renderizado (para a camada de texto usar o mesmo). */
async function renderPaperCanvas(
  clone: HTMLElement,
): Promise<{ canvas: HTMLCanvasElement; rendered: HTMLElement }> {
  try {
    await document.fonts?.ready;
  } catch {
    // Sem fontes carregadas, segue com as fontes do sistema.
  }
  try {
    const canvas = await html2canvas(clone, {
      scale: RENDER_SCALE,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
    });
    return { canvas, rendered: clone };
  } catch (firstErr) {
    const svgFree = clone.cloneNode(true) as HTMLElement;
    svgFree.querySelectorAll('svg').forEach((el) => el.remove());
    clone.replaceWith(svgFree);
    try {
      const canvas = await html2canvas(svgFree, {
        scale: RENDER_SCALE,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      return { canvas, rendered: svgFree };
    } catch {
      throw firstErr;
    }
  }
}

/**
 * Baixa o PDF do currículo direto para Downloads, fiel à prévia.
 * Devolve o nome do arquivo salvo.
 */
export async function downloadResumePdfFromPaper(
  paper: HTMLElement,
  fileNameBase: string,
): Promise<string> {
  const fileName = buildFileName(fileNameBase);
  const { host, clone } = clonePaperOffscreen(paper);
  try {
    // O clone herda o layout já paginado da prévia; repagina aqui
    // também para o download não depender da passada da tela — e mede
    // os blocos atômicos do clone para o fatiador nunca cortar dentro
    // deles (rede de segurança da camada da prévia).
    paginateResumePaper(clone);
    const keepOut = rangesToCanvasPx(measureResumeBlockRanges(clone));
    const { canvas, rendered } = await renderPaperCanvas(clone);
    const ink = inkPerRowOf(canvas);
    const slices = computePageSlices(
      canvas.height,
      pageHeightCanvasPx(),
      ink,
      undefined,
      keepOut,
    );
    const slicesCssPx = slices.map((s) => ({
      start: s.start / RENDER_SCALE,
      end: s.end / RENDER_SCALE,
    }));

    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    slices.forEach((slice, index) => {
      if (index > 0) doc.addPage();
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = slice.end - slice.start;
      const sctx = sliceCanvas.getContext('2d');
      if (!sctx) throw new Error('Não foi possível gerar o PDF. Tente de novo.');
      sctx.drawImage(
        canvas,
        0,
        slice.start,
        canvas.width,
        slice.end - slice.start,
        0,
        0,
        canvas.width,
        slice.end - slice.start,
      );
      const heightMm =
        (slice.end - slice.start) / RENDER_SCALE / PX_PER_MM;
      doc.addImage(
        sliceCanvas.toDataURL('image/jpeg', JPEG_QUALITY),
        'JPEG',
        0,
        0,
        A4_WIDTH_MM,
        heightMm,
      );
    });

    // Camada de texto invisível (melhor esforço — nunca derruba o download).
    try {
      const lines = collectTextLines(rendered, slicesCssPx);
      for (const line of lines) {
        doc.setPage(line.page + 1);
        doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
        doc.setFontSize(line.fontSizePx * 0.75);
        doc.text(line.text, line.leftMm, line.topMm + (line.fontSizePx * 0.8) / PX_PER_MM, {
          renderingMode: 'invisible',
        });
      }
    } catch {
      // Sem camada de texto: o PDF continua fiel, só com a imagem.
    }

    doc.setProperties({ title: fileNameBase || 'curriculo' });
    doc.save(fileName);
    return fileName;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Não foi possível')) throw err;
    throw new Error('Não foi possível gerar o PDF. Tente de novo.');
  } finally {
    if (host.isConnected) host.remove();
  }
}

export { A4_HEIGHT_MM, A4_WIDTH_MM };
