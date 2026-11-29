import React, { useState } from 'react';
import {
  Lock,
  Unlock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FileDown,
  FileSpreadsheet,
  RotateCcw,
} from 'lucide-react';
import { useErp } from '../../ErpContext';
import { formatCurrencyDisplay } from '../../finance/types';
import {
  buildDreCsv,
  buildDrePdfBytes,
  buildTrialBalanceCsv,
  buildTrialBalancePdfBytes,
  triggerFileDownload,
} from '../../finance/reportExporter';
import {
  resetCompanyFinanceCommand,
  toggleAccountingPeriodCommand,
} from '../../finance/firestoreLedgerRepo';

export default function ReportsAndAuditView() {
  const { user, activeCompany, financeSnapshot, refreshFinanceSnapshot } = useErp();

  const [accountingBasis, setAccountingBasis] = useState<'ACCRUAL' | 'CASH'>('ACCRUAL');
  const [busyPeriod, setBusyPeriod] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  if (!financeSnapshot) {
    return (
      <div className="bg-white border border-[#dfe3e6] rounded-lg p-12 text-center text-sm text-slate-500">
        A carregar Demonstrações Financeiras &amp; Auditoria...
      </div>
    );
  }

  const { company, accounts, bankAccounts, reports, accountingPeriods, auditLogs } = financeSnapshot;
  const activeDre =
    accountingBasis === 'ACCRUAL'
      ? reports.accrualIncomeStatement
      : reports.cashIncomeStatement;

  const emissionDate = new Date().toISOString().slice(0, 10);
  const slug = 'Primeway_Logistica';

  const handleExportDrePdf = () => {
    const pdfBytes = buildDrePdfBytes(company, reports, accountingBasis, emissionDate, bankAccounts);
    const filename = `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`;
    triggerFileDownload(pdfBytes, filename, 'application/pdf');
    setFeedback({
      type: 'success',
      message: `DRE exportada em PDF (${filename}) com cabeçalho fiscal: ${company.name} · NUIT ${company.nuit}.`,
    });
  };

  const handleExportDreCsv = () => {
    const csvContent = buildDreCsv(company, reports, accountingBasis, emissionDate);
    const filename = `DRE_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`;
    triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
    setFeedback({
      type: 'success',
      message: `DRE exportada em CSV (${filename}).`,
    });
  };

  const handleExportBalancetePdf = () => {
    const pdfBytes = buildTrialBalancePdfBytes(company, accounts, emissionDate);
    const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.pdf`;
    triggerFileDownload(pdfBytes, filename, 'application/pdf');
    setFeedback({
      type: 'success',
      message: `Balancete Geral exportado em PDF (${filename}).`,
    });
  };

  const handleExportBalanceteCsv = () => {
    const csvContent = buildTrialBalanceCsv(company, accounts, emissionDate);
    const filename = `Balancete_${slug}_NUIT_${company.nuit}_${emissionDate}.csv`;
    triggerFileDownload(csvContent, filename, 'text/csv;charset=utf-8;');
    setFeedback({
      type: 'success',
      message: `Balancete Geral exportado em CSV (${filename}).`,
    });
  };

  const handlePeriodLock = async (
    periodId: string,
    periodCode: string,
    targetStatus: 'OPEN' | 'LOCKED'
  ) => {
    if (!user) return;
    setFeedback(null);
    setBusyPeriod(periodCode);
    try {
      await toggleAccountingPeriodCommand({
        companyCode: activeCompany,
        periodId,
        periodCode,
        targetStatus,
        actorUid: user.uid,
        actorEmail: user.email || 'admin@primewayinvest.com',
      });
      setFeedback({
        type: 'success',
        message: `Período contabilístico ${periodCode} alterado para ${targetStatus}.`,
      });
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível actualizar o período.',
      });
    } finally {
      setBusyPeriod(null);
    }
  };

  const handleResetCompany = async () => {
    setFeedback(null);
    setResetting(true);
    try {
      await resetCompanyFinanceCommand(activeCompany);
      setConfirmReset(false);
      setFeedback({
        type: 'success',
        message: `Movimentos financeiros de ${company.shortName} reiniciados.`,
      });
      await refreshFinanceSnapshot();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Falha ao reiniciar dados.',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-0.5">
          Demonstrações Financeiras &amp; Conformidade · {company.shortName}
        </span>
        <h1 className="font-heading text-2xl font-bold text-[#16263c]">
          DRE, Fluxo de Caixa, Fecho &amp; Auditoria
        </h1>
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

      {/* Statutory Export Bar */}
      <section className="bg-white border-2 border-[#16263c] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#dfe3e6] pb-4">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              República de Moçambique · Conformidade PGC-NIRF (Decreto n.º 70/2009)
            </div>
            <h2 className="font-heading text-base font-bold text-[#16263c]">
              Exportação Oficial (DRE &amp; Balancete)
            </h2>
            <p className="text-xs text-slate-600">
              Entidade: <strong className="text-[#16263c]">{company.name}</strong> ·{' '}
              <strong className="font-mono text-[#16263c]">NUIT: {company.nuit}</strong> · {company.location}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportDrePdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#16263c] hover:bg-[#233856] rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              DRE PDF
            </button>
            <button
              type="button"
              onClick={handleExportDreCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              DRE CSV
            </button>
            <button
              type="button"
              onClick={handleExportBalancetePdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#b94f22] hover:bg-[#a0431c] rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              Balancete PDF
            </button>
            <button
              type="button"
              onClick={handleExportBalanceteCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#16263c] bg-white border border-[#dfe3e6] hover:bg-slate-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Balancete CSV
            </button>
          </div>
        </div>
      </section>

      {/* DRE + Cash Flow Statement */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe3e6] pb-3">
            <div>
              <h2 className="font-heading text-sm font-bold text-[#16263c]">
                Demonstração de Resultados (DRE)
              </h2>
              <p className="text-xs text-slate-500">
                {accountingBasis === 'ACCRUAL' ? 'Regime de Acréscimo (PGC-NIRF)' : 'Regime de Caixa (Tesouraria)'}
              </p>
            </div>
            <div className="inline-flex border border-[#dfe3e6] rounded-md p-0.5 bg-[#f7f7f3] text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setAccountingBasis('ACCRUAL')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  accountingBasis === 'ACCRUAL' ? 'bg-[#16263c] text-white' : 'text-slate-600'
                }`}
              >
                Acréscimo
              </button>
              <button
                type="button"
                onClick={() => setAccountingBasis('CASH')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  accountingBasis === 'CASH' ? 'bg-[#16263c] text-white' : 'text-slate-600'
                }`}
              >
                Caixa
              </button>
            </div>
          </div>

          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="font-bold text-[#16263c] border-b border-[#dfe3e6] pb-1">
                1. Rendimentos Operacionais (Classe 4)
              </div>
              {activeDre.revenueItems.length === 0 ? (
                <div className="text-slate-400 py-1">Sem rendimentos registados no regime seleccionado.</div>
              ) : (
                activeDre.revenueItems.map((r) => (
                  <div key={r.code} className="flex justify-between py-1">
                    <span className="text-slate-700">
                      <strong className="font-mono text-[#16263c]">{r.code}</strong> — {r.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      {formatCurrencyDisplay(r.amount, 'MZN')}
                    </span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-1.5 border-t border-[#dfe3e6] font-bold text-[#16263c]">
                <span>Total de Rendimentos (A)</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyDisplay(activeDre.totalRevenue, 'MZN')}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-[#16263c] border-b border-[#dfe3e6] pb-1">
                2. Gastos Operacionais &amp; Financeiros (Classe 5)
              </div>
              {activeDre.expenseItems.length === 0 ? (
                <div className="text-slate-400 py-1">Sem gastos registados no regime seleccionado.</div>
              ) : (
                activeDre.expenseItems.map((ex) => (
                  <div key={ex.code} className="flex justify-between py-1">
                    <span className="text-slate-700">
                      <strong className="font-mono text-[#16263c]">{ex.code}</strong> — {ex.name}
                    </span>
                    <span className="font-mono tabular-nums text-[#b94f22]">
                      ({formatCurrencyDisplay(ex.amount, 'MZN')})
                    </span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-1.5 border-t border-[#dfe3e6] font-bold text-[#16263c]">
                <span>Total de Gastos (B)</span>
                <span className="font-mono tabular-nums text-[#b94f22]">
                  ({formatCurrencyDisplay(activeDre.totalExpense, 'MZN')})
                </span>
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t-2 border-[#16263c] text-sm font-bold text-[#16263c]">
              <span>Resultado Líquido do Período (A - B)</span>
              <span className="font-mono tabular-nums">
                {formatCurrencyDisplay(activeDre.netIncome, 'MZN')}
              </span>
            </div>
          </div>
        </section>

        {/* Cash Flow & 90-Day Forecast */}
        <section className="bg-white border border-[#dfe3e6] rounded-lg p-5 space-y-5">
          <div className="border-b border-[#dfe3e6] pb-3">
            <h2 className="font-heading text-sm font-bold text-[#16263c]">
              Fluxo de Caixa &amp; Previsão de Liquidez (90 Dias)
            </h2>
            <p className="text-xs text-slate-500">
              Disponibilidades reais em MZN e projecção com base em AR / AP em aberto
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="font-bold text-[#16263c] border-b border-[#dfe3e6] pb-1">
                1. Fluxos de Caixa Realizados
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Recebimentos Operacionais (+)</span>
                <span className="font-mono tabular-nums text-emerald-700">
                  +{formatCurrencyDisplay(reports.cashFlowStatement.operatingInflows, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Pagamentos Operacionais (-)</span>
                <span className="font-mono tabular-nums text-[#b94f22]">
                  -{formatCurrencyDisplay(reports.cashFlowStatement.operatingOutflows, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Actividades de Investimento</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyDisplay(reports.cashFlowStatement.investingCashFlow, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Actividades de Financiamento</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyDisplay(reports.cashFlowStatement.financingCashFlow, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#dfe3e6] font-bold text-[#16263c]">
                <span>Caixa &amp; Bancos no Fim do Período</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyDisplay(reports.cashFlowStatement.totalEndingCash, 'MZN')}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 pt-2">
              <div className="font-bold text-[#16263c] border-b border-[#dfe3e6] pb-1">
                2. Previsão de Tesouraria (90 Dias)
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Cobranças Previstas de Clientes (AR em Aberto) (+)</span>
                <span className="font-mono tabular-nums text-emerald-700">
                  +{formatCurrencyDisplay(reports.cashFlowForecast.projectedArInflows, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-700">Pagamentos Previstos a Fornecedores (AP em Aberto) (-)</span>
                <span className="font-mono tabular-nums text-[#b94f22]">
                  -{formatCurrencyDisplay(reports.cashFlowForecast.projectedApOutflows, 'MZN')}
                </span>
              </div>
              <div className="flex justify-between items-center pt-3 border-t-2 border-[#16263c] text-sm font-bold text-[#16263c]">
                <span>Posição Projectada de Tesouraria</span>
                <span className="font-mono tabular-nums">
                  {formatCurrencyDisplay(reports.cashFlowForecast.projectedNetCashPosition, 'MZN')}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Period Closing & Locks */}
      <section className="space-y-3">
        <div>
          <h2 className="font-heading text-base font-bold text-[#16263c]">
            Fecho de Período Contabilístico
          </h2>
          <p className="text-xs text-slate-500">
            Bloquear um período impede novos lançamentos ou estornos retroactivos nessas datas.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {accountingPeriods.map((p) => {
            const isLocked = p.status === 'LOCKED';
            return (
              <div
                key={p.id}
                className="bg-white border border-[#dfe3e6] rounded-lg p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-mono text-sm font-bold text-[#16263c]">
                      Período {p.periodCode}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {p.startDate} a {p.endDate}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-bold ${
                      isLocked ? 'text-[#b94f22]' : 'text-emerald-700'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busyPeriod === p.periodCode}
                  onClick={() =>
                    void handlePeriodLock(p.id, p.periodCode, isLocked ? 'OPEN' : 'LOCKED')
                  }
                  className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    isLocked
                      ? 'bg-[#f7f7f3] text-[#16263c] border border-[#dfe3e6] hover:bg-slate-200'
                      : 'bg-[#16263c] text-white hover:bg-[#233856]'
                  }`}
                >
                  {isLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Reabrir {p.periodCode}
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Fechar {p.periodCode}
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Statutory Compliance & Verification Register */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#16263c]" />
            <div>
              <h2 className="font-heading text-base font-bold text-[#16263c]">
                Registo de Conformidade Fiscal (PGC-NIRF) — {company.shortName}
              </h2>
              <p className="text-xs text-slate-500">
                Histórico cronológico imutável com assinatura criptográfica SHA-256
              </p>
            </div>
          </div>

          {confirmReset ? (
            <div className="inline-flex items-center gap-2 bg-red-50 border border-red-200 px-3 py-1.5 rounded-md text-xs">
              <span className="font-semibold text-red-900">Limpar lançamentos de {company.shortName}?</span>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetCompany()}
                className="px-2.5 py-1 bg-red-600 text-white font-bold rounded cursor-pointer"
              >
                {resetting ? 'A limpar...' : 'Confirmar Reset'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2.5 py-1 bg-white border border-[#dfe3e6] text-slate-700 rounded cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar Movimentos ({company.code})
            </button>
          )}
        </div>

        <div className="bg-white border border-[#dfe3e6] rounded-lg overflow-x-auto">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Nenhuma operação registada em {company.name}.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#dfe3e6] bg-[#f7f7f3] text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Data / Operação</th>
                  <th className="py-2.5 px-4">Documento</th>
                  <th className="py-2.5 px-4">Utilizador</th>
                  <th className="py-2.5 px-4">Resumo</th>
                  <th className="py-2.5 px-4">Hash SHA-256</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dfe3e6] text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#f7f7f3]/60">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[#16263c]">{log.action.replace(/_/g, ' ')}</div>
                      <div className="text-[11px] font-mono text-slate-500">{log.createdAt.slice(0, 16).replace('T', ' ')}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">{log.entityId}</td>
                    <td className="py-2.5 px-4 text-slate-700">{log.actorEmail}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 max-w-sm truncate">
                      {log.newState}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                      {log.checksum.slice(0, 16).toUpperCase()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
