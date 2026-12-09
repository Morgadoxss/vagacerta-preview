/**
 * Ajuda por seção: um botão "?" redondo que abre um tooltip pequeno
 * ancorado junto ao botão (embaixo dele, ou acima quando não cabe; no
 * celular ele encaixa em baixo da tela). Texto curto, em português
 * simples, explicando o que a seção faz e qual é a ação principal
 * dela. Fecha com Escape, com o botão "Entendi" ou tocando fora.
 * O tooltip não escurece a tela: a pessoa continua vendo a seção.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { SECTION_HELP, type HelpSection } from '../../utils/onboarding';

interface HelpTooltipProps {
  open: boolean;
  title: string;
  body: string;
  /** Retângulo do botão "?" que ancora o tooltip. */
  anchorRect: { top: number; left: number; bottom: number; width: number } | null;
  onClose: () => void;
}

const TOOLTIP_GAP = 10;
const TOOLTIP_WIDTH = 300;

function HelpTooltip({ open, title, body, anchorRect, onClose }: HelpTooltipProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<'below' | 'above' | 'dock'>('below');
  const [tipHeight, setTipHeight] = useState(180);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const measure = useCallback(() => {
    const tipH = tooltipRef.current?.offsetHeight ?? 180;
    setTipHeight(tipH);
    if (!anchorRect || window.innerWidth < 640) {
      setPlacement('dock');
      return;
    }
    const belowTop = anchorRect.bottom + TOOLTIP_GAP;
    setPlacement(belowTop + tipH + TOOLTIP_GAP <= window.innerHeight ? 'below' : 'above');
  }, [anchorRect]);

  useEffect(() => {
    if (!open) return;
    measure();
    const t = window.setTimeout(measure, 50);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  if (!open) return null;

  const style: CSSProperties =
    placement === 'dock' || !anchorRect
      ? {
          left: 12,
          right: 12,
          bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          margin: '0 auto',
          maxWidth: 420,
        }
      : placement === 'below'
        ? {
            top: anchorRect.bottom + TOOLTIP_GAP,
            left: `clamp(12px, ${anchorRect.left}px, calc(100vw - ${TOOLTIP_WIDTH + 12}px))`,
            width: `min(${TOOLTIP_WIDTH}px, calc(100vw - 24px))`,
          }
        : {
            top: Math.max(8, anchorRect.top - tipHeight - TOOLTIP_GAP),
            left: `clamp(12px, ${anchorRect.left}px, calc(100vw - ${TOOLTIP_WIDTH + 12}px))`,
            width: `min(${TOOLTIP_WIDTH}px, calc(100vw - 24px))`,
          };

  return (
    <>
      {/* Área invisível que fecha ao tocar fora (sem escurecer a tela). */}
      <div aria-hidden="true" className="fixed inset-0 z-40" onClick={onClose} />
      <div
        ref={tooltipRef}
        role="dialog"
        aria-labelledby="help-title"
        className="tooltip-in editorial-card fixed z-50 p-4 shadow-2xl"
        style={style}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <HelpCircle className="h-4 w-4" />
            </div>
            <h2 id="help-title" className="text-base leading-tight text-ink">
              {title}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="btn-ghost -mr-2 -mt-1 h-8 w-8 shrink-0 p-0"
            aria-label="Fechar ajuda"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-[13px] leading-relaxed text-ink">{body}</p>

        <div className="mt-3.5 flex justify-end border-t border-line pt-3">
          <button type="button" onClick={onClose} className="btn-primary px-4 py-2 text-sm">
            Entendi
          </button>
        </div>
      </div>
    </>
  );
}

/**
 * Botão "?" que vai ao lado do título de cada seção. Segura o próprio
 * estado do tooltip, então cada página só precisa renderizar este botão.
 */
export function SectionHelpButton({ section }: { section: HelpSection }) {
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{
    top: number;
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const help = SECTION_HELP[section];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          const r = buttonRef.current?.getBoundingClientRect();
          setAnchorRect(
            r ? { top: r.top, left: r.left, bottom: r.bottom, width: r.width } : null,
          );
          setOpen(true);
        }}
        className="no-print inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-card text-muted transition-colors hover:border-accent/40 hover:text-accent-strong"
        aria-label={`Ajuda: o que é ${help.title}?`}
        aria-expanded={open}
        title={`O que é ${help.title}?`}
      >
        <HelpCircle className="h-4 w-4" />
      </button>
      <HelpTooltip
        open={open}
        title={help.title}
        body={help.body}
        anchorRect={anchorRect}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

// Nome antigo mantido para compatibilidade com imports existentes.
export { HelpTooltip as HelpModal };
