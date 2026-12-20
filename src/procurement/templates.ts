import type { CommercialProposal } from '../sourcing/types';
import type { SchedulerCalendarConfig } from './scheduler';
import type {
  ProcurementDocumentCheck,
  ProcurementLink,
  ProcurementModality,
  ProcurementProject,
  ProcurementTask,
} from './types';
import { lockProjectBaseline } from './schedulerBridge';

export const PRIMEWAY_CALENDARS: SchedulerCalendarConfig[] = [
  {
    calUid: 'cal-china-mz',
    name: 'Calendário Operacional China–Moçambique (Seg–Sex)',
    workingDays: [1, 2, 3, 4, 5],
    shifts: [
      [8 * 60, 12 * 60],
      [13 * 60, 17 * 60],
    ],
    exceptions: [
      // Feriados Moçambique & China (2026 / 2027)
      { date: '2026-01-01', working: false, name: 'Ano Novo' },
      { date: '2026-02-03', working: false, name: 'Dia dos Heróis Moçambicanos' },
      { date: '2026-02-17', working: false, name: 'Ano Novo Chinês (Início)' },
      { date: '2026-02-18', working: false, name: 'Ano Novo Chinês' },
      { date: '2026-02-19', working: false, name: 'Ano Novo Chinês' },
      { date: '2026-02-20', working: false, name: 'Ano Novo Chinês' },
      { date: '2026-04-07', working: false, name: 'Dia da Mulher Moçambicana' },
      { date: '2026-05-01', working: false, name: 'Dia do Trabalhador' },
      { date: '2026-06-25', working: false, name: 'Dia da Independência (MZ)' },
      { date: '2026-09-07', working: false, name: 'Dia da Vitória (MZ)' },
      { date: '2026-09-25', working: false, name: 'Dia das Forças Armadas (MZ)' },
      { date: '2026-10-01', working: false, name: 'Golden Week China' },
      { date: '2026-10-02', working: false, name: 'Golden Week China' },
      { date: '2026-10-04', working: false, name: 'Dia da Paz (MZ)' },
      { date: '2026-12-25', working: false, name: 'Dia da Família' },
      { date: '2027-01-01', working: false, name: 'Ano Novo' },
      { date: '2027-02-03', working: false, name: 'Dia dos Heróis Moçambicanos' },
      { date: '2027-02-06', working: false, name: 'Ano Novo Chinês' },
      { date: '2027-02-08', working: false, name: 'Ano Novo Chinês' },
      { date: '2027-02-09', working: false, name: 'Ano Novo Chinês' },
      { date: '2027-02-10', working: false, name: 'Ano Novo Chinês' },
    ],
  },
  {
    calUid: 'cal-transito-24x7',
    name: 'Trânsito Marítimo / Aéreo Contínuo (7 dias/semana)',
    workingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: [
      [8 * 60, 12 * 60],
      [13 * 60, 17 * 60],
    ],
    exceptions: [],
  },
];

interface BudgetSeeds {
  fobUSD?: number;
  freightInsuranceUSD?: number;
  customsTaxesUSD?: number;
  localClearanceUSD?: number;
  serviceFeeUSD?: number;
}

function buildStandardDocuments(modality: ProcurementModality): ProcurementDocumentCheck[] {
  const isAir = modality === 'aereo';
  const isVehicle = modality === 'viatura';
  return [
    {
      id: 'DOC-PI',
      name: 'Factura Proforma (PI) Assinada pelo Fornecedor',
      phase: 'comercial_pagamento',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-SWIFT',
      name: 'Comprovativo de Transferência Bancária / Sinal (TT / Swift)',
      phase: 'comercial_pagamento',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-QC',
      name: 'Relatório de Inspecção Pré-Embarque (QC & Fotos/Vídeos)',
      phase: 'producao_inspecao',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-CI',
      name: 'Commercial Invoice (Factura Comercial Definitiva)',
      phase: 'embarque_transito',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-PL',
      name: 'Packing List (Lista de Embalagem / Pesos e CBM)',
      phase: 'embarque_transito',
      required: !isVehicle,
      status: 'pendente',
    },
    {
      id: 'DOC-BL',
      name: isAir ? 'Air Waybill (AWB) — Conhecimento Aéreo' : 'Bill of Lading (B/L) Original / Telex Release',
      phase: 'embarque_transito',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-CO',
      name: isVehicle ? 'Certificado de Inspecção JEVIC / Export Certificate' : 'Certificado de Origem / Inspecção (Intertek / CO)',
      phase: 'embarque_transito',
      required: isVehicle,
      status: 'pendente',
    },
    {
      id: 'DOC-DU',
      name: 'Declaração Única (DU / MCNET JUE) & Liquidação AT',
      phase: 'alfandega_porto',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-KUD',
      name: isAir ? 'Autorização de Saída Aeroporto / Terminal Carga' : 'Scanner Kudumba & Delivery Order (D.O.)',
      phase: 'alfandega_porto',
      required: true,
      status: 'pendente',
    },
    {
      id: 'DOC-POD',
      name: 'Guia de Entrega Assinada (POD) & Fecho Financeiro',
      phase: 'entrega_encerramento',
      required: true,
      status: 'pendente',
    },
  ];
}

export function buildTemplateSchedule(
  modality: ProcurementModality,
  budget: BudgetSeeds = {}
): { tasks: ProcurementTask[]; links: ProcurementLink[]; documents: ProcurementDocumentCheck[] } {
  const fob = Math.max(0, Number(budget.fobUSD ?? 12000));
  const depositFob = Number((fob * 0.3).toFixed(2));
  const balanceFob = Number((fob * 0.7).toFixed(2));
  const freight = Math.max(0, Number(budget.freightInsuranceUSD ?? (modality === 'aereo' ? 1450 : modality === 'maritimo_fcl' ? 3200 : 1200)));
  const customs = Math.max(0, Number(budget.customsTaxesUSD ?? Number((fob * 0.32).toFixed(2))));
  const localClearance = Math.max(0, Number(budget.localClearanceUSD ?? (modality === 'maritimo_fcl' ? 1100 : 480)));
  const serviceFee = Math.max(0, Number(budget.serviceFeeUSD ?? 650));

  const isAir = modality === 'aereo';
  const isFcl = modality === 'maritimo_fcl';
  const isVehicle = modality === 'viatura';

  const prodDays = isAir ? 6 : isVehicle ? 8 : isFcl ? 18 : 12;
  const transitDays = isAir ? 5 : isVehicle ? 36 : isFcl ? 38 : 34;
  const customsDays = isAir ? 3 : isFcl ? 7 : 5;

  const tasks: ProcurementTask[] = [
    // Phase 1
    {
      uid: 100,
      id: 1,
      name: '1. Comercial & Pagamento Inicial',
      outlineLevel: 1,
      parentUid: null,
      phase: 'comercial_pagamento',
      durationDays: 1,
      percentComplete: 0,
      owner: 'Comercial PrimeWay',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 101,
      id: 2,
      name: 'Aprovação da Proposta & Emissão da Factura Proforma (PI)',
      outlineLevel: 2,
      parentUid: 100,
      phase: 'comercial_pagamento',
      durationDays: 2,
      pertOptDays: 1,
      pertExpDays: 2,
      pertPessDays: 4,
      percentComplete: 0,
      owner: 'Comercial PrimeWay',
      calUid: 'cal-china-mz',
      costCategory: 'honorarios_primeway',
      plannedCostUSD: serviceFee,
      actualCostUSD: 0,
    },
    {
      uid: 102,
      id: 3,
      name: 'Pagamento do Sinal (30% FOB) ao Fornecedor',
      outlineLevel: 2,
      parentUid: 100,
      phase: 'comercial_pagamento',
      durationDays: 3,
      pertOptDays: 2,
      pertExpDays: 3,
      pertPessDays: 6,
      percentComplete: 0,
      owner: 'Financeiro PrimeWay',
      calUid: 'cal-china-mz',
      costCategory: 'mercadoria_fob',
      plannedCostUSD: depositFob,
      actualCostUSD: 0,
    },

    // Phase 2
    {
      uid: 200,
      id: 4,
      name: isVehicle ? '2. Compra, Inspecção & Documentação Origem' : '2. Produção em Fábrica & Controlo de Qualidade (QC)',
      outlineLevel: 1,
      parentUid: null,
      phase: 'producao_inspecao',
      durationDays: 1,
      percentComplete: 0,
      owner: 'Sourcing China',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 201,
      id: 5,
      name: isVehicle ? 'Aquisição, Inspecção JEVIC & Export Certificate' : 'Produção e Embalagem de Exportação na Fábrica',
      outlineLevel: 2,
      parentUid: 200,
      phase: 'producao_inspecao',
      durationDays: prodDays,
      pertOptDays: Math.max(2, Math.round(prodDays * 0.75)),
      pertExpDays: prodDays,
      pertPessDays: Math.round(prodDays * 1.45),
      percentComplete: 0,
      owner: 'Sourcing China',
      calUid: 'cal-china-mz',
      costCategory: 'outros',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 202,
      id: 6,
      name: 'Inspecção Pré-Embarque (QC), Fotos & Conferência de CBM/Peso',
      outlineLevel: 2,
      parentUid: 200,
      phase: 'producao_inspecao',
      durationDays: 2,
      pertOptDays: 1,
      pertExpDays: 2,
      pertPessDays: 4,
      percentComplete: 0,
      owner: 'Agente QC China',
      calUid: 'cal-china-mz',
      costCategory: 'outros',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 203,
      id: 7,
      name: 'Liquidação do Saldo (70% FOB) & Liberação na Fábrica',
      outlineLevel: 2,
      parentUid: 200,
      phase: 'producao_inspecao',
      durationDays: 2,
      pertOptDays: 1,
      pertExpDays: 2,
      pertPessDays: 5,
      percentComplete: 0,
      owner: 'Financeiro PrimeWay',
      calUid: 'cal-china-mz',
      costCategory: 'mercadoria_fob',
      plannedCostUSD: balanceFob,
      actualCostUSD: 0,
    },

    // Phase 3
    {
      uid: 300,
      id: 8,
      name: isAir ? '3. Embarque & Trânsito Aéreo' : '3. Reserva Marítima, Embarque & Trânsito',
      outlineLevel: 1,
      parentUid: null,
      phase: 'embarque_transito',
      durationDays: 1,
      percentComplete: 0,
      owner: 'Operações Logísticas',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 301,
      id: 9,
      name: isAir
        ? 'Receção no Armazém Aéreo, Consolidação & Emissão AWB'
        : isFcl
          ? 'Booking de Contentor FCL, Estufagem & Despacho Exportação China'
          : 'Receção no Armazém de Grupagem, Consolidação & Emissão B/L',
      outlineLevel: 2,
      parentUid: 300,
      phase: 'embarque_transito',
      durationDays: isAir ? 2 : 4,
      pertOptDays: isAir ? 1 : 3,
      pertExpDays: isAir ? 2 : 4,
      pertPessDays: isAir ? 4 : 8,
      percentComplete: 0,
      owner: 'Operações Logísticas',
      calUid: 'cal-china-mz',
      costCategory: 'frete_seguro',
      plannedCostUSD: freight,
      actualCostUSD: 0,
    },
    {
      uid: 302,
      id: 10,
      name: isAir ? 'Voo Internacional (ETD → ETA Maputo)' : 'Trânsito Marítimo Internacional (ETD → ETA Porto MZ)',
      outlineLevel: 2,
      parentUid: 300,
      phase: 'embarque_transito',
      durationDays: transitDays,
      pertOptDays: Math.max(3, Math.round(transitDays * 0.85)),
      pertExpDays: transitDays,
      pertPessDays: Math.round(transitDays * 1.25),
      percentComplete: 0,
      owner: 'Linha Marítima / Transitário',
      calUid: 'cal-transito-24x7',
      costCategory: 'frete_seguro',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 303,
      id: 11,
      name: isAir ? 'Marco: Chegada ao Aeroporto de Maputo' : 'Marco: Atracagem / Chegada ao Porto de Destino',
      outlineLevel: 2,
      parentUid: 300,
      phase: 'embarque_transito',
      durationDays: 0,
      pertOptDays: 0,
      pertExpDays: 0,
      pertPessDays: 0,
      percentComplete: 0,
      isMilestone: true,
      owner: 'Operações Logísticas',
      calUid: 'cal-transito-24x7',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },

    // Phase 4
    {
      uid: 400,
      id: 12,
      name: '4. Desembaraço Aduaneiro (DU) & Porto Moçambique',
      outlineLevel: 1,
      parentUid: null,
      phase: 'alfandega_porto',
      durationDays: 1,
      percentComplete: 0,
      owner: 'Despachante Oficial',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 401,
      id: 13,
      name: 'Submissão JUE/MCNET, Liquidação DU (DA + Sobretaxa + ICE + IVA)',
      outlineLevel: 2,
      parentUid: 400,
      phase: 'alfandega_porto',
      durationDays: customsDays,
      pertOptDays: Math.max(2, customsDays - 2),
      pertExpDays: customsDays,
      pertPessDays: customsDays + 5,
      percentComplete: 0,
      owner: 'Despachante Oficial',
      calUid: 'cal-china-mz',
      costCategory: 'alfandega_impostos',
      plannedCostUSD: customs,
      actualCostUSD: 0,
    },
    {
      uid: 402,
      id: 14,
      name: isAir ? 'Liberação Terminal de Carga Aérea & Taxas Locais' : 'Delivery Order (D.O.), Scanner Kudumba & Taxas Portuárias (THC)',
      outlineLevel: 2,
      parentUid: 400,
      phase: 'alfandega_porto',
      durationDays: isAir ? 1 : 3,
      pertOptDays: 1,
      pertExpDays: isAir ? 1 : 3,
      pertPessDays: isAir ? 3 : 6,
      percentComplete: 0,
      owner: 'Operações Maputo',
      calUid: 'cal-china-mz',
      costCategory: 'porto_terminal',
      plannedCostUSD: Number((localClearance * 0.55).toFixed(2)),
      actualCostUSD: 0,
    },

    // Phase 5
    {
      uid: 500,
      id: 15,
      name: '5. Entrega Final & Fecho da Operação',
      outlineLevel: 1,
      parentUid: null,
      phase: 'entrega_encerramento',
      durationDays: 1,
      percentComplete: 0,
      owner: 'Operações Maputo',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
    {
      uid: 501,
      id: 16,
      name: isVehicle ? 'Levantamento, Entrega ao Cliente & Apoio Matrícula' : 'Transporte Terrestre (Inland) & Entrega no Armazém do Cliente',
      outlineLevel: 2,
      parentUid: 500,
      phase: 'entrega_encerramento',
      durationDays: 2,
      pertOptDays: 1,
      pertExpDays: 2,
      pertPessDays: 4,
      percentComplete: 0,
      owner: 'Logística Terrestre',
      calUid: 'cal-china-mz',
      costCategory: 'logistica_local',
      plannedCostUSD: Number((localClearance * 0.45).toFixed(2)),
      actualCostUSD: 0,
    },
    {
      uid: 502,
      id: 17,
      name: 'Marco: Guia de Entrega (POD) & Reconciliação de Margem',
      outlineLevel: 2,
      parentUid: 500,
      phase: 'entrega_encerramento',
      durationDays: 0,
      pertOptDays: 0,
      pertExpDays: 0,
      pertPessDays: 0,
      percentComplete: 0,
      isMilestone: true,
      owner: 'Direcção Financeira',
      calUid: 'cal-china-mz',
      plannedCostUSD: 0,
      actualCostUSD: 0,
    },
  ];

  // Realistic China -> MZ dependency links (FS=1, SS=3)
  const links: ProcurementLink[] = [
    { uid: 1, predUid: 101, succUid: 102, type: 1, lagDays: 0 }, // PI -> Deposit
    { uid: 2, predUid: 102, succUid: 201, type: 1, lagDays: 0 }, // Deposit -> Production
    { uid: 3, predUid: 201, succUid: 202, type: 1, lagDays: 0 }, // Production -> QC
    { uid: 4, predUid: 202, succUid: 203, type: 1, lagDays: 0 }, // QC -> Balance 70%
    { uid: 5, predUid: 203, succUid: 301, type: 1, lagDays: 0 }, // Balance -> Export Booking
    { uid: 6, predUid: 301, succUid: 302, type: 1, lagDays: 0 }, // Booking -> Transit
    { uid: 7, predUid: 302, succUid: 303, type: 1, lagDays: 0 }, // Transit -> Arrival Milestone
    { uid: 8, predUid: 303, succUid: 401, type: 1, lagDays: 0 }, // Arrival -> Customs DU
    { uid: 9, predUid: 401, succUid: 402, type: 1, lagDays: 0 }, // DU -> Port Release / Kudumba
    { uid: 10, predUid: 402, succUid: 501, type: 1, lagDays: 0 }, // Port Release -> Inland Delivery
    { uid: 11, predUid: 501, succUid: 502, type: 1, lagDays: 0 }, // Delivery -> POD Milestone
  ];

  return {
    tasks,
    links,
    documents: buildStandardDocuments(modality),
  };
}

export function createProcurementProjectFromTemplate(params: {
  id: string;
  code: string;
  name: string;
  modality: ProcurementModality;
  clientName: string;
  clientCompany: string;
  supplierName?: string;
  incoterm?: string;
  loadingPort?: string;
  destinationPort?: string;
  exchangeRateUsdMzn?: number;
  startDate?: string;
  targetDeliveryDate?: string;
  budget?: BudgetSeeds;
  notes?: string;
  createdBy?: string;
}): ProcurementProject {
  const now = new Date().toISOString();
  const startDate = params.startDate || now.slice(0, 10);
  const { tasks, links, documents } = buildTemplateSchedule(params.modality, params.budget);

  const draft: ProcurementProject = {
    id: params.id,
    code: params.code,
    name: params.name,
    modality: params.modality,
    status: 'em_execucao',
    proposalId: null,
    proposalNumber: null,
    clientId: null,
    crmClientId: null,
    clientName: params.clientName,
    clientCompany: params.clientCompany || params.clientName,
    supplierName: params.supplierName || '',
    incoterm: params.incoterm || 'CIF',
    loadingPort: params.loadingPort || 'Ningbo / Guangzhou',
    destinationPort: params.destinationPort || 'Porto de Maputo',
    containerOrBl: '',
    trackingCode: '',
    exchangeRateUsdMzn: params.exchangeRateUsdMzn || 64,
    startDate,
    targetDeliveryDate: params.targetDeliveryDate || '',
    baselineLockedAt: null,
    tasks,
    links,
    documents,
    notes: params.notes || '',
    createdBy: params.createdBy || 'PrimeWay Admin',
    createdAt: now,
    updatedAt: now,
  };

  return lockProjectBaseline(draft);
}

export function createProcurementProjectFromProposal(params: {
  id: string;
  code: string;
  proposal: CommercialProposal;
  modality: ProcurementModality;
  supplierName?: string;
  startDate?: string;
  createdBy?: string;
}): ProcurementProject {
  const { proposal, modality } = params;
  const now = new Date().toISOString();
  const startDate = params.startDate || now.slice(0, 10);

  // Target delivery date based on proposal deliveryEstimateDays if set
  let targetDeliveryDate = '';
  if (proposal.deliveryEstimateDays && proposal.deliveryEstimateDays > 0) {
    const d = new Date(`${startDate}T08:00:00Z`);
    d.setUTCDate(d.getUTCDate() + Math.round(proposal.deliveryEstimateDays));
    targetDeliveryDate = d.toISOString().slice(0, 10);
  }

  const { tasks, links, documents } = buildTemplateSchedule(modality, {
    fobUSD: proposal.subtotalMerchandiseUSD,
    freightInsuranceUSD: (proposal.freightUSD || 0) + (proposal.insuranceUSD || 0),
    customsTaxesUSD: proposal.includeCustomsTaxes ? proposal.totalCustomsTaxesUSD : 0,
    localClearanceUSD: proposal.localClearanceUSD || 0,
    serviceFeeUSD: proposal.serviceFeeUSD || 0,
  });

  // Mark PI / Proposal approval as already completed if proposal is approved
  if (proposal.status === 'aprovada') {
    const t1 = tasks.find((t) => t.uid === 101);
    if (t1) {
      t1.percentComplete = 100;
      t1.kanbanStatus = 'concluido';
    }
    const piDoc = documents.find((d) => d.id === 'DOC-PI');
    if (piDoc) {
      piDoc.status = 'validado';
      piDoc.referenceCode = proposal.proposalNumber;
      piDoc.updatedAt = now.slice(0, 10);
    }
  }

  const draft: ProcurementProject = {
    id: params.id,
    code: params.code,
    name: `${proposal.title} (${proposal.proposalNumber})`,
    modality,
    status: 'em_execucao',
    proposalId: proposal.id,
    proposalNumber: proposal.proposalNumber,
    clientId: proposal.clientId || null,
    crmClientId: proposal.crmClientId || null,
    clientName: proposal.clientName,
    clientCompany: proposal.clientCompany || proposal.clientName,
    supplierName: params.supplierName || '',
    incoterm: proposal.incoterm || 'CIF',
    loadingPort: proposal.loadingPort || 'Guangzhou / Ningbo',
    destinationPort: proposal.destinationPort || 'Porto de Maputo',
    containerOrBl: '',
    trackingCode: proposal.trackingCode || '',
    exchangeRateUsdMzn: proposal.exchangeRateUsdMzn || 64,
    startDate,
    targetDeliveryDate,
    baselineLockedAt: null,
    tasks,
    links,
    documents,
    notes: `Projecto gerado a partir da Proposta Comercial ${proposal.proposalNumber} (${proposal.items.length} ${proposal.items.length === 1 ? 'item' : 'itens'}, ${proposal.totalCbm?.toFixed(2) || '0'} m³).`,
    createdBy: params.createdBy || proposal.createdBy || 'PrimeWay Admin',
    createdAt: now,
    updatedAt: now,
  };

  return lockProjectBaseline(draft);
}

export function createProcurementProjectFromSimulation(params: {
  id: string;
  code: string;
  name: string;
  modality: ProcurementModality;
  clientName: string;
  loadingPort?: string;
  destinationPort?: string;
  exchangeRateUsdMzn: number;
  fobUSD: number;
  freightInsuranceUSD: number;
  customsTaxesUSD: number;
  localClearanceUSD: number;
  serviceFeeUSD: number;
  notes?: string;
  createdBy?: string;
}): ProcurementProject {
  const startDate = new Date().toISOString().slice(0, 10);
  const target = new Date();
  const defaultDays =
    params.modality === 'aereo'
      ? 22
      : params.modality === 'maritimo_fcl'
        ? 72
        : params.modality === 'viatura'
          ? 68
          : 62;
  target.setDate(target.getDate() + defaultDays);

  return createProcurementProjectFromTemplate({
    id: params.id,
    code: params.code,
    name: params.name,
    modality: params.modality,
    clientName: params.clientName || 'Cliente Simulador',
    clientCompany: params.clientName || 'Cliente Simulador',
    incoterm: 'CIF',
    loadingPort: params.loadingPort || 'China',
    destinationPort: params.destinationPort || 'Porto de Maputo',
    exchangeRateUsdMzn: params.exchangeRateUsdMzn || 64,
    startDate,
    targetDeliveryDate: target.toISOString().slice(0, 10),
    budget: {
      fobUSD: Math.max(0, Number(params.fobUSD) || 0),
      freightInsuranceUSD: Math.max(0, Number(params.freightInsuranceUSD) || 0),
      customsTaxesUSD: Math.max(0, Number(params.customsTaxesUSD) || 0),
      localClearanceUSD: Math.max(0, Number(params.localClearanceUSD) || 0),
      serviceFeeUSD: Math.max(0, Number(params.serviceFeeUSD) || 0),
    },
    notes: params.notes || 'Projecto criado directamente a partir do Simulador de Importação PrimeWay.',
    createdBy: params.createdBy || 'PrimeWay Admin',
  });
}

