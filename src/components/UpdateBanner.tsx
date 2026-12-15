import { useEffect, useState } from 'react';

/**
 * Avisa quando uma versão nova do site foi publicada, para a aba
 * aberta não ficar rodando código antigo sem a pessoa saber
 * (2026-12-15: Guilherme via só 2 vagas PCD numa aba aberta desde
 * antes da publicação da busca PCD). Compara o bundle do index.html
 * atual com o bundle que esta aba carregou; se mudou, oferece
 * atualizar com 1 toque — sem precisar fechar a aba.
 */
export function UpdateBanner() {
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    const current = document
      .querySelector('script[src*="assets/index-"]')
      ?.getAttribute('src');
    if (!current) return; // ambiente de desenvolvimento
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch(`./index.html?ts=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const html = await res.text();
        const match = html.match(/assets\/index-[^"']+\.js/);
        if (!cancelled && match && !current.includes(match[0])) {
          setUpdateAvailable(true);
        }
      } catch {
        // Sem rede agora: tenta de novo no próximo ciclo.
      }
    };
    const id = window.setInterval(check, 60_000);
    const onVisibility = () => {
      if (!document.hidden) void check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void check();
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  if (!updateAvailable) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 bottom-3 z-50 flex items-center justify-between gap-3 rounded-card border border-accent/40 bg-card px-4 py-3 shadow-lg sm:inset-x-auto sm:right-4 sm:max-w-sm"
    >
      <p className="text-xs leading-relaxed text-ink">
        <strong>Nova versão do VagaCerta no ar.</strong> Atualize para ver
        as melhorias — seus dados ficam salvos.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="btn-primary min-h-0 shrink-0 px-3 py-2 text-xs"
      >
        Atualizar
      </button>
    </div>
  );
}
