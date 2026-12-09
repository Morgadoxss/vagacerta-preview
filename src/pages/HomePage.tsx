import type { CSSProperties } from 'react';
import {
  ArrowRight,
  Cpu,
  FileCheck2,
  FileText,
  Info,
  Layers,
  Mail,
  Search,
  ShieldCheck,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  AdaptedResumeResult,
  ApplicationRecord,
  ResumeAnalysis,
} from '@shared/types';
import { ScoreRing } from '../components/ui/ScoreRing';
import { StatusPill } from '../components/ui/StatusPill';
import { AppTab } from '../hooks/useAppState';

interface HomePageProps {
  hasResumeContent: boolean;
  fullName: string;
  /** O currículo carregado é o de exemplo (Mariana Costa), não o do usuário. */
  isSampleResume: boolean;
  analysis: ResumeAnalysis | null;
  adaptedResumes: AdaptedResumeResult[];
  applications: ApplicationRecord[];
  onNavigate: (tab: AppTab) => void;
  onOpenImport: (mode: 'pdf' | 'paste') => void;
  onUseSample: () => void;
  onSelectAdapted: (id: string) => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function HomePage({
  hasResumeContent,
  fullName,
  isSampleResume,
  analysis,
  adaptedResumes,
  applications,
  onNavigate,
  onOpenImport,
  onUseSample,
  onSelectAdapted,
}: HomePageProps) {
  // O nome do exemplo (Mariana) nunca aparece na saudação: sem currículo
  // próprio, a saudação é genérica ("Boa tarde!").
  const firstName = isSampleResume ? '' : fullName.trim().split(/\s+/)[0];
  const greeting = getGreeting();

  if (!hasResumeContent) {
    return (
      <div className="mx-auto max-w-4xl space-y-10 py-6 sm:py-10">
        {/* Hero centralizado, futurista e minimalista */}
        <section className="space-y-5 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-card/90 px-3.5 py-1 text-xs font-medium text-ink shadow-xs">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan" />
            </span>
            IA para adaptação de currículos
          </div>

          <h1 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-5xl sm:leading-[1.1]">
            Currículos sob medida, gerados para{' '}
            <span className="bg-gradient-to-r from-accent to-cyan bg-clip-text text-transparent">
              cada vaga
            </span>
            .
          </h1>

          <p className="mx-auto max-w-xl text-sm text-muted sm:text-base">
            Envie seu PDF e a IA faz o resto: lê, adapta para a vaga e gera o
            PDF sozinha. Você não precisa editar nada.
          </p>
        </section>

        {/* Único cartão central limpo com ações diretas */}
        <section className="editorial-card mx-auto max-w-2xl p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <h2 className="text-lg text-ink">Envie seu PDF e a IA faz o resto</h2>
            <p className="mt-1 text-xs text-muted">
              A IA lê seu currículo e gera a versão sob medida sozinha. Ajustar
              à mão é opcional — você também pode testar com o perfil de exemplo.
            </p>

            <div className="mt-6 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => onOpenImport('pdf')}
                className="btn-primary px-5"
              >
                <Upload className="h-4 w-4" />
                Enviar PDF
              </button>
              <button
                type="button"
                onClick={() => onOpenImport('paste')}
                className="btn-secondary px-5"
              >
                <FileText className="h-4 w-4" />
                Colar texto
              </button>
              <button
                type="button"
                onClick={onUseSample}
                className="btn-soft px-5"
              >
                Testar com exemplo pronto
              </button>
            </div>
          </div>
        </section>

        {/* 3 diferenciais minimalistas */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div
            className="stagger-in card-hover rounded-card-sm border border-line bg-card/70 p-4"
            style={{ '--i': 0 } as CSSProperties}
          >
            <Cpu className="h-5 w-5 text-accent" />
            <h3 className="mt-3 text-sm font-semibold text-ink">
              Análise ATS em tempo real
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Veja quais termos da vaga já estão fortes e o que pode ganhar destaque.
            </p>
          </div>

          <div
            className="stagger-in card-hover rounded-card-sm border border-line bg-card/70 p-4"
            style={{ '--i': 1 } as CSSProperties}
          >
            <ShieldCheck className="h-5 w-5 text-cyan" />
            <h3 className="mt-3 text-sm font-semibold text-ink">
              Fidelidade ao seu histórico
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              A IA reorganiza suas conquistas reais sem inventar cargos ou habilidades.
            </p>
          </div>

          <div
            className="stagger-in card-hover rounded-card-sm border border-line bg-card/70 p-4"
            style={{ '--i': 2 } as CSSProperties}
          >
            <Layers className="h-5 w-5 text-accent" />
            <h3 className="mt-3 text-sm font-semibold text-ink">
              4 layouts A4 prontos para PDF
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Troque de modelo em um clique e exporte com texto selecionável.
            </p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isSampleResume && (
        <div className="flex flex-col gap-3 rounded-card-sm border border-warn/40 bg-warn-soft/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
            <p className="text-sm text-ink">
              <span className="font-semibold">
                Você está vendo o currículo de exemplo (Mariana Costa).
              </span>{' '}
              Importe o seu PDF para substituir pelo seu currículo de verdade.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenImport('pdf')}
            className="btn-primary shrink-0"
          >
            <Upload className="h-4 w-4" />
            Importar meu PDF
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl text-ink sm:text-3xl">
            {greeting}
            {firstName ? `, ${firstName}` : ''}.
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Pronto para personalizar seu currículo para a próxima vaga.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('adaptar')}
          className="btn-primary cta-glow"
        >
          <Wand2 className="h-4 w-4" />
          Gerar currículo com IA
        </button>
      </div>

      {/* Painel enxuto horizontal: nota + 3 atalhos minimalistas */}
      <section className="editorial-card grid grid-cols-1 gap-6 p-6 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-5">
          {analysis ? (
            <ScoreRing
              score={analysis.overallScore}
              subScores={analysis.subScores}
              size="sm"
            />
          ) : (
            <div className="flex items-center justify-between gap-4 rounded-card-sm border border-line bg-track/40 p-4">
              <div>
                <div className="text-sm font-medium text-ink">
                  {isSampleResume
                    ? 'Currículo de exemplo carregado (Mariana Costa)'
                    : 'Currículo base carregado'}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  Rode a análise ATS para descobrir sua nota atual.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('curriculo')}
                className="btn-soft shrink-0 min-h-0 px-3 py-2 text-xs"
              >
                Analisar
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-7">
          <button
            type="button"
            onClick={() => onNavigate('vagas')}
            className="group flex flex-col justify-between rounded-card-sm border border-line bg-bg/50 p-4 text-left transition-colors hover:border-accent"
          >
            <Search className="h-4 w-4 text-cyan" />
            <div className="mt-3">
              <div className="flex items-center justify-between text-sm font-semibold text-ink">
                Vagas reais
                <ArrowRight className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Busca ao vivo nos portais.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('adaptar')}
            className="group flex flex-col justify-between rounded-card-sm border border-line bg-bg/50 p-4 text-left transition-colors hover:border-accent"
          >
            <Wand2 className="h-4 w-4 text-accent" />
            <div className="mt-3">
              <div className="flex items-center justify-between text-sm font-semibold text-ink">
                Adaptar
                <ArrowRight className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
              </div>
              <p className="mt-0.5 text-xs text-muted">
                A IA gera sozinha, sem editar.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('curriculo')}
            className="group flex flex-col justify-between rounded-card-sm border border-line bg-bg/50 p-4 text-left transition-colors hover:border-accent"
          >
            <FileCheck2 className="h-4 w-4 text-cyan" />
            <div className="mt-3">
              <div className="flex items-center justify-between text-sm font-semibold text-ink">
                Currículo
                <ArrowRight className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Experiências e modelos PDF.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('cartas')}
            className="group flex flex-col justify-between rounded-card-sm border border-line bg-bg/50 p-4 text-left transition-colors hover:border-accent"
          >
            <Mail className="h-4 w-4 text-accent" />
            <div className="mt-3">
              <div className="flex items-center justify-between text-sm font-semibold text-ink">
                Cartas
                <ArrowRight className="h-3.5 w-3.5 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Apresentação para a vaga.
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Lista limpa do que já está ativo (adaptações recentes ou candidaturas) */}
      {(adaptedResumes.length > 0 || applications.length > 0) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {adaptedResumes.length > 0 && (
            <section className="editorial-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg text-ink">Adaptações recentes</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('adaptar')}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Abrir todas
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {adaptedResumes.slice(0, 3).map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectAdapted(item.id);
                      onNavigate('adaptar');
                    }}
                    className="stagger-in flex w-full items-center justify-between gap-3 rounded-field border border-line px-3.5 py-2.5 text-left transition-colors hover:border-accent"
                    style={{ '--i': idx } as CSSProperties}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">
                        {item.job.title}
                      </div>
                      <div className="truncate text-xs text-muted">
                        {item.job.company || 'Empresa'}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-strong tabular-nums">
                      {item.afterScore}%
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {applications.length > 0 && (
            <section className="editorial-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-lg text-ink">
                  Candidaturas ({applications.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('candidaturas')}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  Ver painel
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {applications.slice(0, 3).map((appItem, idx) => (
                  <div
                    key={appItem.id}
                    className="stagger-in flex items-center justify-between gap-3 rounded-field border border-line px-3.5 py-2.5"
                    style={{ '--i': idx } as CSSProperties}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">
                        {appItem.role}
                      </div>
                      <div className="truncate text-xs text-muted">
                        {appItem.company}
                      </div>
                    </div>
                    <StatusPill status={appItem.status} />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
