import React, { useState } from 'react';
import {
  FileCheck2,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  CheckCircle2,
  Clock,
  FileWarning,
} from 'lucide-react';
import {
  COST_CATEGORY_LABELS,
  PHASE_META,
  type ComputedProcurementProject,
  type CostCategory,
  type ProcurementDocStatus,
  type ProcurementDocumentCheck,
  type ProcurementPhase,
  type ProcurementProject,
} from '../types';

interface ProcurementCostDocsViewProps {
  computed: ComputedProcurementProject;
  onChangeProject: (next: ProcurementProject) => void;
}

const DOC_STATUS_META: Record<ProcurementDocStatus, { label: string; textClass: string }> = {
  pendente: { label: 'Pendente', textClass: 'text-amber-700' },
  recebido: { label: 'Recebido', textClass: 'text-[#3e83b8]' },
  validado: { label: 'Validado', textClass: 'text-emerald-700' },
  nao_aplicavel: { label: 'N/A', textClass: 'text-slate-400' },
};

const fmtUsd = (val: number) =>
  `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ProcurementCostDocsView: React.FC<ProcurementCostDocsViewProps> = ({
  computed,
  onChangeProject,
}) => {
  const { project, tasks, costByCategory, budgetBaselineUSD, actualSpentUSD, costVarianceUSD, evm } =
    computed;
  const fx = project.exchangeRateUsdMzn || 64;
  const [newDocName, setNewDocName] = useState('');
  const [newDocPhase, setNewDocPhase] = useState<ProcurementPhase>('alfandega_porto');

  const leafCostTasks = tasks.filter((t) => !t.isSummary);

  const updateTaskCost = (uid: number, field: 'plannedCostUSD' | 'actualCostUSD', value: number) => {
    const nextTasks = project.tasks.map((t) =>
      t.uid === uid ? { ...t, [field]: Math.max(0, Number(value) || 0) } : t
    );
    onChangeProject({
      ...project,
      tasks: nextTasks,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateDoc = (docId: string, patch: Partial<ProcurementDocumentCheck>) => {
    const today = new Date().toISOString().slice(0, 10);
    const nextDocs = project.documents.map((d) =>
      d.id === docId ? { ...d, ...patch, updatedAt: today } : d
    );
    onChangeProject({
      ...project,
      documents: nextDocs,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocName.trim()) return;
    const created: ProcurementDocumentCheck = {
      id: `DOC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      name: newDocName.trim(),
      phase: newDocPhase,
      required: true,
      status: 'pendente',
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    onChangeProject({
      ...project,
      documents: [...project.documents, created],
      updatedAt: new Date().toISOString(),
    });
    setNewDocName('');
  };

  const deleteDoc = (docId: string) => {
    onChangeProject({
      ...project,
      documents: project.documents.filter((d) => d.id !== docId),
      updatedAt: new Date().toISOString(),
    });
  };

  const categories = (Object.keys(COST_CATEGORY_LABELS) as CostCategory[]).filter((cat) => {
    const row = costByCategory[cat];
    return row.baseline > 0 || row.planned > 0 || row.actual > 0;
  });

  const isOverBudget = actualSpentUSD > budgetBaselineUSD && budgetBaselineUSD > 0;

  return (
    <div className="space-y-6">
      {/* Section 1: Budget vs Actual & EVM Control */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-[#16263c]">
              Controlo Orçamental (Baseline Cotado vs. Custo Real)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Registe os pagamentos reais de fábrica, frete, DU e taxas portuárias para controlar a margem da operação. Câmbio base: 1 USD = {fx} MZN.
            </p>
          </div>
          <div className="flex items-center gap-5 text-xs tabular-nums">
            <div>
              <span className="text-slate-500 block text-[11px]">SPI (Prazo)</span>
              <span className={`font-bold ${evm.spi < 0.9 ? 'text-[#b94f22]' : 'text-emerald-700'}`}>
                {evm.spi.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">CPI (Custo)</span>
              <span className={`font-bold ${evm.cpi < 0.95 ? 'text-[#b94f22]' : 'text-emerald-700'}`}>
                {evm.cpi.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Previsão Final (EAC)</span>
              <span className="font-bold text-[#16263c]">{fmtUsd(evm.eac)}</span>
            </div>
          </div>
        </div>

        {/* Financial KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Orçamento Baseline 0</p>
            <p className="text-lg font-bold text-[#16263c] tabular-nums mt-1">{fmtUsd(budgetBaselineUSD)}</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {(budgetBaselineUSD * fx).toLocaleString('pt-PT', { maximumFractionDigits: 0 })} MZN
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Realizado / Pago</p>
            <p className="text-lg font-bold text-[#3e83b8] tabular-nums mt-1">{fmtUsd(actualSpentUSD)}</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {budgetBaselineUSD > 0 ? `${Math.round((actualSpentUSD / budgetBaselineUSD) * 100)}% do orçamento` : '—'}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Saldo por Executar</p>
            <p className="text-lg font-bold text-slate-800 tabular-nums mt-1">
              {fmtUsd(Math.max(0, budgetBaselineUSD - actualSpentUSD))}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Valor Agregado (BCWP): {fmtUsd(evm.bcwp)}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-medium text-slate-500">Desvio (Real − Baseline)</p>
            <p
              className={`text-lg font-bold tabular-nums mt-1 inline-flex items-center gap-1.5 ${
                isOverBudget ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {isOverBudget ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
              {costVarianceUSD > 0 ? `+${fmtUsd(costVarianceUSD)}` : fmtUsd(costVarianceUSD)}
            </p>
            <p className="text-[11px] text-slate-500">
              {isOverBudget ? 'Acima do orçamento cotado' : 'Dentro do orçamento cotado'}
            </p>
          </div>
        </div>

        {/* Category Summary Table */}
        {categories.length > 0 && (
          <div className="overflow-x-auto border-b border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                  <th className="px-5 py-2.5">Rubrica de Importação</th>
                  <th className="px-4 py-2.5 text-right">Baseline 0 (USD)</th>
                  <th className="px-4 py-2.5 text-right">Real Pago (USD)</th>
                  <th className="px-4 py-2.5 text-right">Desvio (USD)</th>
                  <th className="px-5 py-2.5 text-right">Real (MZN)</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((cat) => {
                  const row = costByCategory[cat];
                  const diff = row.actual - row.baseline;
                  return (
                    <tr key={cat} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="px-5 py-2.5 font-medium text-slate-800">{COST_CATEGORY_LABELS[cat]}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{fmtUsd(row.baseline)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">{fmtUsd(row.actual)}</td>
                      <td
                        className={`px-4 py-2.5 text-right tabular-nums font-semibold ${
                          diff > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {diff > 0 ? `+${fmtUsd(diff)}` : fmtUsd(diff)}
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-slate-500">
                        {(row.actual * fx).toLocaleString('pt-PT', { maximumFractionDigits: 0 })} MZN
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Per-Task Direct Cost Entry */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/70 text-[11px] font-semibold text-slate-500 border-b border-slate-200">
                <th className="px-5 py-2.5">Etapa do Projecto</th>
                <th className="px-3 py-2.5">Rubrica</th>
                <th className="px-3 py-2.5 text-right w-32">Orçado (USD)</th>
                <th className="px-3 py-2.5 text-right w-32">Real Pago (USD)</th>
                <th className="px-5 py-2.5 text-right w-28">Desvio</th>
              </tr>
            </thead>
            <tbody>
              {leafCostTasks.map((t) => {
                const base = t.baselineCostUSD != null ? t.baselineCostUSD : t.plannedCostUSD;
                const diff = t.actualCostUSD - base;
                return (
                  <tr key={t.uid} className="border-b border-slate-100 hover:bg-slate-50/50">
                    <td className="px-5 py-2 text-slate-800">
                      <span className="text-slate-400 tabular-nums mr-1.5">#{t.id}</span>
                      {t.name}
                    </td>
                    <td className="px-3 py-2 text-slate-500 text-[11px]">
                      {COST_CATEGORY_LABELS[t.costCategory || 'outros']}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={t.plannedCostUSD}
                        onChange={(e) => updateTaskCost(t.uid, 'plannedCostUSD', Number(e.target.value))}
                        className="w-28 text-right px-2 py-1 border border-slate-200 rounded-md text-xs tabular-nums bg-white"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={t.actualCostUSD}
                        onChange={(e) => updateTaskCost(t.uid, 'actualCostUSD', Number(e.target.value))}
                        className="w-28 text-right px-2 py-1 border border-slate-200 rounded-md text-xs tabular-nums bg-white font-semibold"
                      />
                    </td>
                    <td
                      className={`px-5 py-2 text-right tabular-nums font-semibold ${
                        diff > 0 ? 'text-red-700' : diff < 0 ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {diff > 0 ? `+${fmtUsd(diff)}` : fmtUsd(diff)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Import Document Checklist */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-[#16263c] flex items-center gap-2">
              <FileCheck2 size={16} className="text-[#3e83b8]" />
              Checklist Documental da Operação (China → Moçambique)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {computed.docsValidated} de {computed.docsTotal} documentos recebidos ou validados ({computed.docsCompletionPct}%).
            </p>
          </div>
          <div className="w-40">
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                style={{ width: `${computed.docsCompletionPct}%` }}
                className="h-full bg-emerald-600 transition-all"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                <th className="px-5 py-2.5">Documento</th>
                <th className="px-3 py-2.5 w-32">Fase</th>
                <th className="px-3 py-2.5 w-44">Nº Referência / B/L / DU</th>
                <th className="px-3 py-2.5 w-36">Estado</th>
                <th className="px-3 py-2.5 w-12"></th>
              </tr>
            </thead>
            <tbody>
              {project.documents.map((docItem) => (
                <tr key={docItem.id} className="border-b border-slate-100 hover:bg-slate-50/50">
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-2">
                      {docItem.status === 'validado' ? (
                        <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      ) : docItem.status === 'recebido' ? (
                        <Clock size={14} className="text-[#3e83b8] shrink-0" />
                      ) : (
                        <FileWarning size={14} className="text-amber-600 shrink-0" />
                      )}
                      <span className="font-medium text-slate-800">{docItem.name}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-500">
                    {PHASE_META[docItem.phase]?.short}
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="text"
                      value={docItem.referenceCode || ''}
                      onChange={(e) => updateDoc(docItem.id, { referenceCode: e.target.value })}
                      placeholder="Ref. / Nº Doc..."
                      className="w-full px-2.5 py-1 border border-slate-200 rounded-md text-xs bg-white"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={docItem.status}
                      onChange={(e) =>
                        updateDoc(docItem.id, { status: e.target.value as ProcurementDocStatus })
                      }
                      className={`w-full px-2.5 py-1 border border-slate-200 rounded-md text-xs font-semibold bg-white ${DOC_STATUS_META[docItem.status].textClass}`}
                    >
                      <option value="pendente">Pendente</option>
                      <option value="recebido">Recebido</option>
                      <option value="validado">Validado</option>
                      <option value="nao_aplicavel">Não aplicável</option>
                    </select>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => deleteDoc(docItem.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={`Remover ${docItem.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Add Custom Document Row */}
        <form
          onSubmit={handleAddDoc}
          className="px-5 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={newDocName}
            onChange={(e) => setNewDocName(e.target.value)}
            placeholder="Adicionar documento específico (ex.: Licença INAE, Certificado Fitossanitário...)"
            className="flex-1 min-w-[240px] px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
          />
          <select
            value={newDocPhase}
            onChange={(e) => setNewDocPhase(e.target.value as ProcurementPhase)}
            className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
          >
            {(Object.keys(PHASE_META) as ProcurementPhase[]).map((ph) => (
              <option key={ph} value={ph}>
                {PHASE_META[ph].short}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus size={13} />
            <span>Adicionar Documento</span>
          </button>
        </form>
      </section>
    </div>
  );
};
