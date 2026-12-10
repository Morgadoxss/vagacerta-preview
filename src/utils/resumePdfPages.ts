/**
 * Matemática da paginação do PDF do currículo — pura, sem DOM, para
 * poder ser testada em Node.
 *
 * O PDF do currículo é a imagem da própria prévia (html2canvas +
 * jsPDF): o papel A4 da tela é rasterizado e fatiado em páginas de
 * 297 mm. O corte de cada página procura uma linha branca (sem tinta)
 * perto do limite da página, para não partir uma linha de texto no
 * meio — quando não há nenhuma linha branca por perto, corta no
 * limite mesmo (último recurso).
 */

/** Largura de uma página A4, em milímetros. */
export const A4_WIDTH_MM = 210;
/** Altura de uma página A4, em milímetros. */
export const A4_HEIGHT_MM = 297;
/** Pixels CSS por milímetro (96 dpi). */
export const PX_PER_MM = 96 / 25.4;
/** Escala da rasterização: 1.5x (144 dpi) — o texto continua nítido
 * na tela e na impressão, e o arquivo fica leve. A escala 2x anterior
 * (192 dpi) não deixava o texto visivelmente mais nítido, mas
 * quadruplicava os pixels da página. */
export const RENDER_SCALE = 1.5;
/** Qualidade do JPEG embutido no PDF (0–1): 0.85 mantém o texto
 * nítido e as faixas de cor lisas, com ~150–200 KB por página.
 * PNG era o problema: o jsPDF embute PNG como pixels crus (uma
 * página A4 em 2x virava ~10 MB no PDF). JPEG é embutido como está
 * (DCTDecode), então o PDF pesa quase o mesmo que o JPEG. */
export const JPEG_QUALITY = 0.85;
/** Janela de busca por uma linha branca perto do limite da página, em px do canvas. */
export const CUT_SEARCH_WINDOW_PX = 120;

/** Um trecho do canvas que vira uma página do PDF. */
export interface PageSlice {
  /** Primeira linha (px do canvas, inclusiva). */
  start: number;
  /** Última linha (px do canvas, exclusiva). */
  end: number;
}

/**
 * Melhor linha para cortar a página: a linha com menos tinta dentro
 * da janela [boundary - searchWindow, boundary]. Em empate, fica com
 * a linha mais próxima do limite (a maior), para desperdiçar o mínimo
 * de espaço. Sem nenhuma linha branca, devolve o próprio limite.
 */
export function findPageCut(
  inkPerRow: number[],
  boundary: number,
  searchWindow: number,
): number {
  const from = Math.max(0, boundary - searchWindow);
  const to = Math.min(boundary, inkPerRow.length - 1);
  if (to < from) return boundary;
  // Menor tinta vence; em empate fica a linha mais próxima do limite
  // (a maior), para desperdiçar o mínimo de espaço.
  let best = to;
  let bestInk = inkPerRow[to] ?? 0;
  for (let row = to - 1; row >= from; row--) {
    const ink = inkPerRow[row] ?? 0;
    if (ink < bestInk) {
      bestInk = ink;
      best = row;
    }
  }
  return best;
}

/**
 * Fatia a altura total do canvas em páginas de `pageHeight` px,
 * cortando cada página numa linha branca perto do limite quando
 * houver uma. Garante progresso (nunca devolve fatia vazia nem entra
 * em loop) mesmo quando o conteúdo não tem nenhuma linha branca.
 */
export function computePageSlices(
  totalHeight: number,
  pageHeight: number,
  inkPerRow: number[],
  searchWindow: number = CUT_SEARCH_WINDOW_PX,
): PageSlice[] {
  const slices: PageSlice[] = [];
  if (totalHeight <= 0 || pageHeight <= 0) return slices;
  let start = 0;
  while (start < totalHeight) {
    const boundary = start + pageHeight;
    if (boundary >= totalHeight) {
      slices.push({ start, end: totalHeight });
      break;
    }
    let cut = findPageCut(inkPerRow, boundary, searchWindow);
    if (cut <= start) cut = boundary;
    slices.push({ start, end: cut });
    start = cut;
  }
  return slices;
}

/** Altura de uma página A4 em px do canvas, na escala de renderização. */
export function pageHeightCanvasPx(): number {
  return Math.round(A4_HEIGHT_MM * PX_PER_MM * RENDER_SCALE);
}
