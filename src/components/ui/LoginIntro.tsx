import {
  BellRing,
  Check,
  ClipboardPaste,
  Clock,
  FileDown,
  FileUp,
  MessagesSquare,
  Sparkles,
  Target,
} from 'lucide-react';
import { SAMPLE_RESUME } from '../../data/samples';

const STEPS = [
  {
    icon: ClipboardPaste,
    title: 'Cole a descrição da vaga',
    text: 'Copie o texto da vaga que você quer.',
  },
  {
    icon: FileUp,
    title: 'Envie os seus dados',
    text: 'Importe o PDF do currículo ou monte manualmente.',
  },
  {
    icon: FileDown,
    title: 'Receba o currículo adaptado',
    text: 'Baixe o PDF pronto, no modelo que você escolher.',
  },
];

const BENEFITS = [
  {
    icon: Clock,
    text: 'Economize tempo: a adaptação fica pronta em minutos.',
  },
  {
    icon: Target,
    text: 'Palavras-chave certas para passar nos filtros de RH (ATS).',
  },
  {
    icon: BellRing,
    text: 'Vagas reais e alertas por e-mail quando surgir algo do seu perfil.',
  },
  {
    icon: MessagesSquare,
    text: 'Treino de entrevista com perguntas da vaga e da empresa.',
  },
];

/**
 * Apresentação enxuta do VagaCerta, ao lado do login: o que o site faz,
 * como funciona em 3 passos, os benefícios e um exemplo de como o
 * currículo fica. Sem números inventados e sem prometer emprego: só o
 * que o site de fato entrega. A prévia usa o currículo de exemplo
 * (Mariana Costa), o mesmo que o botão "Testar com exemplo pronto"
 * carrega dentro do site.
 */
export function LoginIntro() {
  const sample = SAMPLE_RESUME;
  const firstExperiences = sample.content.experiences.slice(0, 2);
  const firstSkills = sample.content.skills.slice(0, 6);

  return (
    <div className="space-y-8">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-accent-strong">
          <Sparkles className="h-3.5 w-3.5" />
          Grátis · Sem instalar nada
        </span>
        <h2 className="mt-3 font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
          Currículo sob medida para cada vaga
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted sm:text-base">
          O VagaCerta lê a descrição da vaga e adapta o seu currículo com as
          palavras certas — para você se candidatar em minutos, sem
          reescrever tudo do zero.
        </p>
      </div>

      <section aria-label="Como funciona">
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted">
          Como funciona
        </h3>
        <ol className="mt-3 space-y-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent font-display text-sm font-bold text-on-accent">
                {i + 1}
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <step.icon className="h-4 w-4 shrink-0 text-accent" />
                  {step.title}
                </p>
                <p className="mt-0.5 text-sm text-muted">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-label="Benefícios">
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted">
          Por que usar
        </h3>
        <ul className="mt-3 space-y-2.5">
          {BENEFITS.map((benefit) => (
            <li key={benefit.text} className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft">
                <Check className="h-3.5 w-3.5 text-success-strong" />
              </span>
              <p className="flex items-start gap-1.5 text-sm leading-relaxed">
                <benefit.icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                {benefit.text}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Exemplo de currículo">
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted">
          Assim fica o resultado
        </h3>
        <div className="mt-3 overflow-hidden rounded-card border border-line bg-card shadow-[0_1px_3px_rgba(11,19,36,0.04)]">
          <div className="bg-accent px-5 py-4 text-on-accent">
            <p className="font-display text-lg font-bold leading-tight">
              {sample.contact.fullName}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {sample.contact.headline}
            </p>
            <p className="mt-1 text-[11px] opacity-80">
              {sample.contact.email} · {sample.contact.phone} ·{' '}
              {sample.contact.location}
            </p>
          </div>
          <div className="space-y-4 px-5 py-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent-strong">
                Objetivo
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {sample.content.objective}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent-strong">
                Experiência
              </p>
              <ul className="mt-1 space-y-2">
                {firstExperiences.map((exp) => (
                  <li key={exp.id}>
                    <p className="text-xs font-semibold">
                      {exp.role} · {exp.company}
                    </p>
                    <p className="text-[11px] text-muted">
                      {exp.startDate} – {exp.endDate}
                      {exp.location ? ` · ${exp.location}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent-strong">
                Habilidades
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {firstSkills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-strong"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">
          Exemplo — currículo da Mariana Costa, gerado no VagaCerta. O seu
          fica no mesmo formato, no modelo que você escolher.
        </p>
      </section>
    </div>
  );
}
