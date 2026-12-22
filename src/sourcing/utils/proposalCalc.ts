import type { CommercialProposalItem } from '../types';

export interface ProposalDraftItem {
  id: string;
  productId?: string;
  variantId?: string;
  variantLabel?: string;
  name: string;
  description: string;
  hsCode: string;
  unit: string;
  quantity: number;
  unitPriceUSD: number;
  cbmUnit: number;
  weightKg: number;
  customsDutyRate: number;
  surtaxRate?: number;
  iceRate: number;
  vatRate: number;
}

export interface ProposalTotalsInput {
  items: ProposalDraftItem[];
  freightUSD: number;
  insuranceUSD: number;
  serviceFeeUSD: number;
  localClearanceUSD: number;
  exchangeRateUsdMzn: number;
  includeCustomsTaxes: boolean;
}

export interface ProposalTotalsResult {
  items: CommercialProposalItem[];
  subtotalMerchandiseUSD: number;
  totalCifUSD: number;
  totalDutyUSD: number;
  totalSurtaxUSD: number;
  totalIceUSD: number;
  totalVatUSD: number;
  totalCustomsTaxesUSD: number;
  grandTotalUSD: number;
  grandTotalMZN: number;
  totalCbm: number;
  totalWeightKg: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number): number => Math.round((n + Number.EPSILON) * 10000) / 10000;

export function calculateProposalTotals(input: ProposalTotalsInput): ProposalTotalsResult {
  const safeFreight = Math.max(0, Number(input.freightUSD) || 0);
  const safeInsurance = Math.max(0, Number(input.insuranceUSD) || 0);
  const safeServiceFee = Math.max(0, Number(input.serviceFeeUSD) || 0);
  const safeLocalClearance = Math.max(0, Number(input.localClearanceUSD) || 0);
  const safeRate = Math.max(1, Number(input.exchangeRateUsdMzn) || 64);

  const rawLines = input.items.map(item => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unitPrice = Math.max(0, Number(item.unitPriceUSD) || 0);
    const lineMerch = round2(qty * unitPrice);
    return {
      ...item,
      quantity: qty,
      unitPriceUSD: unitPrice,
      cbmUnit: Math.max(0, Number(item.cbmUnit) || 0),
      weightKg: Math.max(0, Number(item.weightKg) || 0),
      customsDutyRate: Math.min(100, Math.max(0, Number(item.customsDutyRate) || 0)),
      surtaxRate: Math.min(100, Math.max(0, Number(item.surtaxRate) || 0)),
      iceRate: Math.min(100, Math.max(0, Number(item.iceRate) || 0)),
      vatRate: Math.min(100, Math.max(0, Number(item.vatRate) || 0)),
      lineMerchandiseUSD: lineMerch,
    };
  });

  const subtotalMerchandiseUSD = round2(
    rawLines.reduce((sum, item) => sum + item.lineMerchandiseUSD, 0)
  );
  const freightAndIns = safeFreight + safeInsurance;
  const totalCifUSD = round2(subtotalMerchandiseUSD + freightAndIns);

  let totalDutyUSD = 0;
  let totalSurtaxUSD = 0;
  let totalIceUSD = 0;
  let totalVatUSD = 0;
  let totalCbm = 0;
  let totalWeightKg = 0;

  const calculatedItems: CommercialProposalItem[] = rawLines.map(item => {
    const share =
      subtotalMerchandiseUSD > 0
        ? item.lineMerchandiseUSD / subtotalMerchandiseUSD
        : rawLines.length > 0
          ? 1 / rawLines.length
          : 0;
    const allocatedFreightIns = freightAndIns * share;
    const lineCif = item.lineMerchandiseUSD + allocatedFreightIns;

    const lineDuty = round2(lineCif * (item.customsDutyRate / 100));
    const lineSurtax = round2(lineCif * (item.surtaxRate / 100));
    const lineIce = round2((lineCif + lineDuty + lineSurtax) * (item.iceRate / 100));
    const lineVat = round2((lineCif + lineDuty + lineSurtax + lineIce) * (item.vatRate / 100));

    totalDutyUSD += lineDuty;
    totalSurtaxUSD += lineSurtax;
    totalIceUSD += lineIce;
    totalVatUSD += lineVat;
    totalCbm += item.cbmUnit * item.quantity;
    totalWeightKg += item.weightKg * item.quantity;

    return {
      id: item.id,
      ...(item.productId ? { productId: item.productId } : {}),
      ...(item.variantId ? { variantId: item.variantId } : {}),
      ...(item.variantLabel ? { variantLabel: item.variantLabel } : {}),
      name: item.name,
      description: item.description,
      hsCode: item.hsCode,
      unit: item.unit || 'unidade',
      quantity: item.quantity,
      unitPriceUSD: item.unitPriceUSD,
      cbmUnit: item.cbmUnit,
      weightKg: item.weightKg,
      customsDutyRate: item.customsDutyRate,
      surtaxRate: item.surtaxRate,
      iceRate: item.iceRate,
      vatRate: item.vatRate,
      lineMerchandiseUSD: item.lineMerchandiseUSD,
      lineDutyUSD: lineDuty,
      lineSurtaxUSD: lineSurtax,
      lineIceUSD: lineIce,
      lineVatUSD: lineVat,
    };
  });

  totalDutyUSD = round2(totalDutyUSD);
  totalSurtaxUSD = round2(totalSurtaxUSD);
  totalIceUSD = round2(totalIceUSD);
  totalVatUSD = round2(totalVatUSD);
  const totalCustomsTaxesUSD = round2(totalDutyUSD + totalSurtaxUSD + totalIceUSD + totalVatUSD);

  const grandTotalUSD = round2(
    totalCifUSD +
      (input.includeCustomsTaxes ? totalCustomsTaxesUSD : 0) +
      safeServiceFee +
      safeLocalClearance
  );
  const grandTotalMZN = round2(grandTotalUSD * safeRate);

  return {
    items: calculatedItems,
    subtotalMerchandiseUSD,
    totalCifUSD,
    totalDutyUSD,
    totalSurtaxUSD,
    totalIceUSD,
    totalVatUSD,
    totalCustomsTaxesUSD,
    grandTotalUSD,
    grandTotalMZN,
    totalCbm: round4(totalCbm),
    totalWeightKg: round2(totalWeightKg),
  };
}

export const PROPOSAL_STATUS_META: Record<
  'rascunho' | 'enviada' | 'aprovada' | 'recusada' | 'expirada',
  { label: string; badgeClass: string }
> = {
  rascunho: {
    label: 'Rascunho',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  enviada: {
    label: 'Enviada',
    badgeClass: 'bg-blue-50 text-[#16263c] border-blue-200',
  },
  aprovada: {
    label: 'Aprovada',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  recusada: {
    label: 'Recusada',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  expirada: {
    label: 'Expirada',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};
