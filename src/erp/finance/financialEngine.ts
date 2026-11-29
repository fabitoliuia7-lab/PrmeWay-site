/**
 * High-Precision Fixed-Point Monetary Arithmetic Engine (NUMERIC(19,4) & NUMERIC(18,8))
 * Strictly avoids IEEE-754 floating-point arithmetic by representing all monetary values
 * as scaled BigInt integers (1 unit = 0.0001, scale = 4; FX rates scale = 8).
 */

export const MONEY_SCALE = 4;
export const FX_SCALE = 8;
const FX_FACTOR = 100_000_000n;

export function normalizeNumericInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '0';
  let raw = String(value).trim().replace(/\s+/g, '');
  if (raw === '' || raw === '-' || raw === '.') return '0';

  if (raw.includes(',') && raw.includes('.')) {
    if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else {
      raw = raw.replace(/,/g, '');
    }
  } else if (raw.includes(',')) {
    raw = raw.replace(',', '.');
  }

  return raw;
}

export function parseDecimalToScaledBigInt(value: string | number, scale: number = MONEY_SCALE): bigint {
  const raw = normalizeNumericInput(value);
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Formato numérico inválido: "${String(value).trim()}"`);
  }

  const isNegative = raw.startsWith('-');
  const clean = isNegative ? raw.slice(1) : raw;
  const [intPart, fracPart = ''] = clean.split('.');

  const paddedFrac = fracPart.padEnd(scale + 1, '0');
  const mainFrac = paddedFrac.slice(0, scale);
  const roundingDigit = Number(paddedFrac[scale] || '0');

  let scaled = BigInt(intPart) * BigInt(10 ** scale) + BigInt(mainFrac || '0');
  if (roundingDigit >= 5) {
    scaled += 1n;
  }

  return isNegative ? -scaled : scaled;
}

export function formatScaledBigInt(scaled: bigint, scale: number = MONEY_SCALE): string {
  const isNegative = scaled < 0n;
  const abs = isNegative ? -scaled : scaled;
  const factor = BigInt(10 ** scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, '0');
  return `${isNegative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function addMoney(a: string, b: string): string {
  return formatScaledBigInt(
    parseDecimalToScaledBigInt(a, MONEY_SCALE) + parseDecimalToScaledBigInt(b, MONEY_SCALE),
    MONEY_SCALE
  );
}

export function subtractMoney(a: string, b: string): string {
  return formatScaledBigInt(
    parseDecimalToScaledBigInt(a, MONEY_SCALE) - parseDecimalToScaledBigInt(b, MONEY_SCALE),
    MONEY_SCALE
  );
}

export function compareMoney(a: string, b: string): number {
  const sa = parseDecimalToScaledBigInt(a, MONEY_SCALE);
  const sb = parseDecimalToScaledBigInt(b, MONEY_SCALE);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

export function multiplyMoneyByRate(amount: string, rate: string): string {
  const amtScaled = parseDecimalToScaledBigInt(amount, MONEY_SCALE);
  const rateScaled = parseDecimalToScaledBigInt(rate, FX_SCALE);
  const product = amtScaled * rateScaled;
  const half = FX_FACTOR / 2n;
  const rounded = product >= 0n ? (product + half) / FX_FACTOR : (product - half) / FX_FACTOR;
  return formatScaledBigInt(rounded, MONEY_SCALE);
}

export interface ProposedJournalLine {
  accountCode: string;
  costCenterCode?: string | null;
  description: string;
  debitTx: string;
  creditTx: string;
}

export interface ValidatedJournalLine extends ProposedJournalLine {
  lineNumber: number;
  debitTx: string;
  creditTx: string;
  debitBase: string;
  creditBase: string;
}

export interface ValidatedJournalEntryResult {
  valid: boolean;
  error?: string;
  totalDebitTx: string;
  totalCreditTx: string;
  totalDebitBase: string;
  totalCreditBase: string;
  exchangeRate: string;
  lines: ValidatedJournalLine[];
}

export function validateAndNormalizeJournalEntry(
  lines: ProposedJournalLine[],
  exchangeRate: string = '1.00000000'
): ValidatedJournalEntryResult {
  const normalizedRate = formatScaledBigInt(
    parseDecimalToScaledBigInt(exchangeRate, FX_SCALE),
    FX_SCALE
  );

  if (!lines || lines.length < 2) {
    return {
      valid: false,
      error: 'Regra de Partida Dobrada: Um lançamento exige pelo menos 2 linhas.',
      totalDebitTx: '0.0000',
      totalCreditTx: '0.0000',
      totalDebitBase: '0.0000',
      totalCreditBase: '0.0000',
      exchangeRate: normalizedRate,
      lines: [],
    };
  }

  let sumDebitTx = 0n;
  let sumCreditTx = 0n;
  let sumDebitBase = 0n;
  let sumCreditBase = 0n;
  const validatedLines: ValidatedJournalLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.accountCode || !line.accountCode.trim()) {
      return {
        valid: false,
        error: `Linha ${i + 1}: O código da conta é obrigatório.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    const dTx = parseDecimalToScaledBigInt(line.debitTx || '0', MONEY_SCALE);
    const cTx = parseDecimalToScaledBigInt(line.creditTx || '0', MONEY_SCALE);

    if (dTx < 0n || cTx < 0n) {
      return {
        valid: false,
        error: `Linha ${i + 1}: Valores negativos são proibidos em partidas dobradas. Utilize estorno.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    if ((dTx === 0n && cTx === 0n) || (dTx > 0n && cTx > 0n)) {
      return {
        valid: false,
        error: `Linha ${i + 1} (${line.accountCode}): Cada linha deve ter estritamente Débito > 0 OU Crédito > 0.`,
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
        exchangeRate: normalizedRate,
        lines: [],
      };
    }

    const dTxStr = formatScaledBigInt(dTx, MONEY_SCALE);
    const cTxStr = formatScaledBigInt(cTx, MONEY_SCALE);
    const dBaseStr = dTx > 0n ? multiplyMoneyByRate(dTxStr, normalizedRate) : '0.0000';
    const cBaseStr = cTx > 0n ? multiplyMoneyByRate(cTxStr, normalizedRate) : '0.0000';

    const dBase = parseDecimalToScaledBigInt(dBaseStr, MONEY_SCALE);
    const cBase = parseDecimalToScaledBigInt(cBaseStr, MONEY_SCALE);

    sumDebitTx += dTx;
    sumCreditTx += cTx;
    sumDebitBase += dBase;
    sumCreditBase += cBase;

    validatedLines.push({
      lineNumber: i + 1,
      accountCode: line.accountCode.trim(),
      costCenterCode: line.costCenterCode || null,
      description: (line.description || '').trim() || `Linha ${i + 1}`,
      debitTx: dTxStr,
      creditTx: cTxStr,
      debitBase: dBaseStr,
      creditBase: cBaseStr,
    });
  }

  if (sumDebitTx !== sumCreditTx) {
    const diff = formatScaledBigInt(
      sumDebitTx > sumCreditTx ? sumDebitTx - sumCreditTx : sumCreditTx - sumDebitTx,
      MONEY_SCALE
    );
    return {
      valid: false,
      error: `Desequilíbrio Contabilístico: Débito (${formatScaledBigInt(sumDebitTx)}) != Crédito (${formatScaledBigInt(sumCreditTx)}). Diferença: ${diff}`,
      totalDebitTx: formatScaledBigInt(sumDebitTx),
      totalCreditTx: formatScaledBigInt(sumCreditTx),
      totalDebitBase: formatScaledBigInt(sumDebitBase),
      totalCreditBase: formatScaledBigInt(sumCreditBase),
      exchangeRate: normalizedRate,
      lines: validatedLines,
    };
  }

  if (sumDebitBase !== sumCreditBase) {
    const residual = sumDebitBase - sumCreditBase;
    if (residual !== 0n && validatedLines.length > 0) {
      for (let i = validatedLines.length - 1; i >= 0; i--) {
        const l = validatedLines[i];
        const cBase = parseDecimalToScaledBigInt(l.creditBase, MONEY_SCALE);
        if (cBase > 0n) {
          const adjusted = cBase + residual;
          l.creditBase = formatScaledBigInt(adjusted, MONEY_SCALE);
          sumCreditBase += residual;
          break;
        }
      }
    }
  }

  return {
    valid: true,
    totalDebitTx: formatScaledBigInt(sumDebitTx, MONEY_SCALE),
    totalCreditTx: formatScaledBigInt(sumCreditTx, MONEY_SCALE),
    totalDebitBase: formatScaledBigInt(sumDebitBase, MONEY_SCALE),
    totalCreditBase: formatScaledBigInt(sumCreditBase, MONEY_SCALE),
    exchangeRate: normalizedRate,
    lines: validatedLines,
  };
}

export function buildReversalLines(existingLines: Array<{
  accountCode: string;
  costCenterCode?: string | null;
  description: string;
  debitTx: string;
  creditTx: string;
}>): ProposedJournalLine[] {
  return existingLines.map((line) => ({
    accountCode: line.accountCode,
    costCenterCode: line.costCenterCode || null,
    description: `[ESTORNO] ${line.description}`,
    debitTx: line.creditTx,
    creditTx: line.debitTx,
  }));
}

export interface SettlementInput {
  kind: 'AP' | 'AR';
  invoiceNumber: string;
  originalAmount: string;
  alreadySettledAmount: string;
  settlementPrincipalAmount: string;
  paymentDate: string;
  dueDate: string;
  earlyDiscountDate?: string | null;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  exchangeRate: string;
  bankGlAccountCode: string;
  controlGlAccountCode: string;
  discountGlAccountCode: string;
  penaltyGlAccountCode: string;
  costCenterCode: string;
}

export interface SettlementCalculationResult {
  remainingBefore: string;
  principalSettled: string;
  remainingAfter: string;
  isFullSettlement: boolean;
  daysEarly: number;
  daysOverdue: number;
  discountAmount: string;
  penaltyAmount: string;
  interestAmount: string;
  totalLateCharge: string;
  netCashAmount: string;
  newStatus: 'PARTIAL' | 'PAID';
  journalLines: ProposedJournalLine[];
}

function daysBetweenDates(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function calculateInvoiceSettlement(input: SettlementInput): SettlementCalculationResult {
  const origScaled = parseDecimalToScaledBigInt(input.originalAmount, MONEY_SCALE);
  const settledScaled = parseDecimalToScaledBigInt(input.alreadySettledAmount, MONEY_SCALE);
  const remainingBeforeScaled = origScaled - settledScaled;

  if (remainingBeforeScaled <= 0n) {
    throw new Error(`A factura ${input.invoiceNumber} já se encontra totalmente liquidada.`);
  }

  const principalScaled = parseDecimalToScaledBigInt(input.settlementPrincipalAmount, MONEY_SCALE);
  if (principalScaled <= 0n) {
    throw new Error('O montante de capital a liquidar deve ser superior a zero.');
  }
  if (principalScaled > remainingBeforeScaled) {
    throw new Error(
      `O capital a liquidar (${formatScaledBigInt(principalScaled)}) excede o saldo em aberto (${formatScaledBigInt(remainingBeforeScaled)}).`
    );
  }

  const remainingAfterScaled = remainingBeforeScaled - principalScaled;
  const isFullSettlement = remainingAfterScaled === 0n;
  const principalStr = formatScaledBigInt(principalScaled, MONEY_SCALE);

  let daysEarly = 0;
  let discountStr = '0.0000';
  if (input.earlyDiscountDate && isFullSettlement) {
    const diffEarly = daysBetweenDates(input.paymentDate, input.earlyDiscountDate);
    if (diffEarly >= 0) {
      daysEarly = diffEarly;
      discountStr = multiplyMoneyByRate(principalStr, input.earlyDiscountRate);
    }
  }

  let daysOverdue = 0;
  let penaltyStr = '0.0000';
  let interestStr = '0.0000';
  const diffOverdue = daysBetweenDates(input.dueDate, input.paymentDate);
  if (diffOverdue > 0) {
    daysOverdue = diffOverdue;
    penaltyStr = multiplyMoneyByRate(principalStr, input.overduePenaltyRate);
    const dailyInterestOneDay = multiplyMoneyByRate(principalStr, input.dailyInterestRate);
    const dailyScaled = parseDecimalToScaledBigInt(dailyInterestOneDay, MONEY_SCALE);
    interestStr = formatScaledBigInt(dailyScaled * BigInt(daysOverdue), MONEY_SCALE);
  }

  const totalLateChargeStr = addMoney(penaltyStr, interestStr);
  const afterDiscount = subtractMoney(principalStr, discountStr);
  const netCashStr = addMoney(afterDiscount, totalLateChargeStr);

  const lines: ProposedJournalLine[] = [];

  if (input.kind === 'AP') {
    lines.push({
      accountCode: input.controlGlAccountCode,
      costCenterCode: input.costCenterCode,
      description: `Liquidação AP Capital - Fact ${input.invoiceNumber}`,
      debitTx: principalStr,
      creditTx: '0.0000',
    });

    if (compareMoney(totalLateChargeStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.penaltyGlAccountCode,
        costCenterCode: input.costCenterCode,
        description: `Multa & Juros Mora AP (${daysOverdue}d) - Fact ${input.invoiceNumber}`,
        debitTx: totalLateChargeStr,
        creditTx: '0.0000',
      });
    }

    if (compareMoney(discountStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.discountGlAccountCode,
        costCenterCode: input.costCenterCode,
        description: `Desconto Pronto Pagamento Obtido - Fact ${input.invoiceNumber}`,
        debitTx: '0.0000',
        creditTx: discountStr,
      });
    }

    lines.push({
      accountCode: input.bankGlAccountCode,
      costCenterCode: input.costCenterCode,
      description: `Pagamento Bancário - Fact ${input.invoiceNumber}`,
      debitTx: '0.0000',
      creditTx: netCashStr,
    });
  } else {
    lines.push({
      accountCode: input.bankGlAccountCode,
      costCenterCode: input.costCenterCode,
      description: `Recebimento de Cliente - Fact ${input.invoiceNumber}`,
      debitTx: netCashStr,
      creditTx: '0.0000',
    });

    if (compareMoney(discountStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.discountGlAccountCode,
        costCenterCode: input.costCenterCode,
        description: `Desconto Pronto Pagamento Concedido - Fact ${input.invoiceNumber}`,
        debitTx: discountStr,
        creditTx: '0.0000',
      });
    }

    lines.push({
      accountCode: input.controlGlAccountCode,
      costCenterCode: input.costCenterCode,
      description: `Liquidação AR Capital - Fact ${input.invoiceNumber}`,
      debitTx: '0.0000',
      creditTx: principalStr,
    });

    if (compareMoney(totalLateChargeStr, '0.0000') > 0) {
      lines.push({
        accountCode: input.penaltyGlAccountCode,
        costCenterCode: input.costCenterCode,
        description: `Multa & Juros Mora Cobrados (${daysOverdue}d) - Fact ${input.invoiceNumber}`,
        debitTx: '0.0000',
        creditTx: totalLateChargeStr,
      });
    }
  }

  return {
    remainingBefore: formatScaledBigInt(remainingBeforeScaled, MONEY_SCALE),
    principalSettled: principalStr,
    remainingAfter: formatScaledBigInt(remainingAfterScaled, MONEY_SCALE),
    isFullSettlement,
    daysEarly,
    daysOverdue,
    discountAmount: discountStr,
    penaltyAmount: penaltyStr,
    interestAmount: interestStr,
    totalLateCharge: totalLateChargeStr,
    netCashAmount: netCashStr,
    newStatus: isFullSettlement ? 'PAID' : 'PARTIAL',
    journalLines: lines,
  };
}

export interface BankStatementCandidate {
  id: string;
  externalFitId: string;
  transactionDate: string;
  description: string;
  referenceCode?: string | null;
  amount: string;
  currency: string;
}

export interface LedgerReconciliationCandidate {
  journalLineId: string;
  journalEntryId: string;
  entryNumber: string;
  postingDate: string;
  referenceDoc: string;
  description: string;
  accountCode: string;
  debitTx: string;
  creditTx: string;
  reconciled: boolean;
}

export interface ReconciliationMatchResult {
  bankLineId: string;
  matchedJournalLineId: string | null;
  confidence: number;
  reason: string;
  dateDeltaDays: number | null;
}

export function matchBankStatementLines(
  bankLines: BankStatementCandidate[],
  ledgerLines: LedgerReconciliationCandidate[],
  maxDateToleranceDays: number = 4
): ReconciliationMatchResult[] {
  const usedLedgerLineIds = new Set<string>();
  const results: ReconciliationMatchResult[] = [];

  for (const bLine of bankLines) {
    const bankAmtScaled = parseDecimalToScaledBigInt(bLine.amount, MONEY_SCALE);
    let bestMatch: {
      journalLineId: string;
      confidence: number;
      reason: string;
      dateDeltaDays: number;
    } | null = null;

    for (const lLine of ledgerLines) {
      if (lLine.reconciled || usedLedgerLineIds.has(lLine.journalLineId)) {
        continue;
      }

      const debitScaled = parseDecimalToScaledBigInt(lLine.debitTx, MONEY_SCALE);
      const creditScaled = parseDecimalToScaledBigInt(lLine.creditTx, MONEY_SCALE);
      const signedLedgerAmt = debitScaled - creditScaled;

      if (bankAmtScaled !== signedLedgerAmt) {
        continue;
      }

      const dateDelta = Math.abs(daysBetweenDates(bLine.transactionDate, lLine.postingDate));
      if (dateDelta > maxDateToleranceDays) {
        continue;
      }

      let score = 65;
      const reasons: string[] = ['Valor exacto NUMERIC(19,4) correspondente'];

      if (dateDelta === 0) {
        score += 15;
        reasons.push('Mesma data de movimento (0d)');
      } else {
        score += Math.max(5, 15 - dateDelta * 3);
        reasons.push(`Janela de compensação ±${dateDelta}d`);
      }

      const bankRef = `${bLine.referenceCode || ''} ${bLine.description}`.toUpperCase();
      const ledgerRef = (lLine.referenceDoc || '').toUpperCase();
      const entryNum = (lLine.entryNumber || '').toUpperCase();

      if (ledgerRef && bankRef.includes(ledgerRef)) {
        score += 20;
        reasons.push(`Ref "${lLine.referenceDoc}" verificada`);
      } else if (entryNum && bankRef.includes(entryNum)) {
        score += 18;
        reasons.push(`Lançamento "${lLine.entryNumber}" verificado`);
      }

      score = Math.min(100, score);

      if (!bestMatch || score > bestMatch.confidence) {
        bestMatch = {
          journalLineId: lLine.journalLineId,
          confidence: score,
          reason: reasons.join(' · '),
          dateDeltaDays: dateDelta,
        };
      }
    }

    if (bestMatch) {
      usedLedgerLineIds.add(bestMatch.journalLineId);
      results.push({
        bankLineId: bLine.id,
        matchedJournalLineId: bestMatch.journalLineId,
        confidence: bestMatch.confidence,
        reason: bestMatch.reason,
        dateDeltaDays: bestMatch.dateDeltaDays,
      });
    } else {
      results.push({
        bankLineId: bLine.id,
        matchedJournalLineId: null,
        confidence: 0,
        reason: 'Sem lançamento pendente com valor igual na janela de ±4d',
        dateDeltaDays: null,
      });
    }
  }

  return results;
}

export function parseBankStatementPayload(
  rawText: string,
  format: 'CSV' | 'OFX',
  currency: string = 'MZN'
): Array<Omit<BankStatementCandidate, 'id'>> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (format === 'OFX' || trimmed.includes('<STMTTRN>')) {
    const blocks = trimmed.split('<STMTTRN>').slice(1);
    return blocks.map((block, idx) => {
      const getTag = (tag: string) => {
        const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
        const m = block.match(regex);
        return m ? m[1].trim() : '';
      };

      const dtPosted = getTag('DTPOSTED');
      const formattedDate =
        dtPosted.length >= 8 && !dtPosted.includes('-')
          ? `${dtPosted.slice(0, 4)}-${dtPosted.slice(4, 6)}-${dtPosted.slice(6, 8)}`
          : dtPosted || new Date().toISOString().slice(0, 10);

      const trnAmt = getTag('TRNAMT') || '0.0000';
      const fitId = getTag('FITID') || `OFX-${Date.now()}-${idx}`;
      const name = getTag('NAME') || getTag('MEMO') || 'Movimento Bancário OFX';
      const checkNum = getTag('CHECKNUM') || getTag('REFNUM') || '';

      return {
        externalFitId: fitId,
        transactionDate: formattedDate,
        description: name,
        referenceCode: checkNum || null,
        amount: formatScaledBigInt(parseDecimalToScaledBigInt(trnAmt, MONEY_SCALE), MONEY_SCALE),
        currency,
      };
    });
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const startIdx = lines[0].toLowerCase().includes('amount') ? 1 : 0;
  return lines.slice(startIdx).map((line, idx) => {
    const cols = line.split(',').map((c) => c.trim());
    const [fitId, txDate, desc, refCode, amt] =
      cols.length >= 5
        ? cols
        : [
            `CSV-${Date.now()}-${idx}`,
            cols[0] || new Date().toISOString().slice(0, 10),
            cols[1] || 'Transferência Bancária',
            cols[2] || '',
            cols[3] || '0.0000',
          ];

    return {
      externalFitId: fitId,
      transactionDate: txDate,
      description: desc,
      referenceCode: refCode || null,
      amount: formatScaledBigInt(parseDecimalToScaledBigInt(amt, MONEY_SCALE), MONEY_SCALE),
      currency,
    };
  });
}

// Pure TypeScript synchronous SHA-256 implementation (browser-safe, zero Node dependencies)
function sha256Hex(message: string): string {
  const utf8 = unescape(encodeURIComponent(message));
  const msgLen = utf8.length;
  const words: number[] = [];
  for (let i = 0; i < msgLen; i++) {
    words[i >> 2] |= utf8.charCodeAt(i) << (24 - (i % 4) * 8);
  }
  words[msgLen >> 2] |= 0x80 << (24 - (msgLen % 4) * 8);
  words[(((msgLen + 8) >> 6) << 4) + 15] = msgLen * 8;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));
  const w = new Array<number>(64);

  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      if (t < 16) {
        w[t] = words[i + t] | 0;
      } else {
        const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
        const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

export function computeAuditChecksum(payload: {
  entityTable: string;
  entityId: string;
  action: string;
  actorUid: string;
  newState: string;
  previousChecksum?: string;
}): string {
  const canonical = `${payload.previousChecksum || 'GENESIS'}|${payload.entityTable}|${payload.entityId}|${payload.action}|${payload.actorUid}|${payload.newState}`;
  return sha256Hex(canonical);
}
