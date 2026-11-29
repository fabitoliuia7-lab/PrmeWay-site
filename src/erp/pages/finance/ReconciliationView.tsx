import React, { useEffect, useState } from 'react';
import {
  Landmark,
  Plus,
  Upload,
  Link2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  X,
  Pencil,
} from 'lucide-react';
import { useErp } from '../../ErpContext';
import {
  BankAccountItem,
  BankStatementLineItem,
  MOZAMBIQUE_BANKS,
  formatCurrencyDisplay,
} from '../../finance/types';
import {
  confirmBankReconciliationCommand,
  createBankAccountCommand,
  deleteBankAccountCommand,
  deleteBankStatementLineCommand,
  ingestBankStatementCommand,
  updateBankAccountCommand,
} from '../../finance/firestoreLedgerRepo';

export default function ReconciliationView() {
  const { user, activeCompany, financeSnapshot, refreshFinanceSnapshot } = useErp();

  const [selectedBankId, setSelectedBankId] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [showIngestDrawer, setShowIngestDrawer] = useState(false);
  const [showBankDrawer, setShowBankDrawer] = useState(false);

  // Bank CRUD
  const [editingBank, setEditingBank] = useState<BankAccountItem | null>(null);
  const [bankPresetCode, setBankPresetCode] = useState(MOZAMBIQUE_BANKS[0].code);
  const [customBankName, setCustomBankName] = useState(MOZAMBIQUE_BANKS[0].name);
  const [bankAccNumber, setBankAccNumber] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [bankCurrency, setBankCurrency] = useState('MZN');

  // Manual bank statement line
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualFitId, setManualFitId] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualAmount, setManualAmount] = useState('');

  // OFX / CSV ingest
  const [ingestFormat, setIngestFormat] = useState<'CSV' | 'OFX'>('CSV');
  const [rawPayload, setRawPayload] = useState('');

  const [ingesting, setIngesting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteBankId, setConfirmDeleteBankId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (financeSnapshot?.bankAccounts.length) {
      const stillExists = financeSnapshot.bankAccounts.some((b) => b.id === selectedBankId);
      if (!stillExists) {
        setSelectedBankId(financeSnapshot.bankAccounts[0].id);
      }
    }
  }, [activeCompany, financeSnapshot?.bankAccounts, selectedBankId]);

  if (!financeSnapshot) {
    return (
      <div className="bg-white border border-[#dfe3e6] rounded-lg p-12 text-center text-sm text-slate-500">
        A carregar Reconciliação Bancária...
      </div>
    );
  }

  const { company, bankAccounts, bankStatementLines } = financeSnapshot;
  const activeBank = bankAccounts.find((b) => b.id === selectedBankId) || bankAccounts[0];
  const filteredLines = bankStatementLines.filter(
    (l) => !activeBank || l.bankAccountId === activeBank.id
  );

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeBank) return;
    setFeedback(null);
    setIngesting(true);
    try {
      const fitId = manualFitId.trim() || `MOV-${Date.now().toString().slice(-6)}`;
      const csvLine = `${fitId},${manualDate},${manualDesc.trim().replace(/,/g, ' ')},${manualRef.trim()},${manualAmount.trim()}`;
      const res = await ingestBankStatementCommand({
        companyCode: activeCompany,
        bankAccountId: activeBank.id,
        format: 'CSV',
        rawPayload: csvLine,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `${res.insertedCount} movimento(s) registado(s) no extracto bancário.`,
      });
      setManualFitId('');
      setManualDesc('');
      setManualRef('');
      setManualAmount('');
      setShowManualForm(false);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível registar o movimento bancário.',
      });
    } finally {
      setIngesting(false);
    }
  };

  const handleIngestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeBank) return;
    setFeedback(null);
    setIngesting(true);
    try {
      const res = await ingestBankStatementCommand({
        companyCode: activeCompany,
        bankAccountId: activeBank.id,
        format: ingestFormat,
        rawPayload,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `${res.insertedCount} movimento(s) importado(s) e analisado(s) (±4d + valor exacto).`,
      });
      setRawPayload('');
      setShowIngestDrawer(false);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha na importação do extracto.',
      });
    } finally {
      setIngesting(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.ofx') || file.name.toLowerCase().endsWith('.qfx')) {
      setIngestFormat('OFX');
    } else {
      setIngestFormat('CSV');
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawPayload(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleReconcile = async (line: BankStatementLineItem) => {
    if (!user) return;
    const targetJournalLineId = line.matchedJournalLineId || line.suggestedJournalLineId;
    if (!targetJournalLineId) return;
    setFeedback(null);
    setBusyId(line.id);
    try {
      await confirmBankReconciliationCommand({
        companyCode: activeCompany,
        bankStatementLineId: line.id,
        journalLineId: targetJournalLineId,
        confidence: line.suggestedConfidence || 95,
        reason: line.suggestedReason || 'Correspondência de valor e data confirmada',
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Movimento ${line.externalFitId} reconciliado com o Diário Geral.`,
      });
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha na reconciliação.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const openAddBank = () => {
    setEditingBank(null);
    setBankPresetCode('BCI');
    setCustomBankName('BCI — Banco Comercial e de Investimentos — PrimeWay');
    setBankAccNumber('');
    setBankIban('');
    setBankCurrency('MZN');
    setShowBankDrawer(true);
    setShowManualForm(false);
    setShowIngestDrawer(false);
  };

  const openEditBank = (bank: BankAccountItem) => {
    setEditingBank(bank);
    const matched = MOZAMBIQUE_BANKS.find((m) =>
      bank.bankName.toLowerCase().includes(m.name.split('—')[0].trim().toLowerCase())
    );
    setBankPresetCode(matched?.code || 'OUTRO');
    setCustomBankName(bank.bankName);
    setBankAccNumber(bank.accountNumber);
    setBankIban(bank.iban);
    setBankCurrency(bank.currency);
    setShowBankDrawer(true);
    setShowManualForm(false);
    setShowIngestDrawer(false);
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    setIngesting(true);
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
        setFeedback({ type: 'success', message: `Conta ${resolvedName} actualizada.` });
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
        setSelectedBankId(res.id);
        setFeedback({
          type: 'success',
          message: `Conta ${resolvedName} adicionada na subconta PGC ${res.glAccountCode}.`,
        });
      }
      setShowBankDrawer(false);
      setEditingBank(null);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao guardar conta bancária.',
      });
    } finally {
      setIngesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-0.5">
            Tesouraria &amp; Bancos · {company.shortName}
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Reconciliação Bancária (OFX / CSV)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (showBankDrawer ? setShowBankDrawer(false) : openAddBank())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#16263c] bg-[#f7f7f3] border border-[#dfe3e6] hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showBankDrawer ? <X className="w-3.5 h-3.5" /> : <Landmark className="w-3.5 h-3.5" />}
            <span>{showBankDrawer ? 'Fechar Banco' : 'Adicionar Banco'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowManualForm((v) => !v);
              setShowIngestDrawer(false);
              setShowBankDrawer(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showManualForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Novo Movimento Bancário</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowIngestDrawer((v) => !v);
              setShowManualForm(false);
              setShowBankDrawer(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar Extracto OFX / CSV</span>
          </button>
        </div>
      </div>

      {/* Bank Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {bankAccounts.map((bank) => {
          const isSelected = activeBank?.id === bank.id;
          return (
            <div
              key={bank.id}
              onClick={() => setSelectedBankId(bank.id)}
              className={`p-4 rounded-lg border transition-colors cursor-pointer space-y-2.5 ${
                isSelected
                  ? 'bg-white border-[#16263c] ring-1 ring-[#16263c]'
                  : 'bg-white border-[#dfe3e6] hover:border-[#16263c]/40'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#16263c] truncate">{bank.bankName}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                    PGC {bank.glAccountCode} · Conta {bank.accountNumber}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">{bank.iban}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-base font-bold text-[#16263c] tabular-nums">
                    {formatCurrencyDisplay(bank.currentBalance, bank.currency)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {bank.lastReconciledAt
                      ? `Últ. concil.: ${bank.lastReconciledAt.slice(0, 10)}`
                      : 'Sem reconciliação'}
                  </div>
                </div>
              </div>
              <div
                className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#dfe3e6]/70"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => openEditBank(bank)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-[#16263c] bg-[#f7f7f3] border border-[#dfe3e6] hover:bg-slate-100 rounded cursor-pointer"
                >
                  <Pencil className="w-2.5 h-2.5" />
                  Editar
                </button>
                {bankAccounts.length > 1 &&
                  (confirmDeleteBankId === bank.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyId === bank.id}
                        onClick={async () => {
                          setBusyId(bank.id);
                          setFeedback(null);
                          try {
                            await deleteBankAccountCommand({ companyCode: activeCompany, bank });
                            setConfirmDeleteBankId(null);
                            await refreshFinanceSnapshot();
                          } catch (err) {
                            setFeedback({
                              type: 'error',
                              message: err instanceof Error ? err.message : 'Erro ao remover conta.',
                            });
                          } finally {
                            setBusyId(null);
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
          );
        })}
      </div>

      {showBankDrawer && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <h2 className="font-heading text-sm font-bold text-[#16263c] border-b border-[#dfe3e6] pb-3">
            {editingBank
              ? `Editar Conta Bancária (${editingBank.glAccountCode})`
              : 'Adicionar Conta Bancária (Bancos de Moçambique)'}
          </h2>
          <form onSubmit={handleSaveBank} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Banco</label>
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
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white"
              >
                {MOZAMBIQUE_BANKS.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Designação no ERP</label>
              <input
                type="text"
                required
                value={customBankName}
                onChange={(e) => setCustomBankName(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Número de Conta</label>
              <input
                type="text"
                required
                value={bankAccNumber}
                onChange={(e) => setBankAccNumber(e.target.value)}
                placeholder="Ex: 0014582901"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">NIB / IBAN</label>
                <input
                  type="text"
                  value={bankIban}
                  onChange={(e) => setBankIban(e.target.value)}
                  placeholder="MZ59..."
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Moeda</label>
                <select
                  value={bankCurrency}
                  onChange={(e) => setBankCurrency(e.target.value)}
                  className="w-full px-2 py-2 border border-[#dfe3e6] rounded-md bg-white font-mono"
                >
                  <option value="MZN">MZN</option>
                  <option value="USD">USD</option>
                  <option value="ZAR">ZAR</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowBankDrawer(false);
                  setEditingBank(null);
                }}
                className="px-3 py-2 text-xs font-medium text-slate-600 border border-[#dfe3e6] rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={ingesting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md cursor-pointer"
              >
                {ingesting ? 'A guardar...' : editingBank ? 'Guardar Alterações' : 'Criar Conta Bancária'}
              </button>
            </div>
          </form>
        </section>
      )}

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

      {showManualForm && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <h2 className="font-heading text-sm font-bold text-[#16263c] border-b border-[#dfe3e6] pb-3">
            Registar Movimento Manual no Extracto ({activeBank?.bankName})
          </h2>
          <form onSubmit={handleManualSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Data Valor</label>
              <input
                type="date"
                required
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">FITID / Ref Banco</label>
              <input
                type="text"
                value={manualFitId}
                onChange={(e) => setManualFitId(e.target.value)}
                placeholder="Auto se vazio"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Descrição</label>
              <input
                type="text"
                required
                value={manualDesc}
                onChange={(e) => setManualDesc(e.target.value)}
                placeholder="Ex: Transferência recebida"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Doc / Factura Ref</label>
              <input
                type="text"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                placeholder="Ex: FACT-PW-AR-01"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Valor (+ Entrada / - Saída)
              </label>
              <input
                type="text"
                required
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                placeholder="25000.00 ou -8500.00"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-5 flex justify-end pt-1">
              <button
                type="submit"
                disabled={ingesting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded-md whitespace-nowrap cursor-pointer"
              >
                {ingesting ? 'A registar...' : 'Adicionar ao Extracto'}
              </button>
            </div>
          </form>
        </section>
      )}

      {showIngestDrawer && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe3e6] pb-3">
            <div>
              <h2 className="font-heading text-sm font-bold text-[#16263c]">
                Importar Extracto Bancário OFX ou CSV ({activeBank?.bankName})
              </h2>
              <p className="text-xs text-slate-500">
                CSV esperado: fitId,YYYY-MM-DD,Descrição,RefDoc,Montante (ou carregue ficheiro .ofx/.csv)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={ingestFormat}
                onChange={(e) => setIngestFormat(e.target.value as 'CSV' | 'OFX')}
                className="px-2.5 py-1.5 text-xs border border-[#dfe3e6] rounded-md bg-white"
              >
                <option value="CSV">CSV</option>
                <option value="OFX">OFX</option>
              </select>
              <label className="px-3 py-1.5 text-xs font-semibold bg-[#f7f7f3] border border-[#dfe3e6] hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap">
                Carregar Ficheiro
                <input
                  type="file"
                  accept=".csv,.ofx,.qfx,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <form onSubmit={handleIngestSubmit} className="space-y-3">
            <textarea
              rows={5}
              required
              value={rawPayload}
              onChange={(e) => setRawPayload(e.target.value)}
              placeholder="FIT-001,2026-11-15,Transf Cliente ABC,FACT-PW-AR-001,45000.00"
              className="w-full p-3 text-xs font-mono border border-[#dfe3e6] rounded-md focus:outline-none focus:border-[#16263c]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowIngestDrawer(false)}
                className="px-3 py-2 text-xs font-medium text-slate-600 border border-[#dfe3e6] rounded-md cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={ingesting}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md whitespace-nowrap cursor-pointer"
              >
                {ingesting ? 'A importar...' : 'Importar & Cruzar Movimentos'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Statement Lines Table */}
      <div className="bg-white border border-[#dfe3e6] rounded-lg overflow-x-auto">
        {filteredLines.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-lg bg-[#f7f7f3] border border-[#dfe3e6] text-[#16263c] flex items-center justify-center mx-auto">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="font-heading text-sm font-bold text-[#16263c]">
                Nenhum movimento bancário registado ({activeBank?.bankName})
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Registe um movimento manual ou importe um extracto OFX/CSV para cruzar automaticamente com o Diário Geral (±4 dias).
              </p>
            </div>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#dfe3e6] bg-[#f7f7f3] text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Referência &amp; Data</th>
                <th className="py-3 px-4">Descrição &amp; Doc</th>
                <th className="py-3 px-4 text-right">Valor</th>
                <th className="py-3 px-4">Sugestão / Lançamento GL</th>
                <th className="py-3 px-4 text-right">Confiança</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acção</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dfe3e6] text-xs">
              {filteredLines.map((line) => {
                const hasCandidate = Boolean(line.matchedJournalLineId || line.suggestedJournalLineId);
                return (
                  <tr key={line.id} className="hover:bg-[#f7f7f3]/60">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-[#16263c]">{line.externalFitId}</div>
                      <div className="text-[11px] font-mono text-slate-500">{line.transactionDate}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{line.description}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Ref: {line.referenceCode || 'N/A'}
                      </div>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                        line.amount.startsWith('-') ? 'text-[#b94f22]' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrencyDisplay(line.amount, line.currency)}
                    </td>
                    <td className="py-3 px-4">
                      {line.matchedEntryNumber ? (
                        <div>
                          <div className="font-mono font-semibold text-[#16263c]">
                            {line.matchedEntryNumber} · {line.matchedEntryDate}
                          </div>
                          <div className="text-[11px] text-slate-500">{line.matchReason || 'Reconciliado'}</div>
                        </div>
                      ) : line.suggestedJournalLineId ? (
                        <div className="text-[11px] text-[#3e83b8] font-medium">
                          {line.suggestedReason}
                        </div>
                      ) : (
                        <span className="text-slate-400">Sem lançamento correspondente (±4d)</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-700">
                      {line.suggestedConfidence > 0
                        ? `${line.suggestedConfidence}%`
                        : line.matchConfidence
                        ? `${line.matchConfidence}%`
                        : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-[11px] font-bold ${
                          line.status === 'RECONCILED' ? 'text-emerald-700' : 'text-[#b94f22]'
                        }`}
                      >
                        {line.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {line.status !== 'RECONCILED' && hasCandidate && (
                          <button
                            type="button"
                            disabled={busyId === line.id}
                            onClick={() => handleReconcile(line)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded whitespace-nowrap cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            {busyId === line.id ? 'A conciliar...' : 'Confirmar Match'}
                          </button>
                        )}

                        {confirmDeleteId === line.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busyId === line.id}
                              onClick={async () => {
                                setBusyId(line.id);
                                try {
                                  await deleteBankStatementLineCommand(line.id);
                                  setConfirmDeleteId(null);
                                  await refreshFinanceSnapshot();
                                } finally {
                                  setBusyId(null);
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
                            onClick={() => setConfirmDeleteId(line.id)}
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
    </div>
  );
}
