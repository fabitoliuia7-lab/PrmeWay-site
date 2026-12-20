import { arrayUnion, doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import type { CommercialProposal } from '../types';
import { persistProposal } from '../storage';

export interface SaleStageInfo {
  code: 'Pending' | 'Negotiating' | 'Purchased' | 'In Transit' | 'Customs' | 'Delivered';
  label: string;
  shortLabel: string;
  trackingMessage: string;
  defaultLocation: string;
}

export const SALE_STAGES: SaleStageInfo[] = [
  {
    code: 'Pending',
    label: 'Pendente / Adjudicada',
    shortLabel: 'Pendente',
    trackingMessage: 'Operação registada e em preparação documental',
    defaultLocation: 'Maputo, Moçambique',
  },
  {
    code: 'Negotiating',
    label: 'Em Negociação / Confirmação',
    shortLabel: 'Confirmação',
    trackingMessage: 'Confirmação de encomenda junto ao fabricante na China',
    defaultLocation: 'Guangzhou, China',
  },
  {
    code: 'Purchased',
    label: 'Comprado / Produção na China',
    shortLabel: 'Comprado China',
    trackingMessage: 'Mercadoria adjudicada e em produção / receção no armazém China',
    defaultLocation: 'Armazém PrimeWay China',
  },
  {
    code: 'In Transit',
    label: 'Em Trânsito Internacional',
    shortLabel: 'Em Trânsito',
    trackingMessage: 'Carga embarcada em trânsito internacional China ➔ Moçambique',
    defaultLocation: 'Em Trânsito Marítimo / Aéreo',
  },
  {
    code: 'Customs',
    label: 'Desembaraço Alfândega MZ',
    shortLabel: 'Alfândega MZ',
    trackingMessage: 'Carga chegada a Moçambique — processo em desembaraço aduaneiro',
    defaultLocation: 'Porto de Maputo / Alfândegas MZ',
  },
  {
    code: 'Delivered',
    label: 'Entregue ao Cliente',
    shortLabel: 'Entregue',
    trackingMessage: 'Mercadoria desembaraçada e entregue com sucesso ao cliente',
    defaultLocation: 'Maputo, Moçambique',
  },
];

export function generateTrackingCode(seedPrefix = 'PW'): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${seedPrefix}-${year}-${suffix}`;
}

export interface TrackingSyncInput {
  trackingCode: string;
  status: string;
  location: string;
  weightKg?: number;
  cbm?: number;
  dateStr?: string;
}

export async function syncSaleToPublicTracking(input: TrackingSyncInput): Promise<void> {
  const cleanCode = input.trackingCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-');
  if (!cleanCode) return;

  const docRef = doc(db, 'tracking', cleanCode);
  const snap = await getDoc(docRef);

  const now = new Date();
  const dateLabel = input.dateStr || now.toLocaleDateString('pt-BR');
  const timeLabel = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const event = {
    status: input.status.trim().slice(0, 200) || 'Actualização logística',
    location: input.location.trim().slice(0, 200) || 'PrimeWay Logistics',
    date: dateLabel,
    time: timeLabel,
  };

  const payload: Record<string, unknown> = {
    status: event.status,
    location: event.location,
    date: dateLabel,
  };
  if (input.weightKg && input.weightKg > 0) {
    payload.weight = `${Number(input.weightKg).toLocaleString('pt-BR')} kg`;
  }
  if (input.cbm && input.cbm > 0) {
    payload.cbm = `${Number(input.cbm).toFixed(3)} m³`;
  }

  if (snap.exists()) {
    await updateDoc(docRef, {
      ...payload,
      history: arrayUnion(event),
    });
  } else {
    await setDoc(docRef, {
      ...payload,
      history: [event],
    });
  }
}

export interface ConvertProposalResult {
  updatedProposal: CommercialProposal;
  saleId: string;
  trackingCode: string;
  crmClientId: string;
}

export async function convertProposalToOperation(
  proposal: CommercialProposal
): Promise<ConvertProposalResult> {
  const currentUser = auth.currentUser;
  const userUid = currentUser?.uid || '';
  const userEmail = currentUser?.email || '';

  // 1. Ensure CRM Client exists so ErpSale.clientId always resolves cleanly in ERP
  let crmClientId = (proposal.crmClientId || '').trim();
  if (!crmClientId) {
    crmClientId = crypto.randomUUID();
    const safeEmail =
      proposal.clientEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(proposal.clientEmail.trim())
        ? proposal.clientEmail.trim().slice(0, 254)
        : '';

    await setDoc(doc(db, 'clients', crmClientId), {
      name: (proposal.clientName || proposal.clientCompany || 'Cliente').slice(0, 200),
      company: (proposal.clientCompany || proposal.clientName || '').slice(0, 300),
      email: safeEmail,
      phone: (proposal.clientPhone || '').slice(0, 64),
      nuit: (proposal.clientNuit || '').slice(0, 64),
      city: (proposal.clientCity || 'Maputo').slice(0, 120),
      sector: 'Importação / Sourcing',
      status: 'Ganho',
      ...(proposal.clientId ? { sourcingClientId: proposal.clientId.slice(0, 128) } : {}),
      ownerId: userUid,
      userEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 2. Create ERP Operation (sales/{saleId})
  const saleId = crypto.randomUUID();
  const trackingCode = proposal.trackingCode?.trim() || generateTrackingCode('PW');

  const itemsSummary = proposal.items
    .slice(0, 15)
    .map(
      (it, idx) =>
        `${idx + 1}. ${it.name} — ${it.quantity} ${it.unit} x $${it.unitPriceUSD.toFixed(2)} = $${it.lineMerchandiseUSD.toFixed(2)}${it.hsCode ? ` (HS ${it.hsCode})` : ''}`
    )
    .join('\n');

  const notes = [
    `Convertido da Proposta ${proposal.proposalNumber}`,
    `Incoterm: ${proposal.incoterm} | Origem: ${proposal.loadingPort || 'China'} ➔ Destino: ${proposal.destinationPort || 'Moçambique'}`,
    `Pagamento: ${proposal.paymentTerms || 'Conforme proposta'}`,
    `--- Itens (${proposal.items.length}) ---`,
    itemsSummary,
    proposal.notes ? `--- Notas ---\n${proposal.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);

  const etaDate = new Date();
  etaDate.setDate(etaDate.getDate() + Math.max(7, Number(proposal.deliveryEstimateDays) || 45));

  await setDoc(doc(db, 'sales', saleId), {
    title: `${proposal.proposalNumber} — ${proposal.title}`.slice(0, 300),
    clientId: crmClientId,
    type: 'Importação Completa',
    status: 'Purchased',
    amount: Math.max(0, Number(proposal.grandTotalMZN) || 0),
    amountUSD: Math.max(0, Number(proposal.grandTotalUSD) || 0),
    proposalId: proposal.id.slice(0, 128),
    proposalNumber: proposal.proposalNumber.slice(0, 64),
    trackingCode: trackingCode.slice(0, 64),
    incoterm: (proposal.incoterm || 'CIF').slice(0, 16),
    loadingPort: (proposal.loadingPort || 'Guangzhou').slice(0, 150),
    destinationPort: (proposal.destinationPort || 'Porto de Maputo (CFM)').slice(0, 150),
    containerOrBl: '',
    etd: new Date().toISOString().slice(0, 10),
    eta: etaDate.toISOString().slice(0, 10),
    totalCbm: Math.max(0, Number(proposal.totalCbm) || 0),
    totalWeightKg: Math.max(0, Number(proposal.totalWeightKg) || 0),
    notes,
    ownerId: userUid,
    userEmail,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 3. Initialize public customer cargo tracking (/tracking/{trackingCode})
  await syncSaleToPublicTracking({
    trackingCode,
    status: `Operação adjudicada (${proposal.proposalNumber}) — em preparação na origem`,
    location: proposal.loadingPort || 'Guangzhou, China',
    weightKg: proposal.totalWeightKg,
    cbm: proposal.totalCbm,
  });

  // 4. Mark proposal as aprovada + link convertedSaleId & trackingCode
  const updatedProposal = await persistProposal({
    ...proposal,
    status: 'aprovada',
    crmClientId,
    convertedSaleId: saleId,
    trackingCode,
    updatedAt: new Date().toISOString(),
  });

  return {
    updatedProposal,
    saleId,
    trackingCode,
    crmClientId,
  };
}
