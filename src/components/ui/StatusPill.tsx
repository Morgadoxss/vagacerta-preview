import { ApplicationStatus } from '@shared/types';

export const STATUS_CONFIG: Record<
  ApplicationStatus,
  { label: string; pillClass: string; dotClass: string }
> = {
  preparacao: {
    label: 'Preparação',
    pillClass: 'bg-accent-soft text-accent-strong',
    dotClass: 'bg-accent',
  },
  enviada: {
    label: 'Enviada',
    pillClass: 'bg-info-soft text-info',
    dotClass: 'bg-info',
  },
  em_analise: {
    label: 'Em análise',
    pillClass: 'bg-warn-soft text-warn',
    dotClass: 'bg-warn',
  },
  entrevista: {
    label: 'Entrevista',
    pillClass: 'bg-success-soft text-success-strong',
    dotClass: 'bg-success',
  },
  oferta: {
    label: 'Oferta',
    pillClass: 'bg-success text-on-accent',
    dotClass: 'bg-on-accent',
  },
  recusada: {
    label: 'Recusada',
    pillClass: 'bg-neutral-soft text-neutral',
    dotClass: 'bg-neutral',
  },
};

export function StatusPill({ status }: { status: ApplicationStatus }) {
  const cfg = STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${cfg.pillClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dotClass}`} />
      {cfg.label}
    </span>
  );
}
