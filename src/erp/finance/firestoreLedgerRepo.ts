import {
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { ErpOperationType, logErpFirestoreError } from '../ErpContext';
import {
  AccountItem,
  AccountingPeriodItem,
  AuditLogItem,
  BankAccountItem,
  BankStatementLineItem,
  COMPANIES,
  CompanyCode,
  CostCenterItem,
  FinanceSnapshotData,
  FinancialReportsData,
  IncomeStatementData,
  JournalEntryItem,
  JournalLineItem,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
} from './types';
import {
  ProposedJournalLine,
  addMoney,
  buildReversalLines,
  calculateInvoiceSettlement,
  compareMoney,
  computeAuditChecksum,
  matchBankStatementLines,
  parseBankStatementPayload,
  subtractMoney,
  validateAndNormalizeJournalEntry,
} from './financialEngine';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getContextualAccountName(code: string, defaultName: string, _companyCode: CompanyCode): string {
  if (code === '4010') {
    return 'Receitas de Serviços Logísticos, Fretes & Investimentos (PrimeWay)';
  }
  if (code === '4020') {
    return 'Despacho Aduaneiro, Sourcing & Consultoria de Projectos';
  }
  if (code === '5100') {
    return 'Custos de Transporte, Fretes Marítimos/Aéreos & Despacho';
  }
  return defaultName;
}

const BASE_PGC_ACCOUNTS: Array<{
  code: string;
  name: string;
  accountType: AccountItem['accountType'];
  normalBalance: AccountItem['normalBalance'];
  cashFlowCategory: AccountItem['cashFlowCategory'];
  isReconcilable: boolean;
}> = [
  { code: '1010', name: 'Nedbank Moçambique — Conta Operacional PrimeWay (MZN)', accountType: 'ASSET', normalBalance: 'DEBIT', cashFlowCategory: 'CASH', isReconcilable: true },
  { code: '1200', name: 'Clientes — Conta Corrente (Accounts Receivable)', accountType: 'ASSET', normalBalance: 'DEBIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '1510', name: 'Activos Fixos Tangíveis — Infraestrutura, Frotas & Equipamento', accountType: 'ASSET', normalBalance: 'DEBIT', cashFlowCategory: 'INVESTING', isReconcilable: false },
  { code: '2010', name: 'Fornecedores — Conta Corrente (Accounts Payable)', accountType: 'LIABILITY', normalBalance: 'CREDIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '2500', name: 'Financiamentos Bancários — Linha de Crédito Corporativa', accountType: 'LIABILITY', normalBalance: 'CREDIT', cashFlowCategory: 'FINANCING', isReconcilable: false },
  { code: '3010', name: 'Capital Social & Reservas Estatutárias', accountType: 'EQUITY', normalBalance: 'CREDIT', cashFlowCategory: 'FINANCING', isReconcilable: false },
  { code: '4010', name: 'Vendas e Prestação de Serviços Principais', accountType: 'REVENUE', normalBalance: 'CREDIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '4020', name: 'Serviços Complementares, Consultoria & Projectos', accountType: 'REVENUE', normalBalance: 'CREDIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '4050', name: 'Descontos de Pronto Pagamento Obtidos', accountType: 'REVENUE', normalBalance: 'CREDIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '4060', name: 'Juros de Mora e Multas Obtidas de Clientes', accountType: 'REVENUE', normalBalance: 'CREDIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '5050', name: 'Descontos de Pronto Pagamento Concedidos', accountType: 'EXPENSE', normalBalance: 'DEBIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '5100', name: 'Fornecimentos e Serviços de Terceiros (Operacionais)', accountType: 'EXPENSE', normalBalance: 'DEBIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '5200', name: 'Gastos com o Pessoal (Salários & INSS Moçambique)', accountType: 'EXPENSE', normalBalance: 'DEBIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
  { code: '5300', name: 'Encargos Financeiros, Multas & Auditoria Fiscal', accountType: 'EXPENSE', normalBalance: 'DEBIT', cashFlowCategory: 'OPERATING', isReconcilable: false },
];

const BASE_COST_CENTERS: Array<{
  code: string;
  companyCode: CompanyCode;
  name: string;
  department: string;
  budgetLimit: string;
}> = [
  { code: 'CC-PW-100', companyCode: 'PRIMEWAY', name: 'Operações Logísticas & Transporte Corredor Maputo/Beira', department: 'Logística & Frota', budgetLimit: '15000000.0000' },
  { code: 'CC-PW-200', companyCode: 'PRIMEWAY', name: 'Consultoria de Investimento & Despacho Aduaneiro', department: 'Investimento & Aduaneiro', budgetLimit: '10000000.0000' },
  { code: 'CC-PW-300', companyCode: 'PRIMEWAY', name: 'Administração, Finanças & Conformidade Fiscal PrimeWay', department: 'Administração', budgetLimit: '6000000.0000' },
];

const BASE_BANKS: Array<{
  companyCode: CompanyCode;
  accountNumber: string;
  bankName: string;
  iban: string;
  glAccountCode: string;
}> = [
  {
    companyCode: 'PRIMEWAY',
    accountNumber: 'NED-PW-001',
    bankName: 'Nedbank Moçambique — PrimeWay Invest e Logística',
    iban: 'MZ59004600000000000000001',
    glAccountCode: '1010',
  },
];

function getDefaultPeriodCodes(): Array<{ periodCode: string; startDate: string; endDate: string }> {
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const codes = new Set(['2026-10', '2026-11', '2026-12', currentYm]);
  return Array.from(codes)
    .sort()
    .map((periodCode) => {
      const [yStr, mStr] = periodCode.split('-');
      const y = Number(yStr) || 2026;
      const m = Number(mStr) || 11;
      const lastDay = new Date(y, m, 0).getDate();
      return {
        periodCode,
        startDate: `${periodCode}-01`,
        endDate: `${periodCode}-${String(lastDay).padStart(2, '0')}`,
      };
    });
}

let seededOnce = false;
let seedingPromise: Promise<void> | null = null;

export async function ensureFinanceSeeded(): Promise<void> {
  if (seededOnce) return;
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    try {
      const accSnap = await getDocs(collection(db, 'fin_accounts'));
      const ccSnap = await getDocs(collection(db, 'fin_cost_centers'));
      const bankSnap = await getDocs(collection(db, 'fin_bank_accounts'));
      const periodSnap = await getDocs(collection(db, 'fin_periods'));

      const existingAccIds = new Set(accSnap.docs.map((d) => d.id));
      const existingCcIds = new Set(ccSnap.docs.map((d) => d.id));
      const existingBankIds = new Set(bankSnap.docs.map((d) => d.id));
      const existingPeriodIds = new Set(periodSnap.docs.map((d) => d.id));

      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);
      let writes = 0;

      for (const acc of BASE_PGC_ACCOUNTS) {
        const id = `acc_${acc.code}`;
        if (!existingAccIds.has(id)) {
          batch.set(doc(db, 'fin_accounts', id), {
            id,
            code: acc.code,
            companyCode: 'ALL',
            name: acc.name,
            accountType: acc.accountType,
            normalBalance: acc.normalBalance,
            cashFlowCategory: acc.cashFlowCategory,
            currency: 'MZN',
            isReconcilable: acc.isReconcilable,
            isActive: true,
            createdAt: nowIso,
          });
          writes++;
        }
      }

      for (const cc of BASE_COST_CENTERS) {
        const id = `cc_${cc.code}`;
        if (!existingCcIds.has(id)) {
          batch.set(doc(db, 'fin_cost_centers', id), {
            id,
            code: cc.code,
            companyCode: cc.companyCode,
            name: cc.name,
            department: cc.department,
            budgetLimit: cc.budgetLimit,
            currency: 'MZN',
            isActive: true,
            createdAt: nowIso,
          });
          writes++;
        }
      }

      for (const bank of BASE_BANKS) {
        const id = `bank_${bank.companyCode}_${bank.accountNumber}`;
        const hasPrimewayBank = bankSnap.docs.some((d) => {
          const data = d.data() as BankAccountItem;
          return (
            data.companyCode === 'PRIMEWAY' &&
            d.id !== 'bank_PRIMEWAY_BIM-PW-400928' &&
            d.id !== 'bank_PRIMEWAY_SBM-PW-882019'
          );
        });
        if (!existingBankIds.has(id) && !hasPrimewayBank) {
          batch.set(doc(db, 'fin_bank_accounts', id), {
            id,
            companyCode: bank.companyCode,
            accountNumber: bank.accountNumber,
            bankName: bank.bankName,
            iban: bank.iban,
            currency: 'MZN',
            glAccountCode: bank.glAccountCode,
            currentBalance: '0.0000',
            lastReconciledAt: null,
            createdAt: nowIso,
          });
          writes++;
        }
      }

      // Migrate legacy auto-seeded Millennium bim / Standard Bank placeholders if untouched
      const acc1010Doc = accSnap.docs.find((d) => d.id === 'acc_1010');
      if (acc1010Doc) {
        const acc1010Data = acc1010Doc.data() as AccountItem;
        if (acc1010Data.name.includes('Millennium bim')) {
          batch.update(acc1010Doc.ref, {
            name: 'Nedbank Moçambique — Conta Operacional PrimeWay (MZN)',
          });
          writes++;
        }
      }

      const legacyDummyBankIds = ['bank_PRIMEWAY_BIM-PW-400928', 'bank_PRIMEWAY_SBM-PW-882019'];
      for (const legacyId of legacyDummyBankIds) {
        const legacyDoc = bankSnap.docs.find((d) => d.id === legacyId);
        if (legacyDoc) {
          const legacyData = legacyDoc.data() as BankAccountItem;
          const isUntouched =
            compareMoney(legacyData.currentBalance, '0.0000') === 0 && !legacyData.lastReconciledAt;
          if (isUntouched) {
            const blSnap = await getDocs(
              query(collection(db, 'fin_bank_lines'), where('bankAccountId', '==', legacyId))
            );
            if (blSnap.empty) {
              batch.delete(legacyDoc.ref);
              writes++;
            }
          }
        }
      }

      const acc1020Doc = accSnap.docs.find((d) => d.id === 'acc_1020');
      if (acc1020Doc) {
        const acc1020Lines = await getDocs(
          query(collection(db, 'fin_journal_lines'), where('accountCode', '==', '1020'))
        );
        if (acc1020Lines.empty) {
          batch.delete(acc1020Doc.ref);
          writes++;
        }
      }

      const defaultPeriods = getDefaultPeriodCodes();
      for (const companyCode of ['PRIMEWAY'] as CompanyCode[]) {
        for (const p of defaultPeriods) {
          const id = `period_${companyCode}_${p.periodCode}`;
          if (!existingPeriodIds.has(id)) {
            batch.set(doc(db, 'fin_periods', id), {
              id,
              companyCode,
              periodCode: p.periodCode,
              startDate: p.startDate,
              endDate: p.endDate,
              status: 'OPEN',
              closedBy: null,
              closedAt: null,
              closingChecksum: null,
            });
            writes++;
          }
        }
      }

      if (writes > 0) {
        await batch.commit();
      }
      seededOnce = true;
    } catch (err) {
      seedingPromise = null;
      logErpFirestoreError(err, ErpOperationType.WRITE, 'fin_seed');
      throw err;
    }
  })();

  return seedingPromise;
}

function buildReportsFromData(
  accounts: AccountItem[],
  bankAccounts: BankAccountItem[],
  entries: JournalEntryItem[],
  payables: PayableInvoiceItem[],
  receivables: ReceivableInvoiceItem[]
): FinancialReportsData {
  const accountMap = new Map(accounts.map((a) => [a.code, a]));
  const cashAccountCodes = new Set<string>([
    ...accounts.filter((a) => a.cashFlowCategory === 'CASH' || a.isReconcilable).map((a) => a.code),
    ...bankAccounts.map((b) => b.glAccountCode),
  ]);

  const computeIncomeStatement = (basis: 'ACCRUAL' | 'CASH'): IncomeStatementData => {
    const revTotals = new Map<string, string>();
    const expTotals = new Map<string, string>();

    for (const entry of entries) {
      if (entry.status === 'REVERSED') continue;
      if (basis === 'CASH') {
        const isCashEntry = entry.lines.some((l) => cashAccountCodes.has(l.accountCode));
        if (!isCashEntry) continue;
      }

      for (const line of entry.lines) {
        const acc = accountMap.get(line.accountCode);
        if (!acc) continue;
        if (acc.accountType === 'REVENUE') {
          const net = subtractMoney(line.creditBase, line.debitBase);
          revTotals.set(acc.code, addMoney(revTotals.get(acc.code) || '0.0000', net));
        } else if (acc.accountType === 'EXPENSE') {
          const net = subtractMoney(line.debitBase, line.creditBase);
          expTotals.set(acc.code, addMoney(expTotals.get(acc.code) || '0.0000', net));
        }
      }
    }

    if (basis === 'CASH') {
      for (const ar of receivables) {
        if (compareMoney(ar.receivedAmount, '0.0000') > 0) {
          const acc = accountMap.get(ar.revenueAccountCode);
          if (acc && acc.accountType === 'REVENUE') {
            revTotals.set(acc.code, addMoney(revTotals.get(acc.code) || '0.0000', ar.receivedAmount));
          }
        }
      }
      for (const ap of payables) {
        if (compareMoney(ap.paidAmount, '0.0000') > 0) {
          const acc = accountMap.get(ap.expenseAccountCode);
          if (acc && acc.accountType === 'EXPENSE') {
            expTotals.set(acc.code, addMoney(expTotals.get(acc.code) || '0.0000', ap.paidAmount));
          }
        }
      }
    }

    const revenueItems = Array.from(revTotals.entries())
      .map(([code, amount]) => ({ code, name: accountMap.get(code)?.name || code, amount }))
      .sort((a, b) => a.code.localeCompare(b.code));

    const expenseItems = Array.from(expTotals.entries())
      .map(([code, amount]) => ({ code, name: accountMap.get(code)?.name || code, amount }))
      .sort((a, b) => a.code.localeCompare(b.code));

    let totalRevenue = '0.0000';
    for (const r of revenueItems) totalRevenue = addMoney(totalRevenue, r.amount);

    let totalExpense = '0.0000';
    for (const e of expenseItems) totalExpense = addMoney(totalExpense, e.amount);

    return {
      basis,
      revenueItems,
      expenseItems,
      totalRevenue,
      totalExpense,
      netIncome: subtractMoney(totalRevenue, totalExpense),
    };
  };

  let operatingInflows = '0.0000';
  let operatingOutflows = '0.0000';
  let investingCashFlow = '0.0000';
  let financingCashFlow = '0.0000';

  for (const entry of entries) {
    if (entry.status === 'REVERSED') continue;
    const cashLines = entry.lines.filter((l) => cashAccountCodes.has(l.accountCode));
    const nonCashLines = entry.lines.filter((l) => !cashAccountCodes.has(l.accountCode));
    if (cashLines.length === 0) continue;

    let netCashEffect = '0.0000';
    for (const cl of cashLines) {
      netCashEffect = addMoney(netCashEffect, subtractMoney(cl.debitBase, cl.creditBase));
    }

    const primaryCounter = nonCashLines[0] ? accountMap.get(nonCashLines[0].accountCode) : undefined;
    const category = primaryCounter?.cashFlowCategory || 'OPERATING';

    if (category === 'FINANCING') {
      financingCashFlow = addMoney(financingCashFlow, netCashEffect);
    } else if (category === 'INVESTING') {
      investingCashFlow = addMoney(investingCashFlow, netCashEffect);
    } else if (netCashEffect.startsWith('-')) {
      operatingOutflows = addMoney(operatingOutflows, netCashEffect.slice(1));
    } else {
      operatingInflows = addMoney(operatingInflows, netCashEffect);
    }
  }

  const netOperatingCashFlow = subtractMoney(operatingInflows, operatingOutflows);
  const totalEndingCash = addMoney(addMoney(netOperatingCashFlow, investingCashFlow), financingCashFlow);

  let projectedArInflows = '0.0000';
  for (const ar of receivables) {
    if (ar.status !== 'PAID' && ar.status !== 'CANCELLED') {
      projectedArInflows = addMoney(projectedArInflows, subtractMoney(ar.originalAmount, ar.receivedAmount));
    }
  }

  let projectedApOutflows = '0.0000';
  for (const ap of payables) {
    if (ap.status !== 'PAID' && ap.status !== 'CANCELLED') {
      projectedApOutflows = addMoney(projectedApOutflows, subtractMoney(ap.originalAmount, ap.paidAmount));
    }
  }

  const projectedNetCashPosition = subtractMoney(addMoney(totalEndingCash, projectedArInflows), projectedApOutflows);

  return {
    accrualIncomeStatement: computeIncomeStatement('ACCRUAL'),
    cashIncomeStatement: computeIncomeStatement('CASH'),
    cashFlowStatement: {
      operatingInflows,
      operatingOutflows,
      netOperatingCashFlow,
      investingCashFlow,
      financingCashFlow,
      totalEndingCash,
    },
    cashFlowForecast: {
      currentCashBase: totalEndingCash,
      projectedArInflows,
      projectedApOutflows,
      projectedNetCashPosition,
    },
  };
}

export async function loadFinanceSnapshot(companyCode: CompanyCode): Promise<FinanceSnapshotData> {
  await ensureFinanceSeeded();

  try {
    const [
      accSnap,
      ccSnap,
      bankSnap,
      periodSnap,
      entrySnap,
      lineSnap,
      apSnap,
      arSnap,
      bankLineSnap,
      auditSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'fin_accounts')),
      getDocs(query(collection(db, 'fin_cost_centers'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_periods'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_journal_entries'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_journal_lines'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_payables'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_receivables'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_bank_lines'), where('companyCode', '==', companyCode))),
      getDocs(query(collection(db, 'fin_audit_logs'), where('companyCode', '==', companyCode))),
    ]);

    const rawAccounts = accSnap.docs
      .map((d) => d.data() as Omit<AccountItem, 'debitTotal' | 'creditTotal' | 'netBalance'>)
      .filter((a) => a.companyCode === 'ALL' || a.companyCode === companyCode)
      .sort((a, b) => a.code.localeCompare(b.code));

    const costCenters = ccSnap.docs
      .map((d) => d.data() as CostCenterItem)
      .sort((a, b) => a.code.localeCompare(b.code));

    const bankAccounts = bankSnap.docs
      .map((d) => d.data() as BankAccountItem)
      .sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));

    const accountingPeriods = periodSnap.docs
      .map((d) => d.data() as AccountingPeriodItem)
      .sort((a, b) => b.periodCode.localeCompare(a.periodCode));

    const allLines = lineSnap.docs.map((d) => d.data() as JournalLineItem);
    const linesByEntry = new Map<string, JournalLineItem[]>();
    for (const l of allLines) {
      const list = linesByEntry.get(l.journalEntryId) || [];
      list.push(l);
      linesByEntry.set(l.journalEntryId, list);
    }

    const journalEntries: JournalEntryItem[] = entrySnap.docs
      .map((d) => {
        const data = d.data() as Omit<JournalEntryItem, 'lines'>;
        const entryLines = (linesByEntry.get(data.id) || []).sort((a, b) => a.lineNumber - b.lineNumber);
        return { ...data, lines: entryLines };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const payables = apSnap.docs
      .map((d) => d.data() as PayableInvoiceItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const receivables = arSnap.docs
      .map((d) => d.data() as ReceivableInvoiceItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const rawBankLines = bankLineSnap.docs
      .map((d) => d.data() as Omit<BankStatementLineItem, 'suggestedJournalLineId' | 'suggestedConfidence' | 'suggestedReason' | 'matchedEntryNumber' | 'matchedEntryDate' | 'matchedEntryRef'>)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));

    const auditLogs = auditSnap.docs
      .map((d) => d.data() as AuditLogItem)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // Compute per-account totals (in base currency MZN)
    const totalsByCode = new Map<string, { debit: string; credit: string }>();
    for (const l of allLines) {
      const cur = totalsByCode.get(l.accountCode) || { debit: '0.0000', credit: '0.0000' };
      totalsByCode.set(l.accountCode, {
        debit: addMoney(cur.debit, l.debitBase),
        credit: addMoney(cur.credit, l.creditBase),
      });
    }

    const accounts: AccountItem[] = rawAccounts.map((acc) => {
      const t = totalsByCode.get(acc.code) || { debit: '0.0000', credit: '0.0000' };
      const netBalance =
        acc.normalBalance === 'DEBIT'
          ? subtractMoney(t.debit, t.credit)
          : subtractMoney(t.credit, t.debit);
      return {
        ...acc,
        name: getContextualAccountName(acc.code, acc.name, companyCode),
        debitTotal: t.debit,
        creditTotal: t.credit,
        netBalance,
      };
    });

    // Compute bank statement matching suggestions against unreconciled cash GL lines across all bank accounts
    const entryById = new Map(journalEntries.map((e) => [e.id, e]));
    const lineById = new Map(allLines.map((l) => [l.id, l]));
    const cashCodes = new Set<string>([
      ...accounts.filter((a) => a.cashFlowCategory === 'CASH' || a.isReconcilable).map((a) => a.code),
      ...bankAccounts.map((b) => b.glAccountCode),
    ]);

    const ledgerCandidates = allLines
      .filter((l) => cashCodes.has(l.accountCode))
      .map((l) => {
        const header = entryById.get(l.journalEntryId);
        return {
          journalLineId: l.id,
          journalEntryId: l.journalEntryId,
          entryNumber: header?.entryNumber || l.journalEntryId,
          postingDate: header?.postingDate || l.createdAt.slice(0, 10),
          referenceDoc: header?.referenceDoc || '',
          description: l.description,
          accountCode: l.accountCode,
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          reconciled: l.reconciled,
        };
      });

    const unmatchedBankLines = rawBankLines.filter((b) => b.status === 'UNMATCHED');
    const suggestions = matchBankStatementLines(unmatchedBankLines, ledgerCandidates, 4);
    const suggestionMap = new Map(suggestions.map((s) => [s.bankLineId, s]));

    const bankStatementLines: BankStatementLineItem[] = rawBankLines.map((b) => {
      const sug = suggestionMap.get(b.id);
      const linkedLine = b.matchedJournalLineId ? lineById.get(b.matchedJournalLineId) : undefined;
      const linkedEntry = linkedLine ? entryById.get(linkedLine.journalEntryId) : undefined;
      return {
        ...b,
        suggestedJournalLineId: sug?.matchedJournalLineId || null,
        suggestedConfidence: sug?.confidence || 0,
        suggestedReason: sug?.reason || null,
        matchedEntryNumber: linkedEntry?.entryNumber || null,
        matchedEntryDate: linkedEntry?.postingDate || null,
        matchedEntryRef: linkedEntry?.referenceDoc || null,
      };
    });

    const reports = buildReportsFromData(accounts, bankAccounts, journalEntries, payables, receivables);

    return {
      company: COMPANIES[companyCode],
      accounts,
      costCenters,
      bankAccounts,
      accountingPeriods,
      journalEntries,
      accountsPayable: payables,
      accountsReceivable: receivables,
      bankStatementLines,
      auditLogs,
      reports,
    };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.LIST, `finance_${companyCode}`);
    throw err;
  }
}

async function getLatestAuditChecksum(companyCode: CompanyCode): Promise<string> {
  const snap = await getDocs(query(collection(db, 'fin_audit_logs'), where('companyCode', '==', companyCode)));
  const logs = snap.docs.map((d) => d.data() as AuditLogItem).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return logs[0]?.checksum || 'GENESIS';
}

async function assertPeriodOpen(companyCode: CompanyCode, rawPeriodCode: string, fallbackDate?: string): Promise<string> {
  const periodCode =
    rawPeriodCode && /^\d{4}-\d{2}$/.test(rawPeriodCode.trim())
      ? rawPeriodCode.trim()
      : fallbackDate && fallbackDate.length >= 7
      ? fallbackDate.slice(0, 7)
      : new Date().toISOString().slice(0, 7);

  const periodId = `period_${companyCode}_${periodCode}`;
  const periodRef = doc(db, 'fin_periods', periodId);

  const existingSnap = await getDocs(
    query(collection(db, 'fin_periods'), where('companyCode', '==', companyCode), where('periodCode', '==', periodCode))
  );

  if (existingSnap.empty) {
    const [yStr, mStr] = periodCode.split('-');
    const y = Number(yStr) || 2026;
    const m = Number(mStr) || 11;
    const lastDay = new Date(y, m, 0).getDate();
    const batch = writeBatch(db);
    batch.set(periodRef, {
      id: periodId,
      companyCode,
      periodCode,
      startDate: `${periodCode}-01`,
      endDate: `${periodCode}-${String(lastDay).padStart(2, '0')}`,
      status: 'OPEN',
      closedBy: null,
      closedAt: null,
      closingChecksum: null,
    });
    await batch.commit();
    return periodCode;
  }

  const period = existingSnap.docs[0].data() as AccountingPeriodItem;
  if (period.status !== 'OPEN') {
    throw new Error(
      `O período contabilístico ${periodCode} encontra-se fechado (${period.status}). Reabra o período em DRE & Auditoria para lançar movimentos.`
    );
  }
  return periodCode;
}

async function getNextEntryNumber(companyCode: CompanyCode): Promise<string> {
  const prefix = 'PW';
  const snap = await getDocs(query(collection(db, 'fin_journal_entries'), where('companyCode', '==', companyCode)));
  const count = snap.size + 1;
  return `JE-${prefix}-${String(count).padStart(4, '0')}`;
}

export async function createAccountCommand(params: {
  companyCode: CompanyCode;
  code: string;
  name: string;
  accountType: AccountItem['accountType'];
  cashFlowCategory: AccountItem['cashFlowCategory'];
}): Promise<void> {
  await ensureFinanceSeeded();
  const cleanCode = params.code.trim();
  const cleanName = params.name.trim();
  if (!cleanCode || !cleanName) {
    throw new Error('O código e o nome da conta são obrigatórios.');
  }

  const existing = await getDocs(query(collection(db, 'fin_accounts'), where('code', '==', cleanCode)));
  if (!existing.empty) {
    throw new Error(`A conta PGC ${cleanCode} já existe no Plano de Contas.`);
  }

  const normalBalance = params.accountType === 'ASSET' || params.accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
  const id = `acc_${cleanCode.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'fin_accounts', id), {
    id,
    code: cleanCode,
    companyCode: params.companyCode,
    name: cleanName,
    accountType: params.accountType,
    normalBalance,
    cashFlowCategory: params.cashFlowCategory || 'OPERATING',
    currency: 'MZN',
    isReconcilable: false,
    isActive: true,
    createdAt: new Date().toISOString(),
  });

  try {
    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.CREATE, `fin_accounts/${id}`);
    throw err;
  }
}

export async function createJournalEntryCommand(params: {
  companyCode: CompanyCode;
  idempotencyKey: string;
  postingDate: string;
  periodCode: string;
  description: string;
  referenceDoc: string;
  sourceModule?: JournalEntryItem['sourceModule'];
  transactionCurrency: string;
  exchangeRate: string;
  lines: ProposedJournalLine[];
  actorUid: string;
  actorEmail: string;
}): Promise<{ entryNumber: string }> {
  await ensureFinanceSeeded();
  const postingDate = params.postingDate || new Date().toISOString().slice(0, 10);
  const validated = validateAndNormalizeJournalEntry(params.lines, params.exchangeRate || '1.00000000');
  if (!validated.valid) {
    throw new Error(validated.error || 'Linhas de lançamento inválidas.');
  }

  if (params.idempotencyKey) {
    const dup = await getDocs(
      query(
        collection(db, 'fin_journal_entries'),
        where('companyCode', '==', params.companyCode),
        where('idempotencyKey', '==', params.idempotencyKey)
      )
    );
    if (!dup.empty) {
      return { entryNumber: (dup.docs[0].data() as JournalEntryItem).entryNumber };
    }
  }

  const periodCode = await assertPeriodOpen(params.companyCode, params.periodCode, postingDate);
  const entryNumber = await getNextEntryNumber(params.companyCode);
  const entryId = makeSafeId(`je_${params.companyCode}`);
  const nowIso = new Date().toISOString();
  const prefix = 'PW';
  const cleanDescription =
    (params.description || '').trim() ||
    validated.lines[0]?.description ||
    `Lançamento Contabilístico — ${COMPANIES[params.companyCode].shortName}`;
  const cleanRefDoc = (params.referenceDoc || '').trim() || `DOC-${prefix}-${entryNumber.slice(-3)}`;

  const bankSnap = await getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', params.companyCode)));
  const banks = bankSnap.docs.map((d) => d.data() as BankAccountItem);
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);

  const batch = writeBatch(db);

  batch.set(doc(db, 'fin_journal_entries', entryId), {
    id: entryId,
    companyCode: params.companyCode,
    entryNumber,
    postingDate,
    periodCode,
    description: cleanDescription.slice(0, 500),
    referenceDoc: cleanRefDoc.slice(0, 128),
    sourceModule: params.sourceModule || 'MANUAL_GL',
    status: 'POSTED',
    baseCurrency: 'MZN',
    transactionCurrency: params.transactionCurrency || 'MZN',
    exchangeRate: validated.exchangeRate,
    totalDebit: validated.totalDebitBase,
    totalCredit: validated.totalCreditBase,
    reversedFromId: null,
    reversalEntryId: null,
    idempotencyKey: params.idempotencyKey || null,
    createdBy: params.actorEmail,
    createdAt: nowIso,
  });

  const bankDeltaById = new Map<string, string>();
  for (const l of validated.lines) {
    const lineId = makeSafeId(`jl_${entryId}_${l.lineNumber}`);
    batch.set(doc(db, 'fin_journal_lines', lineId), {
      id: lineId,
      journalEntryId: entryId,
      companyCode: params.companyCode,
      lineNumber: l.lineNumber,
      accountCode: l.accountCode,
      costCenterCode: l.costCenterCode || null,
      description: (l.description || cleanDescription).slice(0, 500),
      debitTx: l.debitTx,
      creditTx: l.creditTx,
      debitBase: l.debitBase,
      creditBase: l.creditBase,
      reconciled: false,
      bankStatementLineId: null,
      createdAt: nowIso,
    });

    const bank = banks.find((b) => b.glAccountCode === l.accountCode);
    if (bank) {
      const current = bankDeltaById.get(bank.id) ?? bank.currentBalance;
      const updated = subtractMoney(addMoney(current, l.debitBase), l.creditBase);
      bankDeltaById.set(bank.id, updated);
    }
  }

  for (const [bankId, newBalance] of bankDeltaById.entries()) {
    batch.update(doc(db, 'fin_bank_accounts', bankId), { currentBalance: newBalance });
  }

  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    entryNumber,
    postingDate,
    totalDebitBase: validated.totalDebitBase,
    currency: 'MZN',
  }).slice(0, 3900);

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const checksum = computeAuditChecksum({
    entityTable: 'fin_journal_entries',
    entityId: entryNumber,
    action: 'INSERT_JOURNAL',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_journal_entries',
    entityId: entryNumber,
    action: 'INSERT_JOURNAL',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: params.idempotencyKey || null,
    previousState: null,
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
    return { entryNumber };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.WRITE, `fin_journal_entries/${entryId}`);
    throw err;
  }
}

export async function reverseJournalEntryCommand(params: {
  companyCode: CompanyCode;
  entry: JournalEntryItem;
  reason: string;
  periodCode: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ reversalEntryNumber: string }> {
  if (params.entry.status === 'REVERSED') {
    throw new Error(`O lançamento ${params.entry.entryNumber} já foi estornado.`);
  }

  const periodCode = await assertPeriodOpen(params.companyCode, params.periodCode, params.entry.postingDate);
  const reversalLines = buildReversalLines(params.entry.lines);
  const validated = validateAndNormalizeJournalEntry(reversalLines, params.entry.exchangeRate);
  if (!validated.valid) {
    throw new Error(validated.error || 'Falha ao gerar linhas de estorno.');
  }

  const reversalEntryNumber = await getNextEntryNumber(params.companyCode);
  const reversalId = makeSafeId(`je_${params.companyCode}_rev`);
  const nowIso = new Date().toISOString();
  const postingDate = nowIso.slice(0, 10);

  const bankSnap = await getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', params.companyCode)));
  const banks = bankSnap.docs.map((d) => d.data() as BankAccountItem);
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);

  const batch = writeBatch(db);

  batch.set(doc(db, 'fin_journal_entries', reversalId), {
    id: reversalId,
    companyCode: params.companyCode,
    entryNumber: reversalEntryNumber,
    postingDate,
    periodCode,
    description: `[ESTORNO ${params.entry.entryNumber}] ${params.reason}`.slice(0, 500),
    referenceDoc: params.entry.referenceDoc,
    sourceModule: 'REVERSAL',
    status: 'POSTED',
    baseCurrency: params.entry.baseCurrency,
    transactionCurrency: params.entry.transactionCurrency,
    exchangeRate: validated.exchangeRate,
    totalDebit: validated.totalDebitBase,
    totalCredit: validated.totalCreditBase,
    reversedFromId: params.entry.id,
    reversalEntryId: null,
    idempotencyKey: null,
    createdBy: params.actorEmail,
    createdAt: nowIso,
  });

  batch.update(doc(db, 'fin_journal_entries', params.entry.id), {
    status: 'REVERSED',
    reversalEntryId: reversalId,
  });

  const bankDeltaById = new Map<string, string>();
  for (const l of validated.lines) {
    const lineId = makeSafeId(`jl_${reversalId}_${l.lineNumber}`);
    batch.set(doc(db, 'fin_journal_lines', lineId), {
      id: lineId,
      journalEntryId: reversalId,
      companyCode: params.companyCode,
      lineNumber: l.lineNumber,
      accountCode: l.accountCode,
      costCenterCode: l.costCenterCode || null,
      description: l.description.slice(0, 500),
      debitTx: l.debitTx,
      creditTx: l.creditTx,
      debitBase: l.debitBase,
      creditBase: l.creditBase,
      reconciled: false,
      bankStatementLineId: null,
      createdAt: nowIso,
    });

    const bank = banks.find((b) => b.glAccountCode === l.accountCode);
    if (bank) {
      const current = bankDeltaById.get(bank.id) ?? bank.currentBalance;
      const updated = subtractMoney(addMoney(current, l.debitBase), l.creditBase);
      bankDeltaById.set(bank.id, updated);
    }
  }

  for (const [bankId, newBalance] of bankDeltaById.entries()) {
    batch.update(doc(db, 'fin_bank_accounts', bankId), { currentBalance: newBalance });
  }

  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    originalEntryNumber: params.entry.entryNumber,
    reversalEntryNumber,
    reason: params.reason,
  }).slice(0, 3900);

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const checksum = computeAuditChecksum({
    entityTable: 'fin_journal_entries',
    entityId: reversalEntryNumber,
    action: 'REVERSE_JOURNAL',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_journal_entries',
    entityId: reversalEntryNumber,
    action: 'REVERSE_JOURNAL',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: JSON.stringify({ id: params.entry.id, status: 'POSTED' }),
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
    return { reversalEntryNumber };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.UPDATE, `fin_journal_entries/${params.entry.id}`);
    throw err;
  }
}

export async function createInvoiceCommand(params: {
  companyCode: CompanyCode;
  kind: 'AP' | 'AR';
  invoiceNumber: string;
  counterpartyName: string;
  crmClientId?: string | null;
  debitNoteId?: string | null;
  allowDuplicateDebitNote?: boolean;
  costCenterCode: string;
  glAccountCode: string;
  issueDate: string;
  periodCode: string;
  dueDate: string;
  earlyDiscountDate?: string;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ invoiceNumber: string; entryNumber: string }> {
  await ensureFinanceSeeded();
  const prefix = 'PW';

  if (params.kind === 'AR' && params.debitNoteId && !params.allowDuplicateDebitNote) {
    const existingLinked = await getDocs(
      query(collection(db, 'fin_receivables'), where('debitNoteId', '==', params.debitNoteId))
    );
    const activeMatch = existingLinked.docs
      .map((d) => d.data() as ReceivableInvoiceItem)
      .find((inv) => inv.status !== 'CANCELLED');
    if (activeMatch) {
      throw new Error(
        `Esta Nota de Débito já está contabilizada na factura ${activeMatch.invoiceNumber} (${activeMatch.customerName}).`
      );
    }
  }

  let finalInvoiceNumber = (params.invoiceNumber || '').trim();
  if (!finalInvoiceNumber) {
    finalInvoiceNumber = `FACT-${prefix}-${params.kind}-${Date.now().toString().slice(-4)}`;
  } else {
    const [existingAp, existingAr] = await Promise.all([
      getDocs(query(collection(db, 'fin_payables'), where('invoiceNumber', '==', finalInvoiceNumber))),
      getDocs(query(collection(db, 'fin_receivables'), where('invoiceNumber', '==', finalInvoiceNumber))),
    ]);
    if (!existingAp.empty || !existingAr.empty) {
      finalInvoiceNumber = `${finalInvoiceNumber}-${Date.now().toString().slice(-4)}`;
    }
  }

  const cleanCounterparty =
    (params.counterpartyName || '').trim() ||
    (params.kind === 'AR' ? 'Cliente Corporativo' : 'Fornecedor Corporativo');

  const lines: ProposedJournalLine[] =
    params.kind === 'AP'
      ? [
          {
            accountCode: params.glAccountCode || '5100',
            costCenterCode: params.costCenterCode || null,
            description: `Factura de Fornecedor — ${cleanCounterparty}`,
            debitTx: params.originalAmount,
            creditTx: '0.0000',
          },
          {
            accountCode: '2010',
            costCenterCode: params.costCenterCode || null,
            description: `Fornecedores Conta Corrente — ${finalInvoiceNumber}`,
            debitTx: '0.0000',
            creditTx: params.originalAmount,
          },
        ]
      : [
          {
            accountCode: '1200',
            costCenterCode: params.costCenterCode || null,
            description: `Clientes Conta Corrente — ${finalInvoiceNumber}`,
            debitTx: params.originalAmount,
            creditTx: '0.0000',
          },
          {
            accountCode: params.glAccountCode || '4010',
            costCenterCode: params.costCenterCode || null,
            description: `Factura Emitida a Cliente — ${cleanCounterparty}`,
            debitTx: '0.0000',
            creditTx: params.originalAmount,
          },
        ];

  const validated = validateAndNormalizeJournalEntry(lines, params.exchangeRate || '1.00000000');
  if (!validated.valid) {
    throw new Error(validated.error || 'Valores da factura inválidos.');
  }

  const periodCode = await assertPeriodOpen(params.companyCode, params.periodCode, params.issueDate);
  const entryNumber = await getNextEntryNumber(params.companyCode);
  const entryId = makeSafeId(`je_${params.companyCode}_accr`);
  const invoiceId = makeSafeId(params.kind === 'AP' ? `ap_${params.companyCode}` : `ar_${params.companyCode}`);
  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);

  const batch = writeBatch(db);

  batch.set(doc(db, 'fin_journal_entries', entryId), {
    id: entryId,
    companyCode: params.companyCode,
    entryNumber,
    postingDate: params.issueDate,
    periodCode,
    description: `Registo de Factura ${params.kind} — ${cleanCounterparty}`.slice(0, 500),
    referenceDoc: finalInvoiceNumber.slice(0, 128),
    sourceModule: 'INVOICE_ACCRUAL',
    status: 'POSTED',
    baseCurrency: 'MZN',
    transactionCurrency: params.currency || 'MZN',
    exchangeRate: validated.exchangeRate,
    totalDebit: validated.totalDebitBase,
    totalCredit: validated.totalCreditBase,
    reversedFromId: null,
    reversalEntryId: null,
    idempotencyKey: null,
    createdBy: params.actorEmail,
    createdAt: nowIso,
  });

  for (const l of validated.lines) {
    const lineId = makeSafeId(`jl_${entryId}_${l.lineNumber}`);
    batch.set(doc(db, 'fin_journal_lines', lineId), {
      id: lineId,
      journalEntryId: entryId,
      companyCode: params.companyCode,
      lineNumber: l.lineNumber,
      accountCode: l.accountCode,
      costCenterCode: l.costCenterCode || null,
      description: l.description.slice(0, 500),
      debitTx: l.debitTx,
      creditTx: l.creditTx,
      debitBase: l.debitBase,
      creditBase: l.creditBase,
      reconciled: false,
      bankStatementLineId: null,
      createdAt: nowIso,
    });
  }

  if (params.kind === 'AP') {
    batch.set(doc(db, 'fin_payables', invoiceId), {
      id: invoiceId,
      companyCode: params.companyCode,
      invoiceNumber: finalInvoiceNumber,
      vendorName: cleanCounterparty.slice(0, 250),
      costCenterCode: params.costCenterCode,
      expenseAccountCode: params.glAccountCode || '5100',
      issueDate: params.issueDate,
      dueDate: params.dueDate,
      earlyDiscountDate: params.earlyDiscountDate || null,
      earlyDiscountRate: params.earlyDiscountRate || '0.0200',
      overduePenaltyRate: params.overduePenaltyRate || '0.0200',
      dailyInterestRate: params.dailyInterestRate || '0.000333',
      currency: params.currency || 'MZN',
      exchangeRate: validated.exchangeRate,
      originalAmount: validated.totalDebitTx,
      paidAmount: '0.0000',
      discountTaken: '0.0000',
      penaltyApplied: '0.0000',
      status: 'OPEN',
      accrualJournalEntryId: entryId,
      lastSettlementEntryId: null,
      createdAt: nowIso,
    });
  } else {
    batch.set(doc(db, 'fin_receivables', invoiceId), {
      id: invoiceId,
      companyCode: params.companyCode,
      invoiceNumber: finalInvoiceNumber,
      customerName: cleanCounterparty.slice(0, 250),
      crmClientId: params.crmClientId || null,
      debitNoteId: params.debitNoteId || null,
      costCenterCode: params.costCenterCode,
      revenueAccountCode: params.glAccountCode || '4010',
      issueDate: params.issueDate,
      dueDate: params.dueDate,
      earlyDiscountDate: params.earlyDiscountDate || null,
      earlyDiscountRate: params.earlyDiscountRate || '0.0200',
      overduePenaltyRate: params.overduePenaltyRate || '0.0200',
      dailyInterestRate: params.dailyInterestRate || '0.000333',
      currency: params.currency || 'MZN',
      exchangeRate: validated.exchangeRate,
      originalAmount: validated.totalDebitTx,
      receivedAmount: '0.0000',
      discountGiven: '0.0000',
      penaltyCharged: '0.0000',
      status: 'OPEN',
      accrualJournalEntryId: entryId,
      lastSettlementEntryId: null,
      createdAt: nowIso,
    });
  }

  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    kind: params.kind,
    invoiceNumber: finalInvoiceNumber,
    counterparty: cleanCounterparty,
    originalAmount: validated.totalDebitTx,
    entryNumber,
  }).slice(0, 3900);

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const checksum = computeAuditChecksum({
    entityTable: params.kind === 'AP' ? 'fin_payables' : 'fin_receivables',
    entityId: finalInvoiceNumber,
    action: 'INVOICE_ACCRUAL',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: params.kind === 'AP' ? 'fin_payables' : 'fin_receivables',
    entityId: finalInvoiceNumber,
    action: 'INVOICE_ACCRUAL',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: null,
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
    return { invoiceNumber: finalInvoiceNumber, entryNumber };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.CREATE, params.kind === 'AP' ? 'fin_payables' : 'fin_receivables');
    throw err;
  }
}

export async function settleInvoiceCommand(params: {
  companyCode: CompanyCode;
  kind: 'AP' | 'AR';
  invoiceId: string;
  paymentDate: string;
  periodCode: string;
  settlementPrincipalAmount: string;
  bankGlAccountCode: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ entryNumber: string; newStatus: string }> {
  await ensureFinanceSeeded();
  const periodCode = await assertPeriodOpen(params.companyCode, params.periodCode, params.paymentDate);
  const entryNumber = await getNextEntryNumber(params.companyCode);
  const entryId = makeSafeId(`je_${params.companyCode}_settle`);
  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);

  const bankSnap = await getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', params.companyCode)));
  const banks = bankSnap.docs.map((d) => d.data() as BankAccountItem);

  const colName = params.kind === 'AP' ? 'fin_payables' : 'fin_receivables';
  const invoiceRef = doc(db, colName, params.invoiceId);

  try {
    const newStatus = await runTransaction(db, async (tx) => {
      const invDoc = await tx.get(invoiceRef);
      if (!invDoc.exists()) {
        throw new Error(`Factura ${params.kind} não encontrada.`);
      }

      const invData = invDoc.data() as PayableInvoiceItem | ReceivableInvoiceItem;
      const alreadySettled =
        params.kind === 'AP'
          ? (invData as PayableInvoiceItem).paidAmount
          : (invData as ReceivableInvoiceItem).receivedAmount;

      const calcResult = calculateInvoiceSettlement({
        kind: params.kind,
        invoiceNumber: invData.invoiceNumber,
        originalAmount: invData.originalAmount,
        alreadySettledAmount: alreadySettled,
        settlementPrincipalAmount: params.settlementPrincipalAmount,
        paymentDate: params.paymentDate,
        dueDate: invData.dueDate,
        earlyDiscountDate: invData.earlyDiscountDate,
        earlyDiscountRate: invData.earlyDiscountRate,
        overduePenaltyRate: invData.overduePenaltyRate,
        dailyInterestRate: invData.dailyInterestRate,
        exchangeRate: invData.exchangeRate,
        bankGlAccountCode: params.bankGlAccountCode,
        controlGlAccountCode: params.kind === 'AP' ? '2010' : '1200',
        discountGlAccountCode: params.kind === 'AP' ? '4050' : '5050',
        penaltyGlAccountCode: params.kind === 'AP' ? '5300' : '4060',
        costCenterCode: invData.costCenterCode,
      });

      const validatedJE = validateAndNormalizeJournalEntry(calcResult.journalLines, invData.exchangeRate);
      if (!validatedJE.valid) {
        throw new Error(validatedJE.error || 'Lançamento de liquidação desequilibrado.');
      }

      tx.set(doc(db, 'fin_journal_entries', entryId), {
        id: entryId,
        companyCode: params.companyCode,
        entryNumber,
        postingDate: params.paymentDate,
        periodCode,
        description: `Liquidação de Factura ${params.kind} (${calcResult.newStatus}) — ${invData.invoiceNumber}`.slice(0, 500),
        referenceDoc: invData.invoiceNumber.slice(0, 128),
        sourceModule: params.kind === 'AP' ? 'AP_SETTLEMENT' : 'AR_SETTLEMENT',
        status: 'POSTED',
        baseCurrency: 'MZN',
        transactionCurrency: invData.currency,
        exchangeRate: validatedJE.exchangeRate,
        totalDebit: validatedJE.totalDebitBase,
        totalCredit: validatedJE.totalCreditBase,
        reversedFromId: null,
        reversalEntryId: null,
        idempotencyKey: null,
        createdBy: params.actorEmail,
        createdAt: nowIso,
      });

      const bankDeltaById = new Map<string, string>();
      for (const l of validatedJE.lines) {
        const lineId = makeSafeId(`jl_${entryId}_${l.lineNumber}`);
        tx.set(doc(db, 'fin_journal_lines', lineId), {
          id: lineId,
          journalEntryId: entryId,
          companyCode: params.companyCode,
          lineNumber: l.lineNumber,
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode || null,
          description: l.description.slice(0, 500),
          debitTx: l.debitTx,
          creditTx: l.creditTx,
          debitBase: l.debitBase,
          creditBase: l.creditBase,
          reconciled: false,
          bankStatementLineId: null,
          createdAt: nowIso,
        });

        const bank = banks.find((b) => b.glAccountCode === l.accountCode);
        if (bank) {
          const current = bankDeltaById.get(bank.id) ?? bank.currentBalance;
          const updated = subtractMoney(addMoney(current, l.debitBase), l.creditBase);
          bankDeltaById.set(bank.id, updated);
        }
      }

      for (const [bankId, newBalance] of bankDeltaById.entries()) {
        tx.update(doc(db, 'fin_bank_accounts', bankId), { currentBalance: newBalance });
      }

      if (params.kind === 'AP') {
        const ap = invData as PayableInvoiceItem;
        tx.update(invoiceRef, {
          paidAmount: addMoney(ap.paidAmount, calcResult.principalSettled),
          discountTaken: addMoney(ap.discountTaken, calcResult.discountAmount),
          penaltyApplied: addMoney(ap.penaltyApplied, calcResult.totalLateCharge),
          status: calcResult.newStatus,
          lastSettlementEntryId: entryId,
        });
      } else {
        const ar = invData as ReceivableInvoiceItem;
        tx.update(invoiceRef, {
          receivedAmount: addMoney(ar.receivedAmount, calcResult.principalSettled),
          discountGiven: addMoney(ar.discountGiven, calcResult.discountAmount),
          penaltyCharged: addMoney(ar.penaltyCharged, calcResult.totalLateCharge),
          status: calcResult.newStatus,
          lastSettlementEntryId: entryId,
        });
      }

      const newStateJson = JSON.stringify({
        companyCode: params.companyCode,
        invoiceNumber: invData.invoiceNumber,
        principalSettled: calcResult.principalSettled,
        discountAmount: calcResult.discountAmount,
        totalLateCharge: calcResult.totalLateCharge,
        netCashAmount: calcResult.netCashAmount,
        newStatus: calcResult.newStatus,
        journalEntryNumber: entryNumber,
      }).slice(0, 3900);

      const auditId = makeSafeId(`aud_${params.companyCode}`);
      const checksum = computeAuditChecksum({
        entityTable: colName,
        entityId: invData.invoiceNumber,
        action: params.kind === 'AP' ? 'SETTLE_AP' : 'SETTLE_AR',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      tx.set(doc(db, 'fin_audit_logs', auditId), {
        id: auditId,
        companyCode: params.companyCode,
        entityTable: colName,
        entityId: invData.invoiceNumber,
        action: params.kind === 'AP' ? 'SETTLE_AP' : 'SETTLE_AR',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        idempotencyKey: null,
        previousState: null,
        newState: newStateJson,
        checksum,
        createdAt: nowIso,
      });

      return calcResult.newStatus;
    });

    return { entryNumber, newStatus };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.UPDATE, `${colName}/${params.invoiceId}`);
    throw err;
  }
}

export async function ingestBankStatementCommand(params: {
  companyCode: CompanyCode;
  bankAccountId: string;
  format: 'OFX' | 'CSV';
  rawPayload: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ insertedCount: number }> {
  await ensureFinanceSeeded();
  const parsedLines = parseBankStatementPayload(params.rawPayload, params.format, 'MZN');
  if (parsedLines.length === 0) {
    throw new Error('Nenhuma transacção válida encontrada no extracto OFX/CSV.');
  }

  const existingSnap = await getDocs(
    query(collection(db, 'fin_bank_lines'), where('companyCode', '==', params.companyCode))
  );
  const existingFitIds = new Set(existingSnap.docs.map((d) => (d.data() as BankStatementLineItem).externalFitId));

  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);
  const batch = writeBatch(db);
  let insertedCount = 0;

  for (let idx = 0; idx < parsedLines.length; idx++) {
    const item = parsedLines[idx];
    if (existingFitIds.has(item.externalFitId)) continue;
    existingFitIds.add(item.externalFitId);

    const id = makeSafeId(`bl_${params.companyCode}_${idx}`);
    batch.set(doc(db, 'fin_bank_lines', id), {
      id,
      companyCode: params.companyCode,
      bankAccountId: params.bankAccountId,
      externalFitId: item.externalFitId.slice(0, 128),
      transactionDate: item.transactionDate,
      description: item.description.slice(0, 500),
      referenceCode: item.referenceCode ? item.referenceCode.slice(0, 128) : null,
      amount: item.amount,
      currency: item.currency || 'MZN',
      status: 'UNMATCHED',
      matchedJournalLineId: null,
      matchConfidence: 0,
      matchReason: null,
      importedAt: nowIso,
    });
    insertedCount++;
  }

  if (insertedCount === 0) {
    return { insertedCount: 0 };
  }

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    bankAccountId: params.bankAccountId,
    format: params.format,
    insertedCount,
  }).slice(0, 3900);

  const checksum = computeAuditChecksum({
    entityTable: 'fin_bank_lines',
    entityId: params.bankAccountId,
    action: 'INGEST_BANK_STATEMENT',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_bank_lines',
    entityId: params.bankAccountId,
    action: 'INGEST_BANK_STATEMENT',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: null,
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
    return { insertedCount };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.CREATE, 'fin_bank_lines');
    throw err;
  }
}

export async function confirmBankReconciliationCommand(params: {
  companyCode: CompanyCode;
  bankStatementLineId: string;
  journalLineId: string;
  confidence: number;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);
  const bankLineRef = doc(db, 'fin_bank_lines', params.bankStatementLineId);
  const journalLineRef = doc(db, 'fin_journal_lines', params.journalLineId);

  try {
    await runTransaction(db, async (tx) => {
      const [bSnap, jSnap] = await Promise.all([tx.get(bankLineRef), tx.get(journalLineRef)]);
      if (!bSnap.exists()) throw new Error('Linha do extracto bancário não encontrada.');
      if (!jSnap.exists()) throw new Error('Linha do Diário Geral não encontrada.');

      const bData = bSnap.data() as BankStatementLineItem;

      tx.update(bankLineRef, {
        status: 'RECONCILED',
        matchedJournalLineId: params.journalLineId,
        matchConfidence: Math.min(100, Math.max(0, Math.round(params.confidence))),
        matchReason: params.reason.slice(0, 500),
      });

      tx.update(journalLineRef, {
        reconciled: true,
        bankStatementLineId: params.bankStatementLineId,
      });

      tx.update(doc(db, 'fin_bank_accounts', bData.bankAccountId), {
        lastReconciledAt: nowIso,
      });

      const auditId = makeSafeId(`aud_${params.companyCode}`);
      const newStateJson = JSON.stringify({
        companyCode: params.companyCode,
        bankStatementLineId: params.bankStatementLineId,
        journalLineId: params.journalLineId,
        confidence: params.confidence,
      }).slice(0, 3900);

      const checksum = computeAuditChecksum({
        entityTable: 'fin_bank_lines',
        entityId: params.bankStatementLineId,
        action: 'RECONCILE_BANK',
        actorUid: params.actorUid,
        newState: newStateJson,
        previousChecksum: prevChecksum,
      });

      tx.set(doc(db, 'fin_audit_logs', auditId), {
        id: auditId,
        companyCode: params.companyCode,
        entityTable: 'fin_bank_lines',
        entityId: params.bankStatementLineId,
        action: 'RECONCILE_BANK',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        idempotencyKey: null,
        previousState: null,
        newState: newStateJson,
        checksum,
        createdAt: nowIso,
      });
    });
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.UPDATE, `fin_bank_lines/${params.bankStatementLineId}`);
    throw err;
  }
}

export async function toggleAccountingPeriodCommand(params: {
  companyCode: CompanyCode;
  periodId: string;
  periodCode: string;
  targetStatus: 'OPEN' | 'LOCKED';
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);
  const closingChecksum =
    params.targetStatus === 'LOCKED'
      ? computeAuditChecksum({
          entityTable: 'fin_periods',
          entityId: params.periodCode,
          action: 'CLOSE_PERIOD',
          actorUid: params.actorUid,
          newState: params.periodCode,
          previousChecksum: prevChecksum,
        })
      : null;

  const batch = writeBatch(db);
  batch.update(doc(db, 'fin_periods', params.periodId), {
    status: params.targetStatus,
    closedBy: params.targetStatus === 'LOCKED' ? params.actorEmail : null,
    closedAt: params.targetStatus === 'LOCKED' ? nowIso : null,
    closingChecksum,
  });

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    periodCode: params.periodCode,
    status: params.targetStatus,
  }).slice(0, 3900);

  const checksum = computeAuditChecksum({
    entityTable: 'fin_periods',
    entityId: params.periodCode,
    action: params.targetStatus === 'LOCKED' ? 'CLOSE_PERIOD' : 'REOPEN_PERIOD',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_periods',
    entityId: params.periodCode,
    action: params.targetStatus === 'LOCKED' ? 'CLOSE_PERIOD' : 'REOPEN_PERIOD',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: null,
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.UPDATE, `fin_periods/${params.periodId}`);
    throw err;
  }
}

async function syncBankBalancesForCompany(companyCode: CompanyCode): Promise<void> {
  const [bankSnap, lineSnap] = await Promise.all([
    getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', companyCode))),
    getDocs(query(collection(db, 'fin_journal_lines'), where('companyCode', '==', companyCode))),
  ]);

  const lines = lineSnap.docs.map((d) => d.data() as JournalLineItem);
  const batch = writeBatch(db);

  for (const bankDoc of bankSnap.docs) {
    const bank = bankDoc.data() as BankAccountItem;
    let bal = '0.0000';
    for (const l of lines) {
      if (l.accountCode === bank.glAccountCode) {
        bal = addMoney(bal, subtractMoney(l.debitBase, l.creditBase));
      }
    }
    batch.update(bankDoc.ref, { currentBalance: bal });
  }
  await batch.commit();
}

export async function deleteJournalEntryCommand(companyCode: CompanyCode, entry: JournalEntryItem): Promise<void> {
  try {
    const batch = writeBatch(db);

    for (const line of entry.lines) {
      batch.delete(doc(db, 'fin_journal_lines', line.id));
    }
    batch.delete(doc(db, 'fin_journal_entries', entry.id));

    if (entry.referenceDoc) {
      const [apSnap, arSnap] = await Promise.all([
        getDocs(query(collection(db, 'fin_payables'), where('invoiceNumber', '==', entry.referenceDoc))),
        getDocs(query(collection(db, 'fin_receivables'), where('invoiceNumber', '==', entry.referenceDoc))),
      ]);
      apSnap.docs.forEach((d) => batch.delete(d.ref));
      arSnap.docs.forEach((d) => batch.delete(d.ref));
    }

    await batch.commit();
    await syncBankBalancesForCompany(companyCode);
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.DELETE, `fin_journal_entries/${entry.id}`);
    throw err;
  }
}

export async function deleteInvoiceCommand(
  companyCode: CompanyCode,
  kind: 'AP' | 'AR',
  invoiceId: string,
  invoiceNumber: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, kind === 'AP' ? 'fin_payables' : 'fin_receivables', invoiceId));

    if (invoiceNumber) {
      const linkedEntries = await getDocs(
        query(
          collection(db, 'fin_journal_entries'),
          where('companyCode', '==', companyCode),
          where('referenceDoc', '==', invoiceNumber)
        )
      );
      for (const eDoc of linkedEntries.docs) {
        batch.delete(eDoc.ref);
        const linesSnap = await getDocs(
          query(collection(db, 'fin_journal_lines'), where('journalEntryId', '==', eDoc.id))
        );
        linesSnap.docs.forEach((lDoc) => batch.delete(lDoc.ref));
      }
    }

    await batch.commit();
    await syncBankBalancesForCompany(companyCode);
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.DELETE, `${kind}/${invoiceId}`);
    throw err;
  }
}

export async function deleteBankStatementLineCommand(lineId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    const linkedLines = await getDocs(
      query(collection(db, 'fin_journal_lines'), where('bankStatementLineId', '==', lineId))
    );
    linkedLines.docs.forEach((lDoc) => {
      batch.update(lDoc.ref, { reconciled: false, bankStatementLineId: null });
    });
    batch.delete(doc(db, 'fin_bank_lines', lineId));
    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.DELETE, `fin_bank_lines/${lineId}`);
    throw err;
  }
}

export async function resetCompanyFinanceCommand(companyCode: CompanyCode): Promise<void> {
  try {
    const collectionsToClear = [
      'fin_journal_lines',
      'fin_journal_entries',
      'fin_payables',
      'fin_receivables',
      'fin_bank_lines',
      'fin_audit_logs',
    ];
    const batch = writeBatch(db);
    for (const col of collectionsToClear) {
      const snap = await getDocs(query(collection(db, col), where('companyCode', '==', companyCode)));
      snap.docs.forEach((d) => batch.delete(d.ref));
    }

    const bankSnap = await getDocs(
      query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', companyCode))
    );
    bankSnap.docs.forEach((d) => batch.update(d.ref, { currentBalance: '0.0000', lastReconciledAt: null }));

    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.DELETE, `reset_${companyCode}`);
    throw err;
  }
}

export async function createBankAccountCommand(params: {
  companyCode: CompanyCode;
  bankName: string;
  accountNumber: string;
  iban: string;
  currency: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ id: string; glAccountCode: string }> {
  await ensureFinanceSeeded();
  const cleanBankName = params.bankName.trim().slice(0, 200);
  const cleanAccountNumber = params.accountNumber.trim().slice(0, 64);
  const cleanIban = params.iban.trim().slice(0, 64) || cleanAccountNumber;
  const cleanCurrency = (params.currency || 'MZN').trim().toUpperCase().slice(0, 10);

  if (!cleanBankName || !cleanAccountNumber) {
    throw new Error('O nome do banco e o número de conta são obrigatórios.');
  }

  const accSnap = await getDocs(collection(db, 'fin_accounts'));
  const usedCodes = new Set(accSnap.docs.map((d) => (d.data() as AccountItem).code));
  let nextGl = '';
  for (let codeNum = 1011; codeNum <= 1099; codeNum++) {
    const candidate = String(codeNum);
    if (!usedCodes.has(candidate)) {
      nextGl = candidate;
      break;
    }
  }
  if (!nextGl) {
    throw new Error('Limite de contas bancárias PGC (1010-1099) atingido.');
  }

  const nowIso = new Date().toISOString();
  const bankId = makeSafeId(`bank_${params.companyCode}`);
  const glId = `acc_${nextGl}`;
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);
  const batch = writeBatch(db);

  batch.set(doc(db, 'fin_accounts', glId), {
    id: glId,
    code: nextGl,
    companyCode: params.companyCode,
    name: `${cleanBankName} — ${cleanAccountNumber} (${cleanCurrency})`.slice(0, 250),
    accountType: 'ASSET',
    normalBalance: 'DEBIT',
    cashFlowCategory: 'CASH',
    currency: cleanCurrency,
    isReconcilable: true,
    isActive: true,
    createdAt: nowIso,
  });

  batch.set(doc(db, 'fin_bank_accounts', bankId), {
    id: bankId,
    companyCode: params.companyCode,
    accountNumber: cleanAccountNumber,
    bankName: cleanBankName,
    iban: cleanIban,
    currency: cleanCurrency,
    glAccountCode: nextGl,
    currentBalance: '0.0000',
    lastReconciledAt: null,
    createdAt: nowIso,
  });

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    bankId,
    bankName: cleanBankName,
    accountNumber: cleanAccountNumber,
    glAccountCode: nextGl,
    currency: cleanCurrency,
  }).slice(0, 3900);

  const checksum = computeAuditChecksum({
    entityTable: 'fin_bank_accounts',
    entityId: cleanAccountNumber,
    action: 'CREATE_BANK_ACCOUNT',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_bank_accounts',
    entityId: cleanAccountNumber,
    action: 'CREATE_BANK_ACCOUNT',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: null,
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
    return { id: bankId, glAccountCode: nextGl };
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.CREATE, `fin_bank_accounts/${bankId}`);
    throw err;
  }
}

export async function updateBankAccountCommand(params: {
  companyCode: CompanyCode;
  bank: BankAccountItem;
  bankName: string;
  accountNumber: string;
  iban: string;
  currency: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const cleanBankName = params.bankName.trim().slice(0, 200);
  const cleanAccountNumber = params.accountNumber.trim().slice(0, 64);
  const cleanIban = params.iban.trim().slice(0, 64) || cleanAccountNumber;
  const cleanCurrency = (params.currency || 'MZN').trim().toUpperCase().slice(0, 10);

  if (!cleanBankName || !cleanAccountNumber) {
    throw new Error('O nome do banco e o número de conta são obrigatórios.');
  }

  const nowIso = new Date().toISOString();
  const prevChecksum = await getLatestAuditChecksum(params.companyCode);
  const batch = writeBatch(db);

  batch.update(doc(db, 'fin_bank_accounts', params.bank.id), {
    bankName: cleanBankName,
    accountNumber: cleanAccountNumber,
    iban: cleanIban,
    currency: cleanCurrency,
  });

  const accSnap = await getDocs(
    query(collection(db, 'fin_accounts'), where('code', '==', params.bank.glAccountCode))
  );
  accSnap.docs.forEach((d) => {
    batch.update(d.ref, {
      name: `${cleanBankName} — ${cleanAccountNumber} (${cleanCurrency})`.slice(0, 250),
      currency: cleanCurrency,
    });
  });

  const auditId = makeSafeId(`aud_${params.companyCode}`);
  const newStateJson = JSON.stringify({
    companyCode: params.companyCode,
    bankId: params.bank.id,
    bankName: cleanBankName,
    accountNumber: cleanAccountNumber,
    iban: cleanIban,
    currency: cleanCurrency,
  }).slice(0, 3900);

  const checksum = computeAuditChecksum({
    entityTable: 'fin_bank_accounts',
    entityId: params.bank.id,
    action: 'UPDATE_BANK_ACCOUNT',
    actorUid: params.actorUid,
    newState: newStateJson,
    previousChecksum: prevChecksum,
  });

  batch.set(doc(db, 'fin_audit_logs', auditId), {
    id: auditId,
    companyCode: params.companyCode,
    entityTable: 'fin_bank_accounts',
    entityId: params.bank.id,
    action: 'UPDATE_BANK_ACCOUNT',
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    idempotencyKey: null,
    previousState: JSON.stringify({
      bankName: params.bank.bankName,
      accountNumber: params.bank.accountNumber,
      iban: params.bank.iban,
    }).slice(0, 3900),
    newState: newStateJson,
    checksum,
    createdAt: nowIso,
  });

  try {
    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.UPDATE, `fin_bank_accounts/${params.bank.id}`);
    throw err;
  }
}

export async function deleteBankAccountCommand(params: {
  companyCode: CompanyCode;
  bank: BankAccountItem;
}): Promise<void> {
  const [bankSnap, journalSnap, statementSnap] = await Promise.all([
    getDocs(query(collection(db, 'fin_bank_accounts'), where('companyCode', '==', params.companyCode))),
    getDocs(
      query(
        collection(db, 'fin_journal_lines'),
        where('companyCode', '==', params.companyCode),
        where('accountCode', '==', params.bank.glAccountCode)
      )
    ),
    getDocs(query(collection(db, 'fin_bank_lines'), where('bankAccountId', '==', params.bank.id))),
  ]);

  if (bankSnap.size <= 1) {
    throw new Error('A empresa deve manter pelo menos uma conta bancária activa (ex.: Nedbank Moçambique).');
  }
  if (!journalSnap.empty || !statementSnap.empty) {
    throw new Error(
      `Não é possível eliminar a conta ${params.bank.bankName} porque já possui movimentos contabilísticos ou extractos associados.`
    );
  }

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'fin_bank_accounts', params.bank.id));
    if (params.bank.glAccountCode !== '1010') {
      batch.delete(doc(db, 'fin_accounts', `acc_${params.bank.glAccountCode}`));
    }
    await batch.commit();
  } catch (err) {
    logErpFirestoreError(err, ErpOperationType.DELETE, `fin_bank_accounts/${params.bank.id}`);
    throw err;
  }
}
