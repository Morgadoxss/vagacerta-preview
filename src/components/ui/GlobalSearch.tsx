/**
 * Busca global (Ctrl+K / Cmd+K): encontra qualquer seção ou ação do
 * site sem ir ao servidor — a lista de opções é local e o filtro roda
 * no navegador. Setas navegam, Enter abre, Escape fecha, clique também
 * abre. Sem resultado, mostra "Nada por aqui — tente outra palavra".
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import {
  filterSearchItems,
  type SearchItem,
} from '../../utils/onboarding';

interface GlobalSearchProps {
  open: boolean;
  items: SearchItem[];
  onClose: () => void;
}

export function GlobalSearch({ open, items, onClose }: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => filterSearchItems(items, query), [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  }, [open ]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // IMPORTANTE: todos os hooks ficam ANTES do `if (!open) return null`
  // abaixo. Um hook depois do retorno antecipado muda a quantidade de
  // hooks entre renders (8 fechado → 9 aberto) e o React derruba o app
  // inteiro com o erro #310 ("Rendered more hooks than during the
  // previous render") — foi o que deixava a tela em branco ao abrir a
  // busca. Ver scripts/test-search-blank.mts.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  if (!open) return null;

  const choose = (item: SearchItem) => {
    item.run();
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((prev) =>
        results.length === 0 ? 0 : (prev + 1) % results.length,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((prev) =>
        results.length === 0
          ? 0
          : (prev - 1 + results.length) % results.length,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = results[active];
      if (item) choose(item);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-[10vh] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar no site"
      onClick={onClose}
    >
      <div
        className="editorial-card page-in w-full max-w-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Buscar seção ou ação…"
            className="w-full bg-transparent text-sm text-ink placeholder:text-muted/75 focus:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="global-search-list"
            aria-activedescendant={
              results.length > 0 ? `global-search-item-${active}` : undefined
            }
            aria-label="Buscar seção ou ação"
          />
          <kbd className="hidden shrink-0 rounded border border-line bg-track/60 px-1.5 py-0.5 text-[10px] font-medium text-muted sm:block">
            Esc
          </kbd>
        </div>

        <div
          id="global-search-list"
          ref={listRef}
          role="listbox"
          aria-label="Resultados da busca"
          className="max-h-[50vh] overflow-y-auto p-2"
        >
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted">
              Nada por aqui — tente outra palavra
            </p>
          ) : (
            results.map((item, idx) => {
              const Icon = item.icon;
              const isActive = idx === active;
              return (
                <button
                  key={item.id}
                  id={`global-search-item-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  data-active={isActive}
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 rounded-field px-3 py-2.5 text-left transition-colors ${
                    isActive ? 'bg-accent-soft text-ink' : 'text-ink hover:bg-track/60'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-field ${
                      isActive
                        ? 'bg-accent-fill text-on-accent'
                        : 'bg-track/70 text-accent-strong'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {item.label}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="border-t border-line px-4 py-2 text-xs text-muted">
          ↑↓ navegar · Enter abrir · Esc fechar
        </div>
      </div>
    </div>
  );
}
