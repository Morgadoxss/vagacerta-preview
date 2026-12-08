import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  groupPdfItemsIntoLines,
  orderPdfItemsForReading,
  type PdfTextItemLike,
} from './pdfReadingOrder';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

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

    const items: PdfTextItemLike[] = [];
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
      items.push({
        str: textItem.str,
        x: transform ? transform[4] : null,
        y: transform ? transform[5] : null,
        width: typeof textItem.width === 'number' ? textItem.width : 0,
        height: textItem.height || 0,
        hasEOL: Boolean(textItem.hasEOL),
        fontSize: transform
          ? Math.max(Math.abs(transform[0] || 0), Math.abs(transform[3] || 0))
          : undefined,
      });
    }

    // Ordem de leitura humana (duas colunas: esquerda e depois direita)
    // antes de agrupar em linhas — ver pdfReadingOrder.ts.
    const ordered = orderPdfItemsForReading(items);
    pageTexts.push(groupPdfItemsIntoLines(ordered).join('\n'));
  }

  const fullText = pageTexts.join('\n\n').trim();
  if (fullText.length < 20) {
    throw new Error(
      'Não encontramos texto selecionável neste PDF (ele pode estar salvo como imagem). Cole o texto do currículo manualmente.',
    );
  }
  return fullText;
}
