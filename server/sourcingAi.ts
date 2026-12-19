import type { GoogleGenAI } from '@google/genai';
import {
  findATItemByCode,
  formatarCodigoSH,
  searchATDatabase,
  type ATTariffItem,
} from '../src/services/atPautaService';

export interface SourcingProductAiInput {
  namePt: string;
  nameEn: string;
  nameCn: string;
  category: string;
  material: string;
  description: string;
}

export interface HsClassificationCandidate {
  hsCode: string;
  officialDescription: string;
  categoryOrSubchapter: string;
  customsDutyRate: number;
  surtaxRate: number;
  iceRate: number;
  vatRate: number;
  confidence: 'alta' | 'media' | 'baixa';
  justification: string;
  verifiedInAtPauta: boolean;
  unit?: string;
}

export interface HsClassificationResponse {
  candidates: HsClassificationCandidate[];
  customsNotes: string;
  suggestedSearchTerms: string[];
}

export interface TechnicalTranslationResponse {
  namePt: string;
  nameEn: string;
  nameCn: string;
  materialPt: string;
  descriptionPt: string;
  supplierBriefEn: string;
  supplierBriefCn: string;
}

const cleanField = (val: unknown, maxLen: number): string => {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
};

export function validateSourcingProductAiInput(body: unknown): SourcingProductAiInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Payload inválido. Envie os dados do produto em formato JSON.');
  }
  const obj = body as Record<string, unknown>;
  const input: SourcingProductAiInput = {
    namePt: cleanField(obj.namePt, 300),
    nameEn: cleanField(obj.nameEn, 300),
    nameCn: cleanField(obj.nameCn, 300),
    category: cleanField(obj.category, 150),
    material: cleanField(obj.material, 300),
    description: cleanField(obj.description, 2000),
  };

  if (!input.namePt && !input.nameEn && !input.nameCn && !input.description) {
    throw new Error(
      'Preencha pelo menos o nome do produto (PT, EN ou Chinês) ou a descrição técnica antes de usar a IA.'
    );
  }
  return input;
}

function buildProductContextText(input: SourcingProductAiInput): string {
  const lines: string[] = [];
  if (input.namePt) lines.push(`Nome (Português): ${input.namePt}`);
  if (input.nameEn) lines.push(`Nome (Inglês): ${input.nameEn}`);
  if (input.nameCn) lines.push(`Nome (Chinês): ${input.nameCn}`);
  if (input.category) lines.push(`Categoria interna: ${input.category}`);
  if (input.material) lines.push(`Material predominante: ${input.material}`);
  if (input.description) lines.push(`Descrição técnica: ${input.description}`);
  return lines.join('\n');
}

function resolveAgainstAtPauta(
  suggestedCode: string,
  fallbackKeywords: string[]
): ATTariffItem | null {
  const digits = suggestedCode.replace(/\D/g, '');
  if (digits.length >= 6) {
    const exactOrSix = findATItemByCode(digits);
    if (exactOrSix) return exactOrSix;
    const prefixSix = findATItemByCode(digits.slice(0, 6));
    if (prefixSix) return prefixSix;
  }
  if (digits.length >= 4) {
    const headingMatch = findATItemByCode(digits.slice(0, 4));
    if (headingMatch) return headingMatch;
  }
  for (const kw of fallbackKeywords) {
    if (kw.trim().length >= 3) {
      const searchRes = searchATDatabase(kw.trim(), { limit: 1 });
      if (searchRes.items.length > 0) {
        return searchRes.items[0];
      }
    }
  }
  return null;
}

export function mapGeminiError(err: unknown): { status: number; message: string } {
  const statusCode =
    typeof err === 'object' && err !== null
      ? Number((err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode ?? 0)
      : 0;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (
    statusCode === 402 ||
    lower.includes('payment_required') ||
    lower.includes('prepayment credits') ||
    lower.includes('billing')
  ) {
    return {
      status: 402,
      message:
        'Os créditos da chave da API Gemini associada a esta app esgotaram-se. Adicione saldo ou selecione outra chave em Settings > Secrets.',
    };
  }
  if (
    statusCode === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 502,
      message:
        'Chave da API Gemini inválida ou sem permissão. Verifique a chave em Settings > Secrets.',
    };
  }
  if (
    statusCode === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota')
  ) {
    return {
      status: 429,
      message:
        'Limite de pedidos da API Gemini temporariamente atingido. Aguarde alguns instantes ou verifique a quota em Settings > Secrets.',
    };
  }
  if (lower.includes('timeout') || lower.includes('abort')) {
    return {
      status: 504,
      message: 'A consulta à IA demorou demasiado tempo. Tente novamente.',
    };
  }
  return {
    status: 502,
    message: 'Não foi possível concluir o processamento com IA neste momento. Tente novamente.',
  };
}

export async function classifyProductHsWithGemini(
  ai: GoogleGenAI,
  input: SourcingProductAiInput
): Promise<HsClassificationResponse> {
  // Gather top local AT Pauta hints if Portuguese name or description exists to ground the model
  const seedQuery = [input.namePt, input.material].filter(Boolean).join(' ').trim();
  const atHints = seedQuery.length >= 3 ? searchATDatabase(seedQuery, { limit: 6 }).items : [];

  const hintsBlock =
    atHints.length > 0
      ? `\n\nPOSIÇÕES CANDIDATAS NA PAUTA OFICIAL AT MOÇAMBIQUE (se alguma for exata, dê preferência):\n` +
        atHints
          .map(
            it =>
              `- ${it.codigoFormatado} | ${it.descricao} | DA ${it.direitos}% | ICE ${it.ice ?? 0}% | IVA ${it.iva ?? 0}%`
          )
          .join('\n')
      : '';

  const systemInstruction = `Você é um despachante aduaneiro sénior certificado pela Autoridade Tributária de Moçambique (AT), especialista na Pauta Aduaneira do Sistema Harmonizado (SH / HS 8 dígitos) para importações da China para Moçambique.

TAREFA:
Analise o produto descrito (mesmo que o nome esteja em inglês ou chinês) e sugira de 1 a 3 classificações pautais SH de 8 dígitos (formato XXXX.XX.XX) por ordem de probabilidade.
Para cada candidato:
- Forneça o código SH de 8 dígitos mais correto segundo as Regras Gerais de Interpretação do Sistema Harmonizado.
- Forneça a descrição pautal em português claro e uma justificação objetiva (1-2 frases) explicando o enquadramento.
- Indique a alíquota esperada em Moçambique (DA: 0%, 5%, 7.5% ou 20%; Sobretaxa: 0% na maioria dos bens ou a taxa de protecção aplicável se o produto estiver sujeito a sobretaxa de importação em Moçambique como açúcar, cimento, certos aços/tubos; IVA: normalmente 16% ou 0% se isento; ICE: 0% na maioria dos bens ou taxa específica se aplicável).
- Em customsNotes, indique de forma breve se a mercadoria costuma exigir licenças/certificados em Moçambique (ex.: INNOQ, MISAU, MADER, MIREME, certificação elétrica, inspeção pré-embarque) ou se está sujeita a sobretaxa/quota de protecção da indústria nacional.
- Em suggestedSearchTerms, indique 2 a 4 termos técnicos em português adequados para pesquisar na Pauta Aduaneira AT.
Responda estritamente em JSON válido conforme o schema.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: `Classifique este produto para importação em Moçambique:\n${buildProductContextText(input)}${hintsBlock}`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          candidates: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                hsCode: {
                  type: 'string',
                  description: 'Código SH a 8 dígitos no formato XXXX.XX.XX',
                },
                descriptionPt: {
                  type: 'string',
                  description: 'Descrição pautal da mercadoria em português',
                },
                customsDutyRate: {
                  type: 'number',
                  description: 'Taxa estimada de Direitos Aduaneiros (%) em Moçambique',
                },
                surtaxRate: {
                  type: 'number',
                  description: 'Taxa estimada de Sobretaxa de importação (%) em Moçambique (0 se não aplicável)',
                },
                iceRate: {
                  type: 'number',
                  description: 'Taxa estimada de ICE (%) em Moçambique (0 se não aplicável)',
                },
                vatRate: {
                  type: 'number',
                  description: 'Taxa estimada de IVA (%) em Moçambique (16 padrão ou 0 isento)',
                },
                confidence: {
                  type: 'string',
                  enum: ['alta', 'media', 'baixa'],
                },
                justification: {
                  type: 'string',
                  description: 'Justificação técnica concisa da classificação SH em português',
                },
              },
              required: [
                'hsCode',
                'descriptionPt',
                'customsDutyRate',
                'surtaxRate',
                'iceRate',
                'vatRate',
                'confidence',
                'justification',
              ],
            },
          },
          customsNotes: {
            type: 'string',
            description: 'Alertas aduaneiros ou licenças aplicáveis em Moçambique',
          },
          suggestedSearchTerms: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['candidates', 'customsNotes', 'suggestedSearchTerms'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('A IA não devolveu conteúdo estruturado.');
  }

  const parsed = JSON.parse(rawText) as {
    candidates?: Array<{
      hsCode?: string;
      descriptionPt?: string;
      customsDutyRate?: number;
      surtaxRate?: number;
      iceRate?: number;
      vatRate?: number;
      confidence?: 'alta' | 'media' | 'baixa';
      justification?: string;
    }>;
    customsNotes?: string;
    suggestedSearchTerms?: string[];
  };

  const searchTerms = Array.isArray(parsed.suggestedSearchTerms)
    ? parsed.suggestedSearchTerms.map(t => String(t || '').trim()).filter(Boolean).slice(0, 5)
    : [];

  const seenCodes = new Set<string>();
  const verifiedCandidates: HsClassificationCandidate[] = [];

  for (const cand of (parsed.candidates || []).slice(0, 4)) {
    const rawCode = String(cand.hsCode || '').trim();
    const matchedAt = resolveAgainstAtPauta(rawCode, searchTerms);

    const finalCode = matchedAt
      ? formatarCodigoSH(matchedAt.codigo)
      : formatarCodigoSH(rawCode || '0000.00.00');

    if (seenCodes.has(finalCode)) continue;
    seenCodes.add(finalCode);

    const clampRate = (val: unknown, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
    };

    verifiedCandidates.push({
      hsCode: finalCode,
      officialDescription: matchedAt
        ? matchedAt.descricao
        : String(cand.descriptionPt || '').trim() || 'Classificação sugerida por IA',
      categoryOrSubchapter: matchedAt
        ? `${matchedAt.subcap} · ${matchedAt.subcapDesc}`
        : input.category || 'Sistema Harmonizado',
      customsDutyRate: matchedAt
        ? clampRate(matchedAt.direitos, 20)
        : clampRate(cand.customsDutyRate, 20),
      surtaxRate: clampRate(cand.surtaxRate, 0),
      iceRate: matchedAt
        ? clampRate(matchedAt.ice ?? 0, 0)
        : clampRate(cand.iceRate, 0),
      vatRate: matchedAt
        ? matchedAt.iva === null || matchedAt.iva === undefined
          ? 0
          : clampRate(matchedAt.iva, 16)
        : clampRate(cand.vatRate, 16),
      confidence:
        cand.confidence === 'alta' || cand.confidence === 'media' || cand.confidence === 'baixa'
          ? cand.confidence
          : 'media',
      justification: String(cand.justification || '').trim(),
      verifiedInAtPauta: Boolean(matchedAt),
      unit: matchedAt?.unidade || undefined,
    });
  }

  return {
    candidates: verifiedCandidates.slice(0, 3),
    customsNotes: String(parsed.customsNotes || '').trim(),
    suggestedSearchTerms: searchTerms,
  };
}

export async function translateSourcingProductWithGemini(
  ai: GoogleGenAI,
  input: SourcingProductAiInput
): Promise<TechnicalTranslationResponse> {
  const systemInstruction = `Você é um engenheiro de sourcing internacional e tradutor técnico sénior especializado em comércio industrial China ⇄ Moçambique (plataformas 1688.com, Alibaba, Made-in-China, Canton Fair e propostas comerciais B2B em português europeu/moçambicano).

TAREFA:
Com base nos dados fornecidos do produto (que podem estar apenas em português, inglês ou chinês simplificado), gere:
1. namePt: Nome comercial e técnico claro em Português (adequado para propostas comerciais e faturas pró-forma em Moçambique).
2. nameEn: Nome técnico padronizado em Inglês de comércio internacional (adequado para fabricantes e faturas FOB).
3. nameCn: Nome industrial preciso em Chinês Simplificado (简体中文, terminologia usada em fábricas e no 1688.com).
4. materialPt: Material predominante em Português conciso (se não informado, deduza apenas quando óbvio ou devolva string vazia).
5. descriptionPt: Descrição técnica estruturada e profissional em Português (1 a 3 frases objetivas, sem marketing exagerado, preservando todas as especificações numéricas, voltagens, dimensões e normas).
6. supplierBriefEn: Mensagem curta e profissional em Inglês pronta a enviar ao fornecedor na China (WeChat/WhatsApp/Alibaba) pedindo preço FOB, MOQ, prazo de produção, peso bruto e CBM por caixa.
7. supplierBriefCn: A mesma mensagem curta e direta em Chinês Simplificado (简体中文) pronta a enviar a fábricas chinesas no 1688/WeChat.

Preserve rigorosamente todos os números, modelos, potências e unidades existentes. Responda estritamente em JSON válido conforme o schema.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: `Traduza e padronize tecnicamente este produto de sourcing:\n${buildProductContextText(input)}`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          namePt: { type: 'string' },
          nameEn: { type: 'string' },
          nameCn: { type: 'string' },
          materialPt: { type: 'string' },
          descriptionPt: { type: 'string' },
          supplierBriefEn: { type: 'string' },
          supplierBriefCn: { type: 'string' },
        },
        required: [
          'namePt',
          'nameEn',
          'nameCn',
          'materialPt',
          'descriptionPt',
          'supplierBriefEn',
          'supplierBriefCn',
        ],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('A IA não devolveu a tradução estruturada.');
  }

  const parsed = JSON.parse(rawText) as Partial<TechnicalTranslationResponse>;
  return {
    namePt: cleanField(parsed.namePt, 300) || input.namePt,
    nameEn: cleanField(parsed.nameEn, 300) || input.nameEn,
    nameCn: cleanField(parsed.nameCn, 300) || input.nameCn,
    materialPt: cleanField(parsed.materialPt, 300) || input.material,
    descriptionPt: cleanField(parsed.descriptionPt, 2000) || input.description,
    supplierBriefEn: cleanField(parsed.supplierBriefEn, 1500),
    supplierBriefCn: cleanField(parsed.supplierBriefCn, 1500),
  };
}
