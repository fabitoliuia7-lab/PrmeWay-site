import React, { useMemo, useState } from 'react';
import {
  Scale,
  Building2,
  Briefcase,
  BookOpen,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Wallet,
  Receipt,
} from 'lucide-react';

export type AccountingMode = 'agent' | 'principal';
export type PrincipalTaxBase = 'revenue' | 'gross_profit';

export interface SimulatorAccountingBreakdown {
  goodsCost: number;
  freightInsuranceCost: number;
  customsLocalCost: number;
  processingFee: number;
  serviceFee: number;
  clientTotalPrice: number;
}

interface JournalLine {
  eventCode: 'A' | 'B' | 'C';
  eventTitle: string;
  accountCode: string;
  accountLabel: string;
  debit: number;
  credit: number;
}

export interface ManualAccountingCosts {
  goods: number | string;
  freight: number | string;
  customs: number | string;
  processing: number | string;
  serviceFee: number | string;
  salePrice: number | string;
}

export interface PaidAccountingStages {
  goods: boolean;
  freight: boolean;
  customs: boolean;
  processing: boolean;
}

interface AgentPrincipalAccountingSectionProps {
  moeda: string;
  formatoMoeda: (val: number) => string;
  accountingMode: AccountingMode;
  onChangeAccountingMode: (mode: AccountingMode) => void;
  taxRatePerc: number | string;
  onChangeTaxRatePerc: (val: number | string) => void;
  principalTaxBase: PrincipalTaxBase;
  onChangePrincipalTaxBase: (base: PrincipalTaxBase) => void;
  simBreakdown: SimulatorAccountingBreakdown;
  syncCostsFromSim: boolean;
  onToggleSyncCosts: (sync: boolean) => void;
  manualCosts: ManualAccountingCosts;
  onChangeManualCosts: (next: ManualAccountingCosts) => void;
  syncFundsWithTotal: boolean;
  onToggleSyncFunds: (sync: boolean) => void;
  manualClientFunds: number | string;
  onChangeManualClientFunds: (val: number | string) => void;
  paidStages: PaidAccountingStages;
  onChangePaidStages: (next: PaidAccountingStages) => void;
  customPaymentsMade: number | string;
  onChangeCustomPaymentsMade: (val: number | string) => void;
  onResetAccounting: () => void;
}

export function computeAccountingSummary(params: {
  accountingMode: AccountingMode;
  simBreakdown: SimulatorAccountingBreakdown;
  syncCostsFromSim: boolean;
  manualCosts: ManualAccountingCosts;
  syncFundsWithTotal: boolean;
  manualClientFunds: number | string;
  paidStages: PaidAccountingStages;
  customPaymentsMade: number | string;
  taxRatePerc: number | string;
  principalTaxBase: PrincipalTaxBase;
}) {
  const goodsCost = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.goodsCost)
    : Math.max(0, Number(params.manualCosts.goods) || 0);
  const freightCost = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.freightInsuranceCost)
    : Math.max(0, Number(params.manualCosts.freight) || 0);
  const customsCost = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.customsLocalCost)
    : Math.max(0, Number(params.manualCosts.customs) || 0);
  const processingFee = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.processingFee || 0)
    : Math.max(0, Number(params.manualCosts.processing) || 0);
  const serviceFee = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.serviceFee)
    : Math.max(0, Number(params.manualCosts.serviceFee) || 0);

  const totalLandedCost = goodsCost + freightCost + customsCost;
  const fallbackClientTotal = totalLandedCost + processingFee + serviceFee;
  const totalClientCharge = params.syncCostsFromSim
    ? Math.max(0, params.simBreakdown.clientTotalPrice || fallbackClientTotal)
    : params.manualCosts.salePrice !== ''
    ? Math.max(0, Number(params.manualCosts.salePrice) || 0)
    : fallbackClientTotal;

  const clientFundsReceived = params.syncFundsWithTotal
    ? totalClientCharge
    : Math.max(0, Number(params.manualClientFunds) || 0);

  const paidGoods = params.paidStages.goods ? goodsCost : 0;
  const paidFreight = params.paidStages.freight ? freightCost : 0;
  const paidCustoms = params.paidStages.customs ? customsCost : 0;
  const paidProcessing = params.paidStages.processing ? processingFee : 0;
  const stagePaymentsTotal = paidGoods + paidFreight + paidCustoms + paidProcessing;

  const hasCustomPayments = String(params.customPaymentsMade).trim() !== '';
  const totalPaymentsMade = hasCustomPayments
    ? Math.max(0, Number(params.customPaymentsMade) || 0)
    : stagePaymentsTotal;

  const netCashBalance = clientFundsReceived - totalPaymentsMade;

  // Em Modo Agente, apenas a Comissão / Taxa de Serviço da empresa é receita.
  // A taxa de processamento (spread/câmbio bancário) é custo de repasse e NÃO entra na receita nem na base de imposto.
  const recognizableRevenue =
    params.accountingMode === 'agent' ? serviceFee : totalClientCharge;

  const passThroughAmount = totalLandedCost + processingFee;
  const remainingAgentLiability = clientFundsReceived - totalPaymentsMade - serviceFee;

  const cogsAmount = totalLandedCost + processingFee;
  const grossProfit = recognizableRevenue - cogsAmount;
  const grossMarginPerc =
    recognizableRevenue > 0 ? (grossProfit / recognizableRevenue) * 100 : 0;

  const taxRate = Math.max(0, Number(params.taxRatePerc) || 0);
  const taxableBase =
    params.accountingMode === 'agent'
      ? serviceFee
      : params.principalTaxBase === 'gross_profit'
      ? Math.max(0, grossProfit)
      : recognizableRevenue;

  const estimatedTax = taxableBase * (taxRate / 100);
  const netCommissionAfterTax = Math.max(0, serviceFee - estimatedTax);

  return {
    goodsCost,
    freightCost,
    customsCost,
    processingFee,
    serviceFee,
    totalLandedCost,
    totalClientCharge,
    clientFundsReceived,
    paidGoods,
    paidFreight,
    paidCustoms,
    paidProcessing,
    hasCustomPayments,
    totalPaymentsMade,
    netCashBalance,
    recognizableRevenue,
    passThroughAmount,
    remainingAgentLiability,
    cogsAmount,
    grossProfit,
    grossMarginPerc,
    taxRate,
    taxableBase,
    estimatedTax,
    netCommissionAfterTax,
  };
}

export const AgentPrincipalAccountingSection: React.FC<AgentPrincipalAccountingSectionProps> = ({
  moeda,
  formatoMoeda,
  accountingMode,
  onChangeAccountingMode,
  taxRatePerc,
  onChangeTaxRatePerc,
  principalTaxBase,
  onChangePrincipalTaxBase,
  simBreakdown,
  syncCostsFromSim,
  onToggleSyncCosts,
  manualCosts,
  onChangeManualCosts,
  syncFundsWithTotal,
  onToggleSyncFunds,
  manualClientFunds,
  onChangeManualClientFunds,
  paidStages,
  onChangePaidStages,
  customPaymentsMade,
  onChangeCustomPaymentsMade,
  onResetAccounting,
}) => {
  const [showJournalDetails, setShowJournalDetails] = useState(true);

  const summary = useMemo(
    () =>
      computeAccountingSummary({
        accountingMode,
        simBreakdown,
        syncCostsFromSim,
        manualCosts,
        syncFundsWithTotal,
        manualClientFunds,
        paidStages,
        customPaymentsMade,
        taxRatePerc,
        principalTaxBase,
      }),
    [
      accountingMode,
      simBreakdown,
      syncCostsFromSim,
      manualCosts,
      syncFundsWithTotal,
      manualClientFunds,
      paidStages,
      customPaymentsMade,
      taxRatePerc,
      principalTaxBase,
    ]
  );

  const journalLines = useMemo((): JournalLine[] => {
    const lines: JournalLine[] = [];

    // (a) Recebimento de fundos do cliente
    lines.push({
      eventCode: 'A',
      eventTitle: '(a) Recebimento de Fundos do Cliente',
      accountCode: '1010',
      accountLabel: 'Bancos / Caixa Operacional (Recebimento)',
      debit: summary.clientFundsReceived,
      credit: 0,
    });
    lines.push({
      eventCode: 'A',
      eventTitle: '(a) Recebimento de Fundos do Cliente',
      accountCode: '2180',
      accountLabel:
        accountingMode === 'agent'
          ? 'Fundos de Terceiros / Repasse Cliente (Passivo)'
          : 'Adiantamentos de Clientes (Passivo)',
      debit: 0,
      credit: summary.clientFundsReceived,
    });

    // (b) Pagamento ao fornecedor, frete, alfândega e processamento/câmbio
    if (summary.hasCustomPayments) {
      lines.push({
        eventCode: 'B',
        eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
        accountCode: accountingMode === 'agent' ? '2180' : '2200',
        accountLabel:
          accountingMode === 'agent'
            ? 'Fundos de Terceiros / Desembolsos por Conta do Cliente'
            : 'Mercadorias em Trânsito / Custos de Importação',
        debit: summary.totalPaymentsMade,
        credit: 0,
      });
    } else {
      lines.push({
        eventCode: 'B',
        eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
        accountCode: accountingMode === 'agent' ? '2180' : '2200',
        accountLabel:
          accountingMode === 'agent'
            ? 'Repasse ao Fornecedor China (Passivo)'
            : 'Compra de Mercadoria (Stock em Trânsito)',
        debit: summary.paidGoods,
        credit: 0,
      });
      lines.push({
        eventCode: 'B',
        eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
        accountCode: accountingMode === 'agent' ? '2180' : '2200',
        accountLabel:
          accountingMode === 'agent'
            ? 'Repasse Frete Internacional & Seguro (Passivo)'
            : 'Frete Internacional & Seguro (Incorporado)',
        debit: summary.paidFreight,
        credit: 0,
      });
      lines.push({
        eventCode: 'B',
        eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
        accountCode: accountingMode === 'agent' ? '2180' : '2200',
        accountLabel:
          accountingMode === 'agent'
            ? 'Repasse Alfândega, Despacho & Local (Passivo)'
            : 'Alfândega, Despacho & Custos Locais (Incorporado)',
        debit: summary.paidCustoms,
        credit: 0,
      });
      if (summary.processingFee > 0 || summary.paidProcessing > 0) {
        lines.push({
          eventCode: 'B',
          eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
          accountCode: accountingMode === 'agent' ? '2180' : '2200',
          accountLabel:
            accountingMode === 'agent'
              ? 'Repasse Taxa de Processamento / Câmbio — Spread (Passivo, s/ Imposto)'
              : 'Taxa de Processamento / Câmbio — Spread (Incorporado no Custo)',
          debit: summary.paidProcessing,
          credit: 0,
        });
      }
    }
    lines.push({
      eventCode: 'B',
      eventTitle: '(b) Pagamento Fornecedor, Frete, Alfândega & Câmbio',
      accountCode: '1010',
      accountLabel: 'Bancos / Caixa Operacional (Saída de Caixa)',
      debit: 0,
      credit: summary.totalPaymentsMade,
    });

    // (c) Reconhecimento da taxa de comissão (Agente) com dedução de imposto ou venda + CMV (Principal)
    if (accountingMode === 'agent') {
      const deductedTax = Math.min(summary.serviceFee, summary.estimatedTax);
      const excessTax = Math.max(0, summary.estimatedTax - deductedTax);
      lines.push({
        eventCode: 'C',
        eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
        accountCode: '2180 / 1200',
        accountLabel: 'Adiantamento de Cliente / Clientes c/c (Comissão Bruta)',
        debit: summary.serviceFee,
        credit: 0,
      });
      if (deductedTax > 0) {
        lines.push({
          eventCode: 'C',
          eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
          accountCode: '4010',
          accountLabel: 'Receita Líquida de Comissão / Serviços (Valor da Empresa)',
          debit: 0,
          credit: summary.netCommissionAfterTax,
        });
        lines.push({
          eventCode: 'C',
          eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
          accountCode: '2430',
          accountLabel: `Estado — Imposto Deduzido na Comissão (${summary.taxRate}%)`,
          debit: 0,
          credit: deductedTax,
        });
        if (excessTax > 0) {
          lines.push({
            eventCode: 'C',
            eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
            accountCode: '6810',
            accountLabel: 'Encargo Fiscal Adicional s/ Comissão',
            debit: excessTax,
            credit: 0,
          });
          lines.push({
            eventCode: 'C',
            eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
            accountCode: '2430',
            accountLabel: 'Estado — Imposto Adicional a Pagar',
            debit: 0,
            credit: excessTax,
          });
        }
      } else {
        lines.push({
          eventCode: 'C',
          eventTitle: '(c) Comissão da Empresa & Dedução do Imposto',
          accountCode: '4010',
          accountLabel: 'Receita de Serviços & Agenciamento (Comissão da Empresa)',
          debit: 0,
          credit: summary.serviceFee,
        });
      }
    } else {
      lines.push({
        eventCode: 'C',
        eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
        accountCode: '2180 / 1200',
        accountLabel: 'Adiantamento de Cliente / Clientes c/c',
        debit: summary.recognizableRevenue,
        credit: 0,
      });
      lines.push({
        eventCode: 'C',
        eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
        accountCode: '4010',
        accountLabel: 'Venda de Mercadorias Importadas (Receita Total)',
        debit: 0,
        credit: summary.recognizableRevenue,
      });
      lines.push({
        eventCode: 'C',
        eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
        accountCode: '6100',
        accountLabel: 'Custo das Mercadorias Vendidas (CMV / COGS)',
        debit: summary.cogsAmount,
        credit: 0,
      });
      lines.push({
        eventCode: 'C',
        eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
        accountCode: '2200',
        accountLabel: 'Baixa de Stock / Mercadorias Importadas',
        debit: 0,
        credit: summary.cogsAmount,
      });
      if (summary.estimatedTax > 0) {
        lines.push({
          eventCode: 'C',
          eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
          accountCode: '6810',
          accountLabel: `Imposto Estimado s/ Operação (${summary.taxRate}%)`,
          debit: summary.estimatedTax,
          credit: 0,
        });
        lines.push({
          eventCode: 'C',
          eventTitle: '(c) Reconhecimento da Venda & CMV (COGS)',
          accountCode: '2430',
          accountLabel: 'Estado — Impostos a Pagar',
          debit: 0,
          credit: summary.estimatedTax,
        });
      }
    }

    return lines;
  }, [accountingMode, summary]);

  const totalJournalDebit = useMemo(
    () => journalLines.reduce((acc, l) => acc + l.debit, 0),
    [journalLines]
  );
  const totalJournalCredit = useMemo(
    () => journalLines.reduce((acc, l) => acc + l.credit, 0),
    [journalLines]
  );

  return (
    <section className="bento-item !p-6 md:!p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <h3 className="font-heading font-semibold text-xs text-corp-blue uppercase tracking-[0.3em] flex items-center gap-3">
            <span className="w-6 h-6 rounded-md bg-corp-blue/5 flex items-center justify-center text-[10px]">
              <Scale size={13} />
            </span>
            Enquadramento Contabilístico (Agente vs. Principal)
          </h3>
          <p className="text-xs text-slate-500 mt-1.5">
            Separação entre fundos de repasse de clientes, landed cost, receita reconhecida, impostos e lançamentos em partida dobrada.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetAccounting}
          className="pw-simulator-text-action"
          title="Repor opções contabilísticas padrão"
        >
          <RotateCcw size={13} />
          Repor Enquadramento
        </button>
      </div>

      {/* 1. Mode Switcher (Agent vs Principal) */}
      <div className="space-y-2.5">
        <label className="label-corp !mb-0">Regime de Reconhecimento (IFRS 15 / PGC-NIRF)</label>
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-3"
          role="radiogroup"
          aria-label="Modo Contabilístico: Agente ou Principal"
        >
          <button
            type="button"
            role="radio"
            aria-checked={accountingMode === 'agent'}
            onClick={() => onChangeAccountingMode('agent')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
              accountingMode === 'agent'
                ? 'border-corp-blue bg-corp-blue text-white'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="inline-flex items-center gap-2 text-xs font-bold">
                <Briefcase size={15} className={accountingMode === 'agent' ? 'text-corp-blue-light' : 'text-corp-blue'} />
                Modo Agente (Pass-Through / Taxa de Serviço)
              </span>
              <span
                className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  accountingMode === 'agent' ? 'border-white' : 'border-slate-400'
                }`}
              >
                {accountingMode === 'agent' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </span>
            </div>
            <p className={`text-[11px] leading-relaxed ${accountingMode === 'agent' ? 'text-white/80' : 'text-slate-500'}`}>
              Fundos do cliente para mercadoria, frete, alfândega e taxa de processamento/câmbio (spread) são tratados como repasse/passivo (não são receita). Apenas a taxa de comissão conta como Receita da empresa e base para dedução de impostos.
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={accountingMode === 'principal'}
            onClick={() => onChangeAccountingMode('principal')}
            className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
              accountingMode === 'principal'
                ? 'border-corp-blue bg-corp-blue text-white'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="inline-flex items-center gap-2 text-xs font-bold">
                <Building2 size={15} className={accountingMode === 'principal' ? 'text-corp-blue-light' : 'text-corp-orange'} />
                Modo Principal (Revenda / Stock Próprio)
              </span>
              <span
                className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  accountingMode === 'principal' ? 'border-white' : 'border-slate-400'
                }`}
              >
                {accountingMode === 'principal' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </span>
            </div>
            <p className={`text-[11px] leading-relaxed ${accountingMode === 'principal' ? 'text-white/80' : 'text-slate-500'}`}>
              O pagamento total do cliente conta como Receita Bruta, e mercadoria + frete + despacho aduaneiro contabilizam como Custo das Mercadorias Vendidas (CMV / COGS).
            </p>
          </button>
        </div>
      </div>

      {/* 2. Client Funds & Cost Separation Inputs */}
      <div className="p-4 md:p-5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Separação de Fundos do Cliente &amp; Custos
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-corp-blue cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncCostsFromSim}
              onChange={(e) => {
                const nextSync = e.target.checked;
                if (!nextSync) {
                  onChangeManualCosts({
                    goods: Number(simBreakdown.goodsCost.toFixed(2)),
                    freight: Number(simBreakdown.freightInsuranceCost.toFixed(2)),
                    customs: Number(simBreakdown.customsLocalCost.toFixed(2)),
                    processing: Number((simBreakdown.processingFee || 0).toFixed(2)),
                    serviceFee: Number(simBreakdown.serviceFee.toFixed(2)),
                    salePrice: Number(simBreakdown.clientTotalPrice.toFixed(2)),
                  });
                }
                onToggleSyncCosts(nextSync);
              }}
              className="accent-corp-blue w-4 h-4"
            />
            Sincronizar custos automaticamente com o simulador
          </label>
        </div>

        {/* Separated 5 Cost Buckets: Goods, Freight, Customs, FX/Processing Spread (Pass-Through), Company Commission */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="label-corp">Fornecedor / Mercadoria ({moeda})</label>
            <input
              type="number"
              step="any"
              disabled={syncCostsFromSim}
              value={syncCostsFromSim ? Number(summary.goodsCost.toFixed(2)) || '' : manualCosts.goods}
              onChange={(e) =>
                onChangeManualCosts({ ...manualCosts, goods: e.target.value })
              }
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>

          <div>
            <label className="label-corp">Frete Int. &amp; Seguro ({moeda})</label>
            <input
              type="number"
              step="any"
              disabled={syncCostsFromSim}
              value={syncCostsFromSim ? Number(summary.freightCost.toFixed(2)) || '' : manualCosts.freight}
              onChange={(e) =>
                onChangeManualCosts({ ...manualCosts, freight: e.target.value })
              }
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>

          <div>
            <label className="label-corp">Alfândega &amp; Locais ({moeda})</label>
            <input
              type="number"
              step="any"
              disabled={syncCostsFromSim}
              value={syncCostsFromSim ? Number(summary.customsCost.toFixed(2)) || '' : manualCosts.customs}
              onChange={(e) =>
                onChangeManualCosts({ ...manualCosts, customs: e.target.value })
              }
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>

          <div>
            <label
              className="label-corp"
              title="Spread bancário / câmbio — custo de repasse externo, excluído da receita e da base tributável"
            >
              Proc. / Câmbio — Spread ({moeda})
            </label>
            <input
              type="number"
              step="any"
              disabled={syncCostsFromSim}
              value={syncCostsFromSim ? Number(summary.processingFee.toFixed(2)) || '' : manualCosts.processing}
              onChange={(e) =>
                onChangeManualCosts({ ...manualCosts, processing: e.target.value })
              }
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>

          <div>
            <label
              className="label-corp"
              title="Valor que efectivamente fica na empresa (base sobre a qual o imposto é deduzido em Modo Agente)"
            >
              Comissão da Empresa ({moeda})
            </label>
            <input
              type="number"
              step="any"
              disabled={syncCostsFromSim}
              value={syncCostsFromSim ? Number(summary.serviceFee.toFixed(2)) || '' : manualCosts.serviceFee}
              onChange={(e) =>
                onChangeManualCosts({ ...manualCosts, serviceFee: e.target.value })
              }
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
          </div>
        </div>

        {/* Client Funds Received, Disbursement Status & Tax Rate */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200/80">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="label-corp !mb-0">Fundos Recebidos do Cliente ({moeda})</label>
              <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-corp-blue-light cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncFundsWithTotal}
                  onChange={(e) => {
                    const nextSync = e.target.checked;
                    if (!nextSync) {
                      onChangeManualClientFunds(Number(summary.totalClientCharge.toFixed(2)));
                    }
                    onToggleSyncFunds(nextSync);
                  }}
                  className="accent-corp-blue"
                />
                100% Total
              </label>
            </div>
            <input
              type="number"
              step="any"
              disabled={syncFundsWithTotal}
              value={
                syncFundsWithTotal
                  ? Number(summary.clientFundsReceived.toFixed(2)) || ''
                  : manualClientFunds
              }
              onChange={(e) => onChangeManualClientFunds(e.target.value)}
              placeholder="0.00"
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
            />
            {accountingMode === 'principal' && !syncCostsFromSim && (
              <div className="pt-1">
                <label className="label-corp !text-[11px]">Preço Final Cobrado ao Cliente ({moeda})</label>
                <input
                  type="number"
                  step="any"
                  value={manualCosts.salePrice}
                  onChange={(e) =>
                    onChangeManualCosts({ ...manualCosts, salePrice: e.target.value })
                  }
                  placeholder={summary.totalClientCharge.toFixed(2)}
                  className="input-modern !py-1.5 !px-3 text-xs font-mono tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="label-corp !mb-0">Pagamentos Efectuados ({moeda})</label>
            <input
              type="number"
              step="any"
              value={customPaymentsMade}
              onChange={(e) => onChangeCustomPaymentsMade(e.target.value)}
              placeholder={`Auto: ${formatoMoeda(summary.paidGoods + summary.paidFreight + summary.paidCustoms + summary.paidProcessing)}`}
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-slate-600">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidStages.goods}
                  disabled={summary.hasCustomPayments}
                  onChange={(e) => onChangePaidStages({ ...paidStages, goods: e.target.checked })}
                  className="accent-corp-blue"
                />
                Fornecedor
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidStages.freight}
                  disabled={summary.hasCustomPayments}
                  onChange={(e) => onChangePaidStages({ ...paidStages, freight: e.target.checked })}
                  className="accent-corp-blue"
                />
                Frete
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidStages.customs}
                  disabled={summary.hasCustomPayments}
                  onChange={(e) => onChangePaidStages({ ...paidStages, customs: e.target.checked })}
                  className="accent-corp-blue"
                />
                Alfândega
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidStages.processing}
                  disabled={summary.hasCustomPayments}
                  onChange={(e) => onChangePaidStages({ ...paidStages, processing: e.target.checked })}
                  className="accent-corp-blue"
                />
                Câmbio/Spread
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="label-corp !mb-0">Taxa de Imposto (%)</label>
              <div className="flex items-center gap-1">
                {[16, 32, 0].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      onChangeTaxRatePerc(preset);
                      if (accountingMode === 'principal') {
                        onChangePrincipalTaxBase(preset === 32 ? 'gross_profit' : 'revenue');
                      }
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                      Number(taxRatePerc) === preset
                        ? 'bg-corp-blue text-white border-corp-blue'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {preset === 16 ? '16% IVA' : preset === 32 ? '32% IRPC' : '0%'}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              step="any"
              min="0"
              max="100"
              value={taxRatePerc}
              onChange={(e) => onChangeTaxRatePerc(e.target.value)}
              className="input-modern !py-2 !px-3 text-xs font-mono tabular-nums"
              placeholder="16"
            />
            {accountingMode === 'principal' && (
              <div className="flex items-center gap-3 text-[11px] text-slate-600 pt-0.5">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="principalTaxBase"
                    checked={principalTaxBase === 'revenue'}
                    onChange={() => onChangePrincipalTaxBase('revenue')}
                    className="accent-corp-blue"
                  />
                  Base: Receita Total
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="radio"
                    name="principalTaxBase"
                    checked={principalTaxBase === 'gross_profit'}
                    onChange={() => onChangePrincipalTaxBase('gross_profit')}
                    className="accent-corp-blue"
                  />
                  Base: Lucro Bruto
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Calculated Accounting KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
            Total Landed Cost (Custo Total)
          </span>
          <div className="font-heading text-lg font-bold text-corp-blue tabular-nums">
            {moeda} {formatoMoeda(summary.totalLandedCost)}
          </div>
          <p className="text-[11px] text-slate-500">
            Mercadoria + Frete/Seguro + Alfândega/Local
          </p>
        </div>

        <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800 block">
            Receita Reconhecível ({accountingMode === 'agent' ? 'Agente' : 'Principal'})
          </span>
          <div className="font-heading text-lg font-bold text-emerald-700 tabular-nums">
            {moeda} {formatoMoeda(summary.recognizableRevenue)}
          </div>
          <p className="text-[11px] text-emerald-800/80">
            {accountingMode === 'agent'
              ? 'Apenas Comissão da Empresa (exclui taxa proc./câmbio)'
              : 'Preço total cobrado ao cliente'}
          </p>
        </div>

        {accountingMode === 'agent' ? (
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Pass-Through / Passivo de Repasse
            </span>
            <div className="font-heading text-lg font-bold text-corp-blue tabular-nums">
              {moeda} {formatoMoeda(summary.passThroughAmount)}
            </div>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Inclui Câmbio/Spread ({moeda} {formatoMoeda(summary.processingFee)}) · Em custódia: {moeda} {formatoMoeda(summary.remainingAgentLiability)}
            </p>
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              CMV (COGS) &amp; Lucro Bruto
            </span>
            <div className="font-heading text-lg font-bold text-corp-blue tabular-nums">
              {moeda} {formatoMoeda(summary.grossProfit)}
              <span className="text-xs font-mono font-semibold text-emerald-700 ml-1.5">
                ({summary.grossMarginPerc.toFixed(1)}%)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 tabular-nums">
              CMV / COGS (incl. câmbio/spread): {moeda} {formatoMoeda(summary.cogsAmount)}
            </p>
          </div>
        )}

        <div
          className={`p-4 rounded-xl border space-y-1 ${
            summary.netCashBalance >= 0
              ? 'border-slate-200 bg-white'
              : 'border-amber-200 bg-amber-50/50'
          }`}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Wallet size={12} className="text-corp-blue-light" />
            Saldo Líquido de Caixa / Adiantamento
          </span>
          <div
            className={`font-heading text-lg font-bold tabular-nums ${
              summary.netCashBalance >= 0 ? 'text-corp-blue' : 'text-amber-800'
            }`}
          >
            {moeda} {formatoMoeda(summary.netCashBalance)}
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            {summary.netCashBalance >= 0 ? (
              <>
                <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                Recebido ({formatoMoeda(summary.clientFundsReceived)}) − Pago ({formatoMoeda(summary.totalPaymentsMade)})
              </>
            ) : (
              <>
                <AlertTriangle size={11} className="text-amber-600 shrink-0" />
                Falta cobrar ao cliente: {moeda} {formatoMoeda(Math.abs(summary.netCashBalance))}
              </>
            )}
          </p>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 sm:col-span-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Receipt size={12} className="text-corp-orange" />
            {accountingMode === 'agent'
              ? `Imposto Deduzido na Comissão (${summary.taxRate}% · Modo Agente)`
              : `Imposto Estimado (${summary.taxRate}% · Modo Principal)`}
          </span>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="font-heading text-lg font-bold text-corp-orange tabular-nums">
              {accountingMode === 'agent' ? '− ' : ''}
              {moeda} {formatoMoeda(summary.estimatedTax)}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
              <span className="text-slate-600">
                {accountingMode === 'agent' ? 'Base (Comissão):' : 'Base Tributável:'} {moeda} {formatoMoeda(summary.taxableBase)}
              </span>
              {accountingMode === 'agent' && (
                <span className="font-bold text-emerald-700">
                  Comissão Líquida: {moeda} {formatoMoeda(summary.netCommissionAfterTax)}
                </span>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            {accountingMode === 'agent'
              ? `Regra do Modo Agente: o imposto é deduzido exclusivamente sobre a Taxa de Comissão da empresa. A Taxa de Processamento / Câmbio (${moeda} ${formatoMoeda(summary.processingFee)}) corresponde a spread cambial de repasse e não sofre incidência fiscal nem entra como receita.`
              : principalTaxBase === 'gross_profit'
              ? 'Regra do Modo Principal (Lucro Bruto): imposto estimado sobre a margem bruta após dedução do CMV (incl. taxa de câmbio/spread).'
              : 'Regra do Modo Principal (Receita Total): imposto aplicado sobre a facturação total cobrada ao cliente.'}
          </p>
        </div>
      </div>

      {/* 4. Live Journal Entry Breakdown */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen size={15} className="text-corp-blue" />
            <span className="text-xs font-bold text-corp-blue uppercase tracking-wider">
              Lançamentos Contabilísticos ao Vivo (Diário em Partida Dobrada)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowJournalDetails((v) => !v)}
            className="text-xs font-semibold text-corp-blue-light hover:underline cursor-pointer"
          >
            {showJournalDetails ? 'Ocultar Diário' : 'Mostrar Diário'}
          </button>
        </div>

        {showJournalDetails && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Evento</th>
                  <th className="py-2.5 px-3">Conta PGC-NIRF</th>
                  <th className="py-2.5 px-3 text-right">Débito ({moeda})</th>
                  <th className="py-2.5 px-3 text-right">Crédito ({moeda})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {journalLines.map((line, idx) => (
                  <tr key={`${line.eventCode}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                      {line.eventTitle}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-mono font-bold text-corp-blue mr-1.5">
                        {line.accountCode}
                      </span>
                      <span className="text-slate-700">{line.accountLabel}</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-corp-blue">
                      {line.debit > 0 ? formatoMoeda(line.debit) : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {line.credit > 0 ? formatoMoeda(line.credit) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-corp-blue">
                  <td colSpan={2} className="py-2.5 px-3 text-xs uppercase tracking-wider">
                    Total dos Lançamentos (Equilíbrio Débito = Crédito)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {moeda} {formatoMoeda(totalJournalDebit)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {moeda} {formatoMoeda(totalJournalCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
