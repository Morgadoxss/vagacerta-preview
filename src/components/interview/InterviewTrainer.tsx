import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type { AiSettings, ResumeContent } from '@shared/types';
import { AI_SLOW_HINT } from '@shared/elapsedTime';
import {
  interviewCategoryLabel,
  type InterviewFeedback,
  type InterviewJobInput,
  type InterviewPrep,
} from '@shared/interviewPrep';
import {
  clientEvaluateInterviewAnswer,
  clientGenerateInterviewPrep,
} from '../../services/clientEngine';
import { ElapsedTime } from '../ui/ElapsedTime';

const PREP_STAGES = [
  'Lendo a vaga…',
  'Identificando os requisitos…',
  'Relacionando com suas experiências…',
  'Montando suas perguntas…',
];

interface InterviewTrainerProps {
  job: InterviewJobInput;
  resumeContent: ResumeContent;
  aiSettings: AiSettings;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type Phase = 'preparing' | 'practice' | 'done';

export function InterviewTrainer({
  job,
  resumeContent,
  aiSettings,
  onClose,
  onNotify,
}: InterviewTrainerProps) {
  const [phase, setPhase] = useState<Phase>('preparing');
  const [stageIdx, setStageIdx] = useState(0);
  const [prep, setPrep] = useState<InterviewPrep | null>(null);
  const [prepError, setPrepError] = useState('');
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = useState<
    Record<string, InterviewFeedback & { engine: 'local' | 'gemini' }>
  >({});
  const [evaluating, setEvaluating] = useState(false);
  const startedRef = useRef(false);

  const generate = async () => {
    setPhase('preparing');
    setStageIdx(0);
    setPrepError('');
    setPrep(null);
    setIdx(0);
    setAnswers({});
    setFeedbacks({});
    try {
      const result = await clientGenerateInterviewPrep(job, resumeContent, aiSettings);
      setPrep(result);
      setPhase('practice');
    } catch (err) {
      setPrepError(
        err instanceof Error
          ? err.message
          : 'Não foi possível montar o treino agora.',
      );
    }
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void generate();
    // Só na abertura — gerar de novo é pelo botão "Treinar de novo".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'preparing') return;
    const id = window.setInterval(() => {
      setStageIdx((prev) => Math.min(prev + 1, PREP_STAGES.length - 1));
    }, 900);
    return () => window.clearInterval(id);
  }, [phase]);

  const question = prep?.questions[idx];
  const feedback = question ? feedbacks[question.id] : undefined;
  const answeredCount = useMemo(
    () => Object.keys(feedbacks).length,
    [feedbacks],
  );
  const avgScore = useMemo(() => {
    const list = Object.values(feedbacks);
    if (list.length === 0) return null;
    return Math.round(
      list.reduce((sum, f) => sum + f.score, 0) / list.length,
    );
  }, [feedbacks]);

  const handleEvaluate = async () => {
    if (!question) return;
    const answer = (answers[question.id] ?? '').trim();
    if (answer.length < 5) {
      onNotify('error', 'Escreva sua resposta antes de avaliar — vale rascunhar com suas palavras.');
      return;
    }
    setEvaluating(true);
    try {
      const result = await clientEvaluateInterviewAnswer(
        question,
        answer,
        job,
        aiSettings,
      );
      setFeedbacks((prev) => ({ ...prev, [question.id]: result }));
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Não foi possível avaliar agora.',
      );
    } finally {
      setEvaluating(false);
    }
  };

  const isLast = prep ? idx >= prep.questions.length - 1 : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="interview-trainer-title"
    >
      <div className="editorial-card max-h-[92vh] w-full max-w-xl overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="interview-trainer-title" className="text-2xl text-ink">
              Treino para entrevista
            </h2>
            <p className="mt-1 text-sm text-muted">
              {job.title} · {job.company}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost -mr-2 -mt-2 h-9 w-9 p-0"
            aria-label="Fechar treino"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {phase === 'preparing' && (
          <div className="mt-8 flex flex-col items-center py-8 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="mt-4 text-sm font-medium text-ink" aria-live="polite">
              {prepError || PREP_STAGES[stageIdx]}{' '}
              {!prepError && (
                <ElapsedTime active={phase === 'preparing'} />
              )}
            </p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              {prepError
                ? 'Tente de novo abaixo — a sobrecarga do Google costuma passar em poucos minutos.'
                : AI_SLOW_HINT}
            </p>
            {prepError && (
              <button
                type="button"
                onClick={() => void generate()}
                className="btn-primary mt-5"
              >
                <RotateCcw className="h-4 w-4" />
                Tentar de novo
              </button>
            )}
          </div>
        )}

        {phase === 'practice' && prep && question && (
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span>
                Pergunta {idx + 1} de {prep.questions.length}
              </span>
              <span>
                {answeredCount} avaliada(s)
                {avgScore !== null ? ` · média ${avgScore}` : ''}
              </span>
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-track"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{
                  width: `${((idx + 1) / prep.questions.length) * 100}%`,
                }}
              />
            </div>

            <div>
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-strong">
                {interviewCategoryLabel(question.category)}
              </span>
              <p className="mt-2 text-lg font-medium leading-snug text-ink">
                {question.question}
              </p>
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
                <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                {question.hint}
              </p>
            </div>

            <div>
              <label
                htmlFor="interview-answer"
                className="mb-1 block text-xs font-medium text-muted"
              >
                Sua resposta (escreva como falaria na entrevista)
              </label>
              <textarea
                id="interview-answer"
                rows={5}
                value={answers[question.id] ?? ''}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                }
                placeholder="Escreva aqui, com suas palavras..."
                className="field-input resize-y text-sm leading-relaxed"
              />
            </div>

            {feedback ? (
              <div className="space-y-3 rounded-card border border-line bg-track/30 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-lg font-bold text-accent-strong tabular-nums">
                    {feedback.score}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {feedback.score >= 75
                        ? 'Muito boa resposta!'
                        : feedback.score >= 50
                          ? 'Boa resposta — dá para lapidar.'
                          : 'Dá para melhorar bastante — tente de novo.'}
                    </p>
                    <p className="text-[11px] text-muted">
                      Avaliação {feedback.engine === 'gemini' ? 'da IA' : 'automática no navegador'} — um guia, não uma nota oficial.
                    </p>
                  </div>
                </div>
                {feedback.strengths.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-ink">O que foi bom</p>
                    <ul className="mt-1 space-y-1 text-xs leading-relaxed text-muted">
                      {feedback.strengths.map((s, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-strong" />
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {feedback.improvements.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-ink">Para melhorar</p>
                    <ul className="mt-1 space-y-1 text-xs leading-relaxed text-muted">
                      {feedback.improvements.map((s, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <p className="text-xs font-semibold text-ink">Modelo de resposta</p>
                  <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-muted">
                    {feedback.modelOutline}
                  </p>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleEvaluate()}
                disabled={evaluating}
                className="btn-primary w-full"
              >
                {evaluating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Avaliando sua resposta…{' '}
                    <ElapsedTime active={evaluating} />
                  </>
                ) : (
                  <>
                    <MessageSquareText className="h-4 w-4" />
                    Avaliar minha resposta
                  </>
                )}
              </button>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setIdx((prev) => Math.max(0, prev - 1))}
                disabled={idx === 0}
                className="btn-ghost min-h-0 px-3 py-2 text-xs"
              >
                <ArrowLeft className="h-4 w-4" />
                Anterior
              </button>
              {isLast ? (
                <button
                  type="button"
                  onClick={() => setPhase('done')}
                  className="btn-primary min-h-0 px-4 py-2 text-xs"
                >
                  <Trophy className="h-4 w-4" />
                  Ver dicas e finalizar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIdx((prev) => prev + 1)}
                  className="btn-secondary min-h-0 px-4 py-2 text-xs"
                >
                  Próxima pergunta
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {phase === 'done' && prep && (
          <div className="mt-5 space-y-5">
            <div className="rounded-card border border-accent-border bg-accent-soft px-4 py-3 text-sm text-accent-strong">
              <p className="font-semibold">
                Treino concluído: {answeredCount} de {prep.questions.length} perguntas avaliadas
                {avgScore !== null ? ` · média ${avgScore}/100` : ''}.
              </p>
              <p className="mt-0.5 text-xs">
                Revise as respostas que ficaram para trás quando quiser — é só abrir o treino de novo.
              </p>
            </div>

            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Sparkles className="h-4 w-4 text-accent" />
                Dicas para essa entrevista
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-muted">
                {prep.tips.map((tip, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    {tip}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Building2 className="h-4 w-4 text-accent" />
                Perguntas para fazer ao entrevistador
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-muted">
                {prep.candidateQuestions.map((q, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    {q}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => void generate()}
                className="btn-secondary flex-1"
              >
                <RotateCcw className="h-4 w-4" />
                Treinar de novo
              </button>
              <button type="button" onClick={onClose} className="btn-primary flex-1">
                Fechar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
