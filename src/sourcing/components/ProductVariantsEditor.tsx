import React, { useState } from 'react';
import { Copy, Grid2X2, Layers, Plus, Trash2 } from 'lucide-react';
import type { CurrencyType, PriceUnit, ProductVariant } from '../types';

interface ProductVariantsEditorProps {
  variants: ProductVariant[];
  baseCurrency: CurrencyType;
  basePrice: number;
  baseMoq: number;
  baseWeightKg: number;
  baseCbmUnit: number;
  basePriceUnit: PriceUnit;
  onChange: (variants: ProductVariant[]) => void;
}

const MAX_VARIANTS = 50;

export function buildVariantLabel(
  size?: string,
  color?: string,
  spec?: string,
  fallbackIndex?: number
): string {
  const parts = [size?.trim(), color?.trim(), spec?.trim()].filter(Boolean);
  if (parts.length > 0) return parts.join(' · ');
  return fallbackIndex !== undefined ? `Variante ${fallbackIndex + 1}` : 'Nova Variante';
}

export const ProductVariantsEditor: React.FC<ProductVariantsEditorProps> = ({
  variants,
  baseCurrency,
  basePrice,
  baseMoq,
  baseWeightKg,
  baseCbmUnit,
  basePriceUnit,
  onChange,
}) => {
  const [showMatrix, setShowMatrix] = useState(false);
  const [sizesInput, setSizesInput] = useState('');
  const [colorsInput, setColorsInput] = useState('');
  const [commonSpecInput, setCommonSpecInput] = useState('');

  const nextVariantId = (existing: ProductVariant[], offset = 0): string => {
    const used = new Set(existing.map(v => v.id));
    let n = existing.length + 1 + offset;
    while (used.has(`VAR-${String(n).padStart(2, '0')}`)) {
      n += 1;
    }
    return `VAR-${String(n).padStart(2, '0')}`;
  };

  const handleAddVariant = () => {
    if (variants.length >= MAX_VARIANTS) return;
    const newVar: ProductVariant = {
      id: nextVariantId(variants),
      sku: '',
      size: '',
      color: '',
      spec: '',
      label: `Variante ${variants.length + 1}`,
      indicativePrice: Number(basePrice) || 0,
      currency: baseCurrency,
      moq: Number(baseMoq) || 1,
      weightKg: Number(baseWeightKg) || 0,
      cbmUnit: Number(baseCbmUnit) || 0,
    };
    onChange([...variants, newVar]);
  };

  const handleDuplicateVariant = (variant: ProductVariant) => {
    if (variants.length >= MAX_VARIANTS) return;
    const copy: ProductVariant = {
      ...variant,
      id: nextVariantId(variants),
      sku: variant.sku ? `${variant.sku}-2` : '',
      label: `${variant.label} (Cópia)`,
    };
    onChange([...variants, copy]);
  };

  const handleUpdateVariant = (id: string, patch: Partial<ProductVariant>) => {
    onChange(
      variants.map((v, idx) => {
        if (v.id !== id) return v;
        const merged = { ...v, ...patch };
        if ('size' in patch || 'color' in patch || 'spec' in patch) {
          merged.label = buildVariantLabel(merged.size, merged.color, merged.spec, idx);
        }
        return merged;
      })
    );
  };

  const handleRemoveVariant = (id: string) => {
    onChange(variants.filter(v => v.id !== id));
  };

  const handleGenerateMatrix = () => {
    const sizes = sizesInput
      .split(/[,;\n]+/)
      .map(s => s.trim())
      .filter(Boolean);
    const colors = colorsInput
      .split(/[,;\n]+/)
      .map(c => c.trim())
      .filter(Boolean);
    const spec = commonSpecInput.trim();

    if (sizes.length === 0 && colors.length === 0) return;

    const sizeList = sizes.length > 0 ? sizes : [''];
    const colorList = colors.length > 0 ? colors : [''];
    const existingKeys = new Set(
      variants.map(v => `${(v.size || '').toLowerCase()}|${(v.color || '').toLowerCase()}|${(v.spec || '').toLowerCase()}`)
    );

    const added: ProductVariant[] = [];
    for (const sz of sizeList) {
      for (const col of colorList) {
        if (variants.length + added.length >= MAX_VARIANTS) break;
        const key = `${sz.toLowerCase()}|${col.toLowerCase()}|${spec.toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        added.push({
          id: nextVariantId([...variants, ...added]),
          sku: '',
          size: sz || undefined,
          color: col || undefined,
          spec: spec || undefined,
          label: buildVariantLabel(sz, col, spec, variants.length + added.length),
          indicativePrice: Number(basePrice) || 0,
          currency: baseCurrency,
          moq: Number(baseMoq) || 1,
          weightKg: Number(baseWeightKg) || 0,
          cbmUnit: Number(baseCbmUnit) || 0,
        });
      }
    }

    if (added.length > 0) {
      onChange([...variants, ...added]);
      setSizesInput('');
      setColorsInput('');
      setCommonSpecInput('');
      setShowMatrix(false);
    }
  };

  return (
    <div className="space-y-3 p-4 bg-white rounded-2xl border border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#16263c] flex items-center gap-1.5">
            <Layers size={14} className="text-[#b94f22]" />
            <span>3.5. Variantes do Produto (Tamanhos, Cores &amp; Especificações)</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {variants.length > 0
              ? `${variants.length} variante(s) registada(s) · Partilham o mesmo código HS, taxas aduaneiras e fornecedores.`
              : 'Evite duplicar produtos: registe aqui tamanhos (ex: 2x50m, 3x50m) e cores com preço, peso e CBM próprios.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMatrix(v => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              showMatrix
                ? 'bg-[#16263c] text-white border-[#16263c]'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Grid2X2 size={13} />
            <span>Gerar Tamanhos × Cores</span>
          </button>

          <button
            type="button"
            onClick={handleAddVariant}
            disabled={variants.length >= MAX_VARIANTS}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus size={13} />
            <span>Adicionar Variante</span>
          </button>
        </div>
      </div>

      {/* Quick Size x Color Matrix Generator */}
      {showMatrix && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="text-[11px] font-semibold text-[#16263c]">
            Gerador Rápido de Combinações — cada combinação herda o preço, MOQ, peso e CBM base acima para ajuste rápido
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Tamanhos / Medidas (vírgula)
              </label>
              <input
                type="text"
                value={sizesInput}
                onChange={e => setSizesInput(e.target.value)}
                placeholder="Ex: 2x50m, 3x50m, 4x50m"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Cores / Acabamentos (vírgula)
              </label>
              <input
                type="text"
                value={colorsInput}
                onChange={e => setColorsInput(e.target.value)}
                placeholder="Ex: Verde, Preto, Bege"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Especificação Comum (opcional)
              </label>
              <input
                type="text"
                value={commonSpecInput}
                onChange={e => setCommonSpecInput(e.target.value)}
                placeholder="Ex: 80% UV · 120g/m²"
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowMatrix(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200/70 cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handleGenerateMatrix}
              disabled={!sizesInput.trim() && !colorsInput.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              Gerar Combinações
            </button>
          </div>
        </div>
      )}

      {/* Variants Editable Grid */}
      {variants.length === 0 ? (
        <div className="py-5 px-4 bg-slate-50/70 border border-dashed border-slate-200 rounded-xl text-center space-y-2">
          <p className="text-xs text-slate-600">
            Este produto ainda não tem variantes. Caso exista em vários tamanhos, cores ou gramagens (ex: <span className="font-semibold text-slate-800">Shade Net 2×50m e 3×50m</span>), adicione-as aqui em vez de criar produtos duplicados.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs border-collapse min-w-[680px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                <th className="py-2 px-2 text-left font-semibold">Tamanho</th>
                <th className="py-2 px-2 text-left font-semibold">Cor</th>
                <th className="py-2 px-2 text-left font-semibold">Espec. / GSM</th>
                <th className="py-2 px-2 text-left font-semibold w-24">SKU / Ref.</th>
                <th className="py-2 px-2 text-right font-semibold w-24">
                  Preço ({baseCurrency})
                </th>
                <th className="py-2 px-2 text-right font-semibold w-18">
                  MOQ ({basePriceUnit})
                </th>
                <th className="py-2 px-2 text-right font-semibold w-20">Peso (kg)</th>
                <th className="py-2 px-2 text-right font-semibold w-22">CBM (m³)</th>
                <th className="py-2 px-2 text-right font-semibold w-16">Acções</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {variants.map(v => (
                <tr key={v.id} className="hover:bg-slate-50/60">
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={v.size || ''}
                      onChange={e => handleUpdateVariant(v.id, { size: e.target.value })}
                      placeholder="3x50m"
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={v.color || ''}
                      onChange={e => handleUpdateVariant(v.id, { color: e.target.value })}
                      placeholder="Verde"
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={v.spec || ''}
                      onChange={e => handleUpdateVariant(v.id, { spec: e.target.value })}
                      placeholder="80% UV"
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={v.sku || ''}
                      onChange={e => handleUpdateVariant(v.id, { sku: e.target.value })}
                      placeholder="SN-350-G"
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={v.indicativePrice ?? ''}
                      onChange={e =>
                        handleUpdateVariant(v.id, {
                          indicativePrice: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-right font-semibold text-emerald-800"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      min="1"
                      value={v.moq ?? ''}
                      onChange={e =>
                        handleUpdateVariant(v.id, {
                          moq: Math.max(1, parseInt(e.target.value, 10) || 1),
                        })
                      }
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-right"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={v.weightKg ?? ''}
                      onChange={e =>
                        handleUpdateVariant(v.id, {
                          weightKg: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-right"
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={v.cbmUnit ?? ''}
                      onChange={e =>
                        handleUpdateVariant(v.id, {
                          cbmUnit: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono tabular-nums text-right"
                    />
                  </td>
                  <td className="p-1.5">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleDuplicateVariant(v)}
                        disabled={variants.length >= MAX_VARIANTS}
                        className="p-1 rounded text-slate-400 hover:text-[#16263c] hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        title="Duplicar linha"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveVariant(v.id)}
                        className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Remover variante"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
