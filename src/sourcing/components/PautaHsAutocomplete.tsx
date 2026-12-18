import React, { useEffect, useRef, useState } from 'react';
import { Search, Loader2, Landmark, X } from 'lucide-react';
import { buscarPautaAduaneira } from '../../pautaAduaneira';

export interface PautaSuggestion {
  codigoFormatado: string;
  descricao: string;
  subcapDesc?: string;
  unidade?: string;
  direitosPerc: number;
  icePerc: number;
  ivaPerc: number;
  fonte: 'at_oficial' | 'local';
}

interface PautaHsAutocompleteProps {
  value: string;
  productNameHint?: string;
  onChangeCode: (code: string) => void;
  onSelectTariff: (item: PautaSuggestion) => void;
}

export const PautaHsAutocomplete: React.FC<PautaHsAutocompleteProps> = ({
  value,
  productNameHint,
  onChangeCode,
  onSelectTariff,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<PautaSuggestion[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const runSearch = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (q.length < 2) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);

    try {
      const res = await fetch(`/api/pauta/at-search?q=${encodeURIComponent(q)}&limit=10`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.items) && json.items.length > 0) {
          const mapped: PautaSuggestion[] = json.items.map((item: {
            codigoFormatado?: string;
            codigo?: string;
            descricao?: string;
            subcapDesc?: string;
            unidade?: string;
            direitos?: number;
            ice?: number | null;
            iva?: number | null;
          }) => ({
            codigoFormatado: item.codigoFormatado || item.codigo || '',
            descricao: item.descricao || '',
            subcapDesc: item.subcapDesc,
            unidade: item.unidade,
            direitosPerc: Number(item.direitos ?? 0),
            icePerc: Number(item.ice ?? 0),
            ivaPerc: item.iva === null || item.iva === undefined ? 0 : Number(item.iva),
            fonte: 'at_oficial',
          }));
          setResults(mapped);
          setIsLoading(false);
          return;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    }

    // Seamless local fallback if AT search returns 0 or server unavailable
    const localHits = buscarPautaAduaneira(q, 8).map<PautaSuggestion>(item => ({
      codigoFormatado: item.codigo,
      descricao: item.descricao,
      subcapDesc: item.categoria,
      unidade: item.unidadeFisica,
      direitosPerc: item.direitosPerc,
      icePerc: item.icePerc,
      ivaPerc: item.ivaPerc,
      fonte: 'local',
    }));
    setResults(localHits);
    setIsLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const effectiveTerm = searchQuery.trim() || value.trim();
    if (effectiveTerm.length < 2) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(effectiveTerm);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery, value, isOpen]);

  const handleSearchByName = () => {
    const hint = (productNameHint || '').trim();
    if (!hint) return;
    setSearchQuery(hint);
    setIsOpen(true);
    void runSearch(hint);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center justify-between mb-1 gap-1">
        <label className="block text-xs font-semibold text-slate-700">
          Código HS (Pauta AT)
        </label>
        {productNameHint && productNameHint.trim().length >= 3 && (
          <button
            type="button"
            onClick={handleSearchByName}
            className="text-[10px] font-bold text-corp-blue hover:text-corp-orange transition-colors cursor-pointer truncate max-w-[130px]"
            title={`Pesquisar "${productNameHint}" na Pauta Oficial AT`}
          >
            Buscar pelo nome
          </button>
        )}
      </div>

      <div className="relative">
        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          type="text"
          value={value}
          onFocus={() => {
            setIsOpen(true);
            setSearchQuery(value);
          }}
          onChange={e => {
            const nextVal = e.target.value;
            onChangeCode(nextVal);
            setSearchQuery(nextVal);
            setIsOpen(true);
          }}
          placeholder="Ex: 8541.43.00 ou painel solar"
          className="w-full pl-8 pr-7 py-2 rounded-xl border border-slate-200 text-xs font-mono focus:outline-none focus:border-corp-blue bg-white"
        />
        {isLoading ? (
          <Loader2 size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-corp-blue animate-spin" />
        ) : value ? (
          <button
            type="button"
            onClick={() => {
              onChangeCode('');
              setSearchQuery('');
              setResults([]);
            }}
            aria-label="Limpar código HS"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
          >
            <X size={12} />
          </button>
        ) : null}
      </div>

      {isOpen && (results.length > 0 || isLoading || (searchQuery.trim().length >= 2 && !isLoading)) && (
        <div className="absolute z-50 left-0 right-0 sm:min-w-[380px] mt-1.5 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span className="flex items-center gap-1">
              <Landmark size={11} className="text-corp-orange" />
              Pauta Aduaneira Oficial (AT Moçambique)
            </span>
            {results.length > 0 && <span>{results.length} resultado(s)</span>}
          </div>

          {isLoading ? (
            <div className="px-3 py-4 text-xs text-slate-500 flex items-center justify-center gap-2">
              <Loader2 size={14} className="animate-spin text-corp-blue" />
              A consultar Pauta Oficial AT...
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-3 text-xs text-slate-500">
              Nenhuma posição pautal encontrada para "{searchQuery.trim()}". Pode digitar o código HS e as taxas manualmente.
            </div>
          ) : (
            <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {results.map((item, idx) => (
                <li key={`${item.codigoFormatado}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTariff(item);
                      setIsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 hover:bg-blue-50/60 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono tabular-nums font-bold text-xs text-[#16263c]">
                        {item.codigoFormatado}
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-600 shrink-0">
                        <span>
                          DA <strong className="text-[#16263c]">{item.direitosPerc}%</strong>
                        </span>
                        {item.icePerc > 0 && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span>
                              ICE <strong className="text-[#16263c]">{item.icePerc}%</strong>
                            </span>
                          </>
                        )}
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span>
                          IVA <strong className="text-[#16263c]">{item.ivaPerc}%</strong>
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug line-clamp-2">
                      {item.descricao}
                    </p>
                    {(item.subcapDesc || item.unidade) && (
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span className="truncate">{item.subcapDesc || ''}</span>
                        {item.unidade && <span className="shrink-0 ml-2">Un: {item.unidade}</span>}
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
