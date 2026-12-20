import { auth, db } from '../firebase';
import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
} from 'firebase/firestore';
import type {
  ProcurementDocumentCheck,
  ProcurementLink,
  ProcurementModality,
  ProcurementProject,
  ProcurementProjectStatus,
  ProcurementTask,
} from './types';
import { createProcurementProjectFromTemplate } from './templates';

export const PROCUREMENT_PROJECTS_COLLECTION = 'procurement_projects';
const LOCAL_STORAGE_KEY = 'primeway_procurement_projects_v1';

const VALID_MODALITIES: ProcurementModality[] = ['maritimo_fcl', 'grupagem_lcl', 'aereo', 'viatura'];
const VALID_STATUSES: ProcurementProjectStatus[] = [
  'planeamento',
  'em_execucao',
  'em_risco',
  'alfandega',
  'concluido',
  'pausado',
];

function trimStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function safeNonNeg(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : fallback;
}

function handleProcurementFirestoreError(error: unknown, operationType: string, path: string): never {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
    },
  };
  console.error('Firestore Error (Procurement):', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function sanitizeProcurementProject(project: ProcurementProject): ProcurementProject {
  const now = new Date().toISOString();
  const safeId = trimStr(project.id, 128).replace(/[^a-zA-Z0-9_-]/g, '') || `PRJ-${Date.now()}`;
  const modality: ProcurementModality = VALID_MODALITIES.includes(project.modality)
    ? project.modality
    : 'maritimo_fcl';
  const status: ProcurementProjectStatus = VALID_STATUSES.includes(project.status)
    ? project.status
    : 'em_execucao';

  const tasks: ProcurementTask[] = (project.tasks || []).slice(0, 120).map((t, idx) => {
    const cleanTask: ProcurementTask = {
      uid: Number.isFinite(Number(t.uid)) ? Number(t.uid) : idx + 1,
      id: idx + 1,
      name: trimStr(t.name, 240) || `Atividade ${idx + 1}`,
      outlineLevel: t.outlineLevel === 1 ? 1 : 2,
      parentUid: t.parentUid != null && Number.isFinite(Number(t.parentUid)) ? Number(t.parentUid) : null,
      phase: t.phase || 'comercial_pagamento',
      durationDays: safeNonNeg(t.durationDays, 0),
      percentComplete: Math.min(100, Math.max(0, Math.round(Number(t.percentComplete) || 0))),
      isMilestone: Boolean(t.isMilestone),
      owner: trimStr(t.owner, 120),
      calUid: t.calUid === 'cal-transito-24x7' ? 'cal-transito-24x7' : 'cal-china-mz',
      plannedCostUSD: safeNonNeg(t.plannedCostUSD, 0),
      actualCostUSD: safeNonNeg(t.actualCostUSD, 0),
    };
    if (t.kanbanStatus) cleanTask.kanbanStatus = t.kanbanStatus;
    if (t.pertOptDays != null) cleanTask.pertOptDays = safeNonNeg(t.pertOptDays, cleanTask.durationDays);
    if (t.pertExpDays != null) cleanTask.pertExpDays = safeNonNeg(t.pertExpDays, cleanTask.durationDays);
    if (t.pertPessDays != null) cleanTask.pertPessDays = safeNonNeg(t.pertPessDays, cleanTask.durationDays);
    if (t.costCategory) cleanTask.costCategory = t.costCategory;
    if (t.baselineStart) cleanTask.baselineStart = trimStr(t.baselineStart, 40);
    if (t.baselineFinish) cleanTask.baselineFinish = trimStr(t.baselineFinish, 40);
    if (t.baselineDurationDays != null) cleanTask.baselineDurationDays = safeNonNeg(t.baselineDurationDays, 0);
    if (t.baselineCostUSD != null) cleanTask.baselineCostUSD = safeNonNeg(t.baselineCostUSD, 0);
    if (t.constraintType != null) cleanTask.constraintType = Number(t.constraintType) || 0;
    if (t.constraintDate) cleanTask.constraintDate = trimStr(t.constraintDate, 40);
    if (t.deadline) cleanTask.deadline = trimStr(t.deadline, 40);
    if (t.notes) cleanTask.notes = trimStr(t.notes, 1000);
    return cleanTask;
  });

  const links: ProcurementLink[] = (project.links || []).slice(0, 200).map((l, idx) => ({
    uid: Number.isFinite(Number(l.uid)) ? Number(l.uid) : idx + 1,
    predUid: Number(l.predUid) || 0,
    succUid: Number(l.succUid) || 0,
    type: ([0, 1, 2, 3].includes(Number(l.type)) ? Number(l.type) : 1) as 0 | 1 | 2 | 3,
    lagDays: Number.isFinite(Number(l.lagDays)) ? Number(l.lagDays) : 0,
  }));

  const documents: ProcurementDocumentCheck[] = (project.documents || []).slice(0, 50).map((d, idx) => {
    const docItem: ProcurementDocumentCheck = {
      id: trimStr(d.id, 64) || `DOC-${idx + 1}`,
      name: trimStr(d.name, 220) || `Documento ${idx + 1}`,
      phase: d.phase || 'comercial_pagamento',
      required: Boolean(d.required),
      status: ['pendente', 'recebido', 'validado', 'nao_aplicavel'].includes(d.status)
        ? d.status
        : 'pendente',
    };
    if (d.referenceCode) docItem.referenceCode = trimStr(d.referenceCode, 120);
    if (d.fileUrl) docItem.fileUrl = trimStr(d.fileUrl, 1000);
    if (d.updatedAt) docItem.updatedAt = trimStr(d.updatedAt, 32);
    if (d.notes) docItem.notes = trimStr(d.notes, 500);
    return docItem;
  });

  const sanitized: ProcurementProject = {
    id: safeId,
    code: trimStr(project.code, 64) || `PW-PRJ-${new Date().getFullYear()}-001`,
    name: trimStr(project.name, 300) || 'Operação de Procurement PrimeWay',
    modality,
    status,
    proposalId: project.proposalId ? trimStr(project.proposalId, 128) : null,
    proposalNumber: project.proposalNumber ? trimStr(project.proposalNumber, 64) : null,
    clientId: project.clientId ? trimStr(project.clientId, 128) : null,
    crmClientId: project.crmClientId ? trimStr(project.crmClientId, 128) : null,
    clientName: trimStr(project.clientName, 200) || 'Cliente',
    clientCompany: trimStr(project.clientCompany, 300) || trimStr(project.clientName, 200) || 'Cliente',
    supplierName: trimStr(project.supplierName, 300),
    incoterm: trimStr(project.incoterm, 24) || 'CIF',
    loadingPort: trimStr(project.loadingPort, 150) || 'Guangzhou / Ningbo',
    destinationPort: trimStr(project.destinationPort, 150) || 'Porto de Maputo',
    containerOrBl: trimStr(project.containerOrBl, 120),
    trackingCode: trimStr(project.trackingCode, 64),
    exchangeRateUsdMzn: Number(project.exchangeRateUsdMzn) > 0 ? Number(project.exchangeRateUsdMzn) : 64,
    startDate: trimStr(project.startDate, 32) || now.slice(0, 10),
    targetDeliveryDate: trimStr(project.targetDeliveryDate, 32),
    baselineLockedAt: project.baselineLockedAt ? trimStr(project.baselineLockedAt, 64) : null,
    tasks,
    links,
    documents,
    notes: trimStr(project.notes, 4000),
    createdBy: trimStr(project.createdBy, 254) || auth.currentUser?.email || 'PrimeWay Admin',
    createdAt: trimStr(project.createdAt, 64) || now,
    updatedAt: now,
  };

  return sanitized;
}

export function createSeedProcurementProjects(): ProcurementProject[] {
  const start = new Date();
  start.setDate(start.getDate() - 18);
  const startStr = start.toISOString().slice(0, 10);
  const target = new Date(start);
  target.setDate(target.getDate() + 72);

  const sample = createProcurementProjectFromTemplate({
    id: 'PRJ-DEMO-001',
    code: `PW-PRJ-${new Date().getFullYear()}-001`,
    name: 'Importação Contentor 20ft — Rolamentos & Peças Industriais',
    modality: 'maritimo_fcl',
    clientName: 'Carlos Machel',
    clientCompany: 'MozIndústria & Manutenção Lda',
    supplierName: 'Ningbo Precision Bearing Co., Ltd.',
    incoterm: 'CIF',
    loadingPort: 'Ningbo Port, China',
    destinationPort: 'Porto de Maputo (DP World)',
    exchangeRateUsdMzn: 64,
    startDate: startStr,
    targetDeliveryDate: target.toISOString().slice(0, 10),
    budget: {
      fobUSD: 16000,
      freightInsuranceUSD: 2560,
      customsTaxesUSD: 4050,
      localClearanceUSD: 1250,
      serviceFeeUSD: 850,
    },
    notes: 'Projecto demonstrativo com calendário China–Moçambique e cálculo CPM/PERT activo.',
  });

  // Simulate realistic in-progress execution
  sample.tasks = sample.tasks.map((t) => {
    if (t.uid === 101) return { ...t, percentComplete: 100, actualCostUSD: 850, kanbanStatus: 'concluido' };
    if (t.uid === 102) return { ...t, percentComplete: 100, actualCostUSD: 4800, kanbanStatus: 'concluido' };
    if (t.uid === 201) return { ...t, percentComplete: 65, durationDays: 20, kanbanStatus: 'em_execucao' };
    return t;
  });
  sample.documents = sample.documents.map((d) => {
    if (d.id === 'DOC-PI') return { ...d, status: 'validado', referenceCode: 'PI-NB-2026-884', updatedAt: startStr };
    if (d.id === 'DOC-SWIFT') return { ...d, status: 'validado', referenceCode: 'TT-BIM-30PCT', updatedAt: startStr };
    return d;
  });

  return [sample];
}

export function loadLocalProcurementProjects(): ProcurementProject[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createSeedProcurementProjects();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return createSeedProcurementProjects();
    return parsed;
  } catch {
    return createSeedProcurementProjects();
  }
}

export function saveLocalProcurementProjects(projects: ProcurementProject[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // Ignore localStorage quota issues
  }
}

export async function loadProcurementProjectsFromFirestore(): Promise<ProcurementProject[]> {
  try {
    const q = query(
      collection(db, PROCUREMENT_PROJECTS_COLLECTION),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as ProcurementProject), id: d.id }));
  } catch (error) {
    handleProcurementFirestoreError(error, 'list', PROCUREMENT_PROJECTS_COLLECTION);
  }
}

export async function saveProcurementProjectToFirestore(
  project: ProcurementProject
): Promise<ProcurementProject> {
  const sanitized = sanitizeProcurementProject(project);
  const path = `${PROCUREMENT_PROJECTS_COLLECTION}/${sanitized.id}`;
  try {
    await setDoc(doc(db, PROCUREMENT_PROJECTS_COLLECTION, sanitized.id), sanitized);
    return sanitized;
  } catch (error) {
    handleProcurementFirestoreError(error, 'write', path);
  }
}

export async function deleteProcurementProjectFromFirestore(projectId: string): Promise<void> {
  const path = `${PROCUREMENT_PROJECTS_COLLECTION}/${projectId}`;
  try {
    await deleteDoc(doc(db, PROCUREMENT_PROJECTS_COLLECTION, projectId));
  } catch (error) {
    handleProcurementFirestoreError(error, 'delete', path);
  }
}
