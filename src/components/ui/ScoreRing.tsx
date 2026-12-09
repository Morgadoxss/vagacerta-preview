import { useEffect, useId, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { SubScores } from '@shared/types';

interface ScoreRingProps {
  score: number;
  subScores?: SubScores;
  delta?: number;
  beforeScore?: number;
  size?: 'sm' | 'md';
  showAtsHint?: boolean;
}

export function ScoreRing({
  score,
  subScores,
  delta,
  beforeScore,
  size = 'md',
  showAtsHint = true,
}: ScoreRingProps) {
  const [openAtsTip, setOpenAtsTip] = useState(false);
  const gradId = useId();

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = size === 'sm' ? 38 : 46;
  const stroke = size === 'sm' ? 6 : 7;
  const normalizedRadius = radius - stroke / 2;
  const circumference = 2 * Math.PI * normalizedRadius;

  // Animação de entrada: o anel sobe de 0 até o valor e o número conta
  // junto (700 ms). Sem isso o anel já nascia no valor final e a
  // transição CSS nunca era vista.
  const [shown, setShown] = useState(false);
  const [displayScore, setDisplayScore] = useState(0);
  const rafRef = useRef<number>(0);
  useEffect(() => {
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 700);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayScore(Math.round(clamped * eased));
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(() => {
      setShown(true);
      rafRef.current = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(rafRef.current);
  }, [clamped]);
  const strokeDashoffset =
    circumference - ((shown ? clamped : 0) / 100) * circumference;

  const isDanger = clamped < 55;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative inline-flex items-center justify-center">
          <svg
            height={radius * 2}
            width={radius * 2}
            className="-rotate-90 transform"
            aria-label={`Pontuação ${clamped} de 100`}
          >
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgb(var(--accent))" />
                <stop offset="100%" stopColor="rgb(var(--cyan))" />
              </linearGradient>
            </defs>
            <circle
              className="stroke-track"
              fill="transparent"
              strokeWidth={stroke}
              r={normalizedRadius}
              cx={radius}
              cy={radius}
            />
            <circle
              stroke={isDanger ? 'rgb(var(--danger))' : `url(#${gradId})`}
              className="transition-all duration-700 ease-out"
              fill="transparent"
              strokeWidth={stroke}
              strokeDasharray={`${circumference} ${circumference}`}
              style={{ strokeDashoffset }}
              strokeLinecap="round"
              r={normalizedRadius}
              cx={radius}
              cy={radius}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className={`font-display font-semibold tabular-nums leading-none text-ink ${
                size === 'sm' ? 'text-2xl' : 'text-3xl'
              }`}
            >
              {displayScore}
            </span>
            <span className="mt-0.5 text-[11px] font-medium text-muted">
              de 100
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink">
              Aderência ATS
            </span>
            {showAtsHint && (
              <button
                type="button"
                onClick={() => setOpenAtsTip((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-muted hover:border-line-strong hover:text-ink"
                aria-expanded={openAtsTip}
              >
                <HelpCircle className="h-3.5 w-3.5 text-accent" />
                ATS?
              </button>
            )}
          </div>

          {typeof delta === 'number' && delta > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center rounded-full bg-success-soft px-2.5 py-0.5 font-medium text-success-strong tabular-nums">
                +{delta} após adaptar
              </span>
              {typeof beforeScore === 'number' && (
                <span className="text-muted tabular-nums">
                  Antes: {beforeScore}
                </span>
              )}
            </div>
          )}

          {openAtsTip && (
            <p className="rounded-field border border-line bg-track/50 p-2.5 text-xs leading-relaxed text-muted">
              <strong>ATS</strong> é o sistema de triagem automática usado por empresas para
              ranquear currículos pelas palavras-chave e clareza em relação à vaga.
            </p>
          )}
        </div>
      </div>

      {subScores && (
        <div className="space-y-2 pt-1">
          <MetricBar
            label="Palavras-chave"
            value={subScores.keywords}
            barClass="bg-accent"
          />
          <MetricBar
            label="Estrutura"
            value={subScores.structure}
            barClass="bg-cyan"
          />
          <MetricBar
            label="Clareza"
            value={subScores.clarity}
            barClass="bg-success"
          />
        </div>
      )}
    </div>
  );
}

function MetricBar({
  label,
  value,
  barClass,
}: {
  label: string;
  value: number;
  barClass: string;
}) {
  const safe = Math.max(0, Math.min(100, Math.round(value)));
  // A barra cresce de 0 até o valor ao montar (senão já nasceria cheia).
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-ink">{label}</span>
        <span className="font-medium text-ink tabular-nums">{safe}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-track">
        <div
          className={`h-full rounded-full transition-all duration-700 ${barClass}`}
          style={{ width: `${shown ? safe : 0}%` }}
        />
      </div>
    </div>
  );
}
