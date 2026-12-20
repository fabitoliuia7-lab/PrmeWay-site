import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  SALE_STAGES,
  generateTrackingCode,
  syncSaleToPublicTracking,
  type SaleStageInfo,
} from '../sourcing/utils/proposalConversion';
import type { ComputedProcurementProject, ProcurementProject } from './types';
import { createProcurementProjectFromTemplate } from './templates';
import { saveProcurementProjectToFirestore } from './storage';

export interface DerivedErpLogisticsState {
  stage: SaleStageInfo;
  trackingMessage: string;
  location: string;
  etd: string;
  eta: string;
}

export interface SyncProcurementResult {
  saleId: string;
  createdNewSale: boolean;
  crmClientId: string;
  trackingCode: string;
  stageCode: SaleStageInfo['code'];
  stageLabel: string;
  trackingMessage: string;
  etd: string;
  eta: string;
}

export interface LinkedSaleSummary {
  id: string;
  title: string;
  status: string;
  trackingCode?: string;
  containerOrBl?: string;
  etd?: string;
  eta?: string;
}

function isoDateOnly(iso?: string | null): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function handleSyncFirestoreError(error: unknown, operationType: string, path: string): never {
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
  console.error('Firestore Error (Procurement-ERP Sync):', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Maps a ComputedProcurementProject's real CPM task progress and status
 * to the corresponding PrimeWay ERP Sale stage, ETD/ETA dates, and customer tracking update.
 */
export function deriveErpLogisticsState(
  computed: ComputedProcurementProject
): DerivedErpLogisticsState {
  const { project, tasks } = computed;
  const leafTasks = tasks.filter((t) => !t.isSummary);

  const byPhase = (phase: string) => leafTasks.filter((t) => t.phase === phase);
  const phaseAvg = (phase: string) => {
    const list = byPhase(phase);
    if (list.length === 0) return 0;
    return Math.round(list.reduce((s, t) => s + (t.percentComplete || 0), 0) / list.length);
  };

  const pComercial = phaseAvg('comercial_pagamento');
  const pProducao = phaseAvg('producao_inspecao');
  const pEmbarque = phaseAvg('embarque_transito');
  const pAlfandega = phaseAvg('alfandega_porto');
  const pEntrega = phaseAvg('entrega_encerramento');

  // Extract ETD (start of main transit task uid 302) and ETA (arrival milestone uid 303 or finish of 302)
  const transitTask = tasks.find((t) => t.uid === 302) || byPhase('embarque_transito')[1] || byPhase('embarque_transito')[0];
  const arrivalMilestone = tasks.find((t) => t.uid === 303) || transitTask;
  const etd = isoDateOnly(transitTask?.startDate) || isoDateOnly(project.startDate);
  const eta = isoDateOnly(arrivalMilestone?.finishDate) || isoDateOnly(computed.projectFinishDate);

  let stageCode: SaleStageInfo['code'] = 'Pending';
  let trackingMessage = '';
  let location = project.loadingPort || 'China';

  const isAir = project.modality === 'aereo';
  const originPort = project.loadingPort || 'China';
  const destPort = project.destinationPort || 'Porto de Maputo, Moçambique';

  if (project.status === 'concluido' || pEntrega >= 100 || computed.overallProgressPct >= 100) {
    stageCode = 'Delivered';
    trackingMessage = `Operação ${project.code} concluída — mercadoria desembaraçada e entregue ao cliente`;
    location = destPort;
  } else if (project.status === 'alfandega' || pAlfandega > 0 || pEntrega > 0) {
    stageCode = 'Customs';
    trackingMessage =
      pAlfandega >= 80
        ? `Desembaraço aduaneiro concluído em ${destPort} — a preparar entrega local`
        : `Carga chegada a Moçambique (${destPort}) — processo em desembaraço aduaneiro (DU)`;
    location = destPort;
  } else if (pEmbarque > 0) {
    stageCode = 'In Transit';
    const blInfo = project.containerOrBl ? ` · Ref. ${project.containerOrBl}` : '';
    trackingMessage = isAir
      ? `Carga em trânsito aéreo internacional (${originPort} ➔ ${destPort})${blInfo}`
      : `Carga embarcada em trânsito marítimo (${originPort} ➔ ${destPort})${blInfo}`;
    location = isAir ? 'Em Trânsito Aéreo Internacional' : 'Em Trânsito Marítimo Internacional';
  } else if (pProducao > 0 || pComercial >= 100) {
    stageCode = 'Purchased';
    trackingMessage =
      pProducao >= 75
        ? `Produção finalizada na origem (${originPort}) — em inspecção pré-embarque (QC)`
        : `Encomenda adjudicada e em produção / preparação na origem (${originPort})`;
    location = originPort;
  } else if (pComercial > 0) {
    stageCode = 'Negotiating';
    trackingMessage = `Factura Proforma confirmada — liquidação inicial e coordenação com fabricante`;
    location = originPort;
  } else {
    stageCode = 'Pending';
    trackingMessage = `Projecto de procurement ${project.code} iniciado e em preparação documental`;
    location = 'Maputo, Moçambique';
  }

  const stage = SALE_STAGES.find((s) => s.code === stageCode) || SALE_STAGES[0];
  return {
    stage,
    trackingMessage,
    location,
    etd,
    eta,
  };
}

/**
 * Finds an existing ERP Sale linked to a Procurement Project via trackingCode or proposalId.
 */
export async function findLinkedSaleForProject(
  project: ProcurementProject
): Promise<LinkedSaleSummary | null> {
  try {
    const salesRef = collection(db, 'sales');
    if (project.trackingCode && project.trackingCode.trim()) {
      const qByTrack = query(
        salesRef,
        where('trackingCode', '==', project.trackingCode.trim()),
        limit(5)
      );
      const snap = await getDocs(qByTrack);
      if (!snap.empty) {
        const d = snap.docs[0];
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          status: String(data.status || 'Pending'),
          trackingCode: data.trackingCode || undefined,
          containerOrBl: data.containerOrBl || undefined,
          etd: data.etd || undefined,
          eta: data.eta || undefined,
        };
      }
    }

    if (project.proposalId && project.proposalId.trim()) {
      const qByProp = query(
        salesRef,
        where('proposalId', '==', project.proposalId.trim()),
        limit(5)
      );
      const snap = await getDocs(qByProp);
      if (!snap.empty) {
        const d = snap.docs[0];
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || ''),
          status: String(data.status || 'Pending'),
          trackingCode: data.trackingCode || undefined,
          containerOrBl: data.containerOrBl || undefined,
          etd: data.etd || undefined,
          eta: data.eta || undefined,
        };
      }
    }

    return null;
  } catch (error) {
    handleSyncFirestoreError(error, 'list', 'sales');
  }
}

/**
 * Finds a Procurement Project linked to an ERP Sale (by trackingCode or proposalId).
 */
export async function findLinkedProjectForSale(params: {
  trackingCode?: string | null;
  proposalId?: string | null;
}): Promise<ProcurementProject | null> {
  try {
    const colRef = collection(db, 'procurement_projects');
    const cleanTrack = (params.trackingCode || '').trim();
    if (cleanTrack) {
      const snap = await getDocs(query(colRef, where('trackingCode', '==', cleanTrack), limit(5)));
      if (!snap.empty) {
        const d = snap.docs[0];
        return { ...(d.data() as ProcurementProject), id: d.id };
      }
    }

    const cleanProp = (params.proposalId || '').trim();
    if (cleanProp) {
      const snap = await getDocs(query(colRef, where('proposalId', '==', cleanProp), limit(5)));
      if (!snap.empty) {
        const d = snap.docs[0];
        return { ...(d.data() as ProcurementProject), id: d.id };
      }
    }

    return null;
  } catch (error) {
    handleSyncFirestoreError(error, 'list', 'procurement_projects');
  }
}

/**
 * Synchronizes a Procurement Project's progress, ETD/ETA, B/L, and status
 * with both the ERP Sale (`sales/{saleId}`) and public client tracking (`tracking/{trackingCode}`).
 * Creates the ERP Sale (and CRM client if needed) automatically if none exists yet.
 */
export async function syncProcurementProjectToErpAndTracking(
  computed: ComputedProcurementProject
): Promise<SyncProcurementResult> {
  const { project } = computed;
  const currentUser = auth.currentUser;
  const userUid = currentUser?.uid || '';
  const userEmail = currentUser?.email || '';

  const derived = deriveErpLogisticsState(computed);
  const trackingCode = (project.trackingCode || '').trim() || generateTrackingCode('PW');

  // 1. Check for existing ERP Sale
  const existingSale = await findLinkedSaleForProject({
    ...project,
    trackingCode,
  });

  let crmClientId = (project.crmClientId || '').trim();
  let saleId = existingSale?.id || '';
  let createdNewSale = false;

  if (existingSale) {
    saleId = existingSale.id;
    try {
      await updateDoc(doc(db, 'sales', saleId), {
        status: derived.stage.code,
        trackingCode: trackingCode.slice(0, 64),
        loadingPort: (project.loadingPort || 'China').slice(0, 150),
        destinationPort: (project.destinationPort || 'Porto de Maputo').slice(0, 150),
        containerOrBl: (project.containerOrBl || '').slice(0, 120),
        etd: derived.etd.slice(0, 32),
        eta: derived.eta.slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleSyncFirestoreError(error, 'update', `sales/${saleId}`);
    }
  } else {
    // Ensure CRM Client exists before creating the ERP Sale
    if (!crmClientId) {
      crmClientId = crypto.randomUUID();
      try {
        await setDoc(doc(db, 'clients', crmClientId), {
          name: (project.clientName || project.clientCompany || 'Cliente').slice(0, 200),
          company: (project.clientCompany || project.clientName || '').slice(0, 300),
          email: '',
          phone: '',
          nuit: '',
          city: 'Maputo',
          sector: 'Importação / Procurement',
          status: 'Ativo',
          ...(project.clientId ? { sourcingClientId: project.clientId.slice(0, 128) } : {}),
          ownerId: userUid,
          userEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleSyncFirestoreError(error, 'create', `clients/${crmClientId}`);
      }
    }

    saleId = crypto.randomUUID();
    createdNewSale = true;
    const totalUsd = Math.max(0, Number(computed.plannedTotalUSD) || 0);
    const totalMzn = Math.round(totalUsd * (project.exchangeRateUsdMzn || 64));

    const typeLabel =
      project.modality === 'maritimo_fcl'
        ? 'Contentor FCL'
        : project.modality === 'aereo'
          ? 'Importação Aérea'
          : project.modality === 'viatura'
            ? 'Importação Viatura'
            : 'Grupagem Marítima LCL';

    try {
      await setDoc(doc(db, 'sales', saleId), {
        title: `${project.code} — ${project.name}`.slice(0, 300),
        clientId: crmClientId,
        type: typeLabel,
        status: derived.stage.code,
        amount: totalMzn,
        amountUSD: Number(totalUsd.toFixed(2)),
        proposalId: project.proposalId ? project.proposalId.slice(0, 128) : null,
        proposalNumber: project.proposalNumber ? project.proposalNumber.slice(0, 64) : null,
        trackingCode: trackingCode.slice(0, 64),
        incoterm: (project.incoterm || 'CIF').slice(0, 16),
        loadingPort: (project.loadingPort || 'China').slice(0, 150),
        destinationPort: (project.destinationPort || 'Porto de Maputo').slice(0, 150),
        containerOrBl: (project.containerOrBl || '').slice(0, 120),
        etd: derived.etd.slice(0, 32),
        eta: derived.eta.slice(0, 32),
        totalCbm: 0,
        totalWeightKg: 0,
        notes: `Sincronizado automaticamente do Projecto de Procurement ${project.code}${project.supplierName ? ` · Fornecedor: ${project.supplierName}` : ''}.`.slice(
          0,
          4000
        ),
        ownerId: userUid,
        userEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleSyncFirestoreError(error, 'create', `sales/${saleId}`);
    }
  }

  // 2. Publish milestone update to public client tracking (/tracking/{trackingCode})
  try {
    await syncSaleToPublicTracking({
      trackingCode,
      status: derived.trackingMessage,
      location: derived.location,
    });
  } catch (error) {
    handleSyncFirestoreError(error, 'write', `tracking/${trackingCode}`);
  }

  return {
    saleId,
    createdNewSale,
    crmClientId,
    trackingCode,
    stageCode: derived.stage.code,
    stageLabel: derived.stage.label,
    trackingMessage: derived.trackingMessage,
    etd: derived.etd,
    eta: derived.eta,
  };
}

/**
 * Creates a Procurement Project directly from an ERP Sale record and persists it to Firestore.
 */
export async function createProcurementProjectFromErpSale(params: {
  saleId: string;
  title: string;
  type: string;
  status: string;
  amountMzn: number;
  amountUsd: number;
  clientId: string;
  clientName: string;
  clientCompany: string;
  proposalId?: string;
  proposalNumber?: string;
  trackingCode?: string;
  incoterm?: string;
  loadingPort?: string;
  destinationPort?: string;
  containerOrBl?: string;
  etd?: string;
  eta?: string;
}): Promise<ProcurementProject> {
  const typeLower = (params.type || '').toLowerCase();
  const modality = typeLower.includes('fcl') || typeLower.includes('contentor')
    ? 'maritimo_fcl'
    : typeLower.includes('aér') || typeLower.includes('aer') || typeLower.includes('air')
      ? 'aereo'
      : typeLower.includes('viatura') || typeLower.includes('veíc') || typeLower.includes('veic')
        ? 'viatura'
        : 'grupagem_lcl';

  const exchangeRate = 64;
  const totalUsd = params.amountUsd > 0 ? params.amountUsd : params.amountMzn / exchangeRate;
  const fobUSD = Number((totalUsd * 0.58).toFixed(2));
  const freightInsuranceUSD = Number((totalUsd * 0.14).toFixed(2));
  const customsTaxesUSD = Number((totalUsd * 0.18).toFixed(2));
  const localClearanceUSD = Number((totalUsd * 0.06).toFixed(2));
  const serviceFeeUSD = Number((totalUsd * 0.04).toFixed(2));

  const year = new Date().getFullYear();
  const suffix = Math.floor(100 + Math.random() * 899);
  const id = `PRJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const code = `PW-PRJ-${year}-${suffix}`;
  const trackingCode = (params.trackingCode || '').trim() || generateTrackingCode('PW');

  const created = createProcurementProjectFromTemplate({
    id,
    code,
    name: params.title || `Operação ERP ${code}`,
    modality,
    clientName: params.clientName || 'Cliente',
    clientCompany: params.clientCompany || params.clientName || 'Cliente',
    incoterm: params.incoterm || 'CIF',
    loadingPort: params.loadingPort || 'Guangzhou / Ningbo',
    destinationPort: params.destinationPort || 'Porto de Maputo',
    exchangeRateUsdMzn: exchangeRate,
    startDate: params.etd || new Date().toISOString().slice(0, 10),
    targetDeliveryDate: params.eta || '',
    budget: {
      fobUSD,
      freightInsuranceUSD,
      customsTaxesUSD,
      localClearanceUSD,
      serviceFeeUSD,
    },
    notes: `Projecto gerado a partir da Operação ERP (${params.title}).`,
    createdBy: auth.currentUser?.email || 'PrimeWay Admin',
  });

  // Attach ERP references
  created.crmClientId = params.clientId || null;
  created.proposalId = params.proposalId || null;
  created.proposalNumber = params.proposalNumber || null;
  created.trackingCode = trackingCode;
  created.containerOrBl = params.containerOrBl || '';

  // Map initial ERP stage progress into tasks
  if (params.status === 'Purchased' || params.status === 'In Transit' || params.status === 'Customs' || params.status === 'Delivered') {
    created.tasks = created.tasks.map((t) => {
      if (t.phase === 'comercial_pagamento' && !t.isMilestone && t.outlineLevel === 2) {
        return { ...t, percentComplete: 100, kanbanStatus: 'concluido' };
      }
      if ((params.status === 'In Transit' || params.status === 'Customs' || params.status === 'Delivered') && t.phase === 'producao_inspecao' && t.outlineLevel === 2) {
        return { ...t, percentComplete: 100, kanbanStatus: 'concluido' };
      }
      if ((params.status === 'Customs' || params.status === 'Delivered') && t.phase === 'embarque_transito' && t.outlineLevel === 2) {
        return { ...t, percentComplete: 100, kanbanStatus: 'concluido' };
      }
      if (params.status === 'Delivered' && (t.phase === 'alfandega_porto' || t.phase === 'entrega_encerramento') && t.outlineLevel === 2) {
        return { ...t, percentComplete: 100, kanbanStatus: 'concluido' };
      }
      return t;
    });
  }

  if (params.status === 'Customs') created.status = 'alfandega';
  if (params.status === 'Delivered') created.status = 'concluido';

  const saved = await saveProcurementProjectToFirestore(created);

  // If the ERP sale didn't have a trackingCode yet, persist it back so the link is permanent
  if (!params.trackingCode && params.saleId && params.saleId !== 'new') {
    try {
      await updateDoc(doc(db, 'sales', params.saleId), {
        trackingCode,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking
    }
  }

  return saved;
}
