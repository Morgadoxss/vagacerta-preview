import { useEffect, useRef, useState } from 'react';
import { formatElapsedSeconds } from '@shared/elapsedTime';

/**
 * Cronômetro de tempo decorrido de uma operação em andamento.
 *
 * Começa a contar quando `active` vira true e zera quando volta a
 * false. O intervalo só existe enquanto a operação roda — não há
 * contagem fora de operação nem vazamento de timer.
 */
export function useElapsedTime(active: boolean): number {
  const [elapsed, setElapsed] = useState(0);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      startedAtRef.current = null;
      setElapsed(0);
      return;
    }
    startedAtRef.current = Date.now();
    setElapsed(0);
    const id = window.setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsed(
          Math.floor((Date.now() - startedAtRef.current) / 1000),
        );
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return elapsed;
}

/**
 * Texto do tempo decorrido para usar junto ao rótulo da etapa
 * ("Adaptando o conteúdo para a vaga… · 45 s"). Não renderiza nada
 * enquanto a operação não começou ou no primeiro segundo — evita
 * piscar "· 0 s" na tela.
 */
export function ElapsedTime({
  active,
  className,
}: {
  active: boolean;
  className?: string;
}) {
  const elapsed = useElapsedTime(active);
  if (!active || elapsed <= 0) return null;
  return <span className={className}>· {formatElapsedSeconds(elapsed)}</span>;
}
