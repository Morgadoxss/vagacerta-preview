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

/**
 * Faixa vertical que o corte de página NÃO pode atravessar, em px do
 * canvas — um bloco atômico do currículo (entrada de experiência ou
 * formação, ou título de seção + primeiro bloco). Medida no papel por
 * `measureResumeBlockRanges` (ver resumePagination.ts) e convertida
 * para px do canvas.
 */
export interface KeepOutRange {
  start: number;
  end: number;
}

/**
 * Quanto de um bloco pode passar do limite sem valer como "partido":
 * 2 px CSS (~0,7 mm) na escala de renderização — um filete invisível.
 * Tem que ser o mesmo valor de `BLOCK_SPLIT_TOLERANCE_CSS_PX` (em
 * resumePagination.ts) em px do canvas, para a prévia e o PDF
 * concordarem sobre o que é "partido".
 */
export const KEEP_OUT_TOLERANCE_CANVAS_PX = Math.round(2 * RENDER_SCALE);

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
 *
 * Com `keepOut`, nenhuma linha dentro de um bloco atômico é aceita:
 * - se o limite cai dentro de um bloco que continua bem além dele
 *   (além da tolerância), o corte recua para antes do bloco — o
 *   bloco inteiro desce para a próxima página;
 * - se o bloco termina logo depois do limite (dentro da tolerância,
 *   um filete invisível), a página pode terminar no fim do bloco.
 */
export function findPageCut(
  inkPerRow: number[],
  boundary: number,
  searchWindow: number,
  keepOut: KeepOutRange[] = [],
  tolerancePx: number = KEEP_OUT_TOLERANCE_CANVAS_PX,
): number {
  const from = Math.max(0, boundary - searchWindow);
  const to = Math.min(boundary, inkPerRow.length - 1);
  if (to < from) return boundary;
  const forbidden = (row: number): boolean =>
    keepOut.some((r) => row >= r.start && row < r.end);
  let searchFrom = from;
  let searchTo = to;
  const containing = keepOut.find(
    (r) => boundary >= r.start && boundary < r.end,
  );
  if (containing) {
    if (containing.end - boundary > tolerancePx) {
      // Bloco continua bem além do limite: recua para antes dele.
      searchTo = containing.start;
      searchFrom = Math.max(0, searchTo - searchWindow);
    } else {
      // Bloco termina logo depois do limite: a página termina no fim
      // dele (o filete além da página é invisível).
      searchTo = Math.min(containing.end, inkPerRow.length - 1);
    }
  }
  // Menor tinta vence; em empate fica a linha mais próxima do limite
  // (a maior), para desperdiçar o mínimo de espaço.
  let best = -1;
  let bestInk = Infinity;
  for (let row = searchTo; row >= searchFrom; row--) {
    if (forbidden(row)) continue;
    const ink = inkPerRow[row] ?? 0;
    if (ink < bestInk) {
      bestInk = ink;
      best = row;
    }
  }
  if (best >= 0) return best;
  // Nenhuma linha válida na janela (ex.: bloco maior que a página):
  // corta no limite — dentro do bloco, em último caso. Quem chama
  // decide se aceita ou tenta o corte simples.
  return searchTo;
}

/**
 * Fatia a altura total do canvas em páginas de `pageHeight` px,
 * cortando cada página numa linha branca perto do limite quando
 * houver uma. Garante progresso (nunca devolve fatia vazia nem entra
 * em loop) mesmo quando o conteúdo não tem nenhuma linha branca.
 *
 * Com `keepOut`, o corte nunca atravessa um bloco atômico: se o
 * limite cai dentro de um bloco, a página termina antes dele e o
 * bloco inteiro vai para a próxima. Quando o respeito ao bloco não
 * deixa nenhum corte válido (bloco maior que a página), cai no corte
 * simples na linha branca — em último caso, dentro do bloco.
 */
export function computePageSlices(
  totalHeight: number,
  pageHeight: number,
  inkPerRow: number[],
  searchWindow: number = CUT_SEARCH_WINDOW_PX,
  keepOut: KeepOutRange[] = [],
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
    let cut = findPageCut(inkPerRow, boundary, searchWindow, keepOut);
    if (cut <= start) {
      // Último recurso (bloco maior que a página): corta na linha
      // mais branca perto do limite, mesmo dentro do bloco.
      cut = findPageCut(inkPerRow, boundary, searchWindow);
    }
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
