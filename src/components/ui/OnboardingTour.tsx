/**
 * Tour de boas-vindas: 4 passos curtos em tooltip pequeno com holofote,
 * 1 vez por conta.
 *
 * - Abre sozinho no primeiro login (o App verifica a chave por conta
 *   no localStorage e só abre se nunca foi dispensado).
 * - Cada passo navega para a aba de verdade, rola o elemento-alvo para
 *   a vista e o destaca com um holofote (anel laranja + resto da tela
 *   escurecido). O tooltip é pequeno, fica ancorado junto ao elemento
 *   (embaixo dele, ou acima quando não cabe; no celular ele encaixa em
 *   baixo da tela) e explica com "é aqui..." o que fazer naquele lugar.
 * - Nunca bloqueia o uso: "Pular" e "Não mostrar novamente" fecham com
 *   um toque, Escape também fecha, e depois de dispensado o tour não
 *   volta sozinho (só pela busca global: "tour").
 * - Se o alvo principal ainda não existe na tela (ex.: Baixar PDF sem
 *   versão adaptada), o passo cai no alvo reserva e o texto explica isso.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { TOUR_STEPS, resolveTourTarget } from '../../utils/onboarding';
import type { AppTab } from '../../hooks/useAppState';

interface OnboardingTourProps {
  open: boolean;
  /** Chamado ao fechar por qualquer caminho (fim, pular, X, Escape). */
  onDone: () => void;
  onNavigate: (tab: AppTab) => void;
  /**
   * Quando outro overlay está por cima (ex.: a busca global aberta),
   * o tour não rouba o foco nem fecha com Escape — fechar a busca tem
   * que restaurar o app exatamente como estava, com o tour intacto.
   */
  suspended?: boolean;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

type Placement = 'below' | 'above' | 'dock';

const CUTOUT_PAD = 6;
const TOOLTIP_GAP = 12;
const TOOLTIP_WIDTH = 320;

export function OnboardingTour({ open, onDone, onNavigate, suspended = false }: OnboardingTourProps) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<TargetRect | null>(null);
  const [isFallback, setIsFallback] = useState(false);
  const [placement, setPlacement] = useState<Placement>('dock');
  const [tipHeight, setTipHeight] = useState(200);
  const nextRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const targetIdRef = useRef<string | null>(null);
  const lastStep = step >= TOUR_STEPS.length - 1;

  // Recomeça do passo 1 sempre que o tour abre (inclusive no replay).
  useEffect(() => {
    if (open) setStep(0);
  }, [open ]);

  const measure = useCallback(() => {
    const id = targetIdRef.current;
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    setRect({
      top: r.top - CUTOUT_PAD,
      left: r.left - CUTOUT_PAD,
      width: r.width + CUTOUT_PAD * 2,
      height: r.height + CUTOUT_PAD * 2,
    });
    const tipH = tooltipRef.current?.offsetHeight ?? 200;
    setTipHeight(tipH);
    if (window.innerWidth < 640) {
      setPlacement('dock');
      return;
    }
    const belowTop = r.bottom + CUTOUT_PAD + TOOLTIP_GAP;
    setPlacement(belowTop + tipH + TOOLTIP_GAP <= window.innerHeight ? 'below' : 'above');
  }, []);

  // Navega para a aba do passo, rola o alvo para a vista e mede o holofote.
  useEffect(() => {
    if (!open) return;
    onNavigate(TOUR_STEPS[step].tab);
    setRect(null);
    setIsFallback(false);
    targetIdRef.current = null;
    const timers: number[] = [];
    timers.push(
      window.setTimeout(() => {
        const resolved = resolveTourTarget(
          TOUR_STEPS[step],
          (id) => document.getElementById(id) !== null,
        );
        if (!resolved) return;
        targetIdRef.current = resolved.id;
        setIsFallback(resolved.fallback);
        const el = document.getElementById(resolved.id);
        if (!el) return;
        el.setAttribute('aria-describedby', 'tour-tooltip');
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        timers.push(window.setTimeout(measure, 450));
      }, 350),
    );
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      const id = targetIdRef.current;
      if (id) document.getElementById(id)?.removeAttribute('aria-describedby');
    };
  }, [open, step, onNavigate, measure]);

  // Reposiciona o tooltip e o holofote quando a tela rola ou muda de tamanho.
  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!open || suspended) return;
    nextRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onDone, rect, suspended]);

  if (!open) return null;

  const current = TOUR_STEPS[step];
  const Icon = current.icon;
  const body = isFallback && current.fallbackBody ? current.fallbackBody : current.body;

  const tooltipStyle: CSSProperties =
    placement === 'dock' || !rect
      ? {
          left: 12,
          right: 12,
          bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          margin: '0 auto',
          maxWidth: 420,
        }
      : placement === 'below'
        ? {
            top: rect.top + rect.height + TOOLTIP_GAP,
            left: `clamp(12px, ${rect.left}px, calc(100vw - ${TOOLTIP_WIDTH + 12}px))`,
            width: `min(${TOOLTIP_WIDTH}px, calc(100vw - 24px))`,
          }
        : {
            top: Math.max(8, rect.top - tipHeight - TOOLTIP_GAP),
            left: `clamp(12px, ${rect.left}px, calc(100vw - ${TOOLTIP_WIDTH + 12}px))`,
            width: `min(${TOOLTIP_WIDTH}px, calc(100vw - 24px))`,
          };

  return (
    <>
      {/* Holofote: recorte transparente sobre o alvo, resto escurecido. */}
      {rect && (
        <div
          aria-hidden="true"
          className="tour-cutout pointer-events-none fixed z-50 rounded-xl"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}

      {/* Tooltip pequeno ancorado junto ao alvo. */}
      <div
        ref={tooltipRef}
        id="tour-tooltip"
        role="dialog"
        aria-labelledby="tour-title"
        className="tooltip-in editorial-card fixed z-[60] p-4 shadow-2xl"
        style={tooltipStyle}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] font-medium text-muted">
                Passo {step + 1} de {TOUR_STEPS.length}
              </p>
              <h2 id="tour-title" className="text-base leading-tight text-ink">
                {current.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onDone}
            className="btn-ghost -mr-2 -mt-1 h-8 w-8 shrink-0 p-0"
            aria-label="Fechar tour"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-[13px] leading-relaxed text-ink">{body}</p>

        <div
          className="mt-3 flex items-center gap-1.5"
          aria-label={`Passo ${step + 1} de ${TOUR_STEPS.length}`}
        >
          {TOUR_STEPS.map((s, i) => (
            <span
              key={s.title}
              className={`h-1.5 rounded-full transition-all ${
                i === step
                  ? 'w-6 bg-accent'
                  : i < step
                    ? 'w-1.5 bg-accent/50'
                    : 'w-1.5 bg-track'
              }`}
            />
          ))}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" onClick={onDone} className="btn-ghost text-xs">
              Pular
            </button>
            <button type="button" onClick={onDone} className="btn-ghost text-xs">
              Não mostrar novamente
            </button>
          </div>
          {lastStep ? (
            <button
              ref={nextRef}
              type="button"
              onClick={onDone}
              className="btn-primary px-4 py-2 text-sm"
            >
              Começar agora
            </button>
          ) : (
            <button
              ref={nextRef}
              type="button"
              onClick={() => setStep((prev) => prev + 1)}
              className="btn-primary px-4 py-2 text-sm"
            >
              Próximo
            </button>
          )}
        </div>
      </div>
    </>
  );
}
