import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { logoBase64 } from '../../logoBase64';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import {
  COST_CATEGORY_LABELS,
  MODALITY_META,
  PROJECT_STATUS_META,
  type ComputedProcurementProject,
  type CostCategory,
  type ProcurementDocStatus,
} from '../types';

interface ProcurementReportPdfModalProps {
  isOpen: boolean;
  computed: ComputedProcurementProject | null;
  onClose: () => void;
}

type ReportAudience = 'cliente' | 'interno';

const DAY_MS = 24 * 60 * 60 * 1000;

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T08:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });
}

function fmtUsd(val: number): string {
  return `$${(Number(val) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

const DOC_STATUS_TEXT: Record<ProcurementDocStatus, { label: string; cls: string }> = {
  validado: { label: 'Validado', cls: 'text-emerald-700 font-semibold' },
  recebido: { label: 'Recebido', cls: 'text-[#3e83b8] font-semibold' },
  pendente: { label: 'Pendente', cls: 'text-[#b94f22] font-semibold' },
  nao_aplicavel: { label: 'N/A', cls: 'text-slate-400' },
};

export const ProcurementReportPdfModal: React.FC<ProcurementReportPdfModalProps> = ({
  isOpen,
  computed,
  onClose,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [audience, setAudience] = useState<ReportAudience>('cliente');
  const [downloading, setDownloading] = useState(false);
  const { toastSuccess, toastError } = useUiFeedback();

  const timelineBounds = useMemo(() => {
    if (!computed) return { startMs: 0, spanMs: DAY_MS };
    const startMs = new Date(computed.projectStartDate).getTime();
    const endMs = new Date(computed.projectFinishDate).getTime();
    return {
      startMs,
      spanMs: Math.max(DAY_MS, endMs - startMs),
    };
  }, [computed]);

  if (!isOpen || !computed) return null;

  const { project, tasks, costByCategory } = computed;
  const statusMeta = PROJECT_STATUS_META[project.status] || PROJECT_STATUS_META.em_execucao;
  const categories = (Object.keys(COST_CATEGORY_LABELS) as CostCategory[]).filter((cat) => {
    const row = costByCategory[cat];
    return row && (row.baseline > 0 || row.planned > 0 || row.actual > 0);
  });

  const handleDownloadPdf = async () => {
    const node = sheetRef.current;
    if (!node) return;
    setDownloading(true);
    try {
      const captureOptions = {
        quality: 0.96,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        skipFonts: true,
        fontEmbedCSS: '',
        cacheBust: true,
        imagePlaceholder:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      };

      let dataUrl: string;
      try {
        dataUrl = await toJpeg(node, captureOptions);
      } catch {
        dataUrl = await toJpeg(node, { ...captureOptions, pixelRatio: 1 });
      }

      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Falha ao gerar pré-visualização do relatório.'));
        img.src = dataUrl;
      });

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 8;
      const contentWidth = pageWidth - margin * 2;
      const printableHeight = pageHeight - margin * 2;
      const imgHeightMm = (img.height * contentWidth) / img.width;

      let heightLeft = imgHeightMm;
      let positionY = margin;

      pdf.addImage(dataUrl, 'JPEG', margin, positionY, contentWidth, imgHeightMm, undefined, 'FAST');
      heightLeft -= printableHeight;

      while (heightLeft > 1) {
        positionY = margin - (imgHeightMm - heightLeft);
        pdf.addPage();
        pdf.addImage(dataUrl, 'JPEG', margin, positionY, contentWidth, imgHeightMm, undefined, 'FAST');
        heightLeft -= printableHeight;
      }

      const suffix = audience === 'cliente' ? 'cliente' : 'interno';
      const safeCode = (project.code || 'projeto').replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
      pdf.save(`${safeCode}_relatorio_${suffix}.pdf`);
      toastSuccess(`Relatório PDF (${audience === 'cliente' ? 'Cliente' : 'Interno'}) transferido.`);
    } catch (err) {
      console.error('Erro ao gerar PDF do projeto:', err);
      toastError('Não foi possível transferir o PDF automaticamente. Utilize o botão Imprimir.');
    } finally {
      setDownloading(false);
    }
  };

  const todayStr = new Date().toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/75 backdrop-blur-xs overflow-y-auto print:static print:bg-white print:p-0">
      <div className="bg-slate-100 rounded-2xl max-w-5xl w-full shadow-2xl relative my-4 max-h-[94vh] flex flex-col overflow-hidden print:bg-white print:rounded-none print:shadow-none print:max-w-none print:max-h-none print:my-0">
        {/* Top Action Bar (Hidden when printing) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#16263c] text-white border-b border-slate-700 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <FileText size={18} className="text-[#e07a4d] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-mono font-bold text-slate-100 truncate">
                {project.code} · Relatório de Acompanhamento
              </div>
              <div className="text-[11px] text-slate-300 truncate">{project.name}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Audience Mode Toggle */}
            <div className="inline-flex items-center p-0.5 bg-white/10 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setAudience('cliente')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  audience === 'cliente'
                    ? 'bg-white text-[#16263c]'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                Versão Cliente
              </button>
              <button
                type="button"
                onClick={() => setAudience('interno')}
                className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  audience === 'interno'
                    ? 'bg-white text-[#16263c]'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                Completo (c/ Custos)
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              <span>{downloading ? 'A gerar PDF...' : 'Transferir PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer size={14} />
              <span>Imprimir</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Fechar pré-visualização"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable A4 Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 print:p-0 print:overflow-visible">
          <div
            ref={sheetRef}
            className="bg-white mx-auto max-w-[820px] border border-slate-200 p-7 sm:p-10 text-slate-800 font-sans space-y-6 print:border-0 print:max-w-none print:p-4"
          >
            {/* PrimeWay Letterhead */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b-2 border-[#16263c] pb-5">
              <div className="flex items-center gap-3.5">
                <img
                  src={logoBase64}
                  alt="PrimeWay Invest & Logística"
                  className="w-16 h-16 rounded-xl object-contain border border-slate-200 bg-white p-1"
                />
                <div>
                  <h1 className="font-heading font-black text-2xl tracking-tight text-[#16263c] leading-none">
                    PRIMEWAY LOGISTICS
                  </h1>
                  <p className="text-[11px] font-bold text-[#b94f22] mt-1">
                    Sourcing Internacional &amp; Logística China ➔ Moçambique
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Maputo, Moçambique · Escritório de Compras em Guangzhou, China
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right space-y-0.5 shrink-0">
                <div className="text-[11px] font-semibold text-slate-500">
                  {audience === 'cliente'
                    ? 'Relatório de Acompanhamento de Operação'
                    : 'Relatório Executivo Interno (Cronograma & Custos)'}
                </div>
                <div className="text-base font-mono font-bold text-[#16263c]">{project.code}</div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  Emitido em: <strong className="font-mono">{todayStr}</strong>
                </div>
                <div className="text-[11px] font-semibold text-slate-700">
                  Estado: {statusMeta.label}
                </div>
              </div>
            </div>

            {/* Project Title & Operation Metadata */}
            <div className="space-y-3">
              <div>
                <p className="text-[11px] text-slate-500">Operação de Importação / Procurement</p>
                <h2 className="text-lg font-bold text-[#16263c] mt-0.5">{project.name}</h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-slate-200 text-xs">
                <div>
                  <p className="text-[11px] text-slate-500">Cliente</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{project.clientCompany}</p>
                  {project.clientName && project.clientName !== project.clientCompany && (
                    <p className="text-[11px] text-slate-500">{project.clientName}</p>
                  )}
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Modalidade &amp; Incoterm</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {MODALITY_META[project.modality]?.label || project.modality}
                  </p>
                  <p className="text-[11px] text-slate-500">{project.incoterm}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Rota Logística</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{project.loadingPort}</p>
                  <p className="text-[11px] text-slate-500">➔ {project.destinationPort}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Referências</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {project.containerOrBl || project.proposalNumber || 'Em atribuição'}
                  </p>
                  {project.trackingCode && (
                    <p className="text-[11px] font-mono text-slate-500">
                      Rastreio: {project.trackingCode}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Executive Progress Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Avanço Global</p>
                <p className="text-xl font-bold text-[#16263c] tabular-nums mt-0.5">
                  {computed.overallProgressPct}%
                </p>
                <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                  <div
                    style={{ width: `${computed.overallProgressPct}%` }}
                    className="h-full bg-[#3e83b8]"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Início da Operação</p>
                <p className="text-base font-bold text-[#16263c] tabular-nums mt-1">
                  {fmtDate(computed.projectStartDate)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {computed.totalDurationDays} dias corridos
                </p>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Previsão de Entrega (ETA)</p>
                <p className="text-base font-bold text-[#b94f22] tabular-nums mt-1">
                  {fmtDate(computed.projectFinishDate)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {project.targetDeliveryDate
                    ? `Prazo cliente: ${fmtDate(project.targetDeliveryDate)}`
                    : 'Calculado pelo cronograma'}
                </p>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="text-[11px] text-slate-500">Documentação</p>
                <p className="text-base font-bold text-[#16263c] tabular-nums mt-1">
                  {computed.docsValidated} / {computed.docsTotal}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {computed.docsCompletionPct}% validados
                </p>
              </div>
            </div>

            {/* Visual Schedule & Mini-Timeline Table */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h3 className="text-sm font-bold text-[#16263c]">
                  Cronograma de Etapas &amp; Linha Temporal
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {fmtShort(computed.projectStartDate)} ➔ {fmtShort(computed.projectFinishDate)}
                </span>
              </div>

              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2 px-2">Etapa / Atividade</th>
                    <th className="py-2 px-2 w-20 text-right">Início</th>
                    <th className="py-2 px-2 w-20 text-right">Fim (ETA)</th>
                    <th className="py-2 px-2 w-12 text-right">Avanço</th>
                    <th className="py-2 px-2 w-36">Linha Temporal</th>
                  </tr>
                </thead>
                <tbody>
                  {tasks.map((t) => {
                    const sMs = new Date(t.startDate).getTime();
                    const eMs = new Date(t.finishDate).getTime();
                    const leftPct = Math.max(
                      0,
                      Math.min(96, ((sMs - timelineBounds.startMs) / timelineBounds.spanMs) * 100)
                    );
                    const rawWidthPct = ((eMs - sMs) / timelineBounds.spanMs) * 100;
                    const widthPct = t.isMilestone
                      ? 3
                      : Math.max(4, Math.min(100 - leftPct, rawWidthPct));

                    return (
                      <tr
                        key={t.uid}
                        className={`border-b border-slate-100 ${
                          t.isSummary ? 'bg-slate-50 font-semibold text-[#16263c]' : 'text-slate-700'
                        }`}
                      >
                        <td className={`py-1.5 px-2 ${t.isSummary ? '' : 'pl-5'}`}>
                          <div className="flex items-center gap-1.5">
                            {!t.isSummary &&
                              (t.percentComplete >= 100 ? (
                                <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                              ) : (
                                <Clock size={11} className="text-slate-400 shrink-0" />
                              ))}
                            <span>{t.name}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                          {fmtShort(t.startDate)}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-slate-800 font-medium whitespace-nowrap">
                          {fmtShort(t.finishDate)}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums whitespace-nowrap">
                          {t.percentComplete}%
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="relative h-3 bg-slate-100 rounded-xs overflow-hidden">
                            <div
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`absolute top-0.5 bottom-0.5 rounded-xs ${
                                t.isSummary
                                  ? 'bg-[#16263c]'
                                  : t.percentComplete >= 100
                                    ? 'bg-emerald-600'
                                    : t.isCritical
                                      ? 'bg-[#b94f22]'
                                      : 'bg-[#3e83b8]'
                              }`}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Internal Cost Breakdown (Only shown in "Completo (c/ Custos)" mode) */}
            {audience === 'interno' && (
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <h3 className="text-sm font-bold text-[#16263c]">
                    Controlo Financeiro — Orçado vs. Real (Uso Interno)
                  </h3>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Câmbio ref.: {project.exchangeRateUsdMzn.toFixed(2)} MZN/USD
                  </span>
                </div>

                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-2">Categoria de Custo</th>
                      <th className="py-2 px-2 text-right">Orçado (USD)</th>
                      <th className="py-2 px-2 text-right">Real Pago (USD)</th>
                      <th className="py-2 px-2 text-right">Desvio (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((cat) => {
                      const row = costByCategory[cat];
                      const base = row.baseline || row.planned;
                      const diff = row.actual - base;
                      return (
                        <tr key={cat} className="border-b border-slate-100 text-slate-700">
                          <td className="py-1.5 px-2">{COST_CATEGORY_LABELS[cat]}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums">{fmtUsd(base)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums font-medium">
                            {fmtUsd(row.actual)}
                          </td>
                          <td
                            className={`py-1.5 px-2 text-right tabular-nums font-semibold ${
                              diff > 0 ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {diff > 0 ? `+${fmtUsd(diff)}` : fmtUsd(diff)}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-50 font-bold text-[#16263c]">
                      <td className="py-2 px-2">Total do Processo</td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {fmtUsd(computed.budgetBaselineUSD)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {fmtUsd(computed.actualSpentUSD)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right tabular-nums ${
                          computed.costVarianceUSD > 0 ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {computed.costVarianceUSD > 0
                          ? `+${fmtUsd(computed.costVarianceUSD)}`
                          : fmtUsd(computed.costVarianceUSD)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* Import Document Checklist */}
            <div className="space-y-2.5 pt-2">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h3 className="text-sm font-bold text-[#16263c]">
                  Estado da Documentação de Importação
                </h3>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {computed.docsValidated} de {computed.docsTotal} validados
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-[11px]">
                {project.documents.map((doc) => {
                  const st = DOC_STATUS_TEXT[doc.status] || DOC_STATUS_TEXT.pendente;
                  return (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-2 py-1 border-b border-slate-100"
                    >
                      <div className="min-w-0">
                        <span className="text-slate-800 font-medium">{doc.name}</span>
                        {doc.referenceCode && (
                          <span className="text-slate-400 font-mono ml-1.5">
                            ({doc.referenceCode})
                          </span>
                        )}
                      </div>
                      <span className={`shrink-0 ${st.cls}`}>{st.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[10px] text-slate-500">
              <div>
                <strong className="text-[#16263c]">PRIMEWAY INVEST &amp; LOGÍSTICA</strong> · +258 84 291 4655 · comercial@primewayinvest.com
              </div>
              <div>Documento gerado automaticamente pelo Portal PrimeWay</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
