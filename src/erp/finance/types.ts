export type CompanyCode = 'PRIMEWAY';

export interface CompanyProfile {
  code: CompanyCode;
  name: string;
  shortName: string;
  subtitle: string;
  sector: string;
  nuit: string;
  location: string;
}

export const COMPANIES: Record<CompanyCode, CompanyProfile> = {
  PRIMEWAY: {
    code: 'PRIMEWAY',
    name: 'PrimeWay Invest e Logística',
    shortName: 'PrimeWay Invest & Logística',
    subtitle: 'Investimento Corporativo, Transporte & Logística Integrada · Maputo, Moçambique',
    sector: 'Investimento & Logística',
    nuit: '400892104',
    location: 'Maputo, República de Moçambique',
  },
};

export interface BankInstitutionOption {
  code: string;
  name: string;
  nibPrefix: string;
}

export const MOZAMBIQUE_BANKS: BankInstitutionOption[] = [
  { code: 'NED', name: 'Nedbank Moçambique', nibPrefix: '0046' },
  { code: 'BCI', name: 'BCI — Banco Comercial e de Investimentos', nibPrefix: '0008' },
  { code: 'BIM', name: 'Millennium bim', nibPrefix: '0001' },
  { code: 'SBM', name: 'Standard Bank Moçambique', nibPrefix: '0003' },
  { code: 'ABSA', name: 'Absa Bank Moçambique', nibPrefix: '0002' },
  { code: 'MOZA', name: 'Moza Banco', nibPrefix: '0034' },
  { code: 'FNB', name: 'FNB Moçambique', nibPrefix: '0032' },
  { code: 'ACC', name: 'Access Bank Moçambique', nibPrefix: '0051' },
  { code: 'ECO', name: 'Ecobank Moçambique', nibPrefix: '0042' },
  { code: 'FCB', name: 'First Capital Bank Moçambique', nibPrefix: '0048' },
  { code: 'MAIS', name: 'Banco Mais', nibPrefix: '0047' },
  { code: 'SGM', name: 'Société Générale Moçambique', nibPrefix: '0055' },
  { code: 'LET', name: 'Banco Letshego', nibPrefix: '0058' },
  { code: 'MOB', name: 'M-Pesa / e-Mola (Carteira Empresarial)', nibPrefix: 'MPESA' },
  { code: 'OUTRO', name: 'Outro Banco / Instituição Financeira', nibPrefix: '0000' },
];


export interface AccountItem {
  id: string;
  code: string;
  companyCode: 'ALL' | CompanyCode;
  name: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
  normalBalance: 'DEBIT' | 'CREDIT';
  cashFlowCategory: 'OPERATING' | 'INVESTING' | 'FINANCING' | 'CASH';
  currency: string;
  isReconcilable: boolean;
  isActive: boolean;
  createdAt: string;
  debitTotal: string;
  creditTotal: string;
  netBalance: string;
}

export interface CostCenterItem {
  id: string;
  code: string;
  companyCode: CompanyCode;
  name: string;
  department: string;
  budgetLimit: string;
  currency: string;
  isActive: boolean;
  createdAt: string;
}

export interface BankAccountItem {
  id: string;
  companyCode: CompanyCode;
  accountNumber: string;
  bankName: string;
  iban: string;
  currency: string;
  glAccountCode: string;
  currentBalance: string;
  lastReconciledAt: string | null;
  createdAt: string;
}

export interface AccountingPeriodItem {
  id: string;
  companyCode: CompanyCode;
  periodCode: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED' | 'LOCKED';
  closedBy: string | null;
  closedAt: string | null;
  closingChecksum: string | null;
}

export interface JournalLineItem {
  id: string;
  journalEntryId: string;
  companyCode: CompanyCode;
  lineNumber: number;
  accountCode: string;
  costCenterCode: string | null;
  description: string;
  debitTx: string;
  creditTx: string;
  debitBase: string;
  creditBase: string;
  reconciled: boolean;
  bankStatementLineId: string | null;
  createdAt: string;
}

export interface JournalEntryItem {
  id: string;
  companyCode: CompanyCode;
  entryNumber: string;
  postingDate: string;
  periodCode: string;
  description: string;
  referenceDoc: string;
  sourceModule: 'MANUAL_GL' | 'AP_SETTLEMENT' | 'AR_SETTLEMENT' | 'BANK_RECON' | 'REVERSAL' | 'INVOICE_ACCRUAL';
  status: 'POSTED' | 'REVERSED';
  baseCurrency: string;
  transactionCurrency: string;
  exchangeRate: string;
  totalDebit: string;
  totalCredit: string;
  reversedFromId: string | null;
  reversalEntryId: string | null;
  idempotencyKey: string | null;
  createdBy: string;
  createdAt: string;
  lines: JournalLineItem[];
}

export interface PayableInvoiceItem {
  id: string;
  companyCode: CompanyCode;
  invoiceNumber: string;
  vendorName: string;
  costCenterCode: string;
  expenseAccountCode: string;
  issueDate: string;
  dueDate: string;
  earlyDiscountDate: string | null;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  paidAmount: string;
  discountTaken: string;
  penaltyApplied: string;
  status: 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  accrualJournalEntryId: string | null;
  lastSettlementEntryId: string | null;
  createdAt: string;
}

export interface ReceivableInvoiceItem {
  id: string;
  companyCode: CompanyCode;
  invoiceNumber: string;
  customerName: string;
  crmClientId?: string | null;
  debitNoteId?: string | null;
  costCenterCode: string;
  revenueAccountCode: string;
  issueDate: string;
  dueDate: string;
  earlyDiscountDate: string | null;
  earlyDiscountRate: string;
  overduePenaltyRate: string;
  dailyInterestRate: string;
  currency: string;
  exchangeRate: string;
  originalAmount: string;
  receivedAmount: string;
  discountGiven: string;
  penaltyCharged: string;
  status: 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  accrualJournalEntryId: string | null;
  lastSettlementEntryId: string | null;
  createdAt: string;
}

export interface BankStatementLineItem {
  id: string;
  companyCode: CompanyCode;
  bankAccountId: string;
  externalFitId: string;
  transactionDate: string;
  description: string;
  referenceCode: string | null;
  amount: string;
  currency: string;
  status: 'UNMATCHED' | 'MATCHED' | 'RECONCILED';
  matchedJournalLineId: string | null;
  matchConfidence: number | null;
  matchReason: string | null;
  importedAt: string;
  suggestedJournalLineId: string | null;
  suggestedConfidence: number;
  suggestedReason: string | null;
  matchedEntryNumber: string | null;
  matchedEntryDate: string | null;
  matchedEntryRef: string | null;
}

export interface AuditLogItem {
  id: string;
  companyCode: CompanyCode;
  entityTable: string;
  entityId: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  idempotencyKey: string | null;
  previousState: string | null;
  newState: string;
  checksum: string;
  createdAt: string;
}

export interface IncomeStatementData {
  basis: 'ACCRUAL' | 'CASH';
  revenueItems: Array<{ code: string; name: string; amount: string }>;
  expenseItems: Array<{ code: string; name: string; amount: string }>;
  totalRevenue: string;
  totalExpense: string;
  netIncome: string;
}

export interface FinancialReportsData {
  accrualIncomeStatement: IncomeStatementData;
  cashIncomeStatement: IncomeStatementData;
  cashFlowStatement: {
    operatingInflows: string;
    operatingOutflows: string;
    netOperatingCashFlow: string;
    investingCashFlow: string;
    financingCashFlow: string;
    totalEndingCash: string;
  };
  cashFlowForecast: {
    currentCashBase: string;
    projectedArInflows: string;
    projectedApOutflows: string;
    projectedNetCashPosition: string;
  };
}

export interface FinanceSnapshotData {
  company: CompanyProfile;
  accounts: AccountItem[];
  costCenters: CostCenterItem[];
  bankAccounts: BankAccountItem[];
  accountingPeriods: AccountingPeriodItem[];
  journalEntries: JournalEntryItem[];
  accountsPayable: PayableInvoiceItem[];
  accountsReceivable: ReceivableInvoiceItem[];
  bankStatementLines: BankStatementLineItem[];
  auditLogs: AuditLogItem[];
  reports: FinancialReportsData;
}

export interface DebitNoteLineItem {
  id: string;
  orderNumber: string;
  cargoDescription: string;
  pkgs: number | string;
  actualAmount: number | string;
  chargeableAmount: number | string;
  unitPrice: number | string;
  unitType: string;
}

export interface DebitNoteRecord {
  id: string;
  userId: string;
  clientInfo: string;
  crmClientId?: string | null;
  operatorInfo?: string;
  idCode?: string;
  origin?: string;
  shipMode?: 'AIR' | 'SEA' | string;
  priceType?: string;
  paymentType?: 'NORMAL' | 'SEPARATE_PAYMENT' | 'ADVANCE' | string;
  items?: DebitNoteLineItem[];
  totalMZN: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export function formatCurrencyDisplay(amount: string, currency: string = 'MZN'): string {
  const num = Number(amount);
  if (Number.isNaN(num)) return `${currency} ${amount}`;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `${currency} ${formatted}`;
}
