import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

const PAGE_FOOTER_PATTERN =
  /^(?:.*?\s+)?(?:page|p[áa]gina)\s+\d+\s+(?:of|de)\s+\d+$/i;

export async function extractTextFromPdfFile(file: File): Promise<string> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('O arquivo PDF ultrapassa o limite de 10 MB.');
  }
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    throw new Error('Selecione um arquivo no formato .pdf.');
  }

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();

    let lastY: number | null = null;
    let lastEndX: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const textItem = item as {
        str: string;
        width?: number;
        height?: number;
        hasEOL?: boolean;
        transform?: number[];
      };

      const transform = Array.isArray(textItem.transform) ? textItem.transform : null;
      const x = transform ? transform[4] : null;
      const y = transform ? Math.round(transform[5]) : null;
      const fontSize = Math.max(
        transform ? Math.abs(transform[0] || 0) : 0,
        transform ? Math.abs(transform[3] || 0) : 0,
        textItem.height || 0,
        10,
      );
      const width = typeof textItem.width === 'number' ? textItem.width : 0;

      const isNewLine =
        lastY !== null && y !== null && Math.abs(y - lastY) > 4;

      if (isNewLine) {
        const trimmed = currentLine.trim();
        if (trimmed && !PAGE_FOOTER_PATTERN.test(trimmed)) {
          lines.push(trimmed);
        }
        currentLine = textItem.str;
        lastEndX = x !== null ? x + width : null;
      } else {
        const rawStr = textItem.str;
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

      if (textItem.hasEOL) {
        const trimmed = currentLine.trim();
        if (trimmed && !PAGE_FOOTER_PATTERN.test(trimmed)) {
          lines.push(trimmed);
        }
        currentLine = '';
        lastEndX = null;
      }
    }

    const tail = currentLine.trim();
    if (tail && !PAGE_FOOTER_PATTERN.test(tail)) {
      lines.push(tail);
    }
    pageTexts.push(lines.join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();
  if (fullText.length < 20) {
    throw new Error(
      'Não encontramos texto selecionável neste PDF (ele pode estar salvo como imagem). Cole o texto do currículo manualmente.',
    );
  }
  return fullText;
}
