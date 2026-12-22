import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GanttChartSquare,
  Kanban,
  MessageSquareText,
  Plus,
  Save,
  Search,
  Trash2,
  AlertTriangle,
  X,
  FileCheck2,
  Ship,
  RefreshCw,
  ExternalLink,
  Share2,
  Loader2,
  ClipboardCheck,
} from 'lucide-react';
import type { CommercialProposal, ProductItem, SourcingClient, Supplier, SupplierContact } from '../../sourcing/types';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import {
  MODALITY_META,
  PROJECT_STATUS_META,
  type ProcurementModality,
  type ProcurementProject,
  type ProcurementProjectStatus,
} from '../types';
import {
  applyPertDurations,
  computeProcurementSchedule,
  exportProjectToMsProjectXml,
  lockProjectBaseline,
} from '../schedulerBridge';
import {
  buildProjectExcelCsv,
  buildProjectIcsCalendar,
  buildWhatsAppStatusSummary,
  triggerTextFileDownload,
} from '../exporters';
import {
  createProcurementProjectFromProposal,
  createProcurementProjectFromTemplate,
} from '../templates';
import {
  findLinkedSaleForProject,
  syncProcurementProjectToErpAndTracking,
  type LinkedSaleSummary,
} from '../erpSync';
import { ProcurementGanttView } from './ProcurementGanttView';
import { ProcurementKanbanView } from './ProcurementKanbanView';
import { ProcurementCostDocsView } from './ProcurementCostDocsView';
import { ProcurementReportPdfModal } from './ProcurementReportPdfModal';
import { PurchaseOrderPdfModal } from './PurchaseOrderPdfModal';

interface ProcurementProjectsViewProps {
  projects: ProcurementProject[];
  proposals: CommercialProposal[];
  products?: ProductItem[];
  clients: SourcingClient[];
  suppliers: Supplier[];
  contacts?: SupplierContact[];
  defaultExchangeRate?: number;
  initialProjectId?: string | null;
  onConsumeInitialProjectId?: () => void;
  onOpenErpSale?: (saleId?: string) => void;
  onSaveProject: (project: ProcurementProject) => void;
  onDeleteProject: (projectId: string) => void;
}

type WorkspaceTab = 'gantt' | 'kanban' | 'custos';

function formatIsoDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' });
}

function generateProjectCode(projects: ProcurementProject[]): string {
  const year = new Date().getFullYear();
  const seq = projects.length + 1;
  return `PW-PRJ-${year}-${String(seq).padStart(3, '0')}`;
}

export const ProcurementProjectsView: React.FC<ProcurementProjectsViewProps> = ({
  projects,
  proposals,
  products = [],
  clients,
  suppliers,
  contacts = [],
  defaultExchangeRate = 64,
  initialProjectId,
  onConsumeInitialProjectId,
  onOpenErpSale,
  onSaveProject,
  onDeleteProject,
}) => {
  const { confirm, toastSuccess, toastInfo, toastError } = useUiFeedback();
  const [selectedId, setSelectedId] = useState<string | null>(initialProjectId || null);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('gantt');

  // Portfolio filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [modalityFilter, setModalityFilter] = useState<string>('todos');

  // Local working draft for the open project (debounced persistence to respect Firestore write quota)
  const [draftProject, setDraftProject] = useState<ProcurementProject | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const debounceRef = useRef<number | null>(null);

  // Export menu, PDF, Purchase Order & ERP sync state
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showPoModal, setShowPoModal] = useState(false);
  const [linkedSale, setLinkedSale] = useState<LinkedSaleSummary | null>(null);
  const [syncingErp, setSyncingErp] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showExportMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showExportMenu]);

  // Create modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createSource, setCreateSource] = useState<'proposal' | 'template'>('proposal');
  const [selectedProposalId, setSelectedProposalId] = useState<string>('');
  const [newModality, setNewModality] = useState<ProcurementModality>('maritimo_fcl');
  const [newName, setNewName] = useState('');
  const [newClientCompany, setNewClientCompany] = useState('');
  const [newClientName, setNewClientName] = useState('');
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newLoadingPort, setNewLoadingPort] = useState('Ningbo / Guangzhou');
  const [newDestinationPort, setNewDestinationPort] = useState('Porto de Maputo');
  const [newStartDate, setNewStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [newTargetDate, setNewTargetDate] = useState('');
  const [newFobUSD, setNewFobUSD] = useState<number>(15000);

  useEffect(() => {
    if (initialProjectId) {
      setSelectedId(initialProjectId);
      onConsumeInitialProjectId?.();
    }
  }, [initialProjectId, onConsumeInitialProjectId]);

  const selectedFromStore = useMemo(
    () => projects.find((p) => p.id === selectedId) || null,
    [projects, selectedId]
  );

  useEffect(() => {
    if (selectedFromStore) {
      setDraftProject(selectedFromStore);
      setHasUnsavedChanges(false);
      void findLinkedSaleForProject(selectedFromStore)
        .then((sale) => setLinkedSale(sale))
        .catch(() => setLinkedSale(null));
    } else {
      setDraftProject(null);
      setHasUnsavedChanges(false);
      setLinkedSale(null);
    }
  }, [selectedFromStore?.id]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const handleDraftChange = (next: ProcurementProject) => {
    setDraftProject(next);
    setHasUnsavedChanges(true);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      onSaveProject(next);
      setHasUnsavedChanges(false);
    }, 1500);
  };

  const handleExplicitSave = () => {
    if (!draftProject) return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    onSaveProject(draftProject);
    setHasUnsavedChanges(false);
    toastSuccess(`Projecto ${draftProject.code} guardado.`);
  };

  // Compute all portfolio schedules (fast in-memory CPM)
  const computedList = useMemo(
    () => projects.map((p) => computeProcurementSchedule(p)),
    [projects]
  );

  const filteredPortfolio = useMemo(() => {
    const q = search.trim().toLowerCase();
    return computedList.filter(({ project }) => {
      if (statusFilter !== 'todos' && project.status !== statusFilter) return false;
      if (modalityFilter !== 'todos' && project.modality !== modalityFilter) return false;
      if (!q) return true;
      return (
        project.code.toLowerCase().includes(q) ||
        project.name.toLowerCase().includes(q) ||
        project.clientCompany.toLowerCase().includes(q) ||
        project.clientName.toLowerCase().includes(q) ||
        (project.proposalNumber || '').toLowerCase().includes(q) ||
        (project.containerOrBl || '').toLowerCase().includes(q)
      );
    });
  }, [computedList, search, statusFilter, modalityFilter]);

  const portfolioMetrics = useMemo(() => {
    const active = computedList.filter((c) => c.project.status !== 'concluido').length;
    const atRisk = computedList.filter(
      (c) => c.deadlineAtRisk || c.delayedDaysVsBaseline > 0 || c.project.status === 'em_risco'
    ).length;
    const totalBudget = computedList.reduce((s, c) => s + c.budgetBaselineUSD, 0);
    const totalActual = computedList.reduce((s, c) => s + c.actualSpentUSD, 0);
    return { active, atRisk, totalBudget, totalActual };
  }, [computedList]);

  const activeComputed = useMemo(
    () => (draftProject ? computeProcurementSchedule(draftProject) : null),
    [draftProject]
  );

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const id = `PRJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const code = generateProjectCode(projects);

    let created: ProcurementProject;
    if (createSource === 'proposal' && selectedProposalId) {
      const proposal = proposals.find((p) => p.id === selectedProposalId);
      if (!proposal) return;
      created = createProcurementProjectFromProposal({
        id,
        code,
        proposal,
        modality: newModality,
        supplierName: newSupplierName.trim(),
        startDate: newStartDate,
      });
    } else {
      if (!newName.trim() || !newClientCompany.trim()) return;
      created = createProcurementProjectFromTemplate({
        id,
        code,
        name: newName.trim(),
        modality: newModality,
        clientCompany: newClientCompany.trim(),
        clientName: newClientName.trim() || newClientCompany.trim(),
        supplierName: newSupplierName.trim(),
        loadingPort: newLoadingPort.trim() || 'Guangzhou / Ningbo',
        destinationPort: newDestinationPort.trim() || 'Porto de Maputo',
        exchangeRateUsdMzn: defaultExchangeRate,
        startDate: newStartDate,
        targetDeliveryDate: newTargetDate,
        budget: { fobUSD: Math.max(0, Number(newFobUSD) || 0) },
      });
    }

    onSaveProject(created);
    setShowCreateModal(false);
    setSelectedId(created.id);
    setDraftProject(created);
    setWorkspaceTab('gantt');
    toastSuccess(`Projecto ${created.code} criado com cronograma CPM/PERT e Baseline 0 fixada.`);
  };

  const handleDeleteCurrentProject = async () => {
    if (!draftProject) return;
    const ok = await confirm({
      title: 'Eliminar Projecto de Procurement',
      message: `Tem a certeza que pretende eliminar o projecto ${draftProject.code} (${draftProject.name})? Esta acção não pode ser desfeita.`,
      confirmLabel: 'Eliminar Projecto',
      tone: 'danger',
    });
    if (!ok) return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    onDeleteProject(draftProject.id);
    setSelectedId(null);
    setDraftProject(null);
    toastInfo(`Projecto ${draftProject.code} eliminado.`);
  };

  const handleExportExcelCsv = () => {
    if (!activeComputed) return;
    const csv = buildProjectExcelCsv(activeComputed);
    const safeCode = activeComputed.project.code.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    triggerTextFileDownload(csv, `${safeCode}_cronograma_custos.csv`, 'text/csv;charset=utf-8');
    setShowExportMenu(false);
    toastSuccess('Folha de Cálculo Excel (.csv) transferida com cronograma, custos e documentos.');
  };

  const handleCopyWhatsAppSummary = async (includeInternalCosts = false) => {
    if (!activeComputed) return;
    const text = buildWhatsAppStatusSummary(activeComputed, includeInternalCosts);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setShowExportMenu(false);
    toastSuccess(
      includeInternalCosts
        ? 'Resumo interno (com custos) copiado — pronto a colar no WhatsApp.'
        : 'Resumo para cliente copiado — pronto a colar no WhatsApp.'
    );
  };

  const handleExportCalendarIcs = () => {
    if (!activeComputed) return;
    const ics = buildProjectIcsCalendar(activeComputed);
    const safeCode = activeComputed.project.code.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    triggerTextFileDownload(ics, `${safeCode}_marcos.ics`, 'text/calendar;charset=utf-8');
    setShowExportMenu(false);
    toastSuccess('Calendário (.ics) transferido — abra para importar no Google Calendar ou Outlook.');
  };

  const handleExportMsProjectXml = () => {
    if (!draftProject) return;
    const xml = exportProjectToMsProjectXml(draftProject);
    const safeCode = draftProject.code.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase();
    triggerTextFileDownload(xml, `${safeCode}_cronograma.xml`, 'application/xml;charset=utf-8');
    setShowExportMenu(false);
    toastSuccess('Ficheiro MSPDI XML exportado (compatível com Microsoft Project).');
  };

  // =========================================================================
  // PROJECT DETAIL WORKSPACE
  // =========================================================================
  if (draftProject && activeComputed) {
    const statusInfo = PROJECT_STATUS_META[draftProject.status] || PROJECT_STATUS_META.em_execucao;

    return (
      <div className="space-y-5">
        {/* Top Breadcrumb & Primary Action Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => {
                    if (hasUnsavedChanges) handleExplicitSave();
                    setSelectedId(null);
                  }}
                  className="inline-flex items-center gap-1 text-[#3e83b8] hover:text-[#16263c] font-semibold cursor-pointer"
                >
                  <ArrowLeft size={14} />
                  <span>Projectos</span>
                </button>
                <span aria-hidden="true">/</span>
                <span className="font-mono font-semibold text-slate-700">{draftProject.code}</span>
                <span aria-hidden="true">·</span>
                <span>{MODALITY_META[draftProject.modality]?.label}</span>
                {draftProject.proposalNumber && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Proposta {draftProject.proposalNumber}</span>
                  </>
                )}
              </div>
              <h2 className="text-lg font-bold text-[#16263c] truncate">{draftProject.name}</h2>
              <p className="text-xs text-slate-500">
                {draftProject.clientCompany}
                {draftProject.supplierName ? ` · Fornecedor: ${draftProject.supplierName}` : ''} ·{' '}
                {draftProject.loadingPort} → {draftProject.destinationPort} ({draftProject.incoterm})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Sync Procurement -> ERP Sale & Public Client Tracking */}
              <button
                type="button"
                disabled={syncingErp}
                onClick={async () => {
                  if (!activeComputed || !draftProject) return;
                  setSyncingErp(true);
                  try {
                    const res = await syncProcurementProjectToErpAndTracking(activeComputed);
                    const updated: ProcurementProject = {
                      ...draftProject,
                      trackingCode: res.trackingCode,
                      crmClientId: res.crmClientId || draftProject.crmClientId || null,
                      updatedAt: new Date().toISOString(),
                    };
                    setDraftProject(updated);
                    onSaveProject(updated);
                    setHasUnsavedChanges(false);
                    setLinkedSale({
                      id: res.saleId,
                      title: updated.name,
                      status: res.stageCode,
                      trackingCode: res.trackingCode,
                      containerOrBl: updated.containerOrBl,
                      etd: res.etd,
                      eta: res.eta,
                    });
                    toastSuccess(
                      res.createdNewSale
                        ? `Operação ERP e Rastreio Público (${res.trackingCode}) criados e sincronizados (${res.stageLabel}).`
                        : `ERP e Rastreio Público (${res.trackingCode}) actualizados para "${res.stageLabel}".`
                    );
                  } catch (err) {
                    console.error('Erro ao sincronizar Procurement com ERP:', err);
                    toastError('Não foi possível sincronizar com o ERP e Rastreio Público.');
                  } finally {
                    setSyncingErp(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                title="Sincronizar etapa actual, ETD/ETA e B/L com o ERP de Vendas e o Rastreio Público do Cliente"
              >
                {syncingErp ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                <span>{linkedSale ? 'Sincronizar ERP & Rastreio' : 'Ligar ao ERP & Rastreio'}</span>
              </button>

              {linkedSale && onOpenErpSale && (
                <button
                  type="button"
                  onClick={() => onOpenErpSale(linkedSale.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#16263c] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  title="Abrir esta operação no módulo ERP / Vendas"
                >
                  <ExternalLink size={13} className="text-[#3e83b8]" />
                  <span>Ver no ERP</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowPoModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#16263c] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="Gerar Purchase Order (PO) oficial em inglês para o fornecedor na China"
              >
                <ClipboardCheck size={14} className="text-[#b94f22]" />
                <span>PO China</span>
              </button>

              {/* Unified Beginner-Friendly Export Menu */}
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowExportMenu((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download size={14} />
                  <span>Exportar</span>
                  <ChevronDown size={13} className={`transition-transform ${showExportMenu ? 'rotate-180' : ''}`} />
                </button>

                {showExportMenu && (
                  <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40 text-left">
                    <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                      Partilha Fácil (Equipa, Cliente &amp; Fábrica)
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowExportMenu(false);
                        setShowPdfModal(true);
                      }}
                      className="w-full px-3 py-2 flex items-start gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                    >
                      <FileText size={15} className="text-[#b94f22] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">Relatório PDF (PrimeWay)</div>
                        <div className="text-[11px] text-slate-500">
                          Pré-visualizar e enviar versão Cliente ou Interna
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowExportMenu(false);
                        setShowPoModal(true);
                      }}
                      className="w-full px-3 py-2 flex items-start gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                    >
                      <ClipboardCheck size={15} className="text-[#16263c] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">Ordem de Compra China (PO · EN)</div>
                        <div className="text-[11px] text-slate-500">
                          Purchase Order em inglês pronta para o fornecedor
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsAppSummary(false)}
                      className="w-full px-3 py-2 flex items-start gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                    >
                      <MessageSquareText size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">Copiar Resumo WhatsApp</div>
                        <div className="text-[11px] text-slate-500">
                          Texto pronto a colar para o cliente (sem custos)
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportExcelCsv}
                      className="w-full px-3 py-2 flex items-start gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                    >
                      <FileSpreadsheet size={15} className="text-[#3e83b8] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-800">Folha de Cálculo Excel (.csv)</div>
                        <div className="text-[11px] text-slate-500">
                          Cronograma, custos e documentos para Excel / Sheets
                        </div>
                      </div>
                    </button>

                    <div className="my-1 border-t border-slate-100" />
                    <div className="px-3 py-1 text-[11px] font-semibold text-slate-400">
                      Outros Formatos
                    </div>

                    <button
                      type="button"
                      onClick={handleExportCalendarIcs}
                      className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer text-xs text-slate-700"
                    >
                      <Calendar size={14} className="text-slate-500 shrink-0" />
                      <span>Datas no Calendário (.ics)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsAppSummary(true)}
                      className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer text-xs text-slate-700"
                    >
                      <MessageSquareText size={14} className="text-slate-500 shrink-0" />
                      <span>WhatsApp Interno (com custos)</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportMsProjectXml}
                      className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-50 transition-colors text-left cursor-pointer text-xs text-slate-500"
                    >
                      <Download size={14} className="text-slate-400 shrink-0" />
                      <span>Microsoft Project (.xml)</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleExplicitSave}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  hasUnsavedChanges
                    ? 'bg-[#b94f22] hover:bg-[#9c401a] text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <Save size={14} />
                <span>{hasUnsavedChanges ? 'Guardar Alterações' : 'Guardado'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteCurrentProject()}
                className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                title="Eliminar projecto"
                aria-label="Eliminar projecto"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>

          {/* Operational Metadata Controls Row */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Estado Operacional</label>
              <select
                value={draftProject.status}
                onChange={(e) =>
                  handleDraftChange({
                    ...draftProject,
                    status: e.target.value as ProcurementProjectStatus,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className={`w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold ${statusInfo.tone}`}
              >
                {(Object.keys(PROJECT_STATUS_META) as ProcurementProjectStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {PROJECT_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Início da Operação</label>
              <input
                type="date"
                value={draftProject.startDate}
                onChange={(e) =>
                  handleDraftChange({
                    ...draftProject,
                    startDate: e.target.value || draftProject.startDate,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Prazo Prometido (Cliente)</label>
              <input
                type="date"
                value={draftProject.targetDeliveryDate || ''}
                onChange={(e) =>
                  handleDraftChange({
                    ...draftProject,
                    targetDeliveryDate: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">B/L, AWB ou Contentor</label>
              <input
                type="text"
                value={draftProject.containerOrBl || ''}
                onChange={(e) =>
                  handleDraftChange({
                    ...draftProject,
                    containerOrBl: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                placeholder="Ex.: MSCU4829104"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Código Rastreio PrimeWay</label>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={draftProject.trackingCode || ''}
                  onChange={(e) =>
                    handleDraftChange({
                      ...draftProject,
                      trackingCode: e.target.value,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  placeholder="PW-2026-..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                />
                {draftProject.trackingCode && (
                  <button
                    type="button"
                    onClick={async () => {
                      const code = draftProject.trackingCode!.trim().toUpperCase();
                      const url = `${window.location.origin}/?track=${encodeURIComponent(code)}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        toastSuccess(`Link público de rastreio (${code}) copiado para enviar ao cliente.`);
                      } catch {
                        toastInfo(url);
                      }
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 text-[#3e83b8] hover:bg-slate-50 shrink-0 cursor-pointer"
                    title="Copiar link público de rastreio para enviar ao cliente"
                  >
                    <Share2 size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 4-Column Project Executive KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <p className="text-[11px] text-slate-500">ETA Calculada (CPM)</p>
              <p className="text-base font-bold text-[#16263c] tabular-nums mt-0.5">
                {formatIsoDate(activeComputed.projectFinishDate)}
              </p>
              <p
                className={`text-[11px] mt-0.5 tabular-nums ${
                  activeComputed.deadlineAtRisk || activeComputed.delayedDaysVsBaseline > 0
                    ? 'text-[#b94f22] font-semibold'
                    : 'text-emerald-700'
                }`}
              >
                {activeComputed.deadlineAtRisk
                  ? 'Ultrapassa prazo do cliente'
                  : activeComputed.delayedDaysVsBaseline > 0
                    ? `+${activeComputed.delayedDaysVsBaseline}d vs. Baseline 0`
                    : `${activeComputed.totalDurationDays} dias corridos`}
              </p>
            </div>

            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <p className="text-[11px] text-slate-500">Avanço Global</p>
              <p className="text-base font-bold text-[#16263c] tabular-nums mt-0.5">
                {activeComputed.overallProgressPct}%
              </p>
              <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden mt-1.5">
                <div
                  style={{ width: `${activeComputed.overallProgressPct}%` }}
                  className="h-full bg-[#3e83b8]"
                />
              </div>
            </div>

            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <p className="text-[11px] text-slate-500">Orçamento vs. Real (USD)</p>
              <p className="text-base font-bold text-[#16263c] tabular-nums mt-0.5">
                ${activeComputed.actualSpentUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}{' '}
                <span className="text-xs font-normal text-slate-500">
                  / ${activeComputed.budgetBaselineUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </span>
              </p>
              <p
                className={`text-[11px] mt-0.5 tabular-nums ${
                  activeComputed.costVarianceUSD > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
                }`}
              >
                {activeComputed.costVarianceUSD > 0
                  ? `Desvio +$${activeComputed.costVarianceUSD.toLocaleString('en-US')}`
                  : `CPI ${activeComputed.evm.cpi.toFixed(2)} · SPI ${activeComputed.evm.spi.toFixed(2)}`}
              </p>
            </div>

            <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200/70">
              <p className="text-[11px] text-slate-500">Documentação de Importação</p>
              <p className="text-base font-bold text-[#16263c] tabular-nums mt-0.5">
                {activeComputed.docsValidated}/{activeComputed.docsTotal}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({activeComputed.docsCompletionPct}%)
                </span>
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {activeComputed.criticalTaskCount} etapas no caminho crítico
              </p>
            </div>
          </div>

          {/* Segmented View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setWorkspaceTab('gantt')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceTab === 'gantt'
                    ? 'bg-white text-[#16263c] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <GanttChartSquare size={14} />
                <span>Cronograma & Gantt</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('kanban')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceTab === 'kanban'
                    ? 'bg-white text-[#16263c] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Kanban size={14} />
                <span>Quadro Kanban</span>
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('custos')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  workspaceTab === 'custos'
                    ? 'bg-white text-[#16263c] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet size={14} />
                <span>Custos & Documentos</span>
              </button>
            </div>
          </div>
        </div>

        {/* Active View Content */}
        {workspaceTab === 'gantt' && (
          <ProcurementGanttView
            computed={activeComputed}
            onChangeProject={handleDraftChange}
            onLockBaseline={() => {
              const locked = lockProjectBaseline(draftProject);
              handleDraftChange(locked);
              toastSuccess('Baseline 0 actualizada com as datas e custos actuais.');
            }}
            onApplyPert={() => {
              const applied = applyPertDurations(draftProject);
              handleDraftChange(applied);
              toastSuccess('Durações actualizadas com a estimativa ponderada PERT (O + 4M + P) / 6.');
            }}
          />
        )}

        {workspaceTab === 'kanban' && (
          <ProcurementKanbanView
            computed={activeComputed}
            onChangeProject={handleDraftChange}
          />
        )}

        {workspaceTab === 'custos' && (
          <ProcurementCostDocsView
            computed={activeComputed}
            onChangeProject={handleDraftChange}
          />
        )}

        {/* Branded PrimeWay PDF / Print Report Modal */}
        <ProcurementReportPdfModal
          isOpen={showPdfModal}
          computed={activeComputed}
          onClose={() => setShowPdfModal(false)}
        />

        {/* English Purchase Order (PO) PDF Modal for China Supplier */}
        <PurchaseOrderPdfModal
          isOpen={showPoModal}
          onClose={() => setShowPoModal(false)}
          project={draftProject}
          proposal={proposals.find((p) => p.id === draftProject.proposalId) || null}
          products={products}
          suppliers={suppliers}
          contacts={contacts}
        />
      </div>
    );
  }

  // =========================================================================
  // PORTFOLIO OVERVIEW (ALL PROCUREMENT PROJECTS)
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#16263c] flex items-center gap-2">
            <FolderKanban size={20} className="text-[#b94f22]" />
            Gestão de Projectos de Procurement
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Controlo operacional pós-proposta (China → Moçambique) com motor CPM, caminho crítico, estimativa PERT, Baseline 0 e checklist documental.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateSource(proposals.length > 0 ? 'proposal' : 'template');
            setSelectedProposalId(proposals[0]?.id || '');
            setShowCreateModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus size={15} />
          <span>Novo Projecto</span>
        </button>
      </div>

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Operações Activas</p>
          <p className="text-2xl font-bold text-[#16263c] tabular-nums mt-1">{portfolioMetrics.active}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{projects.length} projectos no total</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Em Risco / Atraso vs. Baseline</p>
          <p
            className={`text-2xl font-bold tabular-nums mt-1 ${
              portfolioMetrics.atRisk > 0 ? 'text-[#b94f22]' : 'text-emerald-700'
            }`}
          >
            {portfolioMetrics.atRisk}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Monitorização automática CPM</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Carteira Orçada (Baseline)</p>
          <p className="text-2xl font-bold text-[#16263c] tabular-nums mt-1">
            ${portfolioMetrics.totalBudget.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">FOB + Frete + Alfândegas + Local</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Executado / Pago (USD)</p>
          <p className="text-2xl font-bold text-[#3e83b8] tabular-nums mt-1">
            ${portfolioMetrics.totalActual.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {portfolioMetrics.totalBudget > 0
              ? `${Math.round((portfolioMetrics.totalActual / portfolioMetrics.totalBudget) * 100)}% desembolsado`
              : 'Sem pagamentos registados'}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por código, cliente, proposta ou B/L..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-[#3e83b8]"
          />
        </div>

        <select
          value={modalityFilter}
          onChange={(e) => setModalityFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="todos">Todas Modalidades</option>
          {(Object.keys(MODALITY_META) as ProcurementModality[]).map((m) => (
            <option key={m} value={m}>
              {MODALITY_META[m].label}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="todos">Todos Estados</option>
          {(Object.keys(PROJECT_STATUS_META) as ProcurementProjectStatus[]).map((st) => (
            <option key={st} value={st}>
              {PROJECT_STATUS_META[st].label}
            </option>
          ))}
        </select>
      </div>

      {/* Portfolio Table */}
      {filteredPortfolio.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Ship size={28} className="mx-auto text-slate-300" />
          <h3 className="text-sm font-bold text-slate-800">Nenhum projecto encontrado</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Converta uma Proposta Comercial aprovada em Projecto de Procurement ou inicie a partir de um modelo FCL, LCL, Aéreo ou Viatura.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus size={14} />
            <span>Criar Primeiro Projecto</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="px-4 py-3">Projecto & Cliente</th>
                  <th className="px-3 py-3">Modalidade / Rota</th>
                  <th className="px-3 py-3">Estado</th>
                  <th className="px-3 py-3 text-right">Avanço</th>
                  <th className="px-3 py-3 text-right">ETA (CPM)</th>
                  <th className="px-3 py-3 text-right">Docs</th>
                  <th className="px-4 py-3 text-right">Real / Orçado</th>
                </tr>
              </thead>
              <tbody>
                {filteredPortfolio.map((c) => {
                  const p = c.project;
                  const statusInfo = PROJECT_STATUS_META[p.status] || PROJECT_STATUS_META.em_execucao;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className="border-b border-slate-100 hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3.5 max-w-[300px]">
                        <div className="text-[11px] text-slate-500 font-mono">
                          {p.code}
                          {p.proposalNumber ? ` · ${p.proposalNumber}` : ''}
                        </div>
                        <div className="font-semibold text-[#16263c] truncate mt-0.5">{p.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {p.clientCompany}
                          {p.containerOrBl ? ` · B/L ${p.containerOrBl}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-slate-600">
                        <div className="font-medium text-slate-800">{MODALITY_META[p.modality]?.short}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                          {p.loadingPort} → {p.destinationPort}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${statusInfo.tone}`}>
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums w-28">
                        <div className="font-semibold text-slate-800">{c.overallProgressPct}%</div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                          <div
                            style={{ width: `${c.overallProgressPct}%` }}
                            className="h-full bg-[#3e83b8]"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-800">{formatIsoDate(c.projectFinishDate)}</div>
                        {c.deadlineAtRisk ? (
                          <div className="text-[11px] text-red-700 font-semibold inline-flex items-center gap-1">
                            <AlertTriangle size={11} /> Prazo em risco
                          </div>
                        ) : c.delayedDaysVsBaseline > 0 ? (
                          <div className="text-[11px] text-[#b94f22] font-semibold">
                            +{c.delayedDaysVsBaseline}d atraso
                          </div>
                        ) : (
                          <div className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 size={11} /> No prazo
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                        {c.docsValidated}/{c.docsTotal}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          ${c.actualSpentUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          de ${c.budgetBaselineUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Project Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#16263c]">Novo Projecto de Procurement</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Gera automaticamente o cronograma CPM/PERT, dependências e checklist documental.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="p-5 space-y-4 text-xs">
              {/* Source Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCreateSource('proposal')}
                  className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    createSource === 'proposal'
                      ? 'bg-white text-[#16263c] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileCheck2 size={14} />
                  <span>A partir de Proposta ({proposals.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreateSource('template')}
                  className={`py-2 px-3 rounded-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    createSource === 'template'
                      ? 'bg-white text-[#16263c] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar size={14} />
                  <span>Modelo PrimeWay</span>
                </button>
              </div>

              {createSource === 'proposal' ? (
                <div className="space-y-3">
                  {proposals.length === 0 ? (
                    <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-slate-600">
                      Ainda não existem Propostas Comerciais guardadas. Use o separador{' '}
                      <strong>Modelo PrimeWay</strong> para criar manualmente.
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Seleccionar Proposta Comercial
                        </label>
                        <select
                          required
                          value={selectedProposalId}
                          onChange={(e) => setSelectedProposalId(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                        >
                          <option value="">Escolha uma proposta...</option>
                          {proposals.map((prop) => (
                            <option key={prop.id} value={prop.id}>
                              {prop.proposalNumber} · {prop.clientCompany || prop.clientName} — $
                              {prop.grandTotalUSD.toLocaleString('en-US', { maximumFractionDigits: 0 })} ({prop.status})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Modalidade Logística
                          </label>
                          <select
                            value={newModality}
                            onChange={(e) => setNewModality(e.target.value as ProcurementModality)}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                          >
                            {(Object.keys(MODALITY_META) as ProcurementModality[]).map((m) => (
                              <option key={m} value={m}>
                                {MODALITY_META[m].label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Data de Arranque
                          </label>
                          <input
                            type="date"
                            value={newStartDate}
                            onChange={(e) => setNewStartDate(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Fornecedor Principal (Opcional)
                        </label>
                        <input
                          type="text"
                          list="pw-suppliers-datalist"
                          value={newSupplierName}
                          onChange={(e) => setNewSupplierName(e.target.value)}
                          placeholder="Ex.: Guangzhou Machinery Co., Ltd."
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                        />
                        <datalist id="pw-suppliers-datalist">
                          {suppliers.map((s) => (
                            <option key={s.id} value={s.companyName} />
                          ))}
                        </datalist>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nome da Operação / Projecto *
                    </label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Ex.: Importação Contentor 40HC — Equipamento Solar"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Empresa / Cliente *
                    </label>
                    <input
                      type="text"
                      required
                      list="pw-clients-datalist"
                      value={newClientCompany}
                      onChange={(e) => setNewClientCompany(e.target.value)}
                      placeholder="Nome da empresa"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    />
                    <datalist id="pw-clients-datalist">
                      {clients.map((c) => (
                        <option key={c.id} value={c.company || c.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Contacto do Cliente
                    </label>
                    <input
                      type="text"
                      value={newClientName}
                      onChange={(e) => setNewClientName(e.target.value)}
                      placeholder="Nome do responsável"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Modalidade Logística
                    </label>
                    <select
                      value={newModality}
                      onChange={(e) => setNewModality(e.target.value as ProcurementModality)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                    >
                      {(Object.keys(MODALITY_META) as ProcurementModality[]).map((m) => (
                        <option key={m} value={m}>
                          {MODALITY_META[m].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Valor FOB Estimado (USD)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={newFobUSD}
                      onChange={(e) => setNewFobUSD(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Porto Origem</label>
                    <input
                      type="text"
                      value={newLoadingPort}
                      onChange={(e) => setNewLoadingPort(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Porto Destino</label>
                    <input
                      type="text"
                      value={newDestinationPort}
                      onChange={(e) => setNewDestinationPort(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data de Início</label>
                    <input
                      type="date"
                      value={newStartDate}
                      onChange={(e) => setNewStartDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Prazo Prometido (Opcional)
                    </label>
                    <input
                      type="date"
                      value={newTargetDate}
                      onChange={(e) => setNewTargetDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs tabular-nums"
                    />
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={createSource === 'proposal' && !selectedProposalId}
                  className="px-4 py-2 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Criar Projecto & Fixar Baseline 0
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
