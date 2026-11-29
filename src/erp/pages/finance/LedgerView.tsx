import React, { useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  RotateCcw,
  FileDown,
  FileSpreadsheet,
  Lock,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { useErp } from '../../ErpContext';
import { AccountItem, JournalEntryItem, formatCurrencyDisplay } from '../../finance/types';
import { addMoney, validateAndNormalizeJournalEntry } from '../../finance/financialEngine';
import {
  buildTrialBalanceCsv,
  buildTrialBalancePdfBytes,
  triggerFileDownload,
} from '../../finance/reportExporter';
import {
  createAccountCommand,
  createJournalEntryCommand,
  deleteJournalEntryCommand,
  reverseJournalEntryCommand,
} from '../../finance/firestoreLedgerRepo';

interface DraftLine {
  accountCode: string;
  costCenterCode: string;
  description: string;
  debitTx: string;
  creditTx: string;
}

export default function LedgerView() {
  const { user, activeCompany, financeSnapshot, refreshFinanceSnapshot } = useErp();

  const [showComposer, setShowComposer] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);

  // Journal composer
  const [postingDate, setPostingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceDoc, setReferenceDoc] = useState('');
  const [description, setDescription] = useState('');
  const [txCurrency, setTxCurrency] = useState('MZN');
  const [exchangeRate, setExchangeRate] = useState('1.00000000');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([
    { accountCode: '1010', costCenterCode: '', description: '', debitTx: '', creditTx: '0' },
    { accountCode: '4010', costCenterCode: '', description: '', debitTx: '0', creditTx: '' },
  ]);

  // New PGC Account form
  const [newAccCode, setNewAccCode] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<AccountItem['accountType']>('EXPENSE');
  const [newAccCf, setNewAccCf] = useState<AccountItem['cashFlowCategory']>('OPERATING');

  // Reversal / Delete inline state
  const [reversingEntryId, setReversingEntryId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const liveValidation = useMemo(() => {
    try {
      return validateAndNormalizeJournalEntry(
        draftLines.map((l) => ({
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode || null,
          description: l.description || description || 'Movimento Geral',
          debitTx: l.debitTx || '0',
          creditTx: l.creditTx || '0',
        })),
        exchangeRate || '1.00000000'
      );
    } catch (err) {
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Formato numérico inválido.',
        totalDebitTx: '0.0000',
        totalCreditTx: '0.0000',
        totalDebitBase: '0.0000',
        totalCreditBase: '0.0000',
      };
    }
  }, [draftLines, description, exchangeRate]);

  if (!financeSnapshot) {
    return (
      <div className="bg-white border border-[#dfe3e6] rounded-lg p-12 text-center text-sm text-slate-500">
        A carregar Razão &amp; Balancete PGC-NIRF...
      </div>
    );
  }

  const { company, accounts, costCenters, accountingPeriods, journalEntries } = financeSnapshot;
  const periodMap = new Map(accountingPeriods.map((p) => [p.periodCode, p]));

  let tbTotalDebit = '0.0000';
  let tbTotalCredit = '0.0000';
  for (const acc of accounts) {
    tbTotalDebit = addMoney(tbTotalDebit, acc.debitTotal);
    tbTotalCredit = addMoney(tbTotalCredit, acc.creditTotal);
  }

  const handleSubmitJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await createJournalEntryCommand({
        companyCode: activeCompany,
        idempotencyKey: `gl_${activeCompany}_${Date.now()}`,
        postingDate,
        periodCode: postingDate.slice(0, 7),
        description: description.trim() || 'Lançamento Manual no Diário',
        referenceDoc: referenceDoc.trim(),
        sourceModule: 'MANUAL_GL',
        transactionCurrency: txCurrency,
        exchangeRate,
        lines: draftLines.map((l) => ({
          accountCode: l.accountCode,
          costCenterCode: l.costCenterCode || null,
          description: l.description.trim() || description.trim() || 'Lançamento Contabilístico',
          debitTx: l.debitTx || '0',
          creditTx: l.creditTx || '0',
        })),
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Lançamento ${res.entryNumber} validado (Partida Dobrada) e registado no Diário.`,
      });
      setDescription('');
      setReferenceDoc('');
      setShowComposer(false);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao gravar lançamento no Diário.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await createAccountCommand({
        companyCode: activeCompany,
        code: newAccCode,
        name: newAccName,
        accountType: newAccType,
        cashFlowCategory: newAccCf,
      });
      setFeedback({
        type: 'success',
        message: `Conta PGC ${newAccCode} (${newAccName}) adicionada ao Plano de Contas.`,
      });
      setNewAccCode('');
      setNewAccName('');
      setShowAccountModal(false);
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao criar conta PGC.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReversal = async (entry: JournalEntryItem) => {
    if (!user) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await reverseJournalEntryCommand({
        companyCode: activeCompany,
        entry,
        reason: reversalReason.trim() || 'Correcção contabilística administrativa',
        periodCode: new Date().toISOString().slice(0, 7),
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Estorno ${res.reversalEntryNumber} emitido para ${entry.entryNumber}.`,
      });
      setReversingEntryId(null);
      setReversalReason('');
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao estornar lançamento.',
      });
    } finally {
      setBusy(false);
    }
  };

  const emissionDate = new Date().toISOString().slice(0, 10);
  const slug = 'Primeway_Logistica';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-0.5">
            Contabilidade Geral PGC-NIRF · {company.shortName}
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Razão, Diário Geral &amp; Balancete
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAccountModal((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Conta PGC</span>
          </button>
          <button
            type="button"
            onClick={() => setShowComposer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showComposer ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showComposer ? 'Fechar Compositor' : 'Novo Lançamento GL'}</span>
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

      {showAccountModal && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#dfe3e6] pb-3">
            <h2 className="font-heading text-sm font-bold text-[#16263c]">
              Adicionar Conta ao Plano PGC-NIRF
            </h2>
            <button
              type="button"
              onClick={() => setShowAccountModal(false)}
              className="text-slate-400 hover:text-[#16263c] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleCreateAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Código PGC</label>
              <input
                type="text"
                required
                value={newAccCode}
                onChange={(e) => setNewAccCode(e.target.value)}
                placeholder="Ex: 5410"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Designação da Conta</label>
              <input
                type="text"
                required
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                placeholder="Ex: Seguros & Licenças Aduaneiras"
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Natureza</label>
              <select
                value={newAccType}
                onChange={(e) => setNewAccType(e.target.value as AccountItem['accountType'])}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white"
              >
                <option value="ASSET">ASSET (Activo)</option>
                <option value="LIABILITY">LIABILITY (Passivo)</option>
                <option value="EQUITY">EQUITY (Capital Próprio)</option>
                <option value="REVENUE">REVENUE (Rendimento)</option>
                <option value="EXPENSE">EXPENSE (Gasto)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Fluxo de Caixa</label>
              <select
                value={newAccCf}
                onChange={(e) => setNewAccCf(e.target.value as AccountItem['cashFlowCategory'])}
                className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md bg-white"
              >
                <option value="OPERATING">OPERATING</option>
                <option value="INVESTING">INVESTING</option>
                <option value="FINANCING">FINANCING</option>
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md whitespace-nowrap cursor-pointer"
              >
                Guardar Conta PGC
              </button>
            </div>
          </form>
        </section>
      )}

      {showComposer && (
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <h2 className="font-heading text-sm font-bold text-[#16263c] border-b border-[#dfe3e6] pb-3">
            Compositor de Lançamento em Partida Dobrada (GL)
          </h2>
          <form onSubmit={handleSubmitJournal} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Data Contabilística</label>
                <input
                  type="date"
                  required
                  value={postingDate}
                  onChange={(e) => setPostingDate(e.target.value)}
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Documento Ref.</label>
                <input
                  type="text"
                  value={referenceDoc}
                  onChange={(e) => setReferenceDoc(e.target.value)}
                  placeholder="Ex: DOC-2026-01"
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Descrição Geral</label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descreva a operação contabilística"
                  className="w-full px-3 py-2 border border-[#dfe3e6] rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Moeda</label>
                  <select
                    value={txCurrency}
                    onChange={(e) => {
                      setTxCurrency(e.target.value);
                      if (e.target.value === 'MZN') setExchangeRate('1.00000000');
                    }}
                    className="w-full px-2 py-2 border border-[#dfe3e6] rounded-md bg-white font-mono"
                  >
                    <option value="MZN">MZN</option>
                    <option value="USD">USD</option>
                    <option value="ZAR">ZAR</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Câmbio</label>
                  <input
                    type="text"
                    value={exchangeRate}
                    onChange={(e) => setExchangeRate(e.target.value)}
                    className="w-full px-2 py-2 border border-[#dfe3e6] rounded-md font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#dfe3e6] rounded-md">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#f7f7f3] border-b border-[#dfe3e6] text-[11px] font-semibold text-slate-600">
                    <th className="py-2 px-3">Conta PGC</th>
                    <th className="py-2 px-3">Centro de Custo</th>
                    <th className="py-2 px-3">Descrição da Linha</th>
                    <th className="py-2 px-3 w-32 text-right">Débito ({txCurrency})</th>
                    <th className="py-2 px-3 w-32 text-right">Crédito ({txCurrency})</th>
                    <th className="py-2 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dfe3e6]">
                  {draftLines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          value={line.accountCode}
                          onChange={(e) => {
                            const next = [...draftLines];
                            next[idx] = { ...next[idx], accountCode: e.target.value };
                            setDraftLines(next);
                          }}
                          className="w-full px-2 py-1.5 border border-[#dfe3e6] rounded bg-white font-mono"
                        >
                          {accounts.map((acc) => (
                            <option key={acc.code} value={acc.code}>
                              {acc.code} — {acc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <select
                          value={line.costCenterCode}
                          onChange={(e) => {
                            const next = [...draftLines];
                            next[idx] = { ...next[idx], costCenterCode: e.target.value };
                            setDraftLines(next);
                          }}
                          className="w-full px-2 py-1.5 border border-[#dfe3e6] rounded bg-white font-mono"
                        >
                          <option value="">Sem CC</option>
                          {costCenters.map((cc) => (
                            <option key={cc.code} value={cc.code}>
                              {cc.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={line.description}
                          onChange={(e) => {
                            const next = [...draftLines];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setDraftLines(next);
                          }}
                          placeholder="Detalhe..."
                          className="w-full px-2 py-1.5 border border-[#dfe3e6] rounded"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={line.debitTx}
                          onChange={(e) => {
                            const next = [...draftLines];
                            next[idx] = { ...next[idx], debitTx: e.target.value };
                            setDraftLines(next);
                          }}
                          className="w-full px-2 py-1.5 border border-[#dfe3e6] rounded font-mono text-right tabular-nums"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={line.creditTx}
                          onChange={(e) => {
                            const next = [...draftLines];
                            next[idx] = { ...next[idx], creditTx: e.target.value };
                            setDraftLines(next);
                          }}
                          className="w-full px-2 py-1.5 border border-[#dfe3e6] rounded font-mono text-right tabular-nums"
                        />
                      </td>
                      <td className="p-2 text-center">
                        {draftLines.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setDraftLines(draftLines.filter((_, i) => i !== idx))}
                            className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setDraftLines([
                      ...draftLines,
                      { accountCode: '5100', costCenterCode: '', description: '', debitTx: '0', creditTx: '0' },
                    ])
                  }
                  className="px-3 py-1.5 border border-[#dfe3e6] rounded-md font-semibold text-[#16263c] hover:bg-slate-50 cursor-pointer"
                >
                  + Linha
                </button>
                <span
                  className={`font-medium ${
                    liveValidation.valid ? 'text-emerald-700' : 'text-[#b94f22]'
                  }`}
                >
                  {liveValidation.valid
                    ? `Balanceado: DR ${liveValidation.totalDebitBase} = CR ${liveValidation.totalCreditBase} MZN`
                    : liveValidation.error}
                </span>
              </div>

              <button
                type="submit"
                disabled={busy || !liveValidation.valid}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] disabled:opacity-40 rounded-md whitespace-nowrap cursor-pointer"
              >
                {busy ? 'A lançar...' : 'Lançar no Diário'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Trial Balance (Balancete Geral) */}
      <section className="bg-white border border-[#dfe3e6] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#dfe3e6] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-sm font-bold text-[#16263c]">
              Balancete de Verificação PGC-NIRF ({accounts.length} Contas)
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Total Débitos: {formatCurrencyDisplay(tbTotalDebit, 'MZN')} · Total Créditos:{' '}
              {formatCurrencyDisplay(tbTotalCredit, 'MZN')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const pdfBytes = buildTrialBalancePdfBytes(company, accounts, emissionDate);
                triggerFileDownload(
                  pdfBytes,
                  `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`,
                  'application/pdf'
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              Balancete PDF
            </button>
            <button
              type="button"
              onClick={() => {
                const csv = buildTrialBalanceCsv(company, accounts, emissionDate);
                triggerFileDownload(
                  csv,
                  `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`,
                  'text/csv;charset=utf-8;'
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Balancete CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#dfe3e6] bg-[#f7f7f3] text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Código</th>
                <th className="py-2.5 px-4">Designação da Conta (PGC-NIRF)</th>
                <th className="py-2.5 px-4">Tipo</th>
                <th className="py-2.5 px-4 text-right">Débitos (MZN)</th>
                <th className="py-2.5 px-4 text-right">Créditos (MZN)</th>
                <th className="py-2.5 px-4 text-right">Saldo (MZN)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dfe3e6] text-xs">
              {accounts.map((acc) => (
                <tr key={acc.code} className="hover:bg-[#f7f7f3]/60">
                  <td className="py-2.5 px-4 font-mono font-bold text-[#16263c]">{acc.code}</td>
                  <td className="py-2.5 px-4 text-slate-800">{acc.name}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{acc.accountType}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrencyDisplay(acc.debitTotal, 'MZN')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrencyDisplay(acc.creditTotal, 'MZN')}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#16263c]">
                    {formatCurrencyDisplay(acc.netBalance, 'MZN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Journal Entries List */}
      <section className="space-y-3">
        <h2 className="font-heading text-sm font-bold text-[#16263c]">
          Diário Geral de Lançamentos ({journalEntries.length})
        </h2>

        {journalEntries.length === 0 ? (
          <div className="bg-white border border-[#dfe3e6] rounded-lg p-8 text-center text-xs text-slate-500">
            Nenhum lançamento registado no Diário Geral de {company.shortName}.
          </div>
        ) : (
          <div className="space-y-4">
            {journalEntries.map((entry) => {
              const periodObj = periodMap.get(entry.periodCode);
              const isPeriodLocked = periodObj?.status === 'LOCKED';

              return (
                <article
                  key={entry.id}
                  className="bg-white border border-[#dfe3e6] rounded-lg overflow-hidden"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-[#f7f7f3] border-b border-[#dfe3e6]">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[#16263c]">{entry.entryNumber}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-semibold text-slate-900">{entry.description}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>Data: {entry.postingDate}</span>
                        <span>·</span>
                        <span>
                          Período: {entry.periodCode} ({periodObj?.status || 'OPEN'})
                        </span>
                        <span>·</span>
                        <span>Doc: {entry.referenceDoc}</span>
                        <span>·</span>
                        <span className="font-mono">
                          {entry.transactionCurrency} (Câmbio {Number(entry.exchangeRate).toFixed(4)})
                        </span>
                        <span>·</span>
                        <span
                          className={
                            entry.status === 'REVERSED'
                              ? 'text-[#b94f22] font-semibold'
                              : 'text-emerald-700 font-semibold'
                          }
                        >
                          {entry.status}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right font-mono text-xs">
                        <div className="text-[10px] text-slate-500">Total (MZN)</div>
                        <div className="font-bold text-[#16263c] tabular-nums">
                          {formatCurrencyDisplay(entry.totalDebit, 'MZN')}
                        </div>
                      </div>

                      {entry.status === 'POSTED' && entry.sourceModule !== 'REVERSAL' && (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingEntryId(reversingEntryId === entry.id ? null : entry.id);
                            setReversalReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Estornar
                        </button>
                      )}

                      {confirmDeleteId === entry.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              setFeedback(null);
                              try {
                                await deleteJournalEntryCommand(activeCompany, entry);
                                setConfirmDeleteId(null);
                                setFeedback({
                                  type: 'success',
                                  message: `Lançamento ${entry.entryNumber} eliminado com sucesso.`,
                                });
                                await refreshFinanceSnapshot();
                              } catch (err) {
                                setFeedback({
                                  type: 'error',
                                  message: err instanceof Error ? err.message : 'Erro ao eliminar.',
                                });
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-[#dfe3e6] rounded-md whitespace-nowrap cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Eliminar
                        </button>
                      )}

                      {isPeriodLocked && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                          <Lock className="w-3 h-3" />
                          Fechado
                        </span>
                      )}
                    </div>
                  </div>

                  {reversingEntryId === entry.id && (
                    <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <input
                        type="text"
                        value={reversalReason}
                        onChange={(e) => setReversalReason(e.target.value)}
                        placeholder="Motivo do estorno (ex: Correcção de conta ou duplicado)"
                        className="flex-1 min-w-[220px] px-3 py-1.5 border border-amber-300 rounded bg-white"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConfirmReversal(entry)}
                          className="px-3 py-1.5 font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded whitespace-nowrap cursor-pointer"
                        >
                          Confirmar Estorno
                        </button>
                        <button
                          type="button"
                          onClick={() => setReversingEntryId(null)}
                          className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-[#dfe3e6] rounded whitespace-nowrap cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#dfe3e6] text-[11px] font-medium text-slate-500">
                          <th className="py-2 px-5 w-12">Ln</th>
                          <th className="py-2 px-4">Conta</th>
                          <th className="py-2 px-4">CC</th>
                          <th className="py-2 px-4">Descrição</th>
                          <th className="py-2 px-4 text-right">Débito</th>
                          <th className="py-2 px-4 text-right">Crédito</th>
                          <th className="py-2 px-5 text-right">Base (MZN)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {entry.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="py-2 px-5 font-mono text-slate-400">{line.lineNumber}</td>
                            <td className="py-2 px-4 font-mono font-semibold text-[#16263c]">
                              {line.accountCode}
                            </td>
                            <td className="py-2 px-4 font-mono text-slate-500">
                              {line.costCenterCode || '—'}
                            </td>
                            <td className="py-2 px-4 text-slate-700">
                              <span>{line.description}</span>
                              {line.reconciled && (
                                <span className="ml-2 text-[11px] text-emerald-700 font-semibold">
                                  · Reconciliado
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums">
                              {Number(line.debitTx) > 0
                                ? formatCurrencyDisplay(line.debitTx, entry.transactionCurrency)
                                : '—'}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums">
                              {Number(line.creditTx) > 0
                                ? formatCurrencyDisplay(line.creditTx, entry.transactionCurrency)
                                : '—'}
                            </td>
                            <td className="py-2 px-5 text-right font-mono tabular-nums text-slate-600">
                              {Number(line.debitBase) > 0
                                ? `DR ${formatCurrencyDisplay(line.debitBase, 'MZN')}`
                                : `CR ${formatCurrencyDisplay(line.creditBase, 'MZN')}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
