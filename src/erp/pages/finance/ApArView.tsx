import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Plus,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../../firebase';
import { useErp } from '../../ErpContext';
import {
  DebitNoteRecord,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from '../../finance/types';
import { calculateInvoiceSettlement, subtractMoney } from '../../finance/financialEngine';
import { buildInvoicePdfBytes, triggerFileDownload } from '../../finance/reportExporter';
import {
  createInvoiceCommand,
  deleteInvoiceCommand,
  settleInvoiceCommand,
} from '../../finance/firestoreLedgerRepo';
import DebitNoteImportPicker from './DebitNoteImportPicker';

export default function ApArView() {
  const { user, activeCompany, financeSnapshot, refreshFinanceSnapshot } = useErp();

  const [ledgerMode, setLedgerMode] = useState<'AR' | 'AP'>('AR');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create invoice state
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [selectedCrmClientId, setSelectedCrmClientId] = useState<string | null>(null);
  const [selectedDebitNote, setSelectedDebitNote] = useState<DebitNoteRecord | null>(null);
  const [crmClients, setCrmClients] = useState<Array<{ id: string; name: string }>>([]);
  const [glAccountCode, setGlAccountCode] = useState('4010');
  const [costCenterCode, setCostCenterCode] = useState('');
  const [originalAmount, setOriginalAmount] = useState('');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [earlyDiscountDate, setEarlyDiscountDate] = useState('');

  // Settlement state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settlementAmount, setSettlementAmount] = useState('');
  const [bankGlAccountCode, setBankGlAccountCode] = useState('1010');

  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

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
      const exists = financeSnapshot.bankAccounts.some((b) => b.glAccountCode === bankGlAccountCode);
      if (!exists) {
        setBankGlAccountCode(financeSnapshot.bankAccounts[0].glAccountCode);
      }
    }
  }, [financeSnapshot?.bankAccounts, bankGlAccountCode]);

  useEffect(() => {
    setGlAccountCode(ledgerMode === 'AR' ? '4010' : '5100');
    setSelectedId(null);
    setConfirmDeleteId(null);
    setSelectedDebitNote(null);
  }, [ledgerMode, activeCompany]);

  const invoices = useMemo(() => {
    if (!financeSnapshot) return [];
    return ledgerMode === 'AR'
      ? financeSnapshot.accountsReceivable
      : financeSnapshot.accountsPayable;
  }, [financeSnapshot, ledgerMode]);

  const selectedInvoice = useMemo(() => {
    if (invoices.length === 0) return null;
    return invoices.find((i) => i.id === selectedId) || invoices[0];
  }, [invoices, selectedId]);

  useEffect(() => {
    if (!selectedInvoice) {
      setSettlementAmount('');
      return;
    }
    const settled =
      ledgerMode === 'AR'
        ? (selectedInvoice as ReceivableInvoiceItem).receivedAmount
        : (selectedInvoice as PayableInvoiceItem).paidAmount;
    const rem = subtractMoney(selectedInvoice.originalAmount, settled);
    setSettlementAmount(Number(rem) > 0 ? rem : '0.0000');
  }, [selectedInvoice, ledgerMode]);

  const liveSettlementPreview = useMemo(() => {
    if (!selectedInvoice || !settlementAmount) return null;
    try {
      const settled =
        ledgerMode === 'AR'
          ? (selectedInvoice as ReceivableInvoiceItem).receivedAmount
          : (selectedInvoice as PayableInvoiceItem).paidAmount;
      return calculateInvoiceSettlement({
        kind: ledgerMode,
        invoiceNumber: selectedInvoice.invoiceNumber,
        originalAmount: selectedInvoice.originalAmount,
        alreadySettledAmount: settled,
        settlementPrincipalAmount: settlementAmount,
        paymentDate,
        dueDate: selectedInvoice.dueDate,
        earlyDiscountDate: selectedInvoice.earlyDiscountDate,
        earlyDiscountRate: selectedInvoice.earlyDiscountRate,
        overduePenaltyRate: selectedInvoice.overduePenaltyRate,
        dailyInterestRate: selectedInvoice.dailyInterestRate,
        exchangeRate: selectedInvoice.exchangeRate,
        bankGlAccountCode,
        controlGlAccountCode: ledgerMode === 'AP' ? '2010' : '1200',
        discountGlAccountCode: ledgerMode === 'AP' ? '4050' : '5050',
        penaltyGlAccountCode: ledgerMode === 'AP' ? '5300' : '4060',
        costCenterCode: selectedInvoice.costCenterCode,
      });
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Valor de liquidação inválido.' };
    }
  }, [selectedInvoice, settlementAmount, paymentDate, bankGlAccountCode, ledgerMode]);

  if (!financeSnapshot) {
    return (
      <div className="bg-white border border-[#dfe3e6] rounded-lg p-12 text-center text-sm text-slate-500">
        A carregar Contas a Pagar &amp; Receber...
      </div>
    );
  }

  const { company, accounts, costCenters, bankAccounts } = financeSnapshot;
  const selectableAccounts = accounts.filter((a) =>
    ledgerMode === 'AR' ? a.accountType === 'REVENUE' : a.accountType === 'EXPENSE'
  );

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    setBusy(true);
    try {
      const matchedCrm =
        ledgerMode === 'AR'
          ? crmClients.find(
              (c) => c.id === selectedCrmClientId || c.name.toLowerCase() === counterpartyName.trim().toLowerCase()
            )
          : undefined;
      const res = await createInvoiceCommand({
        companyCode: activeCompany,
        kind: ledgerMode,
        invoiceNumber,
        counterpartyName,
        crmClientId: ledgerMode === 'AR' ? selectedDebitNote?.crmClientId || matchedCrm?.id || null : null,
        debitNoteId: ledgerMode === 'AR' ? selectedDebitNote?.id || null : null,
        allowDuplicateDebitNote:
          ledgerMode === 'AR' && Boolean(selectedDebitNote && selectedDebitNote.paymentType !== 'NORMAL'),
        costCenterCode: costCenterCode || costCenters[0]?.code || 'CC-PW-100',
        glAccountCode,
        issueDate,
        periodCode: issueDate.slice(0, 7),
        dueDate,
        earlyDiscountDate: earlyDiscountDate || undefined,
        earlyDiscountRate: '0.0200',
        overduePenaltyRate: '0.0200',
        dailyInterestRate: '0.000333',
        currency: 'MZN',
        exchangeRate: '1.00000000',
        originalAmount,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Factura ${res.invoiceNumber} registada e lançada no Diário (${res.entryNumber}).`,
      });
      setInvoiceNumber('');
      setCounterpartyName('');
      setSelectedCrmClientId(null);
      setSelectedDebitNote(null);
      setOriginalAmount('');
      setShowCreateForm(false);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao emitir factura.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedInvoice) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await settleInvoiceCommand({
        companyCode: activeCompany,
        kind: ledgerMode,
        invoiceId: selectedInvoice.id,
        paymentDate,
        periodCode: paymentDate.slice(0, 7),
        settlementPrincipalAmount: settlementAmount,
        bankGlAccountCode,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Factura ${selectedInvoice.invoiceNumber} liquidada (${res.newStatus}) · Diário ${res.entryNumber}.`,
      });
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha ao executar liquidação.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-0.5">
            Facturação &amp; Cobranças · {company.shortName}
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Contas a Pagar &amp; Receber (AP / AR)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex border border-[#dfe3e6] bg-white rounded-md p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setLedgerMode('AR')}
              className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                ledgerMode === 'AR'
                  ? 'bg-[#16263c] text-white'
                  : 'text-slate-600 hover:text-[#16263c]'
              }`}
            >
              Contas a Receber (AR)
            </button>
            <button
              type="button"
              onClick={() => setLedgerMode('AP')}
              className={`px-3 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                ledgerMode === 'AP'
                  ? 'bg-[#16263c] text-white'
                  : 'text-slate-600 hover:text-[#16263c]'
              }`}
            >
              Contas a Pagar (AP)
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showCreateForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showCreateForm ? 'Cancelar' : ledgerMode === 'AR' ? 'Nova Factura Cliente' : 'Nova Factura Fornecedor'}</span>
          </button>
        </div>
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

      {showCreateForm && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <h2 className="font-heading text-sm font-bold text-[#16263c] border-b border-[#dfe3e6] pb-3">
            {ledgerMode === 'AR'
              ? 'Emitir Factura a Cliente (AR · Integração CRM & Nota de Débito)'
              : 'Registar Factura de Fornecedor (AP)'}
          </h2>
          {ledgerMode === 'AR' && (
            <DebitNoteImportPicker
              accountsReceivable={financeSnapshot.accountsReceivable}
              selectedDebitNote={selectedDebitNote}
              onSelectDebitNote={(dn) => {
                setSelectedDebitNote(dn);
                const clientLabel = (dn.clientInfo || '').trim();
                setCounterpartyName(clientLabel);
                const matchedCrm = crmClients.find(
                  (c) =>
                    (dn.crmClientId && c.id === dn.crmClientId) ||
                    c.name.toLowerCase() === clientLabel.toLowerCase()
                );
                setSelectedCrmClientId(dn.crmClientId || matchedCrm?.id || null);
                const cleanIdCode = (dn.idCode || '').trim();
                setInvoiceNumber(
                  cleanIdCode
                    ? cleanIdCode.toUpperCase().startsWith('ND-')
                      ? cleanIdCode
                      : `ND-${cleanIdCode}`
                    : `ND-${dn.id.slice(0, 6).toUpperCase()}`
                );
                setOriginalAmount(dn.totalMZN > 0 ? dn.totalMZN.toFixed(2) : '');
                setGlAccountCode('4010');
              }}
              onClearDebitNote={() => setSelectedDebitNote(null)}
            />
          )}
          <form onSubmit={handleCreateInvoice} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {ledgerMode === 'AR' ? 'Cliente (CRM ou Novo)' : 'Fornecedor'}
              </label>
              <input
                type="text"
                required
                list={ledgerMode === 'AR' ? 'apar-crm-clients' : undefined}
                value={counterpartyName}
                onChange={(e) => {
                  setCounterpartyName(e.target.value);
                  const found = crmClients.find(
                    (c) => c.name.toLowerCase() === e.target.value.trim().toLowerCase()
                  );
                  setSelectedCrmClientId(found?.id || null);
                }}
                placeholder={ledgerMode === 'AR' ? 'Nome do cliente CRM' : 'Nome do fornecedor'}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md"
              />
              <datalist id="apar-crm-clients">
                {crmClients.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Número Factura (Opcional)
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="Auto-gerado se vazio"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Montante (MZN)</label>
              <input
                type="text"
                required
                value={originalAmount}
                onChange={(e) => setOriginalAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Conta PGC-NIRF</label>
              <select
                value={glAccountCode}
                onChange={(e) => setGlAccountCode(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white"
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
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white"
              >
                {costCenters.map((cc) => (
                  <option key={cc.code} value={cc.code}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Data de Emissão</label>
              <input
                type="date"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Data de Vencimento</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Limite Desconto 2% (Opcional)
              </label>
              <input
                type="date"
                value={earlyDiscountDate}
                onChange={(e) => setEarlyDiscountDate(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] disabled:opacity-50 rounded-md whitespace-nowrap cursor-pointer"
              >
                {busy ? 'A emitir...' : 'Confirmar Registo Contabilístico'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Main Split: Invoices Table + Settlement Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-[#dfe3e6] rounded-lg overflow-x-auto">
          {invoices.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Nenhuma factura {ledgerMode === 'AR' ? 'a receber' : 'a pagar'} registada em {company.shortName}.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#dfe3e6] bg-[#f7f7f3] text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Factura / Entidade</th>
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4 text-right">Em Aberto (MZN)</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dfe3e6] text-xs">
                {invoices.map((inv) => {
                  const settled =
                    ledgerMode === 'AR'
                      ? (inv as ReceivableInvoiceItem).receivedAmount
                      : (inv as PayableInvoiceItem).paidAmount;
                  const openBal = subtractMoney(inv.originalAmount, settled);
                  const entityName =
                    ledgerMode === 'AR'
                      ? (inv as ReceivableInvoiceItem).customerName
                      : (inv as PayableInvoiceItem).vendorName;
                  const isSelected = selectedInvoice?.id === inv.id;

                  return (
                    <tr
                      key={inv.id}
                      onClick={() => setSelectedId(inv.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#3e83b8]/5' : 'hover:bg-[#f7f7f3]/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-[#16263c]">{inv.invoiceNumber}</div>
                        <div className="text-slate-700 font-medium">{entityName}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{inv.dueDate}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#16263c]">
                        {formatCurrencyDisplay(openBal, inv.currency)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold text-[11px] ${
                            inv.status === 'PAID'
                              ? 'text-emerald-700'
                              : inv.status === 'PARTIAL'
                              ? 'text-[#3e83b8]'
                              : 'text-[#b94f22]'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const pdfBytes = buildInvoicePdfBytes(
                                company,
                                inv,
                                ledgerMode,
                                new Date().toISOString().slice(0, 10),
                                bankAccounts
                              );
                              triggerFileDownload(
                                pdfBytes,
                                `${inv.invoiceNumber}_${company.code}_NUIT_${company.nuit}.pdf`,
                                'application/pdf'
                              );
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded whitespace-nowrap cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            PDF
                          </button>

                          {confirmDeleteId === inv.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setFeedback(null);
                                  try {
                                    await deleteInvoiceCommand(
                                      activeCompany,
                                      ledgerMode,
                                      inv.id,
                                      inv.invoiceNumber
                                    );
                                    setConfirmDeleteId(null);
                                    setFeedback({
                                      type: 'success',
                                      message: `Factura ${inv.invoiceNumber} eliminada com sucesso.`,
                                    });
                                    await refreshFinanceSnapshot();
                                  } catch (err) {
                                    setFeedback({
                                      type: 'error',
                                      message:
                                        err instanceof Error ? err.message : 'Erro ao eliminar factura.',
                                    });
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
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-[#dfe3e6] rounded whitespace-nowrap cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inv.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded whitespace-nowrap cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Interactive Settlement Calculator */}
        <div className="lg:col-span-5 bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#dfe3e6] pb-3.5">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[#16263c]" />
              <h3 className="font-heading text-sm font-bold text-[#16263c]">
                Liquidação de Factura
              </h3>
            </div>
            {selectedInvoice && (
              <span className="font-mono text-xs font-bold text-[#3e83b8]">
                {selectedInvoice.invoiceNumber}
              </span>
            )}
          </div>

          {selectedInvoice ? (
            <form onSubmit={handleExecuteSettlement} className="space-y-4 text-xs">
              <div className="text-slate-600 space-y-1">
                <div>
                  Entidade:{' '}
                  <strong className="text-[#16263c]">
                    {ledgerMode === 'AP'
                      ? (selectedInvoice as PayableInvoiceItem).vendorName
                      : (selectedInvoice as ReceivableInvoiceItem).customerName}
                  </strong>
                </div>
                <div>
                  Emissão: <span className="font-mono">{selectedInvoice.issueDate}</span> · Desconto até:{' '}
                  <span className="font-mono">{selectedInvoice.earlyDiscountDate || 'N/A'}</span> · Venc.:{' '}
                  <span className="font-mono">{selectedInvoice.dueDate}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Data de Liquidação
                  </label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-[#dfe3e6] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Capital a Liquidar (MZN)
                  </label>
                  <input
                    type="text"
                    value={settlementAmount}
                    onChange={(e) => setSettlementAmount(e.target.value)}
                    className="w-full px-3 py-2 font-mono tabular-nums border border-[#dfe3e6] rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Conta Bancária ({company.shortName})
                </label>
                <select
                  value={bankGlAccountCode}
                  onChange={(e) => setBankGlAccountCode(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-[#dfe3e6] rounded-md bg-white"
                >
                  {bankAccounts.map((bank) => (
                    <option key={bank.id} value={bank.glAccountCode}>
                      {bank.glAccountCode} — {bank.bankName} ({bank.currency})
                    </option>
                  ))}
                </select>
              </div>

              {liveSettlementPreview && 'netCashAmount' in liveSettlementPreview ? (
                <div className="border border-[#dfe3e6] rounded-md p-3.5 bg-[#f7f7f3] space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Capital Liquidado:</span>
                    <span className="font-mono tabular-nums font-semibold text-[#16263c]">
                      {formatCurrencyDisplay(liveSettlementPreview.principalSettled, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Desconto Pronto Pagamento ({liveSettlementPreview.daysEarly}d):
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700">
                      -{formatCurrencyDisplay(liveSettlementPreview.discountAmount, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Multa &amp; Juros de Mora ({liveSettlementPreview.daysOverdue}d):
                    </span>
                    <span className="font-mono tabular-nums text-[#b94f22]">
                      +{formatCurrencyDisplay(liveSettlementPreview.totalLateCharge, 'MZN')}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#dfe3e6] font-bold text-[#16263c]">
                    <span>Valor Líquido Bancário:</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrencyDisplay(liveSettlementPreview.netCashAmount, 'MZN')}
                    </span>
                  </div>
                </div>
              ) : liveSettlementPreview && 'error' in liveSettlementPreview ? (
                <div className="p-3 border border-amber-200 bg-amber-50 text-amber-900 rounded-md">
                  {liveSettlementPreview.error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={
                  busy ||
                  selectedInvoice.status === 'PAID' ||
                  !liveSettlementPreview ||
                  'error' in liveSettlementPreview
                }
                className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {selectedInvoice.status === 'PAID'
                  ? 'Factura Totalmente Liquidada'
                  : busy
                  ? 'A processar liquidação...'
                  : `Confirmar Liquidação (${ledgerMode})`}
              </button>
            </form>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500">
              Seleccione ou registe uma factura para calcular descontos, juros de mora e liquidar no banco.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
