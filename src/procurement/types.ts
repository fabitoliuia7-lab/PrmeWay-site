export type ProcurementModality = 'maritimo_fcl' | 'grupagem_lcl' | 'aereo' | 'viatura';

export type ProcurementProjectStatus =
  | 'planeamento'
  | 'em_execucao'
  | 'em_risco'
  | 'alfandega'
  | 'concluido'
  | 'pausado';

export type ProcurementPhase =
  | 'comercial_pagamento'
  | 'producao_inspecao'
  | 'embarque_transito'
  | 'alfandega_porto'
  | 'entrega_encerramento';

export type KanbanStatus = 'por_iniciar' | 'em_execucao' | 'bloqueado' | 'concluido';

export type ProcurementDocStatus = 'pendente' | 'recebido' | 'validado' | 'nao_aplicavel';

export type CostCategory =
  | 'mercadoria_fob'
  | 'frete_seguro'
  | 'alfandega_impostos'
  | 'porto_terminal'
  | 'logistica_local'
  | 'honorarios_primeway'
  | 'outros';

export interface ProcurementTask {
  uid: number;
  id: number;
  name: string;
  outlineLevel: number; // 1 = Phase Summary, 2 = Task / Milestone
  parentUid: number | null;
  phase: ProcurementPhase;
  durationDays: number; // Working days (or calendar days if calUid = 'cal-transito-24x7')
  percentComplete: number; // 0..100
  isMilestone?: boolean;
  kanbanStatus?: KanbanStatus;
  owner: string;
  calUid?: string; // 'cal-china-mz' | 'cal-transito-24x7'
  // PERT 3-point estimation in days
  pertOptDays?: number;
  pertExpDays?: number;
  pertPessDays?: number;
  // Financial tracking (USD)
  costCategory?: CostCategory;
  plannedCostUSD: number;
  actualCostUSD: number;
  // Baseline 0 snapshot
  baselineStart?: string | null;
  baselineFinish?: string | null;
  baselineDurationDays?: number | null;
  baselineCostUSD?: number | null;
  // Constraints & deadlines
  constraintType?: number; // 0=ASAP, 4=SNET, 2=MSO
  constraintDate?: string | null;
  deadline?: string | null;
  notes?: string;
}

export interface ProcurementLink {
  uid: number;
  predUid: number;
  succUid: number;
  type: 0 | 1 | 2 | 3; // 0=FF, 1=FS, 2=SF, 3=SS
  lagDays: number;
}

export interface ProcurementDocumentCheck {
  id: string;
  name: string;
  phase: ProcurementPhase;
  required: boolean;
  status: ProcurementDocStatus;
  referenceCode?: string;
  fileUrl?: string;
  updatedAt?: string;
  notes?: string;
}

export interface ProcurementProject {
  id: string;
  code: string; // e.g., PW-PRJ-2026-001
  name: string;
  modality: ProcurementModality;
  status: ProcurementProjectStatus;
  // Links to PrimeWay ecosystem
  proposalId?: string | null;
  proposalNumber?: string | null;
  clientId?: string | null;
  crmClientId?: string | null;
  clientName: string;
  clientCompany: string;
  supplierName?: string;
  incoterm: string;
  loadingPort: string;
  destinationPort: string;
  containerOrBl?: string;
  trackingCode?: string;
  exchangeRateUsdMzn: number;
  // Dates
  startDate: string; // YYYY-MM-DD
  targetDeliveryDate?: string; // Client promised deadline YYYY-MM-DD
  baselineLockedAt?: string | null;
  // Core schedule & checklist payload
  tasks: ProcurementTask[];
  links: ProcurementLink[];
  documents: ProcurementDocumentCheck[];
  notes?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComputedProcurementTask extends ProcurementTask {
  outlineNumber: string;
  isSummary: boolean;
  startDate: string; // ISO
  finishDate: string; // ISO
  isCritical: boolean;
  totalSlackDays: number;
  freeSlackDays: number;
  finishVarianceDays: number; // + means delayed vs baseline
  costVarianceUSD: number; // actual - baseline (positive = overrun)
  pertExpectedDays: number;
  pertStdDevDays: number;
  deadlineMissed: boolean;
  startDriverReason: string;
  effectiveKanbanStatus: KanbanStatus;
}

export interface ComputedProcurementProject {
  project: ProcurementProject;
  tasks: ComputedProcurementTask[];
  links: ProcurementLink[];
  scheduleErrors: { code: string; message: string }[];
  projectStartDate: string;
  projectFinishDate: string;
  baselineFinishDate: string | null;
  totalDurationDays: number;
  overallProgressPct: number;
  criticalTaskCount: number;
  delayedDaysVsBaseline: number;
  deadlineAtRisk: boolean;
  daysUntilDeadline: number | null;
  // Financial summary (USD)
  budgetBaselineUSD: number;
  plannedTotalUSD: number;
  actualSpentUSD: number;
  costVarianceUSD: number; // actual - budgetBaseline (or planned)
  evm: {
    bcws: number;
    bcwp: number;
    acwp: number;
    spi: number;
    cpi: number;
    eac: number;
  };
  pertSummary: {
    expectedCriticalDays: number;
    stdDevDays: number;
    p84Days: number;
    p95Days: number;
  };
  docsTotal: number;
  docsValidated: number;
  docsCompletionPct: number;
  costByCategory: Record<CostCategory, { baseline: number; planned: number; actual: number }>;
}

export const MODALITY_META: Record<ProcurementModality, { label: string; short: string; defaultDays: number }> = {
  maritimo_fcl: { label: 'Marítimo Contentor FCL', short: 'FCL', defaultDays: 72 },
  grupagem_lcl: { label: 'Grupagem Marítima LCL', short: 'LCL', defaultDays: 62 },
  aereo: { label: 'Importação Aérea Expressa', short: 'Aéreo', defaultDays: 22 },
  viatura: { label: 'Importação de Viatura', short: 'Viatura', defaultDays: 68 },
};

export const PROJECT_STATUS_META: Record<ProcurementProjectStatus, { label: string; tone: string }> = {
  planeamento: { label: 'Planeamento', tone: 'text-slate-700 bg-slate-100' },
  em_execucao: { label: 'Em Execução', tone: 'text-sky-800 bg-sky-50' },
  em_risco: { label: 'Em Risco / Atraso', tone: 'text-red-800 bg-red-50' },
  alfandega: { label: 'Em Alfândega (DU)', tone: 'text-amber-900 bg-amber-50' },
  concluido: { label: 'Concluído', tone: 'text-emerald-800 bg-emerald-50' },
  pausado: { label: 'Pausado', tone: 'text-slate-600 bg-slate-100' },
};

export const PHASE_META: Record<ProcurementPhase, { label: string; short: string; accent: string }> = {
  comercial_pagamento: { label: '1. Comercial & Pagamento', short: 'Comercial', accent: '#16263c' },
  producao_inspecao: { label: '2. Produção & Controlo QC', short: 'Produção/QC', accent: '#3e83b8' },
  embarque_transito: { label: '3. Embarque & Trânsito', short: 'Trânsito', accent: '#0f766e' },
  alfandega_porto: { label: '4. Alfândega & Porto (MZ)', short: 'Alfândega', accent: '#b94f22' },
  entrega_encerramento: { label: '5. Entrega & Encerramento', short: 'Entrega', accent: '#15803d' },
};

export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  mercadoria_fob: 'Mercadoria (FOB / Fábrica)',
  frete_seguro: 'Frete Internacional & Seguro',
  alfandega_impostos: 'Alfândegas (DA + Sobretaxa + ICE + IVA)',
  porto_terminal: 'Porto, Terminal, Kudumba & MCNET',
  logistica_local: 'Transporte Terrestre (Inland) & Despachante',
  honorarios_primeway: 'Honorários & Agenciamento PrimeWay',
  outros: 'Outros Custos Operacionais',
};
