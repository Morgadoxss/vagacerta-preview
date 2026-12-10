import {
  BellRing,
  Briefcase,
  Check,
  ClipboardPaste,
  Clock,
  FileDown,
  FileUp,
  GraduationCap,
  MessagesSquare,
  Sparkles,
  Target,
} from 'lucide-react';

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
 * Mock genérico da prévia visual: um currículo bonito, sem nome de
 * pessoa ("Seu nome", "Cargo desejado", empresas e tópicos genéricos),
 * claramente marcado como exemplo. É só uma vitrine do resultado — os
 * dados de verdade vêm do currículo da pessoa, nunca daqui.
 */
const MOCK_EXPERIENCES = [
  {
    role: 'Analista de Dados',
    company: 'Empresa de tecnologia',
    period: '2023 — Atual · São Paulo, SP',
    bullet:
      'Dashboards e relatórios que ajudam a equipe a decidir mais rápido.',
  },
  {
    role: 'Assistente Administrativo',
    company: 'Empresa de serviços',
    period: '2021 — 2023 · São Paulo, SP',
    bullet:
      'Organização de documentos, atendimento e apoio às rotinas da equipe.',
  },
];

const MOCK_SKILLS = [
  'Excel',
  'Power BI',
  'SQL',
  'Comunicação',
  'Organização',
  'Trabalho em equipe',
];

/**
 * Apresentação enxuta do VagaCerta, ao lado do login: o que o site faz,
 * como funciona em 3 passos, os benefícios e um exemplo de como o
 * currículo fica. Sem números inventados e sem prometer emprego: só o
 * que o site de fato entrega. A prévia é um mock genérico, sem nome de
 * pessoa, marcado como exemplo.
 */
export function LoginIntro() {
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
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-fill font-display text-sm font-bold text-on-accent">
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
        <div className="relative mt-4">
          <span className="absolute -top-2.5 right-4 z-10 inline-flex items-center gap-1 rounded-full bg-accent-fill px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-on-accent shadow-[0_4px_12px_-2px_rgb(var(--accent-fill)/0.6)]">
            <Sparkles className="h-3 w-3" />
            Exemplo
          </span>
          <div className="overflow-hidden rounded-[20px] border border-line bg-card shadow-[0_24px_48px_-16px_rgba(79,70,229,0.28),0_2px_8px_rgba(11,19,36,0.06)]">
            <div className="bg-gradient-to-br from-accent via-indigo-500 to-violet-600 px-6 py-5 text-white">
              <div className="flex items-start gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20 font-display text-base font-bold ring-1 ring-white/40">
                  SN
                </span>
                <div className="min-w-0">
                  <p className="font-display text-[22px] font-bold leading-tight tracking-tight">
                    Seu nome
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">
                    Cargo desejado
                  </p>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-white/75">
                    seu.email@exemplo.com · (11) 90000-0000 · Cidade, UF
                  </p>
                </div>
              </div>
            </div>
            <div className="space-y-5 px-6 py-5">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-accent-strong">
                  <Target className="h-3.5 w-3.5" />
                  Objetivo
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">
                  Atuar no cargo desejado, aplicando minha experiência para
                  gerar resultados e crescer junto com a empresa.
                </p>
              </div>
              <div className="border-t border-line pt-5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-accent-strong">
                  <Briefcase className="h-3.5 w-3.5" />
                  Experiência
                </p>
                <ul className="mt-2.5 space-y-3.5">
                  {MOCK_EXPERIENCES.map((exp) => (
                    <li key={exp.role}>
                      <p className="text-[13px] font-semibold leading-snug">
                        {exp.role} ·{' '}
                        <span className="font-medium text-muted">
                          {exp.company}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {exp.period}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted">
                        {exp.bullet}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="border-t border-line pt-5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-accent-strong">
                  <GraduationCap className="h-3.5 w-3.5" />
                  Formação
                </p>
                <p className="mt-1.5 text-xs leading-relaxed">
                  <span className="font-semibold">Sua formação</span>{' '}
                  <span className="text-muted">
                    · Instituição de ensino · 2021 — 2024
                  </span>
                </p>
              </div>
              <div className="border-t border-line pt-5">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-accent-strong">
                  <Sparkles className="h-3.5 w-3.5" />
                  Habilidades
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {MOCK_SKILLS.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full border border-accent/25 bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent-strong"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Exemplo — um currículo gerado no VagaCerta. O seu fica no mesmo
          formato, no modelo que você escolher.
        </p>
      </section>
    </div>
  );
}
