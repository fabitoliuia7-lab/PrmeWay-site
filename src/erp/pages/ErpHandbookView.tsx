import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Download,
  Lightbulb,
  ListChecks,
  PlayCircle,
} from 'lucide-react';
import { useErp } from '../ErpContext';
import { HANDBOOK_CHAPTERS, OPERATOR_CHECKLIST } from '../handbook/handbookContent';
import { buildErpHandbookPdfBytes, triggerFileDownload } from '../finance/reportExporter';

const PROGRESS_STORAGE_KEY = 'pw_erp_handbook_completed_chapters';

export default function ErpHandbookView() {
  const { navigate, onOpenDebitNote, onOpenSourcing } = useErp();

  const [activeIndex, setActiveIndex] = useState(0);
  const [completedIds, setCompletedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage failure
    }
    return [];
  });
  const [checkedOps, setCheckedOps] = useState<Record<number, boolean>>({});
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // ignore storage failure
    }
  }, [completedIds]);

  const chapter = HANDBOOK_CHAPTERS[activeIndex];
  const isCompleted = completedIds.includes(chapter.id);
  const progressPct = Math.round((completedIds.length / HANDBOOK_CHAPTERS.length) * 100);

  const toggleChapterComplete = (id: string) => {
    setCompletedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleOpenPracticeModule = () => {
    if (chapter.specialTool === 'DEBIT_NOTE' && onOpenDebitNote) {
      onOpenDebitNote();
      return;
    }
    if (chapter.specialTool === 'SOURCING' && onOpenSourcing) {
      onOpenSourcing();
      return;
    }
    if (chapter.targetRoute) {
      navigate(chapter.targetRoute);
    }
  };

  const handleDownloadPdf = () => {
    const emissionDate = new Date().toISOString().slice(0, 10);
    const bytes = buildErpHandbookPdfBytes(emissionDate);
    const filename = `Mini_eBook_Formacao_PrimeWay_ERP_${emissionDate}.pdf`;
    triggerFileDownload(bytes, filename, 'application/pdf');
    setDownloadNotice(`Mini-eBook em PDF (${filename}) descarregado com os 7 capítulos e o checklist operacional.`);
  };

  return (
    <div className="space-y-6">
      {/* Header / Cover Banner */}
      <section className="bg-[#16263c] text-white rounded-lg p-6 border border-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8]">
              Academia Interna · PrimeWay Invest &amp; Logística
            </div>
            <h1 className="font-heading text-2xl font-bold tracking-tight">
              Mini-eBook de Formação: PrimeWay ERP Completo
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Guia prático passo-a-passo para treinar qualquer colaborador a operar o sistema inteiro — do CRM e Importações até à Nota de Débito, Reconciliação Bancária e Contabilidade PGC-NIRF.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-3 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#b94f22] hover:bg-[#a0431c] text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Descarregar Mini-eBook (PDF)</span>
            </button>

            <div className="w-full sm:w-56 space-y-1">
              <div className="flex justify-between text-[11px] text-slate-300 tabular-nums">
                <span>Progresso de Formação</span>
                <span className="font-bold text-white">
                  {completedIds.length}/{HANDBOOK_CHAPTERS.length} ({progressPct}%)
                </span>
              </div>
              <div className="h-1.5 w-full bg-white/15 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#b94f22] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {downloadNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 px-4 py-3 border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-lg text-xs"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{downloadNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDownloadNotice(null)}
            className="underline font-semibold whitespace-nowrap cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Main Split: Chapter Index + Book Page */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Table of Contents */}
        <aside className="lg:col-span-4 bg-white border border-[#dfe3e6] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#dfe3e6] bg-[#f7f7f3] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#16263c]" />
              <span className="font-heading text-xs font-bold uppercase tracking-wider text-[#16263c]">
                Índice do Mini-eBook
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-500">7 Capítulos</span>
          </div>

          <div className="divide-y divide-[#dfe3e6]">
            {HANDBOOK_CHAPTERS.map((ch, idx) => {
              const active = idx === activeIndex;
              const done = completedIds.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`w-full text-left p-3.5 transition-colors cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-[#16263c]/5 border-l-4 border-l-[#b94f22]'
                      : 'hover:bg-[#f7f7f3]'
                  }`}
                >
                  <span
                    className={`font-mono text-xs font-bold mt-0.5 shrink-0 ${
                      done ? 'text-emerald-700' : active ? 'text-[#b94f22]' : 'text-slate-400'
                    }`}
                  >
                    {done ? '✓' : ch.number}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-[#16263c] leading-snug">
                      {ch.title}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{ch.readTime}</span>
                      {done && <span className="text-emerald-700 font-semibold">· Concluído</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Active Chapter Reading Pane */}
        <article className="lg:col-span-8 bg-white border border-[#dfe3e6] rounded-lg p-6 space-y-6">
          {/* Chapter Header */}
          <div className="border-b border-[#dfe3e6] pb-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#b94f22]">
                Capítulo {chapter.number} de 07 · Leitura {chapter.readTime}
              </span>
              <button
                type="button"
                onClick={() => toggleChapterComplete(chapter.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  isCompleted
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-[#f7f7f3] text-[#16263c] border-[#dfe3e6] hover:bg-slate-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isCompleted ? 'Capítulo Concluído' : 'Marcar como Lido'}</span>
              </button>
            </div>

            <h2 className="font-heading text-xl font-bold text-[#16263c]">{chapter.title}</h2>
            <p className="text-xs text-[#3e83b8] font-medium">{chapter.subtitle}</p>
          </div>

          {/* Objective Box */}
          <div className="bg-[#f7f7f3] border border-[#dfe3e6] rounded-md p-4 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#16263c] uppercase tracking-wider">
              <Compass className="w-4 h-4 text-[#3e83b8]" />
              <span>Objectivo de Aprendizagem</span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{chapter.objective}</p>
          </div>

          {/* Step-by-Step Guide */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-heading text-sm font-bold text-[#16263c]">
                Passo a Passo Operacional
              </h3>
              {(chapter.targetRoute || chapter.specialTool) && (
                <button
                  type="button"
                  onClick={handleOpenPracticeModule}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>{chapter.targetLabel || 'Praticar Neste Módulo'}</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {chapter.steps.map((step, i) => (
                <div
                  key={step.title}
                  className="border border-[#dfe3e6] rounded-md p-4 flex items-start gap-3.5"
                >
                  <div className="w-6 h-6 rounded bg-[#16263c] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {i + 1}
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-[#16263c]">{step.title}</div>
                    <p className="text-xs text-slate-600 leading-relaxed">{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Real PrimeWay Example */}
          <div className="border-l-4 border-l-[#3e83b8] bg-slate-50 border border-[#dfe3e6] rounded-r-md p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#16263c]">
              Exemplo Prático PrimeWay: {chapter.practicalExample.scenario}
            </div>
            <ul className="space-y-1.5 text-xs text-slate-700">
              {chapter.practicalExample.flow.map((line) => (
                <li key={line} className="leading-relaxed">
                  {line}
                </li>
              ))}
            </ul>
          </div>

          {/* Best Practices & Alerts */}
          <div className="bg-amber-50/70 border border-amber-200 rounded-md p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
              <Lightbulb className="w-4 h-4 text-[#b94f22]" />
              <span>Boas Práticas &amp; Cuidados</span>
            </div>
            <ul className="space-y-1.5 text-xs text-amber-950 list-disc pl-4">
              {chapter.tips.map((tip) => (
                <li key={tip} className="leading-relaxed">
                  {tip}
                </li>
              ))}
            </ul>
          </div>

          {/* Interactive Operator Checklist on Final Chapter */}
          {activeIndex === HANDBOOK_CHAPTERS.length - 1 && (
            <div className="border border-[#dfe3e6] rounded-md p-4 space-y-3 bg-[#f7f7f3]">
              <div className="flex items-center gap-2 text-xs font-bold text-[#16263c]">
                <ListChecks className="w-4 h-4 text-[#b94f22]" />
                <span>Checklist Prático do Operador PrimeWay</span>
              </div>
              <div className="space-y-2">
                {OPERATOR_CHECKLIST.map((item, idx) => {
                  const checked = !!checkedOps[idx];
                  return (
                    <label
                      key={idx}
                      className="flex items-start gap-2.5 p-2.5 bg-white border border-[#dfe3e6] rounded cursor-pointer hover:border-[#16263c]/40 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setCheckedOps((prev) => ({ ...prev, [idx]: !prev[idx] }))
                        }
                        className="mt-0.5 accent-[#b94f22]"
                      />
                      <div className="flex-1">
                        <span className="font-mono font-bold text-[10px] uppercase tracking-wider text-[#3e83b8] mr-2">
                          [{item.frequency}]
                        </span>
                        <span className={checked ? 'line-through text-slate-400' : 'text-slate-800'}>
                          {item.task}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chapter Footer Navigation */}
          <div className="pt-4 border-t border-[#dfe3e6] flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 disabled:opacity-40 rounded-md whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Capítulo Anterior</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!isCompleted) toggleChapterComplete(chapter.id);
                if (activeIndex < HANDBOOK_CHAPTERS.length - 1) {
                  setActiveIndex((i) => i + 1);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded-md whitespace-nowrap cursor-pointer"
            >
              <span>
                {activeIndex < HANDBOOK_CHAPTERS.length - 1
                  ? 'Concluir & Próximo Capítulo'
                  : 'Concluir Formação ERP'}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </article>
      </div>
    </div>
  );
}
