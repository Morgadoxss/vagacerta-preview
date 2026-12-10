import { jsPDF } from 'jspdf';
import {
  AccentPreset,
  getAccentPreset,
  getTemplateMeta,
} from '@shared/resumeThemes';
import {
  AccentPresetId,
  ContactInfo,
  CoverLetter,
  ResumeContent,
  SECTION_LABELS,
  SectionKey,
  TemplateId,
} from '@shared/types';
import {
  buildLabeledContactItems,
  isValidEmail,
  phoneDigits,
} from '@shared/contactUtils';
import { dedupeEducationList } from '@shared/educationUtils';
import { normalizeExperiences } from '@shared/experienceUtils';
import {
  DEFAULT_TEXT_FORMATS,
  formatEducationAsText,
  formatSkillsAsText,
  formatText,
  getTextFormat,
  joinTopicsAsText,
  type TextFormat,
} from '@shared/textFormat';
import { cleanHeadline } from '@shared/headlineUtils';

/** Hex "#RRGGBB" do preset -> tupla RGB do jsPDF. */
function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  if (Number.isNaN(n)) return [15, 23, 42];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Normalizes text before writing into built-in jsPDF fonts. Os
 * caracteres WinAnsi são preservados — "•", "·", "–", "—" e aspas
 * curvas existem na fonte e são os mesmos da prévia (antes eles
 * viravam "-" e o PDF saía com separadores diferentes da tela).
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

/**
 * Linhas de um texto no formato escolhido, para desenhar no PDF.
 * "Em tópicos" vira uma linha "- item" por tópico (com quebra dentro
 * do item); texto curto demais continua como parágrafo. Só muda o
 * formato — as palavras são as mesmas.
 */
function formattedPdfLines(
  doc: jsPDF,
  text: string,
  format: TextFormat,
  width: number,
): string[] {
  const { kind, topics } = formatText(text, format);
  if (kind !== 'topics') {
    return doc.splitTextToSize(sanitizePdfText(text), width) as string[];
  }
  const lines: string[] = [];
  for (const topic of topics) {
    const wrapped = doc.splitTextToSize(
      sanitizePdfText(topic),
      width - 4,
    ) as string[];
    wrapped.forEach((line, i) => {
      // Mesmo marcador da prévia ("•"), não "-".
      lines.push(i === 0 ? `• ${line}` : `  ${line}`);
    });
  }
  return lines;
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

const SLATE_DARK: [number, number, number] = [15, 23, 42];
const SLATE_BODY: [number, number, number] = [51, 65, 85];
const SLATE_MUTED: [number, number, number] = [100, 116, 139];
const RULE_LIGHT: [number, number, number] = [226, 232, 240];
const SIDE_LABEL_LIGHT: [number, number, number] = [203, 213, 225];
const WHITE_RGB: [number, number, number] = [255, 255, 255];

function drawSectionHeaderSingle(
  doc: jsPDF,
  title: string,
  x: number,
  y: number,
  width: number,
  tpl: TemplateId,
  preset: AccentPreset,
  fontFamily: 'helvetica' | 'times',
): number {
  const label = sanitizePdfText(SECTION_LABELS[title as SectionKey] || title).toUpperCase();

  if (tpl === 'minimalista') {
    doc.setFillColor(...preset.primaryRgb);
    doc.circle(x + 1.2, y - 1.2, 1.1, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(label, x + 4.5, y);
    return y + 5;
  }

  if (tpl === 'academico') {
    doc.setFillColor(...preset.softRgb);
    doc.rect(x, y - 4, width, 5.8, 'F');
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(x, y - 4, 1.5, 5.8, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(...preset.darkRgb);
    doc.text(label, x + 4, y - 0.1);
    return y + 5.8;
  }

  if (tpl === 'industrial' || tpl === 'cards') {
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(x, y - 3.2, 2.2, 3.8, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(...preset.darkRgb);
    doc.text(label, x + 4.2, y - 0.1);
    doc.setDrawColor(...preset.borderRgb);
    doc.setLineWidth(0.35);
    doc.line(x, y + 1.5, x + width, y + 1.5);
    return y + 5.4;
  }

  if (tpl === 'lateral' || tpl === 'timeline' || tpl === 'bicolor') {
    doc.setFillColor(...preset.primaryRgb);
    doc.roundedRect(x, y - 3.3, 1.4, 4, 0.5, 0.5, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...preset.darkRgb);
    doc.text(label, x + 3.5, y);
    return y + 5.2;
  }

  if (tpl === 'futurista') {
    // Prévia 'futurista': losango + título, SEM régua abaixo.
    doc.setFillColor(...preset.secondaryRgb);
    doc.rect(x, y - 2.6, 2, 2, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...preset.primaryRgb);
    doc.text(label, x + 4, y);
    return y + 5.5;
  }

  if (tpl === 'sereno') {
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(label, x, y);
    doc.setDrawColor(...RULE_LIGHT);
    doc.setLineWidth(0.3);
    doc.line(x, y + 1.6, x + width, y + 1.6);
    return y + 5.5;
  }

  if (tpl === 'ats') {
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...SLATE_DARK);
    doc.text(label, x, y);
    doc.setDrawColor(...RULE_LIGHT);
    doc.setLineWidth(0.35);
    doc.line(x, y + 1.6, x + width, y + 1.6);
    return y + 5.5;
  }

  if (tpl === 'compacto') {
    // Prévia 'compacto': título pequeno em darkText, SEM régua abaixo
    // (o PDF desenhava a régua e usava o azul primário, mais claro).
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...hexToRgb(preset.darkText));
    doc.text(label, x, y);
    return y + 4.8;
  }

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...preset.primaryRgb);
  doc.text(label, x, y);
  doc.setDrawColor(...(tpl === 'executivo' ? preset.primaryRgb : preset.borderRgb));
  doc.setLineWidth(tpl === 'executivo' ? 0.5 : 0.35);
  doc.line(x, y + 1.6, x + width, y + 1.6);
  return y + 5.5;
}

function drawSkillChips(
  doc: jsPDF,
  skills: string[],
  startX: number,
  startY: number,
  maxWidth: number,
  preset: AccentPreset,
  darkSurface: boolean,
  ensureSpace?: (h: number) => void,
): number {
  let x = startX;
  let y = startY;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);

  for (const rawSkill of skills) {
    const label = sanitizePdfText(rawSkill);
    if (!label) continue;
    const textW = doc.getTextWidth(label);
    const chipW = Math.min(maxWidth, textW + 5);
    if (x + chipW > startX + maxWidth) {
      x = startX;
      y += 6.2;
      ensureSpace?.(7);
    }

    if (darkSurface) {
      doc.setFillColor(...preset.secondaryRgb);
      doc.roundedRect(x, y - 3.6, chipW, 5, 1.2, 1.2, 'F');
      doc.setTextColor(255, 255, 255);
    } else {
      doc.setFillColor(...preset.softRgb);
      doc.setDrawColor(...preset.borderRgb);
      doc.setLineWidth(0.25);
      doc.roundedRect(x, y - 3.6, chipW, 5, 1.2, 1.2, 'FD');
      doc.setTextColor(...preset.darkRgb);
    }

    doc.text(label, x + 2.5, y - 0.3);
    x += chipW + 2;
  }

  return y + 5.5;
}

function renderSidebarResumePdf(
  doc: jsPDF,
  contact: ContactInfo,
  content: ResumeContent,
  tpl: 'lateral' | 'criativo',
  preset: AccentPreset,
): void {
  const pageWidth = 210;
  const pageHeight = 297;
  const isLeft = tpl === 'lateral';

  const sideX = isLeft ? 0 : 138;
  const sideW = 72;
  const mainX = isLeft ? 80 : 14;
  const mainW = 116;

  const drawSideBackground = () => {
    if (isLeft) {
      doc.setFillColor(...preset.darkRgb);
      doc.rect(sideX, 0, sideW, pageHeight, 'F');
      // Faixa lateral sutil no tom primário
      doc.setFillColor(...preset.primaryRgb);
      doc.rect(sideW - 2.5, 0, 2.5, pageHeight, 'F');
    } else {
      doc.setFillColor(...preset.softRgb);
      doc.rect(sideX, 0, sideW, pageHeight, 'F');
      doc.setFillColor(...preset.primaryRgb);
      doc.rect(0, 0, pageWidth, 2.5, 'F');
      doc.setDrawColor(...preset.borderRgb);
      doc.setLineWidth(0.4);
      doc.line(sideX, 2.5, sideX, pageHeight);
    }
  };

  drawSideBackground();

  const cursor: Cursor = { y: isLeft ? 16 : 18, page: 1 };
  const ensureMainSpace = (needed: number) => {
    if (cursor.y + needed > 281) {
      doc.addPage();
      cursor.page += 1;
      drawSideBackground();
      cursor.y = 16;
    }
  };

  const fullName = sanitizePdfText(contact.fullName || '');
  // Título fragmentado de importação antiga não vira subtítulo.
  const headline = sanitizePdfText(cleanHeadline(contact.headline, content) || '');
  // Contato rotulado ("E-mail: ...", "Telefone: (11) ...") e válido:
  // e-mail sem @ não entra e o telefone sai formatado.
  const contactItems = buildLabeledContactItems(contact).map((item) =>
    sanitizePdfText(`${item.label}: ${item.value}`),
  );

  // Cabeçalho na coluna principal para Criativo
  if (!isLeft) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.setTextColor(...preset.darkRgb);
    const nameLines = doc.splitTextToSize(fullName, mainW) as string[];
    doc.text(nameLines, mainX, cursor.y);
    cursor.y += nameLines.length * 6.5;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...preset.primaryRgb);
      const hLines = doc.splitTextToSize(headline, mainW) as string[];
      doc.text(hLines, mainX, cursor.y);
      cursor.y += hLines.length * 4.5;
    }
    cursor.y += 4;
  }

  // Conteúdo da coluna principal
  const mainKeys = content.sectionOrder.filter(
    (k) => k !== 'skills' && k !== 'languages',
  );

  for (const key of mainKeys) {
    if (key === 'objective' && content.objective.trim()) {
      ensureMainSpace(22);
      if (!isLeft) {
        const objLines = formattedPdfLines(
          doc,
          content.objective,
          getTextFormat(content.textFormats?.objective, DEFAULT_TEXT_FORMATS.objective),
          mainW - 8,
        );
        const boxH = objLines.length * 4.3 + 6;
        doc.setFillColor(...preset.softRgb);
        doc.rect(mainX, cursor.y - 3, mainW, boxH, 'F');
        doc.setFillColor(...preset.secondaryRgb);
        doc.rect(mainX, cursor.y - 3, 1.8, boxH, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_BODY);
        doc.text(objLines, mainX + 4.5, cursor.y + 1.5);
        cursor.y += boxH + 4;
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'objective',
          mainX,
          cursor.y,
          mainW,
          'lateral',
          preset,
          'helvetica',
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_BODY);
        const lines = formattedPdfLines(
          doc,
          content.objective,
          getTextFormat(content.textFormats?.objective, DEFAULT_TEXT_FORMATS.objective),
          mainW,
        );
        for (const line of lines) {
          ensureMainSpace(5);
          doc.text(line, mainX, cursor.y);
          cursor.y += 4.3;
        }
        cursor.y += 3.5;
      }
    }

    if (key === 'summary' && content.summary.trim()) {
      ensureMainSpace(22);
      if (!isLeft) {
        const sumLines = formattedPdfLines(
          doc,
          content.summary,
          getTextFormat(content.textFormats?.summary, DEFAULT_TEXT_FORMATS.summary),
          mainW - 8,
        );
        const boxH = sumLines.length * 4.3 + 6;
        doc.setFillColor(...preset.softRgb);
        doc.rect(mainX, cursor.y - 3, mainW, boxH, 'F');
        doc.setFillColor(...preset.secondaryRgb);
        doc.rect(mainX, cursor.y - 3, 1.8, boxH, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_BODY);
        doc.text(sumLines, mainX + 4.5, cursor.y + 1.5);
        cursor.y += boxH + 4;
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'summary',
          mainX,
          cursor.y,
          mainW,
          'lateral',
          preset,
          'helvetica',
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_BODY);
        const lines = formattedPdfLines(
          doc,
          content.summary,
          getTextFormat(content.textFormats?.summary, DEFAULT_TEXT_FORMATS.summary),
          mainW,
        );
        for (const line of lines) {
          ensureMainSpace(5);
          doc.text(line, mainX, cursor.y);
          cursor.y += 4.3;
        }
        cursor.y += 3.5;
      }
    }

    if (key === 'experiences' && content.includeExperiences !== false && content.experiences.length > 0) {
      // Defesa: dados antigos guardados com empresas juntadas são
      // repartidos na hora de exportar, sem tocar nos dados guardados.
      const experiences = normalizeExperiences(content.experiences);
      ensureMainSpace(18);
      cursor.y = drawSectionHeaderSingle(
        doc,
        'experiences',
        mainX,
        cursor.y,
        mainW,
        tpl,
        preset,
        'helvetica',
      );
      for (const exp of experiences) {
        ensureMainSpace(14);
        const role = sanitizePdfText(exp.role || 'Cargo');
        const company = sanitizePdfText(exp.company);
        const period = sanitizePdfText(
          [exp.startDate, exp.current ? 'Atual' : exp.endDate]
            .filter(Boolean)
            .join(' – '),
        );
        const loc = sanitizePdfText(exp.location);
        const meta = [period, loc].filter(Boolean).join(' · ');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...SLATE_DARK);
        const roleLines = doc.splitTextToSize(
          company ? `${role} · ${company}` : role,
          mainW,
        ) as string[];
        doc.text(roleLines, mainX, cursor.y);
        cursor.y += roleLines.length * 4.2;

        if (meta) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(...preset.primaryRgb);
          doc.text(meta, mainX, cursor.y);
          cursor.y += 4.2;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...SLATE_BODY);
        const expBullets = exp.bullets.filter(Boolean);
        if (
          getTextFormat(content.textFormats?.experiences, DEFAULT_TEXT_FORMATS.experiences) ===
            'corrido' &&
          expBullets.length > 0
        ) {
          const pLines = doc.splitTextToSize(
            sanitizePdfText(joinTopicsAsText(expBullets)),
            mainW,
          ) as string[];
          for (const pl of pLines) {
            ensureMainSpace(5);
            doc.text(pl, mainX, cursor.y);
            cursor.y += 4.05;
          }
        } else {
          for (const bullet of expBullets) {
            const bLines = doc.splitTextToSize(sanitizePdfText(bullet), mainW - 4.5) as string[];
            ensureMainSpace(bLines.length * 4 + 2);
            doc.setFillColor(...preset.primaryRgb);
            doc.circle(mainX + 1.2, cursor.y - 1.1, 0.7, 'F');
            for (const bl of bLines) {
              doc.text(bl, mainX + 4, cursor.y);
              cursor.y += 4.05;
            }
          }
        }
        cursor.y += 2.5;
      }
      cursor.y += 1.5;
    }

    if (key === 'education' && content.education.length > 0) {
      ensureMainSpace(16);
      cursor.y = drawSectionHeaderSingle(
        doc,
        'education',
        mainX,
        cursor.y,
        mainW,
        tpl,
        preset,
        'helvetica',
      );
      if (
        getTextFormat(content.textFormats?.education, DEFAULT_TEXT_FORMATS.education) ===
        'corrido'
      ) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...SLATE_BODY);
        const eduText = formatEducationAsText(
          dedupeEducationList(content.education),
        );
        const eduLines = doc.splitTextToSize(sanitizePdfText(eduText), mainW) as string[];
        for (const line of eduLines) {
          ensureMainSpace(5);
          doc.text(line, mainX, cursor.y);
          cursor.y += 4.3;
        }
        cursor.y += 1.5;
        continue;
      }
      for (const edu of dedupeEducationList(content.education)) {
        ensureMainSpace(10);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_DARK);
        doc.text(sanitizePdfText(edu.degree), mainX, cursor.y);
        cursor.y += 4;
        const eduSub = [edu.institution, edu.period].filter(Boolean).join(' · ');
        if (eduSub) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.8);
          doc.setTextColor(...SLATE_MUTED);
          doc.text(sanitizePdfText(eduSub), mainX, cursor.y);
          cursor.y += 5;
        }
      }
      cursor.y += 1.5;
    }

    if (key === 'certifications' && content.certifications.length > 0) {
      ensureMainSpace(16);
      cursor.y = drawSectionHeaderSingle(
        doc,
        'certifications',
        mainX,
        cursor.y,
        mainW,
        tpl,
        preset,
        'helvetica',
      );
      for (const cert of content.certifications) {
        ensureMainSpace(10);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(...SLATE_DARK);
        const header = [cert.title, cert.issuer, cert.year].filter(Boolean).join(' · ');
        doc.text(sanitizePdfText(header), mainX, cursor.y);
        cursor.y += 4;
        if (cert.description) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.8);
          doc.setTextColor(...SLATE_BODY);
          const descLines = doc.splitTextToSize(sanitizePdfText(cert.description), mainW) as string[];
          for (const dl of descLines) {
            ensureMainSpace(4.2);
            doc.text(dl, mainX, cursor.y);
            cursor.y += 3.9;
          }
        }
        cursor.y += 2;
      }
    }
  }

  // Agora preenche a barra lateral na página 1
  doc.setPage(1);
  const padX = sideX + 7;
  const sideTextW = sideW - 14;
  let sy = isLeft ? 16 : 14;

  if (isLeft) {
    // Crachá inicial + Nome + Cargo na sidebar escura
    const parts = fullName.split(/\s+/).filter((p) => p.length > 1);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : fullName.slice(0, 2).toUpperCase();

    doc.setFillColor(...preset.primaryRgb);
    doc.roundedRect(padX, sy - 4, 11, 11, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(initials, padX + 5.5, sy + 3, { align: 'center' });
    sy += 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    const sName = doc.splitTextToSize(fullName, sideTextW) as string[];
    doc.text(sName, padX, sy);
    sy += sName.length * 5.2;

    if (headline) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(226, 232, 240);
      const sHead = doc.splitTextToSize(headline, sideTextW) as string[];
      doc.text(sHead, padX, sy);
      sy += sHead.length * 3.9;
    }

    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.2);
    doc.line(padX, sy + 1, padX + sideTextW, sy + 1);
    sy += 7;
  }

  if (contactItems.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(isLeft ? SIDE_LABEL_LIGHT : preset.darkRgb));
    doc.text('CONTATO', padX, sy);
    sy += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...(isLeft ? WHITE_RGB : SLATE_BODY));
    for (const ci of contactItems) {
      const ciLines = doc.splitTextToSize(ci, sideTextW) as string[];
      doc.text(ciLines, padX, sy);
      sy += ciLines.length * 3.8 + 1.2;
    }
    sy += 4;
  }

  if (content.skills.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(isLeft ? SIDE_LABEL_LIGHT : preset.darkRgb));
    doc.text('COMPETENCIAS', padX, sy);
    sy += 5;

    if (
      getTextFormat(content.textFormats?.skills, DEFAULT_TEXT_FORMATS.skills) ===
      'corrido'
    ) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...(isLeft ? WHITE_RGB : SLATE_BODY));
      const skillLines = doc.splitTextToSize(
        sanitizePdfText(formatSkillsAsText(content.skills)),
        sideTextW,
      ) as string[];
      doc.text(skillLines, padX, sy);
      sy += skillLines.length * 4 + 1;
    } else {
      sy = drawSkillChips(doc, content.skills, padX, sy, sideTextW, preset, isLeft);
    }
    sy += 3;
  }

  if (content.languages.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(isLeft ? SIDE_LABEL_LIGHT : preset.darkRgb));
    doc.text('IDIOMAS', padX, sy);
    sy += 4.5;

    for (const lang of content.languages) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...(isLeft ? WHITE_RGB : SLATE_DARK));
      doc.text(sanitizePdfText(lang.name), padX, sy);
      if (lang.level) {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...(isLeft ? SIDE_LABEL_LIGHT : SLATE_MUTED));
        doc.text(sanitizePdfText(lang.level), padX, sy + 3.4);
        sy += 7.5;
      } else {
        sy += 4.5;
      }
    }
  }
}

/**
 * Monta o documento PDF do currículo (jsPDF) com o modelo selecionado
 * — a mesma fonte de dados da prévia (mesmo template, mesma ordem de
 * seções, mesmos marcadores). Exportada para testes: o teste gera o
 * PDF em memória e confere o texto extraído.
 */
export function buildResumePdfDoc({
  contact,
  content,
  template,
  accent = 'azul',
}: {
  contact: ContactInfo;
  content: ResumeContent;
  template: TemplateId;
  accent?: AccentPresetId;
}): jsPDF {
  const resolvedTpl = getTemplateMeta(template).id;
  const preset = getAccentPreset(accent);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

  if (resolvedTpl === 'lateral' || resolvedTpl === 'criativo') {
    renderSidebarResumePdf(doc, contact, content, resolvedTpl, preset);
    return doc;
  }

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX =
    resolvedTpl === 'minimalista'
      ? 20
      : resolvedTpl === 'compacto'
        ? 13
        : resolvedTpl === 'bicolor'
          ? 21
          : 16;
  const contentWidth = pageWidth - marginX - (resolvedTpl === 'bicolor' ? 16 : marginX);
  const fontFamily: 'helvetica' | 'times' =
    resolvedTpl === 'classico' || resolvedTpl === 'editorial' || resolvedTpl === 'sereno'
      ? 'times'
      : 'helvetica';

  const drawBicolorRail = () => {
    if (resolvedTpl !== 'bicolor') return;
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(0, 0, 5.5, pageHeight / 2, 'F');
    doc.setFillColor(...preset.secondaryRgb);
    doc.rect(0, pageHeight / 2, 5.5, pageHeight / 2, 'F');
  };

  drawBicolorRail();

  const cursor: Cursor = { y: 18, page: 1 };
  const ensureSpace = (neededHeight: number) => {
    if (cursor.y + neededHeight > 280) {
      doc.addPage();
      cursor.page += 1;
      drawBicolorRail();
      cursor.y = 18;
    }
  };

  const fullName = sanitizePdfText(contact.fullName || '');
  // Título fragmentado de importação antiga não vira subtítulo.
  const headline = sanitizePdfText(cleanHeadline(contact.headline, content) || '');
  // Contato rotulado ("E-mail: ...", "Telefone: (11) ...") e válido:
  // e-mail sem @ não entra e o telefone sai formatado.
  const contactItems = buildLabeledContactItems(contact).map((item) =>
    sanitizePdfText(`${item.label}: ${item.value}`),
  );

  // CABEÇALHOS POR MODELO
  if (resolvedTpl === 'executivo' || resolvedTpl === 'futurista' || resolvedTpl === 'painel') {
    const headlineLines = headline ? (doc.splitTextToSize(headline, contentWidth) as string[]) : [];
    const contactStr = contactItems.join('   |   ');
    const cLines = contactStr ? (doc.splitTextToSize(contactStr, contentWidth) as string[]) : [];
    const headerH =
      18 + headlineLines.length * 4.5 + cLines.length * 4 + 10;

    doc.setFillColor(...preset.darkRgb);
    doc.rect(0, 0, pageWidth, headerH, 'F');

    if (resolvedTpl === 'futurista') {
      // Bloco lateral vibrante no banner
      doc.setFillColor(...preset.primaryRgb);
      doc.rect(0, 0, pageWidth, 3.2, 'F');
      doc.setFillColor(...preset.secondaryRgb);
      doc.rect(pageWidth - 45, 0, 45, 3.2, 'F');
    } else {
      doc.setFillColor(...preset.secondaryRgb);
      doc.rect(0, headerH - 2, pageWidth, 2, 'F');
    }

    let hy = 15;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(255, 255, 255);
    doc.text(fullName, marginX, hy);
    hy += 6.5;

    if (headlineLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(226, 232, 240);
      doc.text(headlineLines, marginX, hy);
      hy += headlineLines.length * 4.5;
    }

    if (cLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      doc.text(cLines, marginX, hy + 2.5);
    }

    cursor.y = headerH + 9;
  } else if (resolvedTpl === 'timeline' || resolvedTpl === 'suico' || resolvedTpl === 'trilha') {
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(0, 0, pageWidth, 3, 'F');
    cursor.y = 16;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(resolvedTpl === 'suico' ? 21 : 19);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, marginX, cursor.y);
    cursor.y += 6;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline, marginX, cursor.y);
      cursor.y += 5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  ·  '), contentWidth) as string[];
      doc.text(cLines, marginX, cursor.y);
      cursor.y += cLines.length * 4;
    }

    doc.setDrawColor(...RULE_LIGHT);
    doc.setLineWidth(0.35);
    doc.line(marginX, cursor.y + 1.5, pageWidth - marginX, cursor.y + 1.5);
    cursor.y += 7;
  } else if (resolvedTpl === 'classico') {
    doc.setFont('times', 'bold');
    doc.setFontSize(21);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, pageWidth / 2, cursor.y, { align: 'center' });
    cursor.y += 5.5;

    if (headline) {
      doc.setFont('times', 'italic');
      doc.setFontSize(11);
      doc.setTextColor(...preset.darkRgb);
      doc.text(headline, pageWidth / 2, cursor.y, { align: 'center' });
      cursor.y += 5;
    }

    doc.setDrawColor(...preset.primaryRgb);
    doc.setLineWidth(0.7);
    doc.line(marginX, cursor.y, pageWidth - marginX, cursor.y);
    doc.setLineWidth(0.25);
    doc.line(marginX, cursor.y + 1.2, pageWidth - marginX, cursor.y + 1.2);
    cursor.y += 5.5;

    if (contactItems.length > 0) {
      doc.setFont('times', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...SLATE_BODY);
      const cLines = doc.splitTextToSize(contactItems.join('  •  '), contentWidth) as string[];
      for (const l of cLines) {
        doc.text(l, pageWidth / 2, cursor.y, { align: 'center' });
        cursor.y += 4;
      }
    }
    cursor.y += 4;
  } else if (resolvedTpl === 'compacto') {
    // Prévia 'compacto': nome + título à esquerda, contato empilhado
    // (um item por linha, à direita) — o PDF juntava tudo numa linha
    // só com " · " e o e-mail ficava cortado/ilegível.
    const headlineLines = headline
      ? (doc.splitTextToSize(headline, contentWidth - 8) as string[])
      : [];
    const nameBottom = 18.5 + (headlineLines.length > 0 ? 6 + (headlineLines.length - 1) * 4.5 : 0);
    const contactBottom =
      contactItems.length > 0 ? 18.5 + (contactItems.length - 1) * 4 : 0;
    const headerH = Math.max(30, Math.max(nameBottom, contactBottom) + 5.5);
    doc.setFillColor(...preset.softRgb);
    doc.rect(marginX, 11, contentWidth, headerH - 11, 'F');
    doc.setDrawColor(...preset.primaryRgb);
    doc.setLineWidth(0.7);
    doc.line(marginX, headerH, marginX + contentWidth, headerH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, marginX + 4, 18.5);
    if (headlineLines.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...hexToRgb(preset.darkText));
      doc.text(headlineLines, marginX + 4, 24.5);
    }
    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...SLATE_BODY);
      contactItems.forEach((ci, i) => {
        doc.text(ci, marginX + contentWidth - 4, 18.5 + i * 4, {
          align: 'right',
        });
      });
    }
    cursor.y = headerH + 6;
  } else if (resolvedTpl === 'faixa') {
    const cLines = contactItems.slice(0, 5);
    const headerH = Math.max(30, 12 + cLines.length * 4.5);
    doc.setFillColor(...preset.darkRgb);
    doc.rect(0, 0, 130, headerH, 'F');
    doc.setFillColor(...preset.softRgb);
    doc.rect(130, 0, pageWidth - 130, headerH, 'F');
    doc.setFillColor(...preset.secondaryRgb);
    doc.rect(130, 0, 1.5, headerH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(255, 255, 255);
    const splitName = doc.splitTextToSize(fullName, 108) as string[];
    doc.text(splitName, marginX, 14);
    if (headline) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(226, 232, 240);
      doc.text(doc.splitTextToSize(headline, 108) as string[], marginX, 14 + splitName.length * 5.8);
    }

    let cy = 11;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...preset.darkRgb);
    for (const ci of cLines) {
      doc.text(doc.splitTextToSize(ci, 66) as string[], 136, cy);
      cy += 4.6;
    }
    cursor.y = headerH + 9;
  } else if (resolvedTpl === 'industrial' || resolvedTpl === 'cards') {
    const cLines = contactItems.length > 0 ? (doc.splitTextToSize(contactItems.join('  |  '), contentWidth - 8) as string[]) : [];
    const headerH = 22 + (headline ? 6 : 0) + cLines.length * 4;
    doc.setFillColor(...(resolvedTpl === 'cards' ? preset.primaryRgb : preset.darkRgb));
    if (resolvedTpl === 'cards') {
      doc.roundedRect(marginX, 11, contentWidth, headerH, 2.5, 2.5, 'F');
    } else {
      doc.rect(0, 0, pageWidth, headerH, 'F');
      doc.setFillColor(...preset.primaryRgb);
      doc.rect(0, headerH - 1.8, pageWidth, 1.8, 'F');
    }

    const baseTextY = resolvedTpl === 'cards' ? 19 : 14;
    const textLeft = resolvedTpl === 'cards' ? marginX + 5 : marginX;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(255, 255, 255);
    doc.text(fullName, textLeft, baseTextY);

    let hy = baseTextY + 5.8;
    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(226, 232, 240);
      doc.text(headline, textLeft, hy);
      hy += 5.5;
    }
    if (cLines.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(203, 213, 225);
      doc.text(cLines, textLeft, hy);
    }
    cursor.y = (resolvedTpl === 'cards' ? 11 + headerH : headerH) + 8;
  } else if (resolvedTpl === 'editorial') {
    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline.toUpperCase(), pageWidth / 2, cursor.y, { align: 'center' });
      cursor.y += 5.5;
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, pageWidth / 2, cursor.y, { align: 'center' });
    cursor.y += 6;
    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_MUTED);
      doc.text(
        doc.splitTextToSize(contactItems.join('   |   '), contentWidth) as string[],
        pageWidth / 2,
        cursor.y,
        { align: 'center' },
      );
      cursor.y += 6;
    }
    doc.setDrawColor(...preset.borderRgb);
    doc.setLineWidth(0.5);
    doc.line(marginX, cursor.y, pageWidth - marginX, cursor.y);
    cursor.y += 7;
  } else if (resolvedTpl === 'academico') {
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(0, 0, pageWidth, 2.2, 'F');
    doc.setFillColor(...preset.secondaryRgb);
    doc.rect(0, 2.2, pageWidth, 0.8, 'F');
    cursor.y = 15;
    doc.setFont('times', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, marginX, cursor.y);
    cursor.y += 5.5;
    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline, marginX, cursor.y);
      cursor.y += 5;
    }
    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  ·  '), contentWidth) as string[];
      doc.text(cLines, marginX, cursor.y);
      cursor.y += cLines.length * 4;
    }
    cursor.y += 5;
  } else if (resolvedTpl === 'aprendiz') {
    // Barra de destaque + cabeçalho claro (objetivo ganha caixa suave no corpo)
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(marginX, cursor.y - 5.5, 2, headline ? 14 : 9, 'F');
    const textStart = marginX + 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, textStart, cursor.y);
    cursor.y += 6;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline, textStart, cursor.y);
      cursor.y += 5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  |  '), contentWidth - 4) as string[];
      doc.text(cLines, textStart, cursor.y);
      cursor.y += cLines.length * 4;
    }
    doc.setDrawColor(...preset.borderRgb);
    doc.setLineWidth(0.35);
    doc.line(marginX, cursor.y + 1.5, pageWidth - marginX, cursor.y + 1.5);
    cursor.y += 7;
  } else if (resolvedTpl === 'ats') {
    // Cabeçalho simples, sem faixa escura e sem fundos coloridos
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(19);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, marginX, cursor.y);
    cursor.y += 6;

    if (headline) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(...SLATE_BODY);
      doc.text(headline, marginX, cursor.y);
      cursor.y += 5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  |  '), contentWidth) as string[];
      doc.text(cLines, marginX, cursor.y);
      cursor.y += cLines.length * 4;
    }
    doc.setDrawColor(...RULE_LIGHT);
    doc.setLineWidth(0.35);
    doc.line(marginX, cursor.y + 1.5, pageWidth - marginX, cursor.y + 1.5);
    cursor.y += 7;
  } else if (resolvedTpl === 'vitrine') {
    // Cabeçalho grande: nome em destaque, contato em linha, régua de destaque
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, marginX, cursor.y);
    cursor.y += 7;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline, marginX, cursor.y);
      cursor.y += 5.5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('   |   '), contentWidth) as string[];
      doc.text(cLines, marginX, cursor.y);
      cursor.y += cLines.length * 4;
    }
    doc.setDrawColor(...preset.primaryRgb);
    doc.setLineWidth(0.7);
    doc.line(marginX, cursor.y + 1.5, pageWidth - marginX, cursor.y + 1.5);
    cursor.y += 7;
  } else if (resolvedTpl === 'sereno') {
    // Centralizado e serifado, com regra fina única (leve como 'classico')
    doc.setFont('times', 'bold');
    doc.setFontSize(21);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, pageWidth / 2, cursor.y, { align: 'center' });
    cursor.y += 5.5;

    if (headline) {
      doc.setFont('times', 'italic');
      doc.setFontSize(11);
      doc.setTextColor(...preset.darkRgb);
      doc.text(headline, pageWidth / 2, cursor.y, { align: 'center' });
      cursor.y += 5;
    }

    doc.setDrawColor(...preset.borderRgb);
    doc.setLineWidth(0.35);
    doc.line(marginX, cursor.y, pageWidth - marginX, cursor.y);
    cursor.y += 5;

    if (contactItems.length > 0) {
      doc.setFont('times', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...SLATE_BODY);
      const cLines = doc.splitTextToSize(contactItems.join('  ·  '), contentWidth) as string[];
      for (const l of cLines) {
        doc.text(l, pageWidth / 2, cursor.y, { align: 'center' });
        cursor.y += 4;
      }
    }
    cursor.y += 4;
  } else if (resolvedTpl === 'moderno') {
    // Barra de destaque lateral + cabeçalho limpo (accent-bar)
    doc.setFillColor(...preset.primaryRgb);
    doc.rect(marginX, cursor.y - 5.5, 2, headline ? 14 : 9, 'F');
    const textStart = marginX + 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, textStart, cursor.y);
    cursor.y += 6;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...preset.primaryRgb);
      doc.text(headline, textStart, cursor.y);
      cursor.y += 5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  |  '), contentWidth - 4) as string[];
      doc.text(cLines, textStart, cursor.y);
      cursor.y += cLines.length * 4;
    }
    cursor.y += 6;
  } else {
    // 'minimalista' ou 'bicolor'
    const textStart = marginX;
    doc.setFont('helvetica', resolvedTpl === 'minimalista' ? 'normal' : 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...SLATE_DARK);
    doc.text(fullName, textStart, cursor.y);
    cursor.y += 6;

    if (headline) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...(resolvedTpl === 'minimalista' ? SLATE_MUTED : preset.primaryRgb));
      doc.text(headline, textStart, cursor.y);
      cursor.y += 5;
    }

    if (contactItems.length > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...SLATE_MUTED);
      const cLines = doc.splitTextToSize(contactItems.join('  |  '), contentWidth - 4) as string[];
      doc.text(cLines, textStart, cursor.y);
      cursor.y += cLines.length * 4;
    }
    cursor.y += 6;
  }

  // SEÇÕES DO CORPO
  const isSwiss = resolvedTpl === 'suico';
  const colLabelW = 42;
  const bodyX = isSwiss ? marginX + colLabelW + 4 : marginX;
  const bodyW = isSwiss ? contentWidth - colLabelW - 4 : contentWidth;

  for (const key of content.sectionOrder) {
    if (key === 'objective' && content.objective.trim()) {
      ensureSpace(16);
      if (resolvedTpl === 'aprendiz') {
        // Objetivo em destaque: caixa suave com barra de destaque
        const objLines = formattedPdfLines(
          doc,
          content.objective,
          getTextFormat(content.textFormats?.objective, DEFAULT_TEXT_FORMATS.objective),
          bodyW - 10,
        );
        const boxH = objLines.length * 4.4 + 10;
        ensureSpace(boxH + 4);
        doc.setFillColor(...preset.softRgb);
        doc.rect(bodyX, cursor.y - 3, bodyW, boxH, 'F');
        doc.setFillColor(...preset.primaryRgb);
        doc.rect(bodyX, cursor.y - 3, 1.5, boxH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.darkRgb);
        doc.text(SECTION_LABELS.objective.toUpperCase(), bodyX + 5, cursor.y + 1.5);
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(9.6);
        doc.setTextColor(...SLATE_BODY);
        doc.text(objLines, bodyX + 5, cursor.y + 6);
        cursor.y += boxH + 4;
      } else {
        if (isSwiss) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(...preset.primaryRgb);
          doc.text(SECTION_LABELS.objective.toUpperCase(), marginX, cursor.y);
        } else {
          cursor.y = drawSectionHeaderSingle(
            doc,
            'objective',
            bodyX,
            cursor.y,
            bodyW,
            resolvedTpl,
            preset,
            fontFamily,
          );
        }

        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(resolvedTpl === 'compacto' ? 9 : 9.6);
        doc.setTextColor(...SLATE_BODY);
        const objLines = formattedPdfLines(
          doc,
          content.objective,
          getTextFormat(content.textFormats?.objective, DEFAULT_TEXT_FORMATS.objective),
          bodyW,
        );
        for (const line of objLines) {
          ensureSpace(5);
          doc.text(line, bodyX, cursor.y);
          cursor.y += resolvedTpl === 'compacto' ? 4 : 4.4;
        }
        cursor.y += isSwiss ? 5 : 4;
      }
    }

    if (key === 'summary' && content.summary.trim()) {
      ensureSpace(16);
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.summary.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'summary',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(resolvedTpl === 'compacto' ? 9 : 9.6);
      doc.setTextColor(...SLATE_BODY);
      const lines = formattedPdfLines(
        doc,
        content.summary,
        getTextFormat(content.textFormats?.summary, DEFAULT_TEXT_FORMATS.summary),
        bodyW,
      );
      for (const line of lines) {
        ensureSpace(5);
        doc.text(line, bodyX, cursor.y);
        cursor.y += resolvedTpl === 'compacto' ? 4 : 4.4;
      }
      cursor.y += isSwiss ? 5 : 4;
    }

    if (key === 'experiences' && content.includeExperiences !== false && content.experiences.length > 0) {
      // Defesa: dados antigos guardados com empresas juntadas são
      // repartidos na hora de exportar, sem tocar nos dados guardados.
      const experiences = normalizeExperiences(content.experiences);
      ensureSpace(18);
      const sectionStartY = cursor.y;
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.experiences.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'experiences',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      const isTimeline = resolvedTpl === 'timeline';
      const expX = isTimeline ? bodyX + 6 : bodyX;
      const expW = isTimeline ? bodyW - 6 : bodyW;

      for (let i = 0; i < experiences.length; i++) {
        const exp = experiences[i];
        ensureSpace(15);
        const itemTopY = cursor.y;

        if (isTimeline) {
          doc.setFillColor(...(i === 0 ? preset.primaryRgb : preset.secondaryRgb));
          doc.circle(bodyX + 1.8, itemTopY - 1.2, 1.5, 'F');
        }

        const role = sanitizePdfText(exp.role || 'Cargo');
        const company = sanitizePdfText(exp.company);
        const period = sanitizePdfText(
          [exp.startDate, exp.current ? 'Atual' : exp.endDate]
            .filter(Boolean)
            .join(' – '),
        );
        const rightText = sanitizePdfText(
          [period, exp.location].filter(Boolean).join(' · '),
        );

        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(resolvedTpl === 'compacto' ? 9.5 : 10.2);
        doc.setTextColor(...SLATE_DARK);
        const titleLeft =
          (resolvedTpl === 'trilha' ? `${i + 1}. ` : '') +
          (company ? `${role} · ${company}` : role);
        const leftMax = rightText ? expW * 0.65 : expW;
        const leftLines = doc.splitTextToSize(titleLeft, leftMax) as string[];
        doc.text(leftLines, expX, cursor.y);

        if (rightText) {
          doc.setFont(fontFamily, resolvedTpl === 'classico' ? 'italic' : 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(...(isTimeline ? preset.primaryRgb : SLATE_MUTED));
          doc.text(rightText, expX + expW, cursor.y, { align: 'right' });
        }
        cursor.y += Math.max(leftLines.length * 4.2, 4.4);

        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(resolvedTpl === 'compacto' ? 8.8 : 9.4);
        doc.setTextColor(...SLATE_BODY);
        const expBullets = exp.bullets.filter(Boolean);
        if (
          getTextFormat(content.textFormats?.experiences, DEFAULT_TEXT_FORMATS.experiences) ===
            'corrido' &&
          expBullets.length > 0
        ) {
          const pLines = doc.splitTextToSize(
            sanitizePdfText(joinTopicsAsText(expBullets)),
            expW,
          ) as string[];
          for (const pl of pLines) {
            ensureSpace(5);
            doc.text(pl, expX, cursor.y);
            cursor.y += resolvedTpl === 'compacto' ? 3.8 : 4.2;
          }
        } else {
          for (const bullet of expBullets) {
            const bLines = doc.splitTextToSize(sanitizePdfText(bullet), expW - 4.5) as string[];
            ensureSpace(bLines.length * 4.1 + 2);
            doc.setFillColor(...preset.primaryRgb);
            doc.circle(expX + 1.2, cursor.y - 1.1, 0.7, 'F');
            for (const bl of bLines) {
              doc.text(bl, expX + 4, cursor.y);
              cursor.y += resolvedTpl === 'compacto' ? 3.8 : 4.2;
            }
          }
        }

        if (isTimeline && cursor.y > itemTopY + 3) {
          doc.setDrawColor(...preset.borderRgb);
          doc.setLineWidth(0.45);
          doc.line(bodyX + 1.8, itemTopY + 1, bodyX + 1.8, cursor.y - 1);
        }

        cursor.y += resolvedTpl === 'compacto' ? 1.8 : 2.8;
      }

      if (isSwiss && sectionStartY === cursor.y) cursor.y += 4;
      cursor.y += isSwiss ? 4 : 2;
    }

    if (key === 'skills' && content.skills.length > 0) {
      ensureSpace(15);
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.skills.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'skills',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      if (
        getTextFormat(content.textFormats?.skills, DEFAULT_TEXT_FORMATS.skills) ===
          'corrido' ||
        resolvedTpl === 'classico' ||
        resolvedTpl === 'ats'
      ) {
        doc.setFont(resolvedTpl === 'ats' ? 'helvetica' : 'times', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_BODY);
        const sLines = doc.splitTextToSize(
          sanitizePdfText(formatSkillsAsText(content.skills)),
          bodyW,
        ) as string[];
        for (const sl of sLines) {
          ensureSpace(4.5);
          doc.text(sl, bodyX, cursor.y);
          cursor.y += 4.3;
        }
        cursor.y += 2;
      } else {
        cursor.y = drawSkillChips(
          doc,
          content.skills,
          bodyX,
          cursor.y,
          bodyW,
          preset,
          false,
          ensureSpace,
        );
        cursor.y += 1.5;
      }
    }

    if (key === 'education' && content.education.length > 0) {
      ensureSpace(15);
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.education.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'education',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      if (
        getTextFormat(content.textFormats?.education, DEFAULT_TEXT_FORMATS.education) ===
        'corrido'
      ) {
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(resolvedTpl === 'compacto' ? 9 : 9.6);
        doc.setTextColor(...SLATE_BODY);
        const eduText = formatEducationAsText(
          dedupeEducationList(content.education),
        );
        const eduLines = doc.splitTextToSize(sanitizePdfText(eduText), bodyW) as string[];
        for (const line of eduLines) {
          ensureSpace(5);
          doc.text(line, bodyX, cursor.y);
          cursor.y += resolvedTpl === 'compacto' ? 4 : 4.4;
        }
        cursor.y += isSwiss ? 5 : 4;
        continue;
      }

      for (const edu of dedupeEducationList(content.education)) {
        ensureSpace(10);
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...SLATE_DARK);
        doc.text(sanitizePdfText(edu.degree), bodyX, cursor.y);
        if (edu.period) {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(...SLATE_MUTED);
          doc.text(sanitizePdfText(edu.period), bodyX + bodyW, cursor.y, {
            align: 'right',
          });
        }
        cursor.y += 4;
        if (edu.institution) {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(8.8);
          doc.setTextColor(...SLATE_BODY);
          doc.text(sanitizePdfText(edu.institution), bodyX, cursor.y);
          cursor.y += 4.5;
        }
      }
      cursor.y += 2;
    }

    if (key === 'languages' && content.languages.length > 0) {
      ensureSpace(12);
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.languages.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'languages',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(...SLATE_BODY);
      const langStr = content.languages
        .map((l) => (l.level ? `${l.name} (${l.level})` : l.name))
        .join('  ·  ');
      const lLines = doc.splitTextToSize(sanitizePdfText(langStr), bodyW) as string[];
      for (const ll of lLines) {
        ensureSpace(4.5);
        doc.text(ll, bodyX, cursor.y);
        cursor.y += 4.2;
      }
      cursor.y += 2;
    }

    if (key === 'certifications' && content.certifications.length > 0) {
      ensureSpace(14);
      if (isSwiss) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...preset.primaryRgb);
        doc.text(SECTION_LABELS.certifications.toUpperCase(), marginX, cursor.y);
      } else {
        cursor.y = drawSectionHeaderSingle(
          doc,
          'certifications',
          bodyX,
          cursor.y,
          bodyW,
          resolvedTpl,
          preset,
          fontFamily,
        );
      }

      for (const cert of content.certifications) {
        ensureSpace(9);
        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(...SLATE_DARK);
        const header = [cert.title, cert.issuer, cert.year].filter(Boolean).join(' · ');
        doc.text(sanitizePdfText(header), bodyX, cursor.y);
        cursor.y += 4;
        if (cert.description) {
          doc.setFont(fontFamily, 'normal');
          doc.setFontSize(8.8);
          doc.setTextColor(...SLATE_BODY);
          const dLines = doc.splitTextToSize(sanitizePdfText(cert.description), bodyW) as string[];
          for (const dl of dLines) {
            ensureSpace(4);
            doc.text(dl, bodyX, cursor.y);
            cursor.y += 3.9;
          }
        }
        cursor.y += 1.5;
      }
    }
  }

  return doc;
}

export function downloadResumePdf({
  contact,
  content,
  template,
  accent = 'azul',
  fileNameBase,
}: {
  contact: ContactInfo;
  content: ResumeContent;
  template: TemplateId;
  accent?: AccentPresetId;
  fileNameBase?: string;
}): string {
  // Sem nome e sem contato, não há currículo para baixar: bloqueia em
  // vez de gerar um PDF com nome falso ("Seu Nome Completo") ou sem
  // nenhum meio de contato.
  if (!contact.fullName.trim()) {
    throw new Error('Adicione seu nome completo antes de baixar o PDF.');
  }
  if (!isValidEmail(contact.email) && phoneDigits(contact.phone).length < 10) {
    throw new Error(
      'Adicione um e-mail válido ou um telefone antes de baixar o PDF.',
    );
  }
  const doc = buildResumePdfDoc({ contact, content, template, accent });
  const filename = `${slugifyFileName(fileNameBase || contact.fullName || 'curriculo')}.pdf`;
  doc.save(filename);
  return filename;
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
