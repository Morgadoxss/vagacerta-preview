import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import {
  Accessibility,
  Briefcase,
  Calendar,
  Check,
  Copy,
  Download,
  Globe,
  LayoutGrid,
  Linkedin,
  Mail,
  MapPin,
  Palette,
  Phone,
  Sparkles,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  AccentPreset,
  RESUME_TEMPLATES,
  ResumeTemplateMeta,
  TemplateGroupFilter,
  getAccentPreset,
  getTemplateMeta,
} from '@shared/resumeThemes';
import {
  AccentPresetId,
  ContactInfo,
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
import { cleanHeadline } from '@shared/headlineUtils';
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
import { downloadResumePdfFromPaper } from '../../utils/downloadResumePdf';
import { paginateResumePaper } from '../../utils/resumePagination';

interface ResumePreviewProps {
  contact: ContactInfo;
  content: ResumeContent;
  template: TemplateId;
  accent?: AccentPresetId;
  onChangeTemplate: (template: TemplateId) => void;
  onChangeAccent?: (accent: AccentPresetId) => void;
  onToggleIncludeExperiences?: (include: boolean) => void;
  onGoToEditExperiences?: () => void;
  recommendedNote?: string;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
  fileNameBase?: string;
  /**
   * Contador do botão "Aplicar": quando muda, o papel remonta com os
   * valores atuais. Só o papel remonta — a galeria de modelos (filtro,
   * download) fica como está, porque o estado dela vive neste componente.
   */
  applyNonce?: number;
}

/**
 * Texto de uma seção no formato escolhido (texto corrido ou em
 * tópicos). A conversão é só de formato: as palavras não mudam.
 * Texto curto demais para tópicos continua como parágrafo.
 */
function FormattedText({
  text,
  format,
  className,
}: {
  text: string;
  format: TextFormat;
  className?: string;
}) {
  const { kind, topics } = formatText(text, format);
  if (kind === 'topics') {
    return (
      <ul className={`${className ?? ''} space-y-1`}>
        {topics.map((topic, idx) => (
          <li key={idx} className="flex items-start gap-2">
            <span
              aria-hidden
              className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400"
            />
            <span>{topic}</span>
          </li>
        ))}
      </ul>
    );
  }
  return <p className={className}>{text}</p>;
}

export function resumeToMarkdown(contact: ContactInfo, content: ResumeContent): string {
  const lines: string[] = [];
  if (contact.fullName) lines.push(`# ${contact.fullName}`);
  if (contact.headline) lines.push(`**${contact.headline}**`);

  const contacts = buildLabeledContactItems(contact).map(
    (item) => `${item.label}: ${item.value}`,
  );
  if (contacts.length > 0) lines.push(contacts.join(' | '));
  lines.push('');

  for (const key of content.sectionOrder) {
    if (key === 'objective' && content.objective.trim()) {
      lines.push(`## Objetivo`);
      const { kind, topics } = formatText(
        content.objective,
        getTextFormat(content.textFormats?.objective, DEFAULT_TEXT_FORMATS.objective),
      );
      if (kind === 'topics') {
        lines.push(...topics.map((t) => `- ${t}`), '');
      } else {
        lines.push(content.objective.trim(), '');
      }
    }
    if (key === 'summary' && content.summary.trim()) {
      lines.push(`## Resumo Profissional`);
      const { kind, topics } = formatText(
        content.summary,
        getTextFormat(content.textFormats?.summary, DEFAULT_TEXT_FORMATS.summary),
      );
      if (kind === 'topics') {
        lines.push(...topics.map((t) => `- ${t}`), '');
      } else {
        lines.push(content.summary.trim(), '');
      }
    }
    if (key === 'experiences' && content.includeExperiences !== false && content.experiences.length > 0) {
      lines.push(`## Experiência Profissional`);
      // Defesa: dados antigos guardados com empresas juntadas são
      // repartidos na hora de exibir/exportar, sem tocar nos dados.
      const expFormat = getTextFormat(
        content.textFormats?.experiences,
        DEFAULT_TEXT_FORMATS.experiences,
      );
      for (const exp of normalizeExperiences(content.experiences)) {
        const period = [exp.startDate, exp.current ? 'Atual' : exp.endDate]
          .filter(Boolean)
          .join(' – ');
        lines.push(`### ${exp.role} — ${exp.company}`);
        if (period || exp.location) {
          lines.push([period, exp.location].filter(Boolean).join(' · '));
        }
        const bullets = exp.bullets.filter(Boolean);
        if (expFormat === 'corrido' && bullets.length > 0) {
          lines.push(joinTopicsAsText(bullets));
        } else {
          for (const bullet of bullets) {
            lines.push(`- ${bullet}`);
          }
        }
        lines.push('');
      }
    }
    if (key === 'skills' && content.skills.length > 0) {
      lines.push(`## Competências`);
      lines.push(content.skills.join(' · '), '');
    }
    if (key === 'education' && content.education.length > 0) {
      lines.push(`## Formação Acadêmica`);
      for (const edu of dedupeEducationList(content.education)) {
        const parts = [`**${edu.degree}**`];
        if (edu.institution) parts.push(edu.institution);
        if (edu.period) parts.push(`(${edu.period})`);
        lines.push(`- ${parts.join(' — ')}`);
      }
      lines.push('');
    }
    if (key === 'languages' && content.languages.length > 0) {
      lines.push(`## Idiomas`);
      for (const lang of content.languages) {
        lines.push(`- ${lang.name}: ${lang.level}`);
      }
      lines.push('');
    }
    if (key === 'certifications' && content.certifications.length > 0) {
      lines.push(`## Projetos e Certificações`);
      for (const cert of content.certifications) {
        lines.push(`- **${cert.title}** (${cert.issuer}, ${cert.year}) — ${cert.description}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 1);
  if (parts.length === 0) return 'CV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function TemplateThumbnail({
  meta,
  preset,
}: {
  meta: ResumeTemplateMeta;
  preset: AccentPreset;
}) {
  const { id } = meta;
  return (
    <div
      className="relative h-14 w-full overflow-hidden rounded border bg-white p-1.5 shadow-inner"
      style={{ borderColor: '#E2E8F0' }}
    >
      {id === 'lateral' && (
        <div className="flex h-full gap-1.5">
          <div
            className="h-full w-1/3 rounded-sm p-1"
            style={{ backgroundColor: preset.dark }}
          >
            <div className="h-1.5 w-full rounded-full bg-white/80" />
            <div className="mt-1.5 space-y-1">
              <div className="h-0.5 w-4/5 rounded bg-white/50" />
              <div className="h-0.5 w-3/5 rounded bg-white/50" />
            </div>
          </div>
          <div className="flex-1 space-y-1 pt-0.5">
            <div className="h-1.5 w-3/4 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
            <div className="mt-1.5 h-1.5 w-1/2 rounded" style={{ backgroundColor: preset.border }} />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'criativo' && (
        <div className="flex h-full gap-1.5">
          <div className="flex-1 space-y-1 pt-0.5">
            <div className="h-2 w-4/5 rounded" style={{ backgroundColor: preset.dark }} />
            <div className="h-2.5 w-full rounded-sm" style={{ backgroundColor: preset.soft }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
          <div
            className="h-full w-1/3 rounded-sm border-l-2 p-1"
            style={{ backgroundColor: preset.soft, borderLeftColor: preset.primary }}
          >
            <div className="h-1 w-full rounded" style={{ backgroundColor: preset.primary }} />
            <div className="mt-1 flex flex-wrap gap-0.5">
              <div className="h-1.5 w-3 rounded-full" style={{ backgroundColor: preset.secondary }} />
              <div className="h-1.5 w-3 rounded-full" style={{ backgroundColor: preset.primary }} />
            </div>
          </div>
        </div>
      )}

      {(id === 'executivo' || id === 'futurista') && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1"
            style={{
              background:
                id === 'futurista'
                  ? `linear-gradient(120deg, ${preset.dark}, ${preset.primary}, ${preset.secondary})`
                  : preset.dark,
            }}
          >
            <div className="h-1.5 w-2/3 rounded bg-white" />
            <div className="mt-0.5 h-1 w-1/2 rounded bg-white/60" />
          </div>
          <div className="space-y-1 px-0.5">
            <div className="flex gap-1">
              <div className="h-1.5 w-5 rounded-full" style={{ backgroundColor: preset.soft }} />
              <div className="h-1.5 w-5 rounded-full" style={{ backgroundColor: preset.soft }} />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'timeline' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-full rounded-sm" style={{ backgroundColor: preset.primary }} />
          <div className="relative ml-1.5 flex-1 border-l-2 pl-2" style={{ borderColor: preset.border }}>
            <span
              className="absolute -left-[5px] top-0.5 h-2 w-2 rounded-full"
              style={{ backgroundColor: preset.primary }}
            />
            <div className="h-1 w-3/4 rounded bg-slate-700" />
            <div className="mt-0.5 h-1 w-full rounded bg-slate-200" />
            <span
              className="absolute -left-[5px] top-5 h-2 w-2 rounded-full"
              style={{ backgroundColor: preset.secondary }}
            />
            <div className="mt-2 h-1 w-2/3 rounded bg-slate-600" />
          </div>
        </div>
      )}

      {id === 'suico' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1 w-full" style={{ backgroundColor: preset.primary }} />
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div className="grid flex-1 grid-cols-4 gap-1 border-t border-slate-200 pt-1">
            <div className="space-y-1.5">
              <div className="h-1 w-full rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded" style={{ backgroundColor: preset.primary }} />
            </div>
            <div className="col-span-3 space-y-1">
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-5/6 rounded bg-slate-200" />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'moderno' && (
        <div className="flex h-full flex-col gap-1.5">
          <div className="border-l-4 pl-1.5" style={{ borderLeftColor: preset.primary }}>
            <div className="h-1.5 w-2/3 rounded bg-slate-800" />
            <div className="mt-0.5 h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
          </div>
          <div className="space-y-1">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'classico' && (
        <div className="flex h-full flex-col items-center gap-1 pt-0.5">
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="w-full border-b-2 border-t py-px" style={{ borderColor: preset.primary }} />
          <div className="w-full space-y-1 pt-0.5">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.darkText }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'compacto' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="flex items-center justify-between rounded-sm px-1.5 py-1"
            style={{ backgroundColor: preset.soft }}
          >
            <div className="h-1.5 w-1/2 rounded" style={{ backgroundColor: preset.darkText }} />
            <div className="h-1 w-1/4 rounded bg-slate-400" />
          </div>
          <div className="grid flex-1 grid-cols-2 gap-1.5">
            <div className="space-y-1">
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-4/5 rounded bg-slate-200" />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
            <div className="space-y-1">
              <div className="h-1 w-3/4 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-2/3 rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'minimalista' && (
        <div className="flex h-full flex-col justify-between p-1">
          <div>
            <div className="h-1.5 w-1/2 rounded bg-slate-800" />
            <div className="mt-1 h-0.5 w-1/3 rounded bg-slate-300" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-1/4 rounded bg-slate-400" />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'industrial' && (
        <div className="flex h-full flex-col gap-1">
          <div className="flex items-center justify-between rounded-sm px-1.5 py-1" style={{ backgroundColor: preset.dark }}>
            <div className="h-1.5 w-1/2 rounded bg-white" />
            <div className="h-1.5 w-3 rounded" style={{ backgroundColor: preset.secondary }} />
          </div>
          <div className="grid grid-cols-3 gap-1">
            <div className="h-2 rounded-xs" style={{ backgroundColor: preset.soft }} />
            <div className="h-2 rounded-xs" style={{ backgroundColor: preset.soft }} />
            <div className="h-2 rounded-xs" style={{ backgroundColor: preset.soft }} />
          </div>
          <div className="flex-1 rounded-xs border-l-2 bg-slate-50 p-1" style={{ borderLeftColor: preset.primary }}>
            <div className="h-1 w-3/4 rounded bg-slate-300" />
            <div className="mt-1 h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'cards' && (
        <div className="flex h-full flex-col gap-1 bg-slate-50 p-0.5">
          <div className="h-3 rounded-sm px-1.5 py-0.5" style={{ backgroundColor: preset.primary }}>
            <div className="h-1 w-1/2 rounded bg-white" />
          </div>
          <div className="grid flex-1 grid-cols-2 gap-1">
            <div className="rounded-xs border border-slate-200 bg-white p-1">
              <div className="h-1 w-2/3 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="mt-1 h-1 w-full rounded bg-slate-200" />
            </div>
            <div className="rounded-xs border border-slate-200 bg-white p-1">
              <div className="h-1 w-2/3 rounded" style={{ backgroundColor: preset.secondary }} />
              <div className="mt-1 h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'faixa' && (
        <div className="flex h-full flex-col gap-1">
          <div className="grid h-4 grid-cols-3 overflow-hidden rounded-sm">
            <div className="col-span-2 p-1" style={{ backgroundColor: preset.dark }}>
              <div className="h-1 w-3/4 rounded bg-white" />
            </div>
            <div className="p-1" style={{ backgroundColor: preset.soft }}>
              <div className="h-1 w-full rounded" style={{ backgroundColor: preset.primary }} />
            </div>
          </div>
          <div className="grid flex-1 grid-cols-3 gap-1">
            <div className="space-y-1">
              <div className="h-1 w-full rounded" style={{ backgroundColor: preset.border }} />
              <div className="h-1 w-4/5 rounded bg-slate-200" />
            </div>
            <div className="col-span-2 space-y-1">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'editorial' && (
        <div className="flex h-full flex-col gap-1 pt-0.5">
          <div className="mx-auto h-1 w-4 rounded-full" style={{ backgroundColor: preset.primary }} />
          <div className="mx-auto h-1.5 w-3/4 rounded bg-slate-800" />
          <div className="grid flex-1 grid-cols-2 gap-1 border-t pt-1" style={{ borderColor: preset.border }}>
            <div className="space-y-1">
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-4/5 rounded bg-slate-200" />
            </div>
            <div className="flex flex-wrap gap-0.5">
              <div className="h-1.5 w-3 rounded-xs" style={{ backgroundColor: preset.soft }} />
              <div className="h-1.5 w-4 rounded-xs" style={{ backgroundColor: preset.soft }} />
            </div>
          </div>
        </div>
      )}

      {id === 'academico' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-0.5 w-full" style={{ backgroundColor: preset.primary }} />
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="h-2 rounded-xs px-1 py-0.5" style={{ backgroundColor: preset.soft }}>
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.darkText }} />
          </div>
          <div className="h-1 w-full rounded bg-slate-200" />
          <div className="h-2 rounded-xs px-1 py-0.5" style={{ backgroundColor: preset.soft }}>
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.darkText }} />
          </div>
        </div>
      )}

      {id === 'bicolor' && (
        <div className="flex h-full gap-1.5">
          <div className="flex h-full w-2 flex-col overflow-hidden rounded-xs">
            <div className="h-1/2 w-full" style={{ backgroundColor: preset.primary }} />
            <div className="h-1/2 w-full" style={{ backgroundColor: preset.secondary }} />
          </div>
          <div className="flex-1 space-y-1 pt-0.5">
            <div className="h-1.5 w-2/3 rounded bg-slate-800" />
            <div className="h-0.5 w-full bg-slate-200" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'aprendiz' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div
            className="rounded-sm border-l-2 px-1.5 py-1"
            style={{ backgroundColor: preset.soft, borderLeftColor: preset.primary }}
          >
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.darkText }} />
            <div className="mt-0.5 h-1 w-full rounded bg-slate-300" />
          </div>
          <div className="space-y-1">
            <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'ats' && (
        <div className="flex h-full flex-col gap-1 px-0.5 pt-0.5">
          <div className="h-1.5 w-3/5 rounded bg-slate-900" />
          <div className="h-1 w-1/2 rounded bg-slate-500" />
          <div className="my-0.5 h-px w-full bg-slate-300" />
          <div className="space-y-1">
            <div className="h-1 w-1/3 rounded bg-slate-700" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
            <div className="h-1 w-1/3 rounded bg-slate-700" />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'vitrine' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1 text-center"
            style={{ backgroundColor: preset.soft }}
          >
            <div className="mx-auto h-1.5 w-2/3 rounded" style={{ backgroundColor: preset.dark }} />
            <div className="mx-auto mt-0.5 h-1 w-1/2 rounded bg-slate-400" />
          </div>
          <div className="grid flex-1 grid-cols-2 gap-1">
            <div className="space-y-1">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
            <div className="space-y-1">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'trilha' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div className="flex flex-1 flex-col gap-1">
            {[preset.primary, preset.secondary].map((color, idx) => (
              <div key={idx} className="flex flex-1 items-start gap-1 rounded-sm border border-slate-200 p-1">
                <span
                  className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full text-[6px] font-bold text-white"
                  style={{ backgroundColor: color }}
                >
                  {idx + 1}
                </span>
                <div className="flex-1 space-y-0.5">
                  <div className="h-1 w-3/4 rounded bg-slate-400" />
                  <div className="h-1 w-full rounded bg-slate-200" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {id === 'sereno' && (
        <div className="flex h-full flex-col items-center gap-1 px-1 pt-0.5 font-serif">
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="h-px w-full bg-slate-300" />
          <div className="w-full space-y-1 pt-0.5">
            <div className="h-1 w-1/4 rounded bg-slate-500" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
            <div className="h-1 w-1/4 rounded bg-slate-500" />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'painel' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1"
            style={{ backgroundColor: preset.dark }}
          >
            <div className="h-1.5 w-2/3 rounded bg-white" />
          </div>
          <div className="grid flex-1 grid-cols-2 gap-1">
            <div className="rounded-xs border border-slate-200 p-1">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="mt-1 flex gap-0.5">
                <div className="h-1.5 w-3 rounded-full" style={{ backgroundColor: preset.soft }} />
                <div className="h-1.5 w-3 rounded-full" style={{ backgroundColor: preset.soft }} />
              </div>
            </div>
            <div className="rounded-xs border border-slate-200 p-1">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.secondary }} />
              <div className="mt-1 h-1 w-full rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'essencial' && (
        <div className="flex h-full flex-col items-center gap-1 px-1 pt-0.5">
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="h-0.5 w-1/4 rounded" style={{ backgroundColor: preset.primary }} />
          <div className="w-full space-y-1 pt-0.5">
            <div className="mx-auto h-1 w-1/4 rounded bg-slate-400" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
            <div className="mx-auto h-1 w-1/4 rounded bg-slate-400" />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'viva' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="h-1.5 w-full rounded-sm"
            style={{
              background: `linear-gradient(90deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="flex-1 space-y-1 px-0.5">
            <div className="h-1.5 w-2/3 rounded" style={{ backgroundColor: preset.dark }} />
            <div className="flex gap-1">
              <div className="h-1.5 w-6 rounded-full" style={{ backgroundColor: preset.soft }} />
              <div className="h-1.5 w-6 rounded-full" style={{ backgroundColor: preset.soft }} />
            </div>
            <div className="h-2.5 w-full rounded-sm" style={{ backgroundColor: preset.soft }} />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'sobrio' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1 text-center"
            style={{ backgroundColor: preset.dark }}
          >
            <div className="mx-auto h-1.5 w-1/2 rounded bg-white" />
          </div>
          <div className="h-px w-full" style={{ backgroundColor: preset.secondary }} />
          <div className="space-y-1 px-0.5">
            <div className="h-1 w-1/4 rounded bg-slate-500" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'foco' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div
            className="grid flex-1 grid-cols-2 gap-1 rounded-sm border p-1"
            style={{ backgroundColor: preset.soft, borderColor: preset.border }}
          >
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-3/4 rounded bg-slate-400" />
            </div>
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-2/3 rounded bg-slate-400" />
            </div>
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-3/4 rounded bg-slate-400" />
            </div>
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-1/2 rounded bg-slate-400" />
            </div>
          </div>
          <div className="h-1 w-4/5 rounded bg-slate-200" />
        </div>
      )}

      {id === 'jornada' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div className="flex flex-1 gap-1.5">
            <div
              className="w-6 shrink-0 space-y-1 border-r-2 pr-1.5 text-right"
              style={{ borderRightColor: preset.border }}
            >
              <div className="ml-auto h-1 w-4 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="ml-auto h-1 w-3 rounded bg-slate-300" />
              <div className="ml-auto h-1 w-4 rounded" style={{ backgroundColor: preset.primary }} />
            </div>
            <div className="flex-1 space-y-1 pt-0.5">
              <div className="h-1 w-3/4 rounded bg-slate-600" />
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-2/3 rounded bg-slate-600" />
              <div className="h-1 w-5/6 rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'cartao' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="flex items-center gap-1.5 rounded-md px-1.5 py-1"
            style={{
              background: `linear-gradient(120deg, ${preset.dark} 0%, ${preset.primary} 100%)`,
            }}
          >
            <div className="h-3.5 w-3.5 shrink-0 rounded-full bg-white/30 ring-1 ring-white/50" />
            <div className="flex-1 space-y-0.5">
              <div className="h-1.5 w-2/3 rounded bg-white" />
              <div className="h-1 w-1/2 rounded bg-white/60" />
            </div>
          </div>
          <div className="space-y-1 px-0.5">
            <div className="h-1 w-1/3 rounded bg-slate-500" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-4/5 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'atspro' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1 w-full bg-slate-900" />
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1.5 w-3/4 rounded bg-slate-900" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="border-b border-slate-300 pb-1">
              <div className="h-1 w-1/4 rounded bg-slate-900" />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'protocolo' && (
        <div className="flex h-full flex-col gap-1 px-0.5 pt-0.5 font-serif">
          <div className="h-1.5 w-2/3 rounded bg-slate-900" />
          <div className="h-1 w-1/2 rounded bg-slate-500" />
          <div className="h-0.5 w-full rounded bg-slate-900" />
          <div className="mt-0.5 h-px w-full bg-slate-400" />
          <div className="space-y-1 pt-0.5">
            <div className="h-1 w-1/4 rounded bg-slate-700" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'respiro' && (
        <div className="flex h-full flex-col gap-1.5 px-1 pt-1">
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="h-1 w-1/3 rounded bg-slate-300" />
          <div className="flex-1 space-y-1.5 pt-1">
            <div className="h-0.5 w-1/4 rounded bg-slate-400" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-0.5 w-1/4 rounded bg-slate-400" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'tradicional' && (
        <div className="flex h-full flex-col items-center gap-1 px-1 pt-0.5 font-serif">
          <div className="h-1.5 w-1/2 rounded bg-slate-800" />
          <div className="h-1 w-1/3 rounded bg-slate-400" />
          <div className="h-0.5 w-1/4 rounded" style={{ backgroundColor: preset.primary }} />
          <div className="w-full space-y-1 pt-0.5">
            <div className="h-1 w-1/4 rounded bg-slate-700" />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-11/12 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'dupla' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div className="grid flex-1 grid-cols-2 gap-1">
            <div
              className="space-y-1 rounded-sm p-1"
              style={{ backgroundColor: preset.soft }}
            >
              <div className="h-1 w-2/3 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-300" />
              <div className="h-1 w-4/5 rounded bg-slate-300" />
            </div>
            <div className="space-y-1 pt-0.5">
              <div className="h-1 w-1/2 rounded" style={{ backgroundColor: preset.primary }} />
              <div className="h-1 w-full rounded bg-slate-200" />
              <div className="h-1 w-5/6 rounded bg-slate-200" />
            </div>
          </div>
        </div>
      )}

      {id === 'onda' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="h-2 w-full"
            style={{
              backgroundColor: preset.primary,
              borderRadius: '0 0 50% 50% / 0 0 100% 100%',
            }}
          />
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1.5 w-2/3 rounded bg-slate-800" />
            <div className="mt-1 flex gap-0.5">
              <div className="h-1.5 w-4 rounded-full" style={{ backgroundColor: preset.soft }} />
              <div className="h-1.5 w-4 rounded-full" style={{ backgroundColor: preset.soft }} />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'inicio' && (
        <div className="flex h-full flex-col gap-1">
          <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          <div
            className="rounded-sm border-l-2 p-1"
            style={{ backgroundColor: preset.soft, borderLeftColor: preset.primary }}
          >
            <div className="h-1 w-full rounded bg-slate-300" />
            <div className="mt-0.5 h-1 w-5/6 rounded bg-slate-300" />
          </div>
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'codigo' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1"
            style={{ backgroundColor: preset.dark }}
          >
            <div className="h-1.5 w-2/3 rounded bg-white" />
            <div className="mt-0.5 h-1 w-1/2 rounded bg-white/60 font-mono" />
          </div>
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1 w-1/3 rounded font-mono" style={{ backgroundColor: preset.dark }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'cuidado' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="flex items-center gap-1 rounded-sm p-1"
            style={{ backgroundColor: preset.soft }}
          >
            <span
              className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full text-[7px] font-bold text-white"
              style={{ backgroundColor: preset.primary }}
            >
              +
            </span>
            <div className="h-1.5 w-2/3 rounded bg-slate-800" />
          </div>
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'meta' && (
        <div className="flex h-full flex-col gap-1">
          <div
            className="rounded-sm px-1.5 py-1"
            style={{ backgroundColor: preset.primary }}
          >
            <div className="h-1.5 w-2/3 rounded bg-white" />
            <div className="mt-0.5 h-1 w-1/2 rounded bg-white/70" />
          </div>
          <div
            className="rounded-sm border p-1"
            style={{ borderColor: preset.border, backgroundColor: preset.soft }}
          >
            <div className="h-1 w-full rounded bg-slate-300" />
          </div>
          <div className="flex-1 space-y-1 px-0.5">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'portifolio' && (
        <div className="flex h-full flex-col gap-1">
          <div className="flex items-start gap-1">
            <div className="flex-1 space-y-1 pt-0.5">
              <div className="h-1.5 w-4/5 rounded bg-slate-800" />
              <div className="h-1 w-3/5 rounded" style={{ backgroundColor: preset.primary }} />
            </div>
            <div
              className="h-4 w-4 shrink-0 rounded-sm"
              style={{ backgroundColor: preset.primary }}
            />
          </div>
          <div className="flex-1 space-y-1 px-0.5 pt-0.5">
            <div className="h-1 w-1/3 rounded" style={{ backgroundColor: preset.primary }} />
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'conselho' && (
        <div className="flex h-full flex-col gap-1 px-0.5 pt-0.5 font-serif">
          <div className="h-0.5 w-full rounded" style={{ backgroundColor: preset.primary }} />
          <div className="flex items-start justify-between gap-1">
            <div className="h-1.5 w-1/2 rounded bg-slate-800" />
            <div className="space-y-0.5">
              <div className="h-1 w-6 rounded bg-slate-300" />
              <div className="h-1 w-6 rounded bg-slate-300" />
            </div>
          </div>
          <div className="flex-1 space-y-1 pt-0.5">
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 shrink-0" style={{ backgroundColor: preset.primary }} />
              <span className="h-1 w-1/4 rounded bg-slate-700" />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
          </div>
        </div>
      )}

      {id === 'fluxo' && (
        <div className="flex h-full gap-1">
          <div
            className="w-0.5 shrink-0 rounded"
            style={{ backgroundColor: preset.border }}
          />
          <div className="flex flex-1 flex-col gap-1 pt-0.5">
            <div className="flex items-center gap-1">
              <span
                className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full text-[6px] font-bold text-white"
                style={{ backgroundColor: preset.primary }}
              >
                1
              </span>
              <span className="h-1 w-1/3 rounded bg-slate-700" />
            </div>
            <div className="h-1 w-full rounded bg-slate-200" />
            <div className="flex items-center gap-1 pt-0.5">
              <span
                className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full text-[6px] font-bold text-white"
                style={{ backgroundColor: preset.primary }}
              >
                2
              </span>
              <span className="h-1 w-1/3 rounded bg-slate-700" />
            </div>
            <div className="h-1 w-5/6 rounded bg-slate-200" />
          </div>
        </div>
      )}
    </div>
  );
}

export function ResumePreview({
  contact: rawContact,
  content,
  template,
  accent = 'azul',
  onChangeTemplate,
  onChangeAccent,
  onToggleIncludeExperiences,
  onGoToEditExperiences,
  recommendedNote,
  onNotify,
  fileNameBase,
  applyNonce = 0,
}: ResumePreviewProps) {
  const [copied, setCopied] = useState(false);
  const [groupFilter, setGroupFilter] = useState<TemplateGroupFilter>('todos');
  // Folha A4: o papel tem 210 mm de largura e é reduzido para caber na
  // coluna — o que aparece na tela é o documento em tamanho real, igual
  // ao PDF baixado. A escala é medida (a coluna muda com a janela e com
  // a aba aberta) e a altura do embrulho acompanha a escala, para não
  // deixar buraco nem cortar o papel.
  const paperViewportRef = useRef<HTMLDivElement>(null);
  const paperBoxRef = useRef<HTMLDivElement>(null);
  const [paperScale, setPaperScale] = useState(1);
  const [paperBoxHeight, setPaperBoxHeight] = useState(0);
  useLayoutEffect(() => {
    const viewport = paperViewportRef.current;
    const box = paperBoxRef.current;
    if (!viewport || !box) return;
    const update = () => {
      // Paginação antes de medir: empurrar um bloco para a próxima
      // página muda a altura do papel, e a altura do embrulho tem que
      // acompanhar o papel já paginado. A passada é idempotente (limpa
      // e recalcula), então o ResizeObserver não entra em loop: com o
      // mesmo conteúdo ela aplica os mesmos valores e a altura não muda.
      const paper = box.querySelector<HTMLElement>('#printable-document');
      if (paper) paginateResumePaper(paper);
      setPaperScale(Math.min(1, viewport.clientWidth / box.offsetWidth));
      setPaperBoxHeight(box.offsetHeight);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    observer.observe(box);
    return () => observer.disconnect();
  }, [template, applyNonce]);
  const showExperiences = content.includeExperiences !== false;

  // Título guardado de importação antiga pode ser fragmento de tarefa
  // ("básica de planilhas, ..."): ele não aparece como subtítulo em
  // nenhum modelo — sem título declarado, fica sem subtítulo. Título
  // declarado ou digitado pelo usuário passa intacto.
  const contact = {
    ...rawContact,
    headline: cleanHeadline(rawContact.headline, content),
  };

  const preset = getAccentPreset(accent);
  const activeMeta = getTemplateMeta(template);
  // Formato (texto corrido / em tópicos) de cada campo, com o padrão
  // do campo quando não há preferência salva.
  const textFormatOf = (
    field: 'objective' | 'summary' | 'experiences' | 'education' | 'skills',
  ): TextFormat =>
    getTextFormat(content.textFormats?.[field], DEFAULT_TEXT_FORMATS[field]);
  // Contagem real por grupo, calculada de RESUME_TEMPLATES (não fixa).
  const groupCount = (group: Exclude<TemplateGroupFilter, 'todos'>) =>
    RESUME_TEMPLATES.filter((tpl) => tpl.group === group).length;
  // Sem nome, mostra um estado honesto ("Adicione seu nome") em vez de
  // um nome falso como "Seu Nome Completo".
  const displayName = contact.fullName.trim() || 'Adicione seu nome';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(resumeToMarkdown(contact, content));
      setCopied(true);
      onNotify?.('success', 'Currículo copiado em texto limpo!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('error', 'Não foi possível copiar para a área de transferência.');
    }
  };

  // O download baixa o PDF direto (downloadResumePdfFromPaper): o
  // papel da prévia é rasterizado e o arquivo cai em Downloads, sem
  // janela de impressão. A validação de nome/contato é a mesma que o
  // download antigo fazia.
  const handleDownloadPdf = async () => {
    if (!contact.fullName.trim()) {
      onNotify?.('error', 'Adicione seu nome completo antes de baixar o PDF.');
      return;
    }
    if (!isValidEmail(contact.email) && phoneDigits(contact.phone).length < 10) {
      onNotify?.(
        'error',
        'Adicione um e-mail válido ou um telefone antes de baixar o PDF.',
      );
      return;
    }
    const paper =
      paperBoxRef.current?.querySelector<HTMLElement>('#printable-document');
    if (!paper) {
      onNotify?.('error', 'Não foi possível gerar o PDF. Tente de novo.');
      return;
    }
    try {
      const fileName = await downloadResumePdfFromPaper(
        paper,
        fileNameBase || contact.fullName || 'curriculo',
      );
      onNotify?.(
        'success',
        `PDF "${fileName}" salvo! Confira na pasta Downloads.`,
      );
    } catch (err) {
      onNotify?.(
        'error',
        err instanceof Error ? err.message : 'Não foi possível gerar o arquivo PDF.',
      );
    }
  };

  // Contato sempre rotulado e válido: e-mail sem @ e domínio não entra
  // (nunca aparece um fragmento como "guilhermeroberto2727familia" como
  // se fosse e-mail) e o telefone sai formatado (XX) XXXXX-XXXX.
  const contactEntries = buildLabeledContactItems(contact).map((item) => ({
    icon:
      item.label === 'E-mail'
        ? Mail
        : item.label === 'Telefone'
          ? Phone
          : item.label === 'Localização'
            ? MapPin
            : item.label === 'Nascimento'
              ? Calendar
              : item.label === 'PCD'
                ? Accessibility
                : item.label === 'LinkedIn'
                  ? Linkedin
                  : Globe,
    label: item.label,
    // O rótulo faz parte do texto exibido: em todos os modelos o
    // contato aparece como "E-mail: ...", "Telefone: (11) ...", nunca
    // um valor solto sem dizer o que é.
    value: `${item.label}: ${item.value}`,
  }));

  const renderSectionContent = (
    key: SectionKey,
    options?: {
      variant?:
        | 'default'
        | 'timeline'
        | 'futurista'
        | 'classico'
        | 'compacto'
        | 'suico';
    },
  ): ReactNode => {
    const variant = options?.variant ?? 'default';

    if (key === 'objective') {
      if (!content.objective.trim()) return null;
      return (
        <div data-resume-block>
          <FormattedText
            text={content.objective}
            format={textFormatOf('objective')}
            className={`leading-relaxed text-slate-700 ${
              variant === 'compacto' ? 'text-[11.5px]' : 'text-[13px]'
            }`}
          />
        </div>
      );
    }

    if (key === 'summary') {
      if (!content.summary.trim()) return null;
      return (
        <div data-resume-block>
          <FormattedText
            text={content.summary}
            format={textFormatOf('summary')}
            className={`leading-relaxed text-slate-700 ${
              variant === 'compacto' ? 'text-[11.5px]' : 'text-[13px]'
            }`}
          />
        </div>
      );
    }

    if (key === 'experiences') {
      if (!showExperiences) return null;
      // Defesa: dados antigos guardados com empresas juntadas são
      // repartidos na hora de exibir, sem tocar nos dados guardados.
      const experiences = normalizeExperiences(content.experiences);
      if (experiences.length === 0) {
        return (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-[11.5px] text-slate-600">
            <span>
              Nenhuma experiência em empresas adicionada. Clique em &apos;+ Adicionar empresa&apos; para incluir seu histórico ou desative esta seção no botão acima.
            </span>
            {onGoToEditExperiences && (
              <button
                type="button"
                onClick={onGoToEditExperiences}
                className="font-semibold underline"
                style={{ color: preset.primary }}
              >
                + Adicionar empresa
              </button>
            )}
          </div>
        );
      }

      if (variant === 'timeline') {
        return (
          <div
            className="relative space-y-4 border-l-2 pl-5"
            style={{ borderColor: preset.border }}
          >
            {experiences.map((exp, idx) => {
              const period = [exp.startDate, exp.current ? 'Atual' : exp.endDate]
                .filter(Boolean)
                .join(' – ');
              return (
                <article key={exp.id} className="relative" data-resume-block>
                  <span
                    className="absolute top-1.5 h-3 w-3 rounded-full border-2 border-white shadow-sm -left-[27px]"
                    style={{
                      backgroundColor: idx === 0 ? preset.primary : preset.secondary,
                    }}
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <h4 className="text-[13.5px] font-bold text-slate-900">
                        {exp.role || 'Cargo'}
                      </h4>
                      <div
                        className="text-[12px] font-semibold"
                        style={{ color: preset.darkText }}
                      >
                        {exp.company}
                        {exp.location ? ` · ${exp.location}` : ''}
                      </div>
                    </div>
                    {period && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold"
                        style={{ backgroundColor: preset.soft, color: preset.darkText }}
                      >
                        {period}
                      </span>
                    )}
                  </div>
                  {exp.bullets.filter(Boolean).length > 0 &&
                    (textFormatOf('experiences') === 'corrido' ? (
                      <p className="mt-1.5 text-[12px] leading-relaxed text-slate-700">
                        {joinTopicsAsText(exp.bullets.filter(Boolean))}
                      </p>
                    ) : (
                      <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-slate-700">
                        {exp.bullets.filter(Boolean).map((b, bIdx) => (
                          <li key={bIdx} className="flex items-start gap-2">
                            <span
                              className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: preset.primary }}
                            />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    ))}
                </article>
              );
            })}
          </div>
        );
      }

      return (
        <div className={variant === 'compacto' ? 'space-y-2.5' : 'space-y-3.5'}>
          {experiences.map((exp) => {
            const period = [exp.startDate, exp.current ? 'Atual' : exp.endDate]
              .filter(Boolean)
              .join(' – ');
            return (
              <article
                key={exp.id}
                data-resume-block
                className={
                  variant === 'futurista'
                    ? 'rounded-lg border border-slate-200/90 bg-slate-50/70 p-3'
                    : ''
                }
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <div className="text-[13.5px]">
                    <span className="font-bold text-slate-900">
                      {exp.role || 'Cargo'}
                    </span>
                    {exp.company && (
                      <span
                        className="font-semibold"
                        style={{
                          color: variant === 'classico' ? '#334155' : preset.darkText,
                        }}
                      >
                        {' · '}
                        {exp.company}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-medium ${
                      variant === 'classico' ? 'italic text-slate-600' : 'text-slate-500'
                    }`}
                  >
                    {[period, exp.location].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {exp.bullets.filter(Boolean).length > 0 &&
                  (textFormatOf('experiences') === 'corrido' ? (
                    <p
                      className={`mt-1.5 leading-relaxed text-slate-700 ${
                        variant === 'compacto' ? 'text-[11.5px]' : 'text-[12.5px]'
                      }`}
                    >
                      {joinTopicsAsText(exp.bullets.filter(Boolean))}
                    </p>
                  ) : (
                    <ul
                      className={`mt-1.5 space-y-1 leading-relaxed text-slate-700 ${
                        variant === 'compacto' ? 'text-[11.5px]' : 'text-[12.5px]'
                      }`}
                    >
                      {exp.bullets.filter(Boolean).map((b, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span
                            className={`mt-1.5 shrink-0 ${
                              variant === 'futurista'
                                ? 'text-[10px] font-bold leading-none'
                                : 'h-1.5 w-1.5 rounded-full'
                            }`}
                            style={
                              variant === 'futurista'
                                ? { color: preset.primary }
                                : { backgroundColor: preset.primary }
                            }
                          >
                            {variant === 'futurista' ? '▸' : null}
                          </span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  ))}
              </article>
            );
          })}
        </div>
      );
    }

    if (key === 'skills') {
      if (content.skills.length === 0) return null;
      // "Texto corrido": habilidades numa linha só, separadas por "•"
      // (o mesmo estilo que o modelo clássico já usa). "Em tópicos"
      // mantém o comportamento do modelo (chips ou linha, conforme ele).
      if (textFormatOf('skills') === 'corrido') {
        return (
          <p data-resume-block className="text-[12.5px] leading-relaxed text-slate-700">
            {formatSkillsAsText(content.skills)}
          </p>
        );
      }
      if (variant === 'classico') {
        return (
          <p data-resume-block className="text-[12.5px] leading-relaxed text-slate-700">
            {content.skills.join('  •  ')}
          </p>
        );
      }
      return (
        <div data-resume-block className="flex flex-wrap gap-1.5">
          {content.skills.map((skill) => (
            <span
              key={skill}
              className={`inline-flex items-center rounded-md border px-2 py-0.5 font-medium ${
                variant === 'compacto' ? 'text-[10.5px]' : 'text-[11.5px]'
              }`}
              style={{
                backgroundColor: preset.soft,
                borderColor: preset.border,
                color: preset.darkText,
              }}
            >
              {variant === 'futurista' && (
                <span className="mr-1 opacity-70" style={{ color: preset.secondary }}>
                  #
                </span>
              )}
              {skill}
            </span>
          ))}
        </div>
      );
    }

    if (key === 'education') {
      if (content.education.length === 0) return null;
      const educationList = dedupeEducationList(content.education);
      // "Texto corrido": as formações viram um parágrafo contínuo
      // ("Grau — Instituição (período). ..."), sem perder nenhum dado.
      if (textFormatOf('education') === 'corrido') {
        return (
          <p data-resume-block className="text-[12.5px] leading-relaxed text-slate-700">
            {formatEducationAsText(educationList)}
          </p>
        );
      }
      return (
        <div className="space-y-2">
          {educationList.map((edu) => (
            <div
              key={edu.id}
              data-resume-block
              className="flex flex-wrap items-baseline justify-between gap-2"
            >
              <div>
                <div className="text-[12.5px] font-bold text-slate-900">{edu.degree}</div>
                {edu.institution && (
                  <div className="text-[11.5px] text-slate-600">{edu.institution}</div>
                )}
              </div>
              {edu.period && (
                <span className="text-[11px] font-medium text-slate-500">
                  {edu.period}
                </span>
              )}
            </div>
          ))}
        </div>
      );
    }

    if (key === 'languages') {
      if (content.languages.length === 0) return null;
      return (
        <div data-resume-block className="flex flex-wrap gap-2">
          {content.languages.map((lang) => (
            <span
              key={lang.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] text-slate-700"
            >
              <strong className="text-slate-900">{lang.name}</strong>
              {lang.level && <span className="text-slate-500">· {lang.level}</span>}
            </span>
          ))}
        </div>
      );
    }

    if (key === 'certifications') {
      if (content.certifications.length === 0) return null;
      return (
        <div className="space-y-2">
          {content.certifications.map((cert) => (
            <div key={cert.id} data-resume-block className="text-[12px] text-slate-700">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold text-slate-900">{cert.title}</span>
                {(cert.issuer || cert.year) && (
                  <span className="text-[11px] text-slate-500">
                    {[cert.issuer, cert.year].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
              {cert.description && (
                <p className="mt-0.5 text-[11.5px] leading-snug text-slate-600">
                  {cert.description}
                </p>
              )}
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  const renderOrderedSections = (
    keys: SectionKey[],
    headingVariant:
      | 'bar'
      | 'underline'
      | 'double'
      | 'futurista'
      | 'minimal'
      | 'compacto' = 'underline',
    contentVariant:
      | 'default'
      | 'timeline'
      | 'futurista'
      | 'classico'
      | 'compacto'
      | 'suico' = 'default',
  ) =>
    keys.map((key) => {
      const body = renderSectionContent(key, { variant: contentVariant });
      if (!body) return null;
      return (
        <section key={key}>
          <div
            className={`mb-2 flex items-center gap-2 ${
              headingVariant === 'underline'
                ? 'border-b pb-1'
                : headingVariant === 'double'
                ? 'border-b-2 pb-1'
                : ''
            }`}
            style={{
              borderColor:
                headingVariant === 'underline'
                  ? preset.border
                  : headingVariant === 'double'
                  ? preset.primary
                  : undefined,
            }}
          >
            {headingVariant === 'bar' && (
              <span
                className="h-3.5 w-1 rounded-full"
                style={{ backgroundColor: preset.primary }}
              />
            )}
            {headingVariant === 'minimal' && (
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: preset.primary }}
              />
            )}
            {headingVariant === 'futurista' && (
              <span
                className="h-2 w-2 rotate-45 rounded-[1px]"
                style={{ backgroundColor: preset.secondary }}
              />
            )}
            <h3
              className={`font-bold uppercase tracking-wider ${
                headingVariant === 'compacto'
                  ? 'text-[10.5px]'
                  : headingVariant === 'minimal'
                  ? 'text-[10.5px] text-slate-500'
                  : 'text-[11.5px]'
              }`}
              style={
                headingVariant === 'minimal'
                  ? undefined
                  : { color: preset.darkText }
              }
            >
              {SECTION_LABELS[key]}
            </h3>
          </div>
          {body}
        </section>
      );
    });

  const renderDocumentPaper = () => {
    // 1. SIDEBAR MODERNA (Left dark/colored column)
    if (template === 'lateral') {
      const mainKeys = content.sectionOrder.filter(
        (k) => k !== 'skills' && k !== 'languages',
      );
      return (
        <div
          id="printable-document"
          className="grid overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg grid-cols-[35%_65%]"
        >
          {/* Sidebar esquerda */}
          <aside
            className="flex flex-col gap-5 text-white p-6"
            style={{
              background: `linear-gradient(180deg, ${preset.dark} 0%, ${preset.primary} 100%)`,
            }}
          >
            <div className="flex flex-col items-start gap-2.5 border-b border-white/15 pb-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-sm font-bold tracking-wide text-white ring-1 ring-white/25">
                {getInitials(contact.fullName)}
              </div>
              <div>
                <h1 className="font-bold leading-tight text-white text-lg">
                  {displayName}
                </h1>
                {contact.headline && (
                  <p className="mt-1 font-medium leading-snug text-white/85 text-xs">
                    {contact.headline}
                  </p>
                )}
              </div>
            </div>

            {contactEntries.length > 0 && (
              <div data-resume-block>
                <h3 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-white/70">
                  Contato
                </h3>
                <ul className="space-y-1.5 leading-snug text-white/90 text-[11.5px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <li key={idx} className="flex items-start gap-2 break-all">
                        <Icon className="mt-0.5 h-3 w-3 shrink-0 text-white/80" />
                        <span>{item.value}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {content.skills.length > 0 && (
              <div data-resume-block>
                <h3 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-white/70">
                  Competências
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {content.skills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-md bg-white/15 px-2 py-0.5 font-medium text-white ring-1 ring-white/20 text-[11px]"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {content.languages.length > 0 && (
              <div data-resume-block>
                <h3 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-white/70">
                  Idiomas
                </h3>
                <ul className="space-y-1.5 text-white/90 text-[11.5px]">
                  {content.languages.map((lang) => (
                    <li key={lang.id} className="flex justify-between gap-1">
                      <span className="font-semibold text-white">{lang.name}</span>
                      <span className="text-white/75">{lang.level}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>

          {/* Corpo principal */}
          <div className="space-y-5 p-7">
            {renderOrderedSections(mainKeys, 'bar', 'default')}
          </div>
        </div>
      );
    }

    // 2. ESTÚDIO CRIATIVO (Right tinted sidebar)
    if (template === 'criativo') {
      const mainKeys = content.sectionOrder.filter(
        (k) => k !== 'skills' && k !== 'languages' && k !== 'summary',
      );
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="h-2 w-full" style={{ backgroundColor: preset.primary }} />
          <div className="grid grid-cols-[64%_36%]">
            <div className="space-y-5 p-7">
              <header>
                <h1
                  className="font-bold tracking-tight text-2xl"
                  style={{ color: preset.dark }}
                >
                  {displayName}
                </h1>
                {contact.headline && (
                  <p
                    className="mt-0.5 font-semibold text-sm"
                    style={{ color: preset.primary }}
                  >
                    {contact.headline}
                  </p>
                )}
              </header>

              {content.summary.trim() && (
                <div
                  className="rounded-lg border-l-4 p-3.5 leading-relaxed text-slate-700 text-[12.5px]"
                  style={{
                    backgroundColor: preset.soft,
                    borderLeftColor: preset.secondary,
                  }}
                >
                  <FormattedText
                    text={content.summary}
                    format={textFormatOf('summary')}
                    className="leading-relaxed text-slate-700 text-[12.5px]"
                  />
                </div>
              )}

              {renderOrderedSections(mainKeys, 'underline', 'default')}
            </div>

            <aside
              className="flex flex-col gap-5 border-l p-6"
              style={{
                backgroundColor: preset.soft,
                borderLeftColor: preset.border,
              }}
            >
              {contactEntries.length > 0 && (
                <div data-resume-block>
                  <h3
                    className="mb-2.5 text-[10.5px] font-bold uppercase tracking-widest"
                    style={{ color: preset.darkText }}
                  >
                    Contato
                  </h3>
                  <ul className="space-y-2 text-slate-700 text-[11.5px]">
                    {contactEntries.map((item, idx) => {
                      const Icon = item.icon;
                      return (
                        <li key={idx} className="flex items-start gap-2 break-all">
                          <span
                            className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white"
                            style={{ backgroundColor: preset.primary }}
                          >
                            <Icon className="h-2.5 w-2.5" />
                          </span>
                          <span>{item.value}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {content.skills.length > 0 && (
                <div data-resume-block>
                  <h3
                    className="mb-2 text-[10.5px] font-bold uppercase tracking-widest"
                    style={{ color: preset.darkText }}
                  >
                    Competências
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {content.skills.map((skill) => (
                      <span
                        key={skill}
                        className="rounded-md bg-white px-2 py-0.5 text-[10.5px] font-semibold shadow-2xs"
                        style={{
                          color: preset.darkText,
                          border: `1px solid ${preset.border}`,
                        }}
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {content.languages.length > 0 && (
                <div data-resume-block>
                  <h3
                    className="mb-2 text-[10.5px] font-bold uppercase tracking-widest"
                    style={{ color: preset.darkText }}
                  >
                    Idiomas
                  </h3>
                  <div className="space-y-1.5 text-[11px] text-slate-700">
                    {content.languages.map((lang) => (
                      <div key={lang.id}>
                        <div className="font-bold text-slate-900">{lang.name}</div>
                        <div className="text-[10.5px] text-slate-600">{lang.level}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      );
    }

    // 3. EXECUTIVO NOBRE (Dark full-bleed header)
    if (template === 'executivo') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="border-b-4 text-white px-9 py-7"
            style={{
              backgroundColor: preset.dark,
              borderBottomColor: preset.secondary,
            }}
          >
            <h1 className="font-bold tracking-tight text-2xl">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-medium text-white/80 text-sm">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/15 pt-3 text-[11px] text-white/85">
                {contactEntries.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <span key={idx} className="inline-flex items-center gap-1.5 break-all">
                      <Icon className="h-3 w-3 shrink-0 opacity-80" />
                      {item.value}
                    </span>
                  );
                })}
              </div>
            )}
          </header>

          <div className="space-y-5 p-9">
            {renderOrderedSections(content.sectionOrder, 'double', 'default')}
          </div>
        </div>
      );
    }

    // 4. TECH FUTURISTA (Gradient banner + stack badges)
    if (template === 'futurista') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="text-white px-9 py-7"
            style={{
              background: `linear-gradient(125deg, ${preset.dark} 0%, ${preset.primary} 62%, ${preset.secondary} 100%)`,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="font-bold tracking-tight text-2xl">
                  {displayName}
                </h1>
                {contact.headline && (
                  <p className="mt-1 font-medium text-white/85 text-sm">
                    {contact.headline}
                  </p>
                )}
              </div>
              <span className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-white">
                Tech Profile
              </span>
            </div>

            {contactEntries.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
                {contactEntries.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-white/95 backdrop-blur-xs break-all"
                    >
                      <Icon className="h-3 w-3 shrink-0" />
                      {item.value}
                    </span>
                  );
                })}
              </div>
            )}
          </header>

          <div className="space-y-5 p-9">
            {renderOrderedSections(content.sectionOrder, 'futurista', 'futurista')}
          </div>
        </div>
      );
    }

    // 5. LINHA DO TEMPO (Vertical progression timeline)
    if (template === 'timeline') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-2.5 w-full"
            style={{
              background: `linear-gradient(90deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="p-9">
            <header className="mb-6 border-b border-slate-200 pb-4">
              <h1
                className="font-bold tracking-tight text-2xl"
                style={{ color: preset.dark }}
              >
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(content.sectionOrder, 'bar', 'timeline')}
            </div>
          </div>
        </div>
      );
    }

    // 6. GRADE SUÍÇA (2-column modular Swiss typography)
    if (template === 'suico') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="h-2.5 w-full" style={{ backgroundColor: preset.primary }} />
          <div className="p-9">
            <header className="mb-6 border-b border-slate-200 pb-5">
              <h1 className="font-bold tracking-tight text-slate-900 text-[26px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-1 font-bold uppercase tracking-wider text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  {contactEntries.map((item, idx) => (
                    <span key={idx} className="break-all">
                      {item.value}
                    </span>
                  ))}
                </div>
              )}
            </header>

            <div className="space-y-4">
              {content.sectionOrder.map((key) => {
                const body = renderSectionContent(key, { variant: 'suico' });
                if (!body) return null;
                return (
                  <div
                    key={key}
                    className="grid border-b border-slate-100 pb-4 last:border-b-0 grid-cols-[26%_74%] gap-5"
                  >
                    <h3
                      className="pt-0.5 text-[10.5px] font-bold uppercase tracking-widest"
                      style={{ color: preset.primary }}
                    >
                      {SECTION_LABELS[key]}
                    </h3>
                    <div>{body}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    // 7. CLÁSSICO EDITORIAL (Centered serif & double rule)
    if (template === 'classico') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white font-serif text-slate-900 shadow-lg p-10"
        >
          <header className="mb-6 text-center">
            <h1 className="font-bold tracking-wide text-slate-900 text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p
                className="mt-1 text-sm font-medium italic"
                style={{ color: preset.darkText }}
              >
                {contact.headline}
              </p>
            )}
            <div
              className="mx-auto my-3 border-b border-t-2 py-0.5"
              style={{ borderColor: preset.primary }}
            />
            {contactEntries.length > 0 && (
              <p className="text-[11.5px] text-slate-600">
                {contactEntries.map((c) => c.value).join('  •  ')}
              </p>
            )}
          </header>

          <div className="space-y-5">
            {renderOrderedSections(content.sectionOrder, 'underline', 'classico')}
          </div>
        </div>
      );
    }

    // 8. COMPACTO PRO (High-density 1-page grid)
    if (template === 'compacto') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="flex justify-between gap-2 border-b-2 py-4 flex-row items-center px-7"
            style={{
              backgroundColor: preset.soft,
              borderBottomColor: preset.primary,
            }}
          >
            <div>
              <h1 className="font-bold text-slate-900 text-xl">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="text-xs font-semibold"
                  style={{ color: preset.darkText }}
                >
                  {contact.headline}
                </p>
              )}
            </div>
            {contactEntries.length > 0 && (
              <div className="flex flex-col gap-0.5 text-[10.5px] text-slate-600 items-end">
                {contactEntries.map((item, idx) => (
                  <span key={idx} className="break-all">
                    {item.value}
                  </span>
                ))}
              </div>
            )}
          </header>

          <div className="space-y-3.5 p-7">
            {renderOrderedSections(content.sectionOrder, 'compacto', 'compacto')}
          </div>
        </div>
      );
    }

    // 9. MINIMALISTA ZEN (Ultra-clean whitespace)
    if (template === 'minimalista') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-11"
        >
          <header className="mb-7">
            <h1 className="font-semibold tracking-tight text-slate-900 text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 text-sm text-slate-500">{contact.headline}</p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-3 text-[11.5px] text-slate-500">
                {contactEntries.map((c) => c.value).join('   ·   ')}
              </p>
            )}
          </header>

          <div className="space-y-6">
            {renderOrderedSections(content.sectionOrder, 'minimal', 'default')}
          </div>
        </div>
      );
    }

    // 10. OPERACIONAL PRO ('industrial' — structured table/grid for production & operations)
    if (template === 'industrial') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="py-5 text-white px-8"
            style={{ backgroundColor: preset.dark }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="font-bold uppercase tracking-wide text-2xl">
                {displayName}
              </h1>
              {contact.headline && (
                <span
                  className="rounded-md px-3 py-1 text-xs font-bold uppercase tracking-wider text-white"
                  style={{ backgroundColor: preset.primary }}
                >
                  {contact.headline}
                </span>
              )}
            </div>
            {contactEntries.length > 0 && (
              <div className="mt-3 grid gap-1.5 border-t border-white/15 pt-2.5 text-[11px] text-white/90 grid-cols-2">
                {contactEntries.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <span key={idx} className="inline-flex items-center gap-1.5 break-all">
                      <Icon className="h-3 w-3 shrink-0 text-white/75" />
                      {item.value}
                    </span>
                  );
                })}
              </div>
            )}
          </header>

          <div className="space-y-4 p-8">
            {content.summary.trim() && (
              <div
                className="rounded-md border border-slate-200 border-l-4 bg-slate-50 px-4 py-3 text-[12.5px] leading-relaxed text-slate-700"
                style={{ borderLeftColor: preset.primary }}
              >
                <div
                  className="mb-1 text-[10px] font-bold uppercase tracking-widest"
                  style={{ color: preset.darkText }}
                >
                  Objetivo e Perfil Operacional
                </div>
                <FormattedText
                  text={content.summary}
                  format={textFormatOf('summary')}
                  className="text-[12.5px] leading-relaxed text-slate-700"
                />
              </div>
            )}

            {content.sectionOrder
              .filter((k) => k !== 'summary')
              .map((key) => {
                const body = renderSectionContent(key, { variant: 'default' });
                if (!body) return null;
                return (
                  <section
                    key={key}
                    className="rounded-md border border-slate-200 p-3.5"
                  >
                    <h3
                      className="mb-2 border-b pb-1 text-[11px] font-bold uppercase tracking-wider"
                      style={{
                        color: preset.darkText,
                        borderBottomColor: preset.border,
                      }}
                    >
                      {SECTION_LABELS[key]}
                    </h3>
                    {body}
                  </section>
                );
              })}
          </div>
        </div>
      );
    }

    // 11. MODULAR CARDS ('cards' — Bento-style cards over tinted paper)
    if (template === 'cards') {
      return (
        <div
          id="printable-document"
          className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-100/80 text-slate-900 shadow-lg p-6"
        >
          <header
            className="rounded-xl p-5 text-white shadow-xs"
            style={{
              background: `linear-gradient(135deg, ${preset.primary}, ${preset.dark})`,
            }}
          >
            <h1 className="font-bold tracking-tight text-2xl">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-medium text-white/85 text-sm">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                {contactEntries.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-white/95 break-all"
                    >
                      <Icon className="h-3 w-3 shrink-0" />
                      {item.value}
                    </span>
                  );
                })}
              </div>
            )}
          </header>

          {content.sectionOrder.map((key) => {
            const body = renderSectionContent(key, { variant: 'default' });
            if (!body) return null;
            return (
              <section
                key={key}
                className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs"
              >
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className="h-2 w-2 rounded-xs"
                    style={{ backgroundColor: preset.primary }}
                  />
                  <h3
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: preset.darkText }}
                  >
                    {SECTION_LABELS[key]}
                  </h3>
                </div>
                {body}
              </section>
            );
          })}
        </div>
      );
    }

    // 12. FAIXA SPLIT ('faixa' — Dual-zone split header + asymmetric grid)
    if (template === 'faixa') {
      const sideKeys = content.sectionOrder.filter(
        (k) => k === 'skills' || k === 'languages' || k === 'education',
      );
      const mainKeys = content.sectionOrder.filter(
        (k) => k !== 'skills' && k !== 'languages' && k !== 'education',
      );
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header className="grid grid-cols-[62%_38%]">
            <div
              className="text-white p-7"
              style={{ backgroundColor: preset.dark }}
            >
              <h1 className="font-bold tracking-tight text-2xl">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-1 font-semibold text-sm"
                  style={{ color: preset.border }}
                >
                  {contact.headline}
                </p>
              )}
            </div>
            <div
              className="flex flex-col justify-center gap-1.5 p-5 text-[11px] text-slate-700 border-l border-t-0"
              style={{
                backgroundColor: preset.soft,
                borderColor: preset.border,
              }}
            >
              {contactEntries.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div key={idx} className="flex items-start gap-2 break-all">
                    <Icon
                      className="mt-0.5 h-3 w-3 shrink-0"
                      style={{ color: preset.primary }}
                    />
                    <span>{item.value}</span>
                  </div>
                );
              })}
            </div>
          </header>

          <div className="grid gap-5 grid-cols-[38%_62%] p-8">
            <div className="space-y-5 border-slate-200 border-b-0 border-r pb-0 pr-5">
              {renderOrderedSections(sideKeys, 'bar', 'default')}
            </div>
            <div className="space-y-5">
              {renderOrderedSections(mainKeys, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 13. REVISTA EDITORIAL ('editorial' — Asymmetric magazine masthead + dual intro band)
    if (template === 'editorial') {
      const restKeys = content.sectionOrder.filter(
        (k) => k !== 'summary' && k !== 'skills',
      );
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-5 text-center">
            {contact.headline && (
              <span
                className="inline-block rounded-full border px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest"
                style={{
                  borderColor: preset.border,
                  backgroundColor: preset.soft,
                  color: preset.darkText,
                }}
              >
                {contact.headline}
              </span>
            )}
            <h1 className="mt-2 font-serif font-bold tracking-tight text-slate-900 text-3xl">
              {displayName}
            </h1>
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11px] text-slate-500">
                {contactEntries.map((c) => c.value).join('   |   ')}
              </p>
            )}
          </header>

          {(content.summary.trim() || content.skills.length > 0) && (
            <div
              className="mb-5 grid gap-4 border-y py-4 grid-cols-[58%_42%]"
              style={{ borderColor: preset.border }}
            >
              <div>
                <h3
                  className="mb-1.5 text-[10.5px] font-bold uppercase tracking-widest"
                  style={{ color: preset.primary }}
                >
                  {SECTION_LABELS.summary}
                </h3>
                {renderSectionContent('summary', { variant: 'default' })}
              </div>
              <div>
                <h3
                  className="mb-1.5 text-[10.5px] font-bold uppercase tracking-widest"
                  style={{ color: preset.primary }}
                >
                  {SECTION_LABELS.skills}
                </h3>
                {renderSectionContent('skills', { variant: 'default' })}
              </div>
            </div>
          )}

          <div className="space-y-5">
            {renderOrderedSections(restKeys, 'double', 'classico')}
          </div>
        </div>
      );
    }

    // 14. ACADÊMICO NOBRE ('academico' — Horizontal soft-tinted bands + formal clarity)
    if (template === 'academico') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="h-1.5 w-full" style={{ backgroundColor: preset.primary }} />
          <div className="h-0.5 w-full" style={{ backgroundColor: preset.secondary }} />
          <div className="p-9">
            <header className="mb-6 border-b border-slate-200 pb-4">
              <h1 className="font-serif text-2xl font-bold text-slate-900">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 text-sm font-semibold"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  {contactEntries.map((c, i) => (
                    <span key={i} className="break-all">
                      {c.value}
                    </span>
                  ))}
                </div>
              )}
            </header>

            <div className="space-y-4">
              {content.sectionOrder.map((key) => {
                const body = renderSectionContent(key, { variant: 'default' });
                if (!body) return null;
                return (
                  <section key={key}>
                    <div
                      className="mb-2 border-l-4 px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                      style={{
                        backgroundColor: preset.soft,
                        borderLeftColor: preset.primary,
                        color: preset.darkText,
                      }}
                    >
                      {SECTION_LABELS[key]}
                    </div>
                    {body}
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    // 15. BICOLOR LATERAL ('bicolor' — Two-tone vertical edge ribbon across full page)
    if (template === 'bicolor') {
      return (
        <div
          id="printable-document"
          className="flex overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="flex shrink-0 flex-col w-4">
            <div className="flex-1" style={{ backgroundColor: preset.primary }} />
            <div className="flex-1" style={{ backgroundColor: preset.secondary }} />
          </div>
          <div className="min-w-0 flex-1 p-8">
            <header className="mb-6 border-b border-slate-200 pb-4">
              <h1 className="font-bold tracking-tight text-slate-900 text-2xl">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span key={idx} className="inline-flex items-center gap-1 break-all">
                        <Icon className="h-3 w-3 shrink-0" style={{ color: preset.secondary }} />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(content.sectionOrder, 'bar', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 16. PRIMEIRO EMPREGO ('aprendiz' — objetivo em destaque + formação em primeiro plano)
    if (template === 'aprendiz') {
      const restKeys = content.sectionOrder.filter(
        (k) => k !== 'objective' && k !== 'education',
      );
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-2 w-full"
            style={{
              background: `linear-gradient(90deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="p-9">
            <header className="mb-5">
              <h1 className="font-bold tracking-tight text-slate-900 text-2xl">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            {content.objective.trim() && (
              <div
                className="mb-5 rounded-lg border-l-4 p-4"
                style={{
                  backgroundColor: preset.soft,
                  borderLeftColor: preset.primary,
                }}
              >
                <h3
                  className="mb-1 text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: preset.darkText }}
                >
                  {SECTION_LABELS.objective}
                </h3>
                <FormattedText
                  text={content.objective}
                  format={textFormatOf('objective')}
                  className="text-[13px] font-medium leading-relaxed text-slate-800"
                />
              </div>
            )}

            {content.education.length > 0 && (
              <div
                data-resume-block
                className="mb-5 rounded-lg border p-4"
                style={{
                  borderColor: preset.border,
                  backgroundColor: preset.soft,
                }}
              >
                <h3
                  className="mb-2 text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: preset.darkText }}
                >
                  {SECTION_LABELS.education}
                </h3>
                {renderSectionContent('education', { variant: 'default' })}
              </div>
            )}

            <div className="space-y-5">
              {renderOrderedSections(restKeys, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 17. ATS CLEAN ('ats' — coluna única, sem fundos coloridos)
    if (template === 'ats') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6">
            <h1 className="font-bold tracking-tight text-slate-900 text-[22px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-0.5 text-[13px] font-medium text-slate-700">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
            <div className="mt-3 border-b border-slate-300" />
          </header>

          <div className="space-y-5">
            {renderOrderedSections(content.sectionOrder, 'underline', 'classico')}
          </div>
        </div>
      );
    }

    // 18. VITRINE PRO ('vitrine' — cabeçalho grande + corpo em 2 colunas)
    if (template === 'vitrine') {
      const leftKeys = content.sectionOrder.filter(
        (k) => k === 'objective' || k === 'summary' || k === 'skills' || k === 'languages',
      );
      const rightKeys = content.sectionOrder.filter(
        (k) => k !== 'objective' && k !== 'summary' && k !== 'skills' && k !== 'languages',
      );
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="border-b-2 text-center px-9 py-7"
            style={{ borderBottomColor: preset.primary }}
          >
            <h1 className="font-bold tracking-tight text-slate-900 text-[28px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p
                className="mt-1 text-sm font-semibold"
                style={{ color: preset.primary }}
              >
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2.5 text-[11.5px] text-slate-600">
                {contactEntries.map((c) => c.value).join('   |   ')}
              </p>
            )}
          </header>

          <div className="grid gap-6 grid-cols-2 p-8">
            <div className="space-y-5">
              {renderOrderedSections(leftKeys, 'underline', 'default')}
            </div>
            <div className="space-y-5">
              {renderOrderedSections(rightKeys, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 19. TRILHA DE CARREIRA ('trilha' — cada experiência como cartão numerado)
    if (template === 'trilha') {
      const restKeys = content.sectionOrder.filter((k) => k !== 'experiences');
      const experiences = normalizeExperiences(content.experiences);
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-2.5 w-full"
            style={{
              background: `linear-gradient(90deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="p-9">
            <header className="mb-6 border-b border-slate-200 pb-4">
              <h1
                className="font-bold tracking-tight text-2xl"
                style={{ color: preset.dark }}
              >
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(restKeys, 'bar', 'default')}

              {showExperiences && (
                <section>
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      className="h-3.5 w-1 rounded-full"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <h3
                      className="font-bold uppercase tracking-wider text-[11.5px]"
                      style={{ color: preset.darkText }}
                    >
                      {SECTION_LABELS.experiences}
                    </h3>
                  </div>
                  {experiences.length === 0 ? (
                    <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-[11.5px] text-slate-600">
                      <span>
                        Nenhuma experiência em empresas adicionada. Clique em &apos;+ Adicionar empresa&apos; para incluir seu histórico ou desative esta seção no botão acima.
                      </span>
                      {onGoToEditExperiences && (
                        <button
                          type="button"
                          onClick={onGoToEditExperiences}
                          className="font-semibold underline"
                          style={{ color: preset.primary }}
                        >
                          + Adicionar empresa
                        </button>
                      )}
                    </div>
                  ) : (
                    <ol className="space-y-3">
                      {experiences.map((exp, idx) => {
                        const period = [exp.startDate, exp.current ? 'Atual' : exp.endDate]
                          .filter(Boolean)
                          .join(' – ');
                        return (
                          <li
                            key={exp.id}
                            data-resume-block
                            className="flex gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5"
                          >
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white"
                              style={{ backgroundColor: preset.primary }}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <div className="text-[13.5px]">
                                  <span className="font-bold text-slate-900">
                                    {exp.role || 'Cargo'}
                                  </span>
                                  {exp.company && (
                                    <span
                                      className="font-semibold"
                                      style={{ color: preset.darkText }}
                                    >
                                      {' · '}
                                      {exp.company}
                                    </span>
                                  )}
                                </div>
                                {period && (
                                  <span className="text-[11px] font-medium text-slate-500">
                                    {[period, exp.location].filter(Boolean).join(' · ')}
                                  </span>
                                )}
                              </div>
                              {exp.bullets.filter(Boolean).length > 0 &&
                                (textFormatOf('experiences') === 'corrido' ? (
                                  <p className="mt-1.5 text-[12px] leading-relaxed text-slate-700">
                                    {joinTopicsAsText(exp.bullets.filter(Boolean))}
                                  </p>
                                ) : (
                                  <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-slate-700">
                                    {exp.bullets.filter(Boolean).map((b, bIdx) => (
                                      <li key={bIdx} className="flex items-start gap-2">
                                        <span
                                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                          style={{ backgroundColor: preset.primary }}
                                        />
                                        <span>{b}</span>
                                      </li>
                                    ))}
                                  </ul>
                                ))}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 20. SERENO EDITORIAL ('sereno' — regras finas, small caps, serif, tons suaves)
    if (template === 'sereno') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white font-serif text-slate-900 shadow-lg p-10"
        >
          <header className="mb-6">
            <h1 className="font-bold tracking-wide text-slate-900 text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-semibold uppercase tracking-[0.18em] text-slate-500 text-xs">
                {contact.headline}
              </p>
            )}
            <div className="my-3 border-t border-slate-300" />
            {contactEntries.length > 0 && (
              <p className="text-[11.5px] text-slate-500">
                {contactEntries.map((c) => c.value).join('   ·   ')}
              </p>
            )}
          </header>

          <div className="space-y-5">
            {renderOrderedSections(content.sectionOrder, 'underline', 'classico')}
          </div>
        </div>
      );
    }

    // 21. PAINEL EXECUTIVO ('painel' — faixa superior escura + painéis com chips)
    if (template === 'painel') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100/70 text-slate-900 shadow-lg"
        >
          <header
            className="border-b-4 text-white px-9 py-7"
            style={{
              backgroundColor: preset.dark,
              borderBottomColor: preset.secondary,
            }}
          >
            <h1 className="font-bold tracking-tight text-2xl">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-medium text-white/80 text-sm">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <div className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/15 pt-3 text-[11px] text-white/85">
                {contactEntries.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <span key={idx} className="inline-flex items-center gap-1.5 break-all">
                      <Icon className="h-3 w-3 shrink-0 opacity-80" />
                      {item.value}
                    </span>
                  );
                })}
              </div>
            )}
          </header>

          <div className="space-y-3.5 p-6">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, { variant: 'default' });
              if (!body) return null;
              return (
                <section
                  key={key}
                  className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-xs"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <h3
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: preset.darkText }}
                    >
                      {SECTION_LABELS[key]}
                    </h3>
                  </div>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 22. BARRA CLEAN ('moderno' — barra lateral de destaque + cabeçalho limpo + pílulas sutis)
    if (template === 'moderno') {
      return (
        <div
          id="printable-document"
          className="flex overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="shrink-0 w-2"
            style={{
              background: `linear-gradient(180deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="min-w-0 flex-1 p-9">
            <header className="mb-6">
              <h1 className="font-bold tracking-tight text-slate-900 text-2xl">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(content.sectionOrder, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 23. ESSENCIAL PURO ('essencial' — nome centralizado, títulos em
    // caixa alta com filetes laterais, quase nenhuma cor)
    if (template === 'essencial') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6 text-center">
            <h1 className="font-bold tracking-tight text-slate-900 text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 text-sm font-medium text-slate-600">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] text-slate-500">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
            <div
              className="mx-auto mt-4 h-px w-24"
              style={{ backgroundColor: preset.primary }}
            />
          </header>

          <div className="space-y-5">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, {});
              if (!body) return null;
              return (
                <section key={key}>
                  <div className="mb-2 flex items-center gap-3">
                    <span className="h-px flex-1 bg-slate-200" />
                    <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">
                      {SECTION_LABELS[key]}
                    </h3>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 24. VIVA CRIATIVO ('viva' — barra em degradê, pílulas de contato
    // e resumo em destaque com cor contida)
    if (template === 'viva') {
      const mainKeys = content.sectionOrder.filter((k) => k !== 'summary');
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-2.5 w-full"
            style={{
              background: `linear-gradient(90deg, ${preset.primary}, ${preset.secondary})`,
            }}
          />
          <div className="p-9">
            <header className="mb-6">
              <h1 className="font-bold tracking-tight text-slate-900 text-[26px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-1 text-sm font-semibold"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            {content.summary.trim() && (
              <div
                className="mb-5 rounded-lg border-l-4 p-3.5 leading-relaxed text-slate-700 text-[12.5px]"
                style={{
                  backgroundColor: preset.soft,
                  borderLeftColor: preset.secondary,
                }}
              >
                <FormattedText
                  text={content.summary}
                  format={textFormatOf('summary')}
                  className="leading-relaxed text-slate-700 text-[12.5px]"
                />
              </div>
            )}

            <div className="space-y-5">
              {renderOrderedSections(mainKeys, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 25. SÓBRIO EXECUTIVO ('sobrio' — faixa escura com nome serifado
    // centralizado e regra dupla)
    if (template === 'sobrio') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <header
            className="px-9 py-8 text-center"
            style={{ backgroundColor: preset.dark }}
          >
            <h1 className="font-serif font-bold tracking-tight text-white text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-serif text-sm italic text-white/80">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-3 text-[11.5px] text-white/75">
                {contactEntries.map((c) => c.value).join('   |   ')}
              </p>
            )}
          </header>
          <div
            className="h-0.5 w-full"
            style={{ backgroundColor: preset.secondary }}
          />
          <div className="space-y-5 p-9">
            {renderOrderedSections(content.sectionOrder, 'double', 'classico')}
          </div>
        </div>
      );
    }

    // 26. FOCO EM HABILIDADES ('foco' — painel de competências em grade
    // de duas colunas logo após o cabeçalho)
    if (template === 'foco') {
      const restKeys = content.sectionOrder.filter((k) => k !== 'skills');
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-5">
            <h1 className="font-bold tracking-tight text-slate-900 text-2xl">
              {displayName}
            </h1>
            {contact.headline && (
              <p
                className="mt-0.5 font-semibold text-sm"
                style={{ color: preset.primary }}
              >
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] text-slate-600">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
            <div className="mt-3 border-b border-slate-200" />
          </header>

          {content.skills.length > 0 && (
            <div
              data-resume-block
              className="mb-5 rounded-lg border p-4"
              style={{
                backgroundColor: preset.soft,
                borderColor: preset.border,
              }}
            >
              <h3
                className="mb-2.5 text-[11px] font-bold uppercase tracking-wider"
                style={{ color: preset.darkText }}
              >
                Principais competências
              </h3>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {content.skills.map((skill) => (
                  <span
                    key={skill}
                    className="flex items-center gap-2 text-[12px] font-medium text-slate-700"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: preset.primary }}
                    />
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-5">
            {renderOrderedSections(restKeys, 'bar', 'default')}
          </div>
        </div>
      );
    }

    // 27. JORNADA PROFISSIONAL ('jornada' — experiências em duas
    // colunas: data à esquerda com filete, cargo e tarefas à direita)
    if (template === 'jornada') {
      const restKeys = content.sectionOrder.filter((k) => k !== 'experiences');
      const experiences = normalizeExperiences(content.experiences);
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-1.5 w-full"
            style={{ backgroundColor: preset.primary }}
          />
          <div className="p-9">
            <header className="mb-6 border-b border-slate-200 pb-4">
              <h1
                className="font-bold tracking-tight text-2xl"
                style={{ color: preset.dark }}
              >
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-0.5 font-semibold text-sm"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <p className="mt-2 text-[11.5px] text-slate-600">
                  {contactEntries.map((c) => c.value).join('  ·  ')}
                </p>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(restKeys, 'bar', 'default')}

              {showExperiences && (
                <section>
                  <div className="mb-3 flex items-center gap-2">
                    <span
                      className="h-3.5 w-1 rounded-full"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <h3
                      className="font-bold uppercase tracking-wider text-[11.5px]"
                      style={{ color: preset.darkText }}
                    >
                      {SECTION_LABELS.experiences}
                    </h3>
                  </div>
                  {experiences.length === 0 ? (
                    <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-[11.5px] text-slate-600">
                      <span>
                        Nenhuma experiência em empresas adicionada. Clique em
                        &apos;+ Adicionar empresa&apos; para incluir seu
                        histórico ou desative esta seção no botão acima.
                      </span>
                      {onGoToEditExperiences && (
                        <button
                          type="button"
                          onClick={onGoToEditExperiences}
                          className="font-semibold underline"
                          style={{ color: preset.primary }}
                        >
                          + Adicionar empresa
                        </button>
                      )}
                    </div>
                  ) : (
                    <ol className="space-y-4">
                      {experiences.map((exp) => (
                        <li key={exp.id} data-resume-block className="flex gap-4">
                          <div
                            className="w-[76px] shrink-0 border-r-2 pr-3 text-right"
                            style={{ borderRightColor: preset.border }}
                          >
                            <div
                              className="text-[11px] font-bold leading-tight"
                              style={{ color: preset.darkText }}
                            >
                              {exp.startDate || '—'}
                            </div>
                            <div className="text-[10.5px] leading-tight text-slate-500">
                              {exp.current ? 'Atual' : exp.endDate || ''}
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[13.5px]">
                              <span className="font-bold text-slate-900">
                                {exp.role || 'Cargo'}
                              </span>
                              {exp.company && (
                                <span
                                  className="font-semibold"
                                  style={{ color: preset.darkText }}
                                >
                                  {' · '}
                                  {exp.company}
                                </span>
                              )}
                              {exp.location && (
                                <span className="text-slate-500">
                                  {' · '}
                                  {exp.location}
                                </span>
                              )}
                            </div>
                            {exp.bullets.filter(Boolean).length > 0 &&
                              (textFormatOf('experiences') === 'corrido' ? (
                                <p className="mt-1.5 text-[12px] leading-relaxed text-slate-700">
                                  {joinTopicsAsText(exp.bullets.filter(Boolean))}
                                </p>
                              ) : (
                                <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-slate-700">
                                  {exp.bullets.filter(Boolean).map((b, bIdx) => (
                                    <li key={bIdx} className="flex items-start gap-2">
                                      <span
                                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: preset.primary }}
                                      />
                                      <span>{b}</span>
                                    </li>
                                  ))}
                                </ul>
                              ))}
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 28. CARTÃO PESSOAL ('cartao' — cabeçalho em cartão com degradê,
    // iniciais em destaque e contatos)
    if (template === 'cartao') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <div
            className="mb-6 flex items-center gap-4 rounded-2xl p-5 text-white"
            style={{
              background: `linear-gradient(120deg, ${preset.dark} 0%, ${preset.primary} 100%)`,
            }}
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg font-bold ring-2 ring-white/30">
              {getInitials(contact.fullName)}
            </div>
            <div className="min-w-0">
              <h1 className="font-bold leading-tight text-white text-[22px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p className="mt-0.5 font-medium text-white/85 text-[13px]">
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/80">
                  {contactEntries.map((c) => c.value).join('  ·  ')}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-5">
            {renderOrderedSections(content.sectionOrder, 'underline', 'default')}
          </div>
        </div>
      );
    }

    // 29. ATS PRO ('atspro' — só preto e cinza, nome em caixa alta e
    // títulos com filete, máxima leitura por sistemas ATS)
    if (template === 'atspro') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <div className="mb-1 h-[3px] w-full bg-slate-900" />
          <header className="mb-6 pt-4">
            <h1 className="font-bold uppercase tracking-wide text-slate-900 text-[22px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-0.5 text-[13px] font-medium text-slate-700">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600">
                {contactEntries.map((c) => c.value).join('   |   ')}
              </p>
            )}
          </header>

          <div className="space-y-5">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, {});
              if (!body) return null;
              return (
                <section key={key}>
                  <div className="mb-2 border-b border-slate-300 pb-1">
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-900">
                      {SECTION_LABELS[key]}
                    </h3>
                  </div>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 30. PROTOCOLO FORMAL ('protocolo' — serifado, regras duplas,
    // formalidade de documento oficial)
    if (template === 'protocolo') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-10"
        >
          <header className="mb-6">
            <h1 className="font-serif text-[25px] font-bold uppercase tracking-wide text-slate-900">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-serif text-[14px] italic text-slate-700">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-600">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
            <div className="mt-4 h-[2px] w-full bg-slate-900" />
            <div className="mt-[3px] h-px w-full bg-slate-400" />
          </header>

          <div className="space-y-5">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, { variant: 'classico' });
              if (!body) return null;
              return (
                <section key={key}>
                  <div className="mb-2 border-b border-slate-300 pb-1">
                    <h3 className="font-serif text-[12px] font-bold uppercase tracking-[0.15em] text-slate-900">
                      {SECTION_LABELS[key]}
                    </h3>
                  </div>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 31. RESPIRO MINIMAL ('respiro' — muito respiro, rótulos
    // minúsculos e filetes finos)
    if (template === 'respiro') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-10"
        >
          <header className="mb-8">
            <h1 className="text-[28px] font-light tracking-tight text-slate-900">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 text-[13px] font-medium text-slate-500">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
                {contactEntries.map((c) => c.value).join('   ·   ')}
              </p>
            )}
          </header>

          <div className="space-y-7">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, {});
              if (!body) return null;
              return (
                <section key={key}>
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.25em] text-slate-400">
                    {SECTION_LABELS[key]}
                  </h3>
                  <div className="mt-2 h-px w-full bg-slate-200" />
                  <div className="mt-3">{body}</div>
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 32. TRADICIONAL PLUS ('tradicional' — clássico com filete curto
    // de cor sob o título de cada seção)
    if (template === 'tradicional') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6 text-center">
            <h1 className="font-serif text-[26px] font-bold tracking-tight text-slate-900">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-serif text-[13.5px] italic text-slate-600">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] text-slate-500">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
            <div
              className="mx-auto mt-4 h-px w-32"
              style={{ backgroundColor: preset.primary }}
            />
          </header>

          <div className="space-y-5">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, { variant: 'classico' });
              if (!body) return null;
              return (
                <section key={key}>
                  <h3 className="font-serif text-[12px] font-bold uppercase tracking-[0.12em] text-slate-900">
                    {SECTION_LABELS[key]}
                  </h3>
                  <div
                    className="mb-2 mt-1 h-0.5 w-6"
                    style={{ backgroundColor: preset.primary }}
                  />
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 33. COLUNA DUPLA ('dupla' — duas colunas 50/50: perfil e
    // competências à esquerda, histórico à direita)
    if (template === 'dupla') {
      const sideKeys = (['skills', 'languages', 'education'] as SectionKey[]).filter(
        (k) => content.sectionOrder.includes(k),
      );
      const mainKeys = content.sectionOrder.filter((k) => !sideKeys.includes(k));
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6">
            <h1 className="font-bold tracking-tight text-slate-900 text-[25px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p
                className="mt-1 text-sm font-semibold"
                style={{ color: preset.primary }}
              >
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
          </header>

          <div className="grid grid-cols-2 gap-6">
            <div
              className="space-y-5 rounded-lg p-5"
              style={{ backgroundColor: preset.soft }}
            >
              {sideKeys.map((key) => {
                const body = renderSectionContent(key, {});
                if (!body) return null;
                return (
                  <section key={key}>
                    <h3
                      className="mb-2 text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: preset.darkText }}
                    >
                      {SECTION_LABELS[key]}
                    </h3>
                    {body}
                  </section>
                );
              })}
            </div>
            <div className="space-y-5">
              {renderOrderedSections(mainKeys, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 34. ONDA CRIATIVA ('onda' — faixa superior curva em cor sólida)
    if (template === 'onda') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div
            className="h-6 w-full"
            style={{
              backgroundColor: preset.primary,
              borderRadius: '0 0 50% 50% / 0 0 100% 100%',
            }}
          />
          <div className="p-9 pt-6">
            <header className="mb-6">
              <h1 className="font-bold tracking-tight text-slate-900 text-[26px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-1 text-sm font-semibold"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  {contactEntries.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium break-all"
                        style={{
                          backgroundColor: preset.soft,
                          color: preset.darkText,
                        }}
                      >
                        <Icon className="h-3 w-3 shrink-0" />
                        {item.value}
                      </span>
                    );
                  })}
                </div>
              )}
            </header>

            <div className="space-y-5">
              {renderOrderedSections(content.sectionOrder, 'underline', 'default')}
            </div>
          </div>
        </div>
      );
    }

    // 35. PRIMEIRO PASSO ('inicio' — objetivo em caixa de chamada e
    // formação antes do histórico)
    if (template === 'inicio') {
      const inicioKeys = (
        ['education', 'skills', 'summary', 'experiences', 'languages', 'certifications'] as SectionKey[]
      ).filter((k) => content.sectionOrder.includes(k));
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6">
            <h1 className="font-bold tracking-tight text-slate-900 text-[25px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 text-sm font-medium text-slate-600">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
          </header>

          {content.objective.trim() && (
            <div
              className="mb-6 rounded-lg border-l-4 p-4 leading-relaxed text-slate-700 text-[13px]"
              style={{
                backgroundColor: preset.soft,
                borderLeftColor: preset.primary,
              }}
            >
              <p className="mb-1 text-[10.5px] font-bold uppercase tracking-wider"
                style={{ color: preset.darkText }}
              >
                Objetivo
              </p>
              <FormattedText
                text={content.objective}
                format={textFormatOf('objective')}
                className="leading-relaxed text-slate-700 text-[13px]"
              />
            </div>
          )}

          <div className="space-y-5">
            {renderOrderedSections(inicioKeys, 'bar', 'default')}
          </div>
        </div>
      );
    }

    // 36. CÓDIGO TECH ('codigo' — faixa escura, títulos em fonte
    // monoespaçada e skills como etiquetas)
    if (template === 'codigo') {
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="p-6" style={{ backgroundColor: preset.dark }}>
            <h1 className="font-bold tracking-tight text-white text-[24px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 font-mono text-[12.5px] text-white/75">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 font-mono text-[11px] leading-relaxed text-white/65">
                {contactEntries.map((c) => c.value).join('   |   ')}
              </p>
            )}
          </div>

          <div className="space-y-5 p-9 pt-7">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, {});
              if (!body) return null;
              return (
                <section key={key}>
                  <h3 className="mb-2 font-mono text-[11.5px] font-bold uppercase tracking-wider"
                    style={{ color: preset.darkText }}
                  >
                    {`// ${SECTION_LABELS[key]}`}
                  </h3>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 37. CUIDADO & SAÚDE ('cuidado' — cabeçalho suave e formação em
    // primeiro plano)
    if (template === 'cuidado') {
      const cuidadoKeys = (
        ['objective', 'summary', 'education', 'certifications', 'experiences', 'skills', 'languages'] as SectionKey[]
      ).filter((k) => content.sectionOrder.includes(k));
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <div
            className="mb-6 flex items-center gap-4 rounded-xl p-5"
            style={{ backgroundColor: preset.soft }}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl font-bold text-white"
              style={{ backgroundColor: preset.primary }}
            >
              +
            </div>
            <div className="min-w-0">
              <h1 className="font-bold leading-tight text-slate-900 text-[22px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p className="mt-0.5 font-medium text-slate-600 text-[13px]">
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                  {contactEntries.map((c) => c.value).join('  ·  ')}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-5">
            {renderOrderedSections(cuidadoKeys, 'underline', 'default')}
          </div>
        </div>
      );
    }

    // 38. META COMERCIAL ('meta' — banner sólido com nome em destaque
    // e resumo em caixa de resultado)
    if (template === 'meta') {
      const metaKeys = content.sectionOrder.filter((k) => k !== 'summary');
      return (
        <div
          id="printable-document"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg"
        >
          <div className="p-7" style={{ backgroundColor: preset.primary }}>
            <h1 className="font-bold tracking-tight text-white text-[26px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p className="mt-1 text-sm font-semibold text-white/85">
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-white/75">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
          </div>

          <div className="space-y-5 p-9 pt-7">
            {content.summary.trim() && (
              <div
                className="rounded-lg border p-4 leading-relaxed text-slate-700 text-[13px]"
                style={{ borderColor: preset.border, backgroundColor: preset.soft }}
              >
                <FormattedText
                  text={content.summary}
                  format={textFormatOf('summary')}
                  className="leading-relaxed text-slate-700 text-[13px]"
                />
              </div>
            )}
            {renderOrderedSections(metaKeys, 'bar', 'default')}
          </div>
        </div>
      );
    }

    // 39. PORTFÓLIO DESIGN ('portifolio' — bloco de cor assimétrico
    // com iniciais em destaque)
    if (template === 'portifolio') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6 flex items-start gap-5">
            <div className="min-w-0 flex-1">
              <h1 className="font-bold tracking-tight text-slate-900 text-[26px]">
                {displayName}
              </h1>
              {contact.headline && (
                <p
                  className="mt-1 text-sm font-semibold"
                  style={{ color: preset.primary }}
                >
                  {contact.headline}
                </p>
              )}
              {contactEntries.length > 0 && (
                <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                  {contactEntries.map((c) => c.value).join('  ·  ')}
                </p>
              )}
            </div>
            <div
              className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white"
              style={{ backgroundColor: preset.primary }}
            >
              {getInitials(contact.fullName)}
            </div>
          </header>

          <div className="space-y-5">
            {renderOrderedSections(content.sectionOrder, 'bar', 'default')}
          </div>
        </div>
      );
    }

    // 40. CONSELHO EXECUTIVO ('conselho' — nome serifado com filete
    // duplo e contatos alinhados à direita)
    if (template === 'conselho') {
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-10"
        >
          <div
            className="mb-1 h-[3px] w-full"
            style={{ backgroundColor: preset.primary }}
          />
          <div className="mb-1 mt-[3px] h-px w-full bg-slate-300" />
          <header className="mb-6 flex items-start justify-between gap-6 pt-4">
            <div className="min-w-0">
              <h1 className="font-serif text-[25px] font-bold tracking-tight text-slate-900">
                {displayName}
              </h1>
              {contact.headline && (
                <p className="mt-1 font-serif text-[13.5px] italic text-slate-600">
                  {contact.headline}
                </p>
              )}
            </div>
            {contactEntries.length > 0 && (
              <ul className="shrink-0 space-y-1 text-right text-[11.5px] leading-relaxed text-slate-600">
                {contactEntries.map((item, idx) => (
                  <li key={idx}>{item.value}</li>
                ))}
              </ul>
            )}
          </header>

          <div className="space-y-5">
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, { variant: 'classico' });
              if (!body) return null;
              return (
                <section key={key}>
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0"
                      style={{ backgroundColor: preset.primary }}
                    />
                    <h3 className="font-serif text-[12px] font-bold uppercase tracking-[0.12em] text-slate-900">
                      {SECTION_LABELS[key]}
                    </h3>
                  </div>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // 41. FLUXO MODERNO ('fluxo' — trilha lateral com seções numeradas
    // em sequência)
    if (template === 'fluxo') {
      let num = 0;
      return (
        <div
          id="printable-document"
          className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
        >
          <header className="mb-6">
            <h1 className="font-bold tracking-tight text-slate-900 text-[25px]">
              {displayName}
            </h1>
            {contact.headline && (
              <p
                className="mt-1 text-sm font-semibold"
                style={{ color: preset.primary }}
              >
                {contact.headline}
              </p>
            )}
            {contactEntries.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                {contactEntries.map((c) => c.value).join('  ·  ')}
              </p>
            )}
          </header>

          <div
            className="space-y-5 border-l-2 pl-6"
            style={{ borderColor: preset.border }}
          >
            {content.sectionOrder.map((key) => {
              const body = renderSectionContent(key, {});
              if (!body) return null;
              num += 1;
              const step = num;
              return (
                <section key={key} className="relative">
                  <span
                    className="absolute -left-[38px] top-0 flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: preset.primary }}
                  >
                    {step}
                  </span>
                  <h3
                    className="mb-2 text-[11.5px] font-bold uppercase tracking-wider"
                    style={{ color: preset.darkText }}
                  >
                    {SECTION_LABELS[key]}
                  </h3>
                  {body}
                </section>
              );
            })}
          </div>
        </div>
      );
    }

    // Fallback genérico (não deve ocorrer: TemplateId é um union fechado)
    return (
      <div
        id="printable-document"
        className="rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-9"
      >
        <header
          className="mb-6 border-l-4 pl-4"
          style={{ borderLeftColor: preset.primary }}
        >
          <h1 className="font-bold tracking-tight text-slate-900 text-2xl">
            {displayName}
          </h1>
          {contact.headline && (
            <p
              className="mt-0.5 font-semibold text-sm"
              style={{ color: preset.primary }}
            >
              {contact.headline}
            </p>
          )}
          {contactEntries.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              {contactEntries.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium break-all"
                    style={{
                      backgroundColor: preset.soft,
                      color: preset.darkText,
                    }}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    {item.value}
                  </span>
                );
              })}
            </div>
          )}
        </header>

        <div className="space-y-5">
          {renderOrderedSections(content.sectionOrder, 'underline', 'default')}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-36">
      {/* Painel de personalização visual (Modelos + Cores + Ações) */}
      <div className="no-print editorial-card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-accent" />
              <h3 className="text-sm font-semibold text-ink">
                Estúdio Visual ({RESUME_TEMPLATES.length} modelos)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Ativo: <strong className="text-ink">{activeMeta.name}</strong> ({activeMeta.category}) ·{' '}
              <span className="text-ink">{preset.name}</span>
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              A IA já escolheu o visual ideal para a vaga — mudar o modelo ou
              a cor é opcional.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar texto
                </>
              )}
            </button>
          </div>
        </div>

        {recommendedNote && (
          <div className="flex items-start gap-2.5 rounded-card border border-accent-border bg-accent-soft px-3.5 py-2.5 text-xs text-accent-strong">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div>
              <span className="font-semibold">Visual selecionado para esta vaga: </span>
              <span>{recommendedNote}</span>
            </div>
          </div>
        )}

        {/* Opção de exibir ou ocultar histórico profissional */}
        {onToggleIncludeExperiences && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface-soft px-3 py-2">
            <div className="flex items-center gap-2 text-xs text-ink">
              <Briefcase className="h-3.5 w-3.5 text-accent" />
              <span>
                <strong>Histórico profissional:</strong>{' '}
                <span className="text-muted">
                  {showExperiences
                    ? `Exibindo seção de experiência (${content.experiences.length} item(ns))`
                    : 'Oculto nesta versão (ideal para primeiro emprego sem histórico)'}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onToggleIncludeExperiences(!showExperiences)}
              aria-pressed={showExperiences}
              className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1 text-[11px] font-semibold transition-all ${
                showExperiences
                  ? 'border-accent bg-accent-soft text-accent-strong'
                  : 'border-line bg-card text-muted hover:text-ink'
              }`}
            >
              {showExperiences ? 'Exibindo · Clique para ocultar' : 'Oculto · Clique para incluir'}
            </button>
          </div>
        )}

        {/* Paletas de cores */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <Palette className="h-3.5 w-3.5 text-accent" />
            Paleta de cores
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ACCENT_PRESETS.map((item) => {
              const selected = item.id === preset.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeAccent?.(item.id)}
                  className={`inline-flex items-center gap-2 rounded-pill border px-2.5 py-1 text-xs font-medium transition-all ${
                    selected
                      ? 'border-accent bg-accent-soft text-accent-strong shadow-2xs'
                      : 'border-line bg-surface-soft text-muted hover:text-ink'
                  }`}
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/15"
                    style={{
                      background: `linear-gradient(135deg, ${item.primary} 50%, ${item.secondary} 50%)`,
                    }}
                  />
                  <span>{item.name}</span>
                  {selected && <Check className="h-3 w-3 text-accent" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Galeria com miniaturas de todos os layouts e filtro por categoria */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Escolha o design ({RESUME_TEMPLATES.length} modelos estruturais)
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'todos', label: `Todos (${RESUME_TEMPLATES.length})` },
                  { id: 'colunas', label: `2 Colunas (${groupCount('colunas')})` },
                  { id: 'destaque', label: `Destaque (${groupCount('destaque')})` },
                  { id: 'modernos', label: `Modernos (${groupCount('modernos')})` },
                  { id: 'classicos', label: `Clássicos (${groupCount('classicos')})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGroupFilter(tab.id)}
                  className={`rounded-pill px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    groupFilter === tab.id
                      ? 'bg-accent-fill text-white'
                      : 'bg-surface-soft text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {RESUME_TEMPLATES.filter(
              (tpl) => groupFilter === 'todos' || tpl.group === groupFilter,
            ).map((tpl) => {
              const selected = tpl.id === activeMeta.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onChangeTemplate(tpl.id)}
                  title={`${tpl.name}: ${tpl.tagline}`}
                  className={`group flex flex-col gap-1.5 rounded-card border p-2 text-left transition-all ${
                    selected
                      ? 'border-accent bg-accent-soft ring-1 ring-accent'
                      : 'border-line bg-surface-soft hover:border-line-strong'
                  }`}
                >
                  <TemplateThumbnail meta={tpl} preset={preset} />
                  <div>
                    <div
                      className={`truncate text-[11px] font-semibold leading-tight ${
                        selected ? 'text-accent-strong' : 'text-ink'
                      }`}
                    >
                      {tpl.name}
                    </div>
                    <div className="truncate text-[10px] text-muted">{tpl.category}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Folha A4 renderizada — remontada a cada "Aplicar" (key), com os
          valores atuais. display:contents não cria caixa: não muda o
          layout nem a impressão. O embrulho reduz a folha de 210 mm para
          caber na coluna (escala medida) — na tela e no PDF é a mesma
          folha. Na impressão o CSS desfaz a escala (ver index.css). */}
      <div
        ref={paperViewportRef}
        className="paper-scale-viewport w-full overflow-hidden"
        style={{ height: paperBoxHeight ? paperBoxHeight * paperScale : undefined }}
      >
        <div
          ref={paperBoxRef}
          className="paper-scale-box"
          style={{
            width: '210mm',
            transform: `scale(${paperScale})`,
            transformOrigin: 'top left',
          }}
        >
          <div key={applyNonce} className="contents">
            {renderDocumentPaper()}
          </div>
        </div>
      </div>

      {/* Barra fixa de download (único botão de baixar o PDF). Ela flutua
          sobre a viewport, então NADA pode ficar por baixo dela: o respiro
          vem do pb-36 na raiz desta prévia (papel) e do pb-36 na raiz da
          página Currículo (botão "Aplicar" do final do editor). A barra
          ocupa ~80–95 px no rodapé (altura + bottom-4); 144 px (pb-36)
          cobre até o caso estreito, com o subtítulo em duas linhas. Não
          tire esses paddings sem medir a barra de novo. */}
      <div className="no-print fixed inset-x-3 bottom-4 z-40">
        <div className="mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-line bg-card/95 p-2 shadow-lg backdrop-blur">
          <div className="min-w-0 flex-1 px-1">
            <div className="truncate text-xs font-semibold text-ink">
              Currículo pronto · {activeMeta.name}
            </div>
            <div className="text-[11px] text-muted">
              O PDF sai igual à prévia e baixa direto para Downloads
            </div>
          </div>
          <button
            type="button"
            id="btn-baixar-pdf"
            onClick={handleDownloadPdf}
            className="btn-primary shrink-0 px-4 py-2.5 text-sm"
          >
            <Download className="h-4 w-4" />
            Baixar PDF
          </button>
        </div>
      </div>
    </div>
  );
}
