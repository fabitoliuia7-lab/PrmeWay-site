import React, { useEffect, useState } from 'react';
import {
  Landmark,
  ArrowUpRight,
  ArrowDownRight,
  Plus,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Pencil,
  X,
} from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../../firebase';
import { useErp } from '../../ErpContext';
import {
  BankAccountItem,
  DebitNoteRecord,
  MOZAMBIQUE_BANKS,
  formatCurrencyDisplay,
} from '../../finance/types';
import { addMoney, compareMoney, subtractMoney } from '../../finance/financialEngine';
import { buildInvoicePdfBytes, triggerFileDownload } from '../../finance/reportExporter';
import {
  createBankAccountCommand,
  createInvoiceCommand,
  createJournalEntryCommand,
  deleteBankAccountCommand,
  deleteInvoiceCommand,
  deleteJournalEntryCommand,
  settleInvoiceCommand,
  updateBankAccountCommand,
} from '../../finance/firestoreLedgerRepo';
import DebitNoteImportPicker from './DebitNoteImportPicker';

type QuickMode = 'CASH_IN' | 'CASH_OUT' | 'AR_INV' | 'AP_INV';

export default function FinanceDashboardView() {
  const {
    user,
    activeCompany,
    financeSnapshot,
    financeLoading,
    financeError,
    refreshFinanceSnapshot,
    navigate,
  } = useErp();

  const [quickMode, setQuickMode] = useState<QuickMode>('CASH_IN');
  const [counterparty, setCounterparty] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [postingDate, setPostingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [bankGlCode, setBankGlCode] = useState('1010');
  const [categoryAccountCode, setCategoryAccountCode] = useState('4010');
  const [costCenterCode, setCostCenterCode] = useState('');
  const [crmClients, setCrmClients] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedDebitNote, setSelectedDebitNote] = useState<DebitNoteRecord | null>(null);
  const [selectedCrmClientId, setSelectedCrmClientId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Bank Account CRUD drawer state
  const [showBankForm, setShowBankForm] = useState(false);
  const [editingBank, setEditingBank] = useState<BankAccountItem | null>(null);
  const [bankPresetCode, setBankPresetCode] = useState(MOZAMBIQUE_BANKS[0].code);
  const [customBankName, setCustomBankName] = useState(MOZAMBIQUE_BANKS[0].name);
  const [bankAccNumber, setBankAccNumber] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [bankCurrency, setBankCurrency] = useState('MZN');
  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    getDocs(collection(db, 'clients'))
      .then((snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            name: String(d.data().name || d.data().company || '').trim(),
          }))
          .filter((c) => c.name.length > 0)
          .sort((a, b) => a.name.localeCompare(b.name));
        setCrmClients(list);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (financeSnapshot?.costCenters.length) {
      setCostCenterCode(financeSnapshot.costCenters[0].code);
    }
  }, [activeCompany, financeSnapshot?.costCenters]);

  useEffect(() => {
    if (financeSnapshot?.bankAccounts.length) {
      const exists = financeSnapshot.bankAccounts.some((b) => b.glAccountCode === bankGlCode);
      if (!exists) {
        setBankGlCode(financeSnapshot.bankAccounts[0].glAccountCode);
      }
    }
  }, [financeSnapshot?.bankAccounts, bankGlCode]);

  useEffect(() => {
    if (quickMode === 'CASH_IN' || quickMode === 'AR_INV') {
      setCategoryAccountCode('4010');
    } else {
      setCategoryAccountCode('5100');
    }
    if (quickMode !== 'AR_INV') {
      setSelectedDebitNote(null);
    }
  }, [quickMode]);

  const openAddBankForm = () => {
    setEditingBank(null);
    setBankPresetCode('BCI');
    setCustomBankName('BCI — Banco Comercial e de Investimentos');
    setBankAccNumber('');
    setBankIban('');
    setBankCurrency('MZN');
    setShowBankForm(true);
  };

  const openEditBankForm = (bank: BankAccountItem) => {
    setEditingBank(bank);
    const matchedPreset = MOZAMBIQUE_BANKS.find((m) =>
      bank.bankName.toLowerCase().includes(m.name.split('—')[0].trim().toLowerCase())
    );
    setBankPresetCode(matchedPreset?.code || 'OUTRO');
    setCustomBankName(bank.bankName);
    setBankAccNumber(bank.accountNumber);
    setBankIban(bank.iban);
    setBankCurrency(bank.currency);
    setShowBankForm(true);
  };

  const handleSaveBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    setBusy(true);
    try {
      const presetObj = MOZAMBIQUE_BANKS.find((m) => m.code === bankPresetCode);
      const resolvedName =
        bankPresetCode === 'OUTRO'
          ? customBankName.trim()
          : customBankName.trim() || presetObj?.name || 'Banco Moçambique';

      if (editingBank) {
        await updateBankAccountCommand({
          companyCode: activeCompany,
          bank: editingBank,
          bankName: resolvedName,
          accountNumber: bankAccNumber,
          iban: bankIban,
          currency: bankCurrency,
          actorUid: user.uid,
          actorEmail: user.email || 'admin@primewayinvest.com',
        });
        setFeedback({
          type: 'success',
          message: `Conta bancária ${resolvedName} actualizada com sucesso.`,
        });
      } else {
        const res = await createBankAccountCommand({
          companyCode: activeCompany,
          bankName: resolvedName,
          accountNumber: bankAccNumber,
          iban: bankIban,
          currency: bankCurrency,
          actorUid: user.uid,
          actorEmail: user.email || 'admin@primewayinvest.com',
        });
        setFeedback({
          type: 'success',
          message: `Nova conta bancária ${resolvedName} adicionada na conta PGC ${res.glAccountCode}.`,
        });
      }
      setShowBankForm(false);
      setEditingBank(null);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao guardar conta bancária.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (financeLoading && !financeSnapshot) {
    return (
      <div className="bg-white border border-[#dfe3e6] rounded-lg p-12 text-center space-y-3">
        <div className="w-7 h-7 border-2 border-[#16263c] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm text-slate-600">A carregar painel financeiro PGC-NIRF...</p>
      </div>
    );
  }

  if (financeError && !financeSnapshot) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-6 text-sm text-red-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{financeError}</span>
        </div>
        <button
          type="button"
          onClick={() => void refreshFinanceSnapshot()}
          className="px-3 py-1.5 rounded-md bg-[#16263c] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!financeSnapshot) return null;

  const {
    company,
    accounts,
    costCenters,
    bankAccounts,
    journalEntries,
    accountsPayable,
    accountsReceivable,
    reports,
  } = financeSnapshot;

  const revenueAccounts = accounts.filter((a) => a.accountType === 'REVENUE');
  const expenseAccounts = accounts.filter((a) => a.accountType === 'EXPENSE');
  const selectableAccounts = quickMode === 'CASH_IN' || quickMode === 'AR_INV' ? revenueAccounts : expenseAccounts;

  let openArTotal = '0.0000';
  let openArCount = 0;
  for (const ar of accountsReceivable) {
    if (ar.status !== 'PAID' && ar.status !== 'CANCELLED') {
      openArTotal = addMoney(openArTotal, subtractMoney(ar.originalAmount, ar.receivedAmount));
      openArCount++;
    }
  }

  let openApTotal = '0.0000';
  let openApCount = 0;
  for (const ap of accountsPayable) {
    if (ap.status !== 'PAID' && ap.status !== 'CANCELLED') {
      openApTotal = addMoney(openApTotal, subtractMoney(ap.originalAmount, ap.paidAmount));
      openApCount++;
    }
  }

  const combinedInvoices = [
    ...accountsReceivable.map((ar) => ({
      kind: 'AR' as const,
      id: ar.id,
      invoiceNumber: ar.invoiceNumber,
      entity: ar.customerName,
      dueDate: ar.dueDate,
      status: ar.status,
      openBalance: subtractMoney(ar.originalAmount, ar.receivedAmount),
      raw: ar,
    })),
    ...accountsPayable.map((ap) => ({
      kind: 'AP' as const,
      id: ap.id,
      invoiceNumber: ap.invoiceNumber,
      entity: ap.vendorName,
      dueDate: ap.dueDate,
      status: ap.status,
      openBalance: subtractMoney(ap.originalAmount, ap.paidAmount),
      raw: ap,
    })),
  ].slice(0, 6);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);

    const periodCode = postingDate.slice(0, 7);
    setBusy(true);
    try {
      if (quickMode === 'CASH_IN' || quickMode === 'CASH_OUT') {
        const desc =
          description.trim() ||
          (quickMode === 'CASH_IN'
            ? `Recebimento em conta (${counterparty.trim() || company.shortName})`
            : `Despesa paga (${counterparty.trim() || company.shortName})`);

        const lines =
          quickMode === 'CASH_IN'
            ? [
                {
                  accountCode: bankGlCode,
                  costCenterCode: costCenterCode || null,
                  description: desc,
                  debitTx: amount,
                  creditTx: '0.0000',
                },
                {
                  accountCode: categoryAccountCode,
                  costCenterCode: costCenterCode || null,
                  description: desc,
                  debitTx: '0.0000',
                  creditTx: amount,
                },
              ]
            : [
                {
                  accountCode: categoryAccountCode,
                  costCenterCode: costCenterCode || null,
                  description: desc,
                  debitTx: amount,
                  creditTx: '0.0000',
                },
                {
                  accountCode: bankGlCode,
                  costCenterCode: costCenterCode || null,
                  description: desc,
                  debitTx: '0.0000',
                  creditTx: amount,
                },
              ];

        const res = await createJournalEntryCommand({
          companyCode: activeCompany,
          idempotencyKey: `quick_${activeCompany}_${Date.now()}`,
          postingDate,
          periodCode,
          description: desc,
          referenceDoc: counterparty.trim() || `CX-${postingDate.replace(/-/g, '')}`,
          sourceModule: 'MANUAL_GL',
          transactionCurrency: 'MZN',
          exchangeRate: '1.00000000',
          lines,
          actorUid: user.uid,
          actorEmail: user.email || 'admin@primewayinvest.com',
        });
        setFeedback({
          type: 'success',
          message: `Movimento contabilístico ${res.entryNumber} registado em ${company.shortName}.`,
        });
      } else {
        const kind = quickMode === 'AR_INV' ? 'AR' : 'AP';
        const matchedCrm =
          kind === 'AR'
            ? crmClients.find((c) => c.name.toLowerCase() === counterparty.trim().toLowerCase())
            : undefined;
        const res = await createInvoiceCommand({
          companyCode: activeCompany,
          kind,
          invoiceNumber: description.trim(),
          counterpartyName: counterparty.trim(),
          crmClientId:
            kind === 'AR'
              ? selectedDebitNote?.crmClientId || selectedCrmClientId || matchedCrm?.id || null
              : null,
          debitNoteId: kind === 'AR' ? selectedDebitNote?.id || null : null,
          allowDuplicateDebitNote:
            kind === 'AR' && Boolean(selectedDebitNote && selectedDebitNote.paymentType !== 'NORMAL'),
          costCenterCode: costCenterCode || costCenters[0]?.code || 'CC-PW-100',
          glAccountCode: categoryAccountCode,
          issueDate: postingDate,
          periodCode,
          dueDate,
          earlyDiscountRate: '0.0200',
          overduePenaltyRate: '0.0200',
          dailyInterestRate: '0.000333',
          currency: 'MZN',
          exchangeRate: '1.00000000',
          originalAmount: amount,
          actorUid: user.uid,
          actorEmail: user.email || 'admin@primewayinvest.com',
        });
        setFeedback({
          type: 'success',
          message: `Factura ${res.invoiceNumber} lançada no Diário (${res.entryNumber}).`,
        });
      }

      setAmount('');
      setDescription('');
      setCounterparty('');
      setSelectedDebitNote(null);
      setSelectedCrmClientId(null);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao registar lançamento rápido.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-0.5">
            Contabilidade &amp; Tesouraria PGC-NIRF · NUIT {company.nuit}
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Painel Financeiro — {company.shortName}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void refreshFinanceSnapshot()}
          disabled={financeLoading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${financeLoading ? 'animate-spin' : ''}`} />
          <span>Actualizar Saldos</span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-4 px-4 py-3 border rounded-lg text-xs ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* 4 Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Caixa &amp; Bancos (MZN)
          </div>
          <div className="font-heading text-xl font-bold text-[#16263c] tabular-nums">
            {formatCurrencyDisplay(reports.cashFlowStatement.totalEndingCash, 'MZN')}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {bankAccounts.length > 0
              ? bankAccounts.map((b) => `${b.glAccountCode} (${b.bankName.split('—')[0].trim()})`).join(' · ')
              : 'Sem contas bancárias configuradas'}
          </div>
        </div>

        <div className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Resultado Líquido (DRE Acréscimo)
          </div>
          <div
            className={`font-heading text-xl font-bold tabular-nums ${
              reports.accrualIncomeStatement.netIncome.startsWith('-')
                ? 'text-red-700'
                : 'text-emerald-700'
            }`}
          >
            {formatCurrencyDisplay(reports.accrualIncomeStatement.netIncome, 'MZN')}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Rendimentos: {formatCurrencyDisplay(reports.accrualIncomeStatement.totalRevenue, 'MZN')}
          </div>
        </div>

        <div
          onClick={() => navigate('/finance/ap-ar')}
          className="bg-white border border-[#dfe3e6] hover:border-[#16263c]/40 rounded-lg p-5 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              A Receber (AR em Aberto)
            </span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-heading text-xl font-bold text-emerald-700 tabular-nums">
            {formatCurrencyDisplay(openArTotal, 'MZN')}
          </div>
          <div className="text-[11px] text-slate-500">{openArCount} factura(s) pendente(s)</div>
        </div>

        <div
          onClick={() => navigate('/finance/ap-ar')}
          className="bg-white border border-[#dfe3e6] hover:border-[#16263c]/40 rounded-lg p-5 space-y-1.5 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              A Pagar (AP em Aberto)
            </span>
            <ArrowDownRight className="w-4 h-4 text-[#b94f22]" />
          </div>
          <div className="font-heading text-xl font-bold text-[#b94f22] tabular-nums">
            {formatCurrencyDisplay(openApTotal, 'MZN')}
          </div>
          <div className="text-[11px] text-slate-500">{openApCount} factura(s) por liquidar</div>
        </div>
      </div>

      {/* Quick Launch + Bank Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe3e6] pb-3.5">
            <div>
              <h2 className="font-heading text-sm font-bold text-[#16263c]">
                Registo Rápido (Tesouraria &amp; Facturação)
              </h2>
              <p className="text-xs text-slate-500">
                Lançamento automático em Partida Dobrada no Diário Geral e Balancete
              </p>
            </div>
            <div className="inline-flex border border-[#dfe3e6] rounded-md p-0.5 bg-[#f7f7f3] text-[11px] font-semibold">
              {(
                [
                  { id: 'CASH_IN', label: 'Receita Caixa' },
                  { id: 'CASH_OUT', label: 'Despesa Caixa' },
                  { id: 'AR_INV', label: 'Factura Cliente' },
                  { id: 'AP_INV', label: 'Factura Fornecedor' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setQuickMode(m.id)}
                  className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    quickMode === m.id
                      ? 'bg-[#16263c] text-white'
                      : 'text-slate-600 hover:text-[#16263c]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {quickMode === 'AR_INV' && (
            <DebitNoteImportPicker
              accountsReceivable={accountsReceivable}
              selectedDebitNote={selectedDebitNote}
              onSelectDebitNote={(dn) => {
                setSelectedDebitNote(dn);
                const clientLabel = (dn.clientInfo || '').trim();
                setCounterparty(clientLabel);
                const matchedCrm = crmClients.find(
                  (c) =>
                    (dn.crmClientId && c.id === dn.crmClientId) ||
                    c.name.toLowerCase() === clientLabel.toLowerCase()
                );
                setSelectedCrmClientId(dn.crmClientId || matchedCrm?.id || null);
                const cleanIdCode = (dn.idCode || '').trim();
                setDescription(
                  cleanIdCode
                    ? cleanIdCode.toUpperCase().startsWith('ND-')
                      ? cleanIdCode
                      : `ND-${cleanIdCode}`
                    : `ND-${dn.id.slice(0, 6).toUpperCase()}`
                );
                setAmount(dn.totalMZN > 0 ? dn.totalMZN.toFixed(2) : '');
                setCategoryAccountCode('4010');
              }}
              onClearDebitNote={() => setSelectedDebitNote(null)}
            />
          )}

          <form onSubmit={handleQuickSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {quickMode === 'AR_INV' || quickMode === 'CASH_IN'
                  ? 'Cliente / Entidade (CRM)'
                  : 'Fornecedor / Beneficiário'}
              </label>
              <input
                type="text"
                list={quickMode === 'AR_INV' || quickMode === 'CASH_IN' ? 'crm-clients-quick' : undefined}
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder={
                  quickMode === 'AR_INV' ? 'Seleccionar cliente CRM ou digitar' : 'Ex: Porto de Maputo / TDM'
                }
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md focus:outline-none focus:border-[#16263c]"
              />
              <datalist id="crm-clients-quick">
                {crmClients.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {quickMode === 'AR_INV' || quickMode === 'AP_INV'
                  ? 'Número da Factura (Opcional)'
                  : 'Descrição do Movimento'}
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  quickMode === 'AR_INV' || quickMode === 'AP_INV'
                    ? 'Auto-gerado se vazio'
                    : 'Ex: Pagamento frete marítimo / Licença SaaS'
                }
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md focus:outline-none focus:border-[#16263c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Conta PGC-NIRF</label>
              <select
                value={categoryAccountCode}
                onChange={(e) => setCategoryAccountCode(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white focus:outline-none focus:border-[#16263c]"
              >
                {selectableAccounts.map((acc) => (
                  <option key={acc.code} value={acc.code}>
                    {acc.code} — {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Centro de Custo</label>
              <select
                value={costCenterCode}
                onChange={(e) => setCostCenterCode(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white focus:outline-none focus:border-[#16263c]"
              >
                {costCenters.map((cc) => (
                  <option key={cc.code} value={cc.code}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>

            {(quickMode === 'CASH_IN' || quickMode === 'CASH_OUT') && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Conta Bancária</label>
                <select
                  value={bankGlCode}
                  onChange={(e) => setBankGlCode(e.target.value)}
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white focus:outline-none focus:border-[#16263c]"
                >
                  {bankAccounts.map((bank) => (
                    <option key={bank.id} value={bank.glAccountCode}>
                      {bank.glAccountCode} — {bank.bankName} ({bank.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Montante (MZN)</label>
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono tabular-nums focus:outline-none focus:border-[#16263c]"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {quickMode === 'AR_INV' || quickMode === 'AP_INV' ? 'Data de Emissão' : 'Data do Movimento'}
              </label>
              <input
                type="date"
                value={postingDate}
                onChange={(e) => setPostingDate(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono focus:outline-none focus:border-[#16263c]"
              />
            </div>

            {(quickMode === 'AR_INV' || quickMode === 'AP_INV') && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Data de Vencimento</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono focus:outline-none focus:border-[#16263c]"
                />
              </div>
            )}

            <div className="sm:col-span-2 pt-1 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{busy ? 'A gravar no Diário...' : 'Lançar Movimento Contabilístico'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Bank Accounts & Treasury Liquidity */}
        <section className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dfe3e6] pb-3">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#16263c]" />
                <h2 className="font-heading text-sm font-bold text-[#16263c]">
                  Contas Bancárias ({bankAccounts.length})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => (showBankForm ? setShowBankForm(false) : openAddBankForm())}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#16263c] bg-[#f7f7f3] border border-[#dfe3e6] hover:bg-slate-100 rounded whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showBankForm ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>{showBankForm ? 'Fechar' : 'Adicionar Banco'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/finance/reconciliation')}
                  className="text-xs font-semibold text-[#3e83b8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Reconciliar →
                </button>
              </div>
            </div>

            {showBankForm && (
              <form
                onSubmit={handleSaveBankAccount}
                className="p-3.5 rounded-md border border-[#16263c]/25 bg-[#f7f7f3] space-y-2.5 text-xs"
              >
                <div className="font-bold text-[#16263c]">
                  {editingBank
                    ? `Editar Conta (${editingBank.glAccountCode})`
                    : 'Adicionar Banco de Moçambique'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Instituição Bancária
                    </label>
                    <select
                      value={bankPresetCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setBankPresetCode(code);
                        const found = MOZAMBIQUE_BANKS.find((m) => m.code === code);
                        if (found && code !== 'OUTRO') {
                          setCustomBankName(`${found.name} — PrimeWay Invest e Logística`);
                        } else if (code === 'OUTRO') {
                          setCustomBankName('');
                        }
                      }}
                      className="w-full px-2.5 py-1.5 border border-[#dfe3e6] rounded bg-white"
                    >
                      {MOZAMBIQUE_BANKS.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Moeda</label>
                    <select
                      value={bankCurrency}
                      onChange={(e) => setBankCurrency(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-[#dfe3e6] rounded bg-white font-mono"
                    >
                      <option value="MZN">MZN (Metical)</option>
                      <option value="USD">USD (Dólar)</option>
                      <option value="ZAR">ZAR (Rand)</option>
                      <option value="EUR">EUR (Euro)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Designação da Conta no ERP
                    </label>
                    <input
                      type="text"
                      required
                      value={customBankName}
                      onChange={(e) => setCustomBankName(e.target.value)}
                      placeholder="Ex: Nedbank Moçambique — Conta Corrente MZN"
                      className="w-full px-2.5 py-1.5 border border-[#dfe3e6] rounded bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Número da Conta
                    </label>
                    <input
                      type="text"
                      required
                      value={bankAccNumber}
                      onChange={(e) => setBankAccNumber(e.target.value)}
                      placeholder="Ex: 0014582901"
                      className="w-full px-2.5 py-1.5 border border-[#dfe3e6] rounded bg-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      NIB / IBAN
                    </label>
                    <input
                      type="text"
                      value={bankIban}
                      onChange={(e) => setBankIban(e.target.value)}
                      placeholder="Ex: MZ590046..."
                      className="w-full px-2.5 py-1.5 border border-[#dfe3e6] rounded bg-white font-mono"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowBankForm(false);
                      setEditingBank(null);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-white border border-[#dfe3e6] rounded cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-1 text-[11px] font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded cursor-pointer"
                  >
                    {busy ? 'A guardar...' : editingBank ? 'Guardar Alterações' : 'Criar Conta'}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {bankAccounts.map((bank) => (
                <div
                  key={bank.id}
                  className="p-3.5 rounded-md border border-[#dfe3e6] bg-[#f7f7f3] space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#16263c] truncate">{bank.bankName}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        PGC {bank.glAccountCode} · Conta {bank.accountNumber} · {bank.iban}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-[#16263c] tabular-nums">
                        {formatCurrencyDisplay(bank.currentBalance, bank.currency)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {bank.lastReconciledAt
                          ? `Concil.: ${bank.lastReconciledAt.slice(0, 10)}`
                          : 'Sem reconciliação'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#dfe3e6]/70">
                    <button
                      type="button"
                      onClick={() => openEditBankForm(bank)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded cursor-pointer"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      Editar NIB/Conta
                    </button>
                    {bankAccounts.length > 1 &&
                      (confirmDeleteBankId === bank.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setFeedback(null);
                              try {
                                await deleteBankAccountCommand({ companyCode: activeCompany, bank });
                                setConfirmDeleteBankId(null);
                                await refreshFinanceSnapshot();
                              } catch (err) {
                                setFeedback({
                                  type: 'error',
                                  message:
                                    err instanceof Error ? err.message : 'Erro ao remover conta.',
                                });
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2 py-0.5 text-[10px] font-bold text-white bg-red-600 rounded cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBankId(null)}
                            className="px-2 py-0.5 text-[10px] text-slate-600 bg-white border border-[#dfe3e6] rounded cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteBankId(bank.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                          Remover
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-[#dfe3e6] pb-2.5">
              <span className="font-heading font-bold text-sm text-[#16263c]">
                Previsão de Liquidez (90 Dias)
              </span>
              <button
                type="button"
                onClick={() => navigate('/finance/reports')}
                className="text-xs font-semibold text-[#3e83b8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver DRE &amp; Fluxo →
              </button>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Caixa Actual</span>
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrencyDisplay(reports.cashFlowForecast.currentCashBase, 'MZN')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">AR Previsto (+)</span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                +{formatCurrencyDisplay(reports.cashFlowForecast.projectedArInflows, 'MZN')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">AP Previsto (-)</span>
              <span className="font-mono tabular-nums text-[#b94f22] font-semibold">
                -{formatCurrencyDisplay(reports.cashFlowForecast.projectedApOutflows, 'MZN')}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-[#dfe3e6] font-bold text-[#16263c]">
              <span>Posição Projectada</span>
              <span className="font-mono tabular-nums">
                {formatCurrencyDisplay(reports.cashFlowForecast.projectedNetCashPosition, 'MZN')}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Grid: Recent Invoices + Recent Journal Entries */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-[#dfe3e6] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#dfe3e6] flex items-center justify-between">
            <div>
              <h3 className="font-heading text-sm font-bold text-[#16263c]">
                Facturas Recentes (AR &amp; AP)
              </h3>
              <p className="text-xs text-slate-500">Liquidação rápida e emissão em PDF</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/finance/ap-ar')}
              className="text-xs font-semibold text-[#3e83b8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver Todas →
            </button>
          </div>

          {combinedInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma factura registada em {company.shortName}.
            </div>
          ) : (
            <div className="divide-y divide-[#dfe3e6] text-xs">
              {combinedInvoices.map((inv) => {
                const delKey = `inv_${inv.kind}_${inv.id}`;
                return (
                  <div
                    key={delKey}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f7f7f3]/60"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider ${
                            inv.kind === 'AR' ? 'text-emerald-700' : 'text-[#b94f22]'
                          }`}
                        >
                          {inv.kind === 'AR' ? 'CLIENTE (AR)' : 'FORNECEDOR (AP)'}
                        </span>
                        <span className="font-mono font-bold text-[#16263c]">{inv.invoiceNumber}</span>
                        <span className="font-semibold text-slate-800 truncate">{inv.entity}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        Venc.: {inv.dueDate} · {inv.status} · Em aberto:{' '}
                        <strong className="font-mono text-[#16263c]">
                          {formatCurrencyDisplay(inv.openBalance, 'MZN')}
                        </strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {inv.status !== 'PAID' && compareMoney(inv.openBalance, '0.0000') > 0 && user && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setFeedback(null);
                            try {
                              const today = new Date().toISOString().slice(0, 10);
                              const primaryBank = bankAccounts[0];
                              const targetGl = primaryBank?.glAccountCode || '1010';
                              await settleInvoiceCommand({
                                companyCode: activeCompany,
                                kind: inv.kind,
                                invoiceId: inv.id,
                                paymentDate: today,
                                periodCode: today.slice(0, 7),
                                settlementPrincipalAmount: inv.openBalance,
                                bankGlAccountCode: targetGl,
                                actorUid: user.uid,
                                actorEmail: user.email || 'admin@primewayinvest.com',
                              });
                              setFeedback({
                                type: 'success',
                                message: `Factura ${inv.invoiceNumber} liquidada na conta ${primaryBank?.bankName || 'Nedbank Moçambique'} (${targetGl}).`,
                              });
                              await refreshFinanceSnapshot();
                            } catch (err) {
                              setFeedback({
                                type: 'error',
                                message: err instanceof Error ? err.message : 'Erro ao liquidar factura.',
                              });
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap cursor-pointer"
                        >
                          {inv.kind === 'AR' ? 'Receber' : 'Pagar'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const pdfBytes = buildInvoicePdfBytes(
                            company,
                            inv.raw,
                            inv.kind,
                            new Date().toISOString().slice(0, 10),
                            bankAccounts
                          );
                          triggerFileDownload(
                            pdfBytes,
                            `${inv.invoiceNumber}_${company.code}_NUIT_${company.nuit}.pdf`,
                            'application/pdf'
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        PDF
                      </button>

                      {confirmDeleteKey === delKey ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await deleteInvoiceCommand(
                                  activeCompany,
                                  inv.kind,
                                  inv.id,
                                  inv.invoiceNumber
                                );
                                setConfirmDeleteKey(null);
                                await refreshFinanceSnapshot();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded whitespace-nowrap cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-[#dfe3e6] rounded whitespace-nowrap cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(delKey)}
                          aria-label={`Eliminar factura ${inv.invoiceNumber}`}
                          className="p-1.5 text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white border border-[#dfe3e6] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#dfe3e6] flex items-center justify-between">
            <div>
              <h3 className="font-heading text-sm font-bold text-[#16263c]">
                Últimos Movimentos ({journalEntries.length})
              </h3>
              <p className="text-xs text-slate-500">Diário Geral de {company.shortName}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/finance/ledger')}
              className="text-xs font-semibold text-[#3e83b8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Abrir Diário &amp; Balancete →
            </button>
          </div>

          {journalEntries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhum movimento registado em {company.shortName}. Use o formulário de Registo Rápido acima para começar.
            </div>
          ) : (
            <div className="divide-y divide-[#dfe3e6] text-xs">
              {journalEntries.slice(0, 6).map((je) => {
                const delKey = `je_${je.id}`;
                return (
                  <div
                    key={je.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#f7f7f3]/60"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-[#16263c]">{je.entryNumber}</span>
                        <span className="font-semibold text-slate-900 truncate">{je.description}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Data: {je.postingDate} · Contas: {je.lines.map((l) => l.accountCode).join(' ↔ ')}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold text-[#16263c] tabular-nums">
                        {formatCurrencyDisplay(je.totalDebit, 'MZN')}
                      </span>

                      {confirmDeleteKey === delKey ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await deleteJournalEntryCommand(activeCompany, je);
                                setConfirmDeleteKey(null);
                                await refreshFinanceSnapshot();
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded whitespace-nowrap cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-[#dfe3e6] rounded whitespace-nowrap cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(delKey)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded whitespace-nowrap cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
