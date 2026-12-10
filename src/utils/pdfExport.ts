/**
 * Exportação de PDF da carta de apresentação (jsPDF, desenhada à mão).
 *
 * O PDF do CURRÍCULO não vive mais aqui: desde o WYSIWYG, o currículo
 * é baixado direto rasterizando o próprio papel da prévia
 * (src/utils/downloadResumePdf.ts) — prévia e PDF são o mesmo papel em
 * todos os 41 modelos. O código jsPDF do currículo (buildResumePdfDoc /
 * downloadResumePdf, ~1600 linhas) foi removido porque era um segundo
 * desenho do mesmo documento e saía diferente da tela. A carta continua
 * em jsPDF porque ela não tem prévia em papel A4 (é texto corrido na
 * página Cartas) e o download direto para Downloads continua valendo.
 */
import { jsPDF } from 'jspdf';
import type { ContactInfo, CoverLetter } from '@shared/types';

/**
 * Normalizes text before writing into built-in jsPDF fonts. Os
 * caracteres WinAnsi são preservados — "•", "·", "–", "—" e aspas
 * curvas existem na fonte.
 */
function sanitizePdfText(text: string): string {
  return (text || '')
    .replace(/\u2192/g, '->')
    .replace(/\u25B8/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\xFF\n\r\t\u2018\u2019\u201C\u201D\u2013\u2014\u2022\u00B7]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function slugifyFileName(raw: string, fallback = 'curriculo'): string {
  const clean = (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

interface Cursor {
  y: number;
  page: number;
}

export function downloadCoverLetterPdf({
  contact,
  letter,
}: {
  contact: ContactInfo;
  letter: CoverLetter;
}): string {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const marginX = 20;
  const contentWidth = 170;
  const cursor: Cursor = { y: 22, page: 1 };

  const ensureSpace = (needed: number) => {
    if (cursor.y + needed > 276) {
      doc.addPage();
      cursor.page += 1;
      cursor.y = 22;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(contact.fullName || 'Candidato(a)'), marginX, cursor.y);
  cursor.y += 6;

  const meta = [contact.email, contact.phone, contact.location]
    .map(sanitizePdfText)
    .filter(Boolean)
    .join('  ·  ');
  if (meta) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(meta, marginX, cursor.y);
    cursor.y += 6;
  }

  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.5);
  doc.line(marginX, cursor.y, marginX + contentWidth, cursor.y);
  cursor.y += 9;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(
    sanitizePdfText(
      letter.subject || `Carta de Apresentacao - ${letter.jobTitle} (${letter.company})`,
    ),
    marginX,
    cursor.y,
  );
  cursor.y += 9;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  const paragraphs = (letter.body || '').split(/\r?\n\s*\r?\n/);
  for (const para of paragraphs) {
    const lines = doc.splitTextToSize(sanitizePdfText(para), contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, marginX, cursor.y);
      cursor.y += 5.2;
    }
    cursor.y += 4;
  }

  const filename = `${slugifyFileName(`carta-${letter.company || letter.jobTitle}`, 'carta-apresentacao')}.pdf`;
  doc.save(filename);
  return filename;
}
