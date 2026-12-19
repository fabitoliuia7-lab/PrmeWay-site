import { getFirebaseIdToken } from '../../services/apiSecurity';

export interface SourcingAiProductPayload {
  namePt?: string;
  nameEn?: string;
  nameCn?: string;
  category?: string;
  material?: string;
  description?: string;
}

export interface HsAiCandidate {
  hsCode: string;
  officialDescription: string;
  categoryOrSubchapter: string;
  customsDutyRate: number;
  surtaxRate?: number;
  iceRate: number;
  vatRate: number;
  confidence: 'alta' | 'media' | 'baixa';
  justification: string;
  verifiedInAtPauta: boolean;
  unit?: string;
}

export interface HsAiClassifyResult {
  candidates: HsAiCandidate[];
  customsNotes: string;
  suggestedSearchTerms: string[];
}

export interface TechnicalTranslationResult {
  namePt: string;
  nameEn: string;
  nameCn: string;
  materialPt: string;
  descriptionPt: string;
  supplierBriefEn: string;
  supplierBriefCn: string;
}

async function postSourcingAi<T>(endpoint: string, payload: SourcingAiProductPayload): Promise<T> {
  const token = await getFirebaseIdToken();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    throw new Error(data?.error || `Falha no serviço de IA (HTTP ${res.status}).`);
  }
  return data as T;
}

export function classifyProductHsViaApi(
  payload: SourcingAiProductPayload
): Promise<HsAiClassifyResult> {
  return postSourcingAi<HsAiClassifyResult>('/api/sourcing/ai-classify-hs', payload);
}

export function translateSourcingProductViaApi(
  payload: SourcingAiProductPayload
): Promise<TechnicalTranslationResult> {
  return postSourcingAi<TechnicalTranslationResult>('/api/sourcing/ai-translate-product', payload);
}
