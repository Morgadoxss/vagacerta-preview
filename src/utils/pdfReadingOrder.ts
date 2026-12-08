/**
 * Ordem de leitura de PDFs — o extrator do site lia os itens na ordem
 * em que o pdfjs os entrega, e em currículos de DUAS colunas isso
 * embaralha tudo: os dois cargos vinham primeiro e TODOS os tópicos
 * depois, então o Nadir ficava sem nenhum tópico e o Sniper herdava
 * os 10. Também misturava contato/formação no meio do histórico.
 *
 * Estas funções são puras (sem pdfjs) para poderem ser testadas em
 * Node com os itens reais do PDF do Guilherme.
 */

export interface PdfTextItemLike {
  str: string;
  /** Posição x do item na página (null quando desconhecida). */
  x: number | null;
  /** Posição y do item na página (null quando desconhecida). */
  y: number | null;
  width: number;
  height: number;
  hasEOL: boolean;
  /** Tamanho da fonte (escala do transform), quando conhecido. */
  fontSize?: number;
}

const PAGE_FOOTER_PATTERN =
  /^(?:.*?\s+)?(?:page|p[áa]gina)\s+\d+\s+(?:of|de)\s+\d+$/i;

function ySpan(items: PdfTextItemLike[]): number {
  const ys = items
    .map((i) => i.y)
    .filter((y): y is number => y !== null);
  if (ys.length === 0) return 0;
  return Math.max(...ys) - Math.min(...ys);
}

/**
 * Ordena os itens de uma página na ordem de leitura humana.
 *
 * Detecta duas colunas quando as posições x formam dois grupos bem
 * separados (maior vão >= 90px entre x iniciais, com pelo menos 5
 * itens e 200px de altura em cada lado, e pelo menos 3 itens longos
 * no grupo da direita — para não confundir datas alinhadas à direita
 * com uma segunda coluna). Nesse caso lê a coluna da esquerda de
 * cima para baixo e depois a da direita. Sem duas colunas claras,
 * mantém a ordem original do pdfjs.
 */
export function orderPdfItemsForReading<T extends PdfTextItemLike>(
  items: T[],
): T[] {
  const usable = items.filter(
    (i) => i.str.trim().length > 0 && i.x !== null && i.y !== null,
  );
  if (usable.length < 10) return items;

  const xs = [...new Set(usable.map((i) => Math.round(i.x as number)))].sort(
    (a, b) => a - b,
  );
  let bestGap = 0;
  let bestSplit = -1;
  for (let i = 0; i < xs.length - 1; i++) {
    const gap = xs[i + 1] - xs[i];
    if (gap > bestGap) {
      bestGap = gap;
      bestSplit = (xs[i] + xs[i + 1]) / 2;
    }
  }

  if (bestGap >= 90 && bestSplit > 0) {
    const left = usable.filter((i) => (i.x as number) < bestSplit);
    const right = usable.filter((i) => (i.x as number) >= bestSplit);
    const rightLong = right.filter((i) => i.str.trim().length >= 20).length;
    if (
      left.length >= 5 &&
      right.length >= 5 &&
      ySpan(left) >= 200 &&
      ySpan(right) >= 200 &&
      rightLong >= 3
    ) {
      const byReading = (a: PdfTextItemLike, b: PdfTextItemLike) =>
        (b.y as number) - (a.y as number) || (a.x as number) - (b.x as number);
      const rest = items.filter((i) => !usable.includes(i));
      return [...left.sort(byReading), ...right.sort(byReading), ...rest];
    }
  }

  return items;
}

/**
 * Agrupa itens já ordenados em linhas de texto (mesma lógica que o
 * extrator usava: quebra de linha quando o y muda mais de 4px, junta
 * itens da mesma linha com espaço quando há vão entre eles).
 */
export function groupPdfItemsIntoLines<T extends PdfTextItemLike>(
  items: T[],
): string[] {
  let lastY: number | null = null;
  let lastEndX: number | null = null;
  const lines: string[] = [];
  let currentLine = '';

  const pushLine = () => {
    const trimmed = currentLine.trim();
    if (trimmed && !PAGE_FOOTER_PATTERN.test(trimmed)) {
      lines.push(trimmed);
    }
    currentLine = '';
    lastEndX = null;
  };

  for (const item of items) {
    if (!('str' in item)) continue;
    const x = item.x;
    const y = item.y !== null ? Math.round(item.y) : null;
    const fontSize = Math.max(item.fontSize || 0, item.height || 0, 10);
    const width = typeof item.width === 'number' ? item.width : 0;

    const isNewLine = lastY !== null && y !== null && Math.abs(y - lastY) > 4;

    if (isNewLine) {
      pushLine();
      currentLine = item.str;
      lastEndX = x !== null ? x + width : null;
    } else {
      const rawStr = item.str;
      if (rawStr.length > 0) {
        let needsSpace = false;
        if (
          currentLine.length > 0 &&
          !/\s$/.test(currentLine) &&
          !/^\s/.test(rawStr)
        ) {
          if (x === null || lastEndX === null) {
            needsSpace = true;
          } else {
            const gap = x - lastEndX;
            needsSpace =
              gap > Math.max(1.2, fontSize * 0.16) || gap < -fontSize * 0.5;
          }
        }
        currentLine += (needsSpace ? ' ' : '') + rawStr;
        if (x !== null) {
          lastEndX = Math.max(lastEndX ?? x + width, x + width);
        }
      }
    }

    if (y !== null) {
      lastY = y;
    }

    if (item.hasEOL) {
      pushLine();
    }
  }

  pushLine();
  return lines;
}
