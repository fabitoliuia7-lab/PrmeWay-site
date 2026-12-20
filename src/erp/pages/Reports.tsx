import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Award, CheckCircle2, Users, TrendingUp, Download } from 'lucide-react';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import { ACQUISITION_CHANNELS, ErpEmployeeRecord } from '../constants/commercial';
import type { ReceivableInvoiceItem } from '../finance/types';
import { exportToCsv } from '../../utils/exportCsv';
import { useUiFeedback } from '../../components/UiFeedbackContext';

interface CrmClientRow {
  id: string;
  name: string;
  company?: string;
  acquisitionChannel?: string;
  acquiredByEmployeeId?: string | null;
  acquiredByEmployeeName?: string;
  assignedEmployeeId?: string | null;
  assignedEmployeeName?: string;
}

function formatMzn(val: number): string {
  return `MZN ${(Number(val) || 0).toLocaleString('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function Reports() {
  const { navigate } = useErp();
  const { toastSuccess, toastWarning } = useUiFeedback();
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [clients, setClients] = useState<CrmClientRow[]>([]);
  const [employees, setEmployees] = useState<ErpEmployeeRecord[]>([]);
  const [receivables, setReceivables] = useState<ReceivableInvoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [commissionBasis, setCommissionBasis] = useState<'billed' | 'received'>('billed');
  const [attributionMode, setAttributionMode] = useState<'assigned' | 'acquired'>('acquired');
  const [bonusOverrides, setBonusOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [oppsSnap, clientsSnap, empSnap, arSnap] = await Promise.all([
          getDocs(collection(db, 'opportunities')),
          getDocs(collection(db, 'clients')),
          getDocs(collection(db, 'employees')),
          getDocs(query(collection(db, 'fin_receivables'), where('companyCode', '==', 'PRIMEWAY'))),
        ]);

        setOpportunities(oppsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setClients(
          clientsSnap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || ''),
              company: String(data.company || ''),
              acquisitionChannel: String(data.acquisitionChannel || ''),
              acquiredByEmployeeId: data.acquiredByEmployeeId ? String(data.acquiredByEmployeeId) : null,
              acquiredByEmployeeName: String(data.acquiredByEmployeeName || ''),
              assignedEmployeeId: data.assignedEmployeeId ? String(data.assignedEmployeeId) : null,
              assignedEmployeeName: String(data.assignedEmployeeName || ''),
            };
          })
        );
        setEmployees(
          empSnap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || ''),
              email: String(data.email || ''),
              phone: String(data.phone || ''),
              department: (data.department || 'Vendas') as ErpEmployeeRecord['department'],
              role: String(data.role || ''),
              status: (data.status === 'Inativo' ? 'Inativo' : 'Ativo') as 'Ativo' | 'Inativo',
              commissionRate: Number(data.commissionRate) || 0,
              monthlyTarget: Number(data.monthlyTarget) || 0,
              bonusAmount: Number(data.bonusAmount) || 0,
              bonusRule: String(data.bonusRule || ''),
            };
          })
        );
        setReceivables(
          arSnap.docs
            .map((d) => d.data() as ReceivableInvoiceItem)
            .filter((r) => r.status !== 'CANCELLED')
        );
      } catch (err) {
        logErpFirestoreError(err, ErpOperationType.LIST, 'reports');
        setErrorMsg('Erro ao carregar dados dos relatórios.');
      } finally {
        setLoading(false);
      }
    };
    void fetchData();
  }, []);

  // Map each client to its billed & received revenue (converting foreign currency AR by exchangeRate -> MZN)
  const clientRevenueMap = useMemo(() => {
    const map = new Map<string, { billedMzn: number; receivedMzn: number; wonOppsCount: number; wonOppsValue: number }>();

    const ensure = (cid: string) => {
      let cur = map.get(cid);
      if (!cur) {
        cur = { billedMzn: 0, receivedMzn: 0, wonOppsCount: 0, wonOppsValue: 0 };
        map.set(cid, cur);
      }
      return cur;
    };

    const matchClientByName = (customerName: string): CrmClientRow | undefined => {
      const key = (customerName || '').trim().toLowerCase();
      if (!key) return undefined;
      return clients.find((c) => {
        const n = c.name.trim().toLowerCase();
        const comp = (c.company || '').trim().toLowerCase();
        return (n && (key === n || (n.length >= 4 && key.includes(n)))) ||
               (comp && (key === comp || (comp.length >= 4 && key.includes(comp))));
      });
    };

    for (const ar of receivables) {
      const rate = Number(ar.exchangeRate) > 0 ? Number(ar.exchangeRate) : 1;
      const origMzn = (Number(ar.originalAmount) || 0) * rate;
      const recMzn = (Number(ar.receivedAmount) || 0) * rate;
      const targetClientId = ar.crmClientId || matchClientByName(ar.customerName)?.id;
      if (targetClientId) {
        const bucket = ensure(targetClientId);
        bucket.billedMzn += origMzn;
        bucket.receivedMzn += recMzn;
      }
    }

    for (const opp of opportunities) {
      if (opp.status === 'Ganho' && opp.clientId) {
        const bucket = ensure(String(opp.clientId));
        bucket.wonOppsCount += 1;
        bucket.wonOppsValue += Number(opp.value) || 0;
      }
    }

    return map;
  }, [clients, receivables, opportunities]);

  const sellerPerformance = useMemo(() => {
    return employees.map((emp) => {
      const empClients = clients.filter((c) => {
        const ownerId = attributionMode === 'acquired'
          ? c.acquiredByEmployeeId
          : (c.assignedEmployeeId || c.acquiredByEmployeeId);
        return ownerId === emp.id;
      });

      let billedMzn = 0;
      let receivedMzn = 0;
      let wonOppsCount = 0;

      for (const c of empClients) {
        const rev = clientRevenueMap.get(c.id);
        if (rev) {
          // Use AR billed amount if present, otherwise fallback to won opportunities value for that client
          billedMzn += rev.billedMzn > 0 ? rev.billedMzn : rev.wonOppsValue;
          receivedMzn += rev.receivedMzn;
          wonOppsCount += rev.wonOppsCount;
        }
      }

      const commissionBase = commissionBasis === 'received' ? receivedMzn : billedMzn;
      const commissionAmount = (commissionBase * emp.commissionRate) / 100;
      const targetProgress =
        emp.monthlyTarget > 0 ? Math.min(999, (commissionBase / emp.monthlyTarget) * 100) : 0;
      const autoBonusEligible =
        emp.bonusAmount > 0 && (emp.monthlyTarget === 0 ? commissionBase > 0 : commissionBase >= emp.monthlyTarget);
      const includeBonus =
        bonusOverrides[emp.id] !== undefined ? bonusOverrides[emp.id] : autoBonusEligible;
      const bonusApplied = includeBonus ? emp.bonusAmount : 0;

      return {
        employee: emp,
        clientsCount: empClients.length,
        wonOppsCount,
        billedMzn,
        receivedMzn,
        commissionBase,
        commissionAmount,
        targetProgress,
        autoBonusEligible,
        includeBonus,
        bonusApplied,
        totalPayout: commissionAmount + bonusApplied,
      };
    }).sort((a, b) => b.commissionBase - a.commissionBase || b.clientsCount - a.clientsCount);
  }, [employees, clients, clientRevenueMap, attributionMode, commissionBasis, bonusOverrides]);

  const channelPerformance = useMemo(() => {
    const channelBuckets = new Map<string, { channel: string; clientsCount: number; billedMzn: number; receivedMzn: number }>();

    for (const ch of [...ACQUISITION_CHANNELS, 'Não informado']) {
      channelBuckets.set(ch, { channel: ch, clientsCount: 0, billedMzn: 0, receivedMzn: 0 });
    }

    for (const c of clients) {
      const ch = c.acquisitionChannel && channelBuckets.has(c.acquisitionChannel)
        ? c.acquisitionChannel
        : 'Não informado';
      const bucket = channelBuckets.get(ch)!;
      bucket.clientsCount += 1;
      const rev = clientRevenueMap.get(c.id);
      if (rev) {
        bucket.billedMzn += rev.billedMzn > 0 ? rev.billedMzn : rev.wonOppsValue;
        bucket.receivedMzn += rev.receivedMzn;
      }
    }

    return Array.from(channelBuckets.values())
      .filter((b) => b.clientsCount > 0 || b.billedMzn > 0)
      .sort((a, b) => b.clientsCount - a.clientsCount || b.billedMzn - a.billedMzn);
  }, [clients, clientRevenueMap]);

  const totalPayoutAllSellers = useMemo(
    () => sellerPerformance.reduce((sum, s) => sum + s.totalPayout, 0),
    [sellerPerformance]
  );

  const handleExportCommissions = () => {
    if (sellerPerformance.length === 0) {
      toastWarning('Não existem dados de comissões para exportar.');
      return;
    }
    const headers = [
      'Vendedor',
      'Departamento',
      'Cargo',
      'Atribuição',
      'Base de Cálculo',
      'Clientes',
      'Facturado (MZN)',
      'Recebido (MZN)',
      'Meta Mensal (MZN)',
      'Atingimento (%)',
      'Taxa Comissão (%)',
      'Comissão (MZN)',
      'Bónus Aplicado (MZN)',
      'Total a Pagar (MZN)',
    ];
    const rows = sellerPerformance.map((row) => [
      row.employee.name,
      row.employee.department,
      row.employee.role || '',
      attributionMode === 'acquired' ? 'Quem Trouxe' : 'Carteira Actual',
      commissionBasis === 'received' ? 'Recebido (Pago)' : 'Facturado',
      row.clientsCount,
      row.billedMzn.toFixed(2),
      row.receivedMzn.toFixed(2),
      row.employee.monthlyTarget.toFixed(2),
      row.employee.monthlyTarget > 0 ? `${row.targetProgress.toFixed(1)}%` : '-',
      row.employee.commissionRate.toFixed(1),
      row.commissionAmount.toFixed(2),
      row.bonusApplied.toFixed(2),
      row.totalPayout.toFixed(2),
    ]);
    exportToCsv(
      `primeway-comissoes-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
    toastSuccess(`Folha de comissões (${sellerPerformance.length} colaboradores) exportada para Excel.`);
  };

  const handleExportChannels = () => {
    if (channelPerformance.length === 0) {
      toastWarning('Não existem dados de canais para exportar.');
      return;
    }
    exportToCsv(
      `primeway-canais-aquisicao-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Canal de Aquisição', 'Clientes', 'Facturado (MZN)', 'Recebido (MZN)'],
      channelPerformance.map((ch) => [
        ch.channel,
        ch.clientsCount,
        ch.billedMzn.toFixed(2),
        ch.receivedMzn.toFixed(2),
      ])
    );
    toastSuccess('Relatório de canais de aquisição exportado para Excel.');
  };

  const oppsByStatusCount = opportunities.reduce((acc, curr) => {
    const key = curr.status || 'Sem Estado';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const oppsStatusData = Object.keys(oppsByStatusCount).map((key) => ({
    name: key,
    value: oppsByStatusCount[key],
  }));

  const COLORS = ['#16263c', '#3e83b8', '#b94f22', '#10b981', '#d97706', '#64748b', '#0f766e'];

  const oppsByMonth = opportunities.reduce((acc, curr) => {
    if (curr.status === 'Ganho' && curr.createdAt?.toDate) {
      const date = curr.createdAt.toDate();
      const monthYear = `${date.getMonth() + 1}/${date.getFullYear()}`;
      acc[monthYear] = (acc[monthYear] || 0) + (Number(curr.value) || 0);
    }
    return acc;
  }, {} as Record<string, number>);

  const wonOppsTrend = Object.keys(oppsByMonth).map((key) => ({
    name: key,
    Total: oppsByMonth[key],
  }));

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-500 font-bold uppercase tracking-widest text-xs">
        Carregando Relatórios...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">
            Indicadores Comerciais
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Relatórios de Vendas, Comissões &amp; Canais
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCommissions}
            disabled={sellerPerformance.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#dfe3e6] bg-white hover:bg-slate-50 text-xs font-semibold text-[#16263c] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#3e83b8]" />
            Exportar Comissões (Excel)
          </button>
          <button
            type="button"
            onClick={handleExportChannels}
            disabled={channelPerformance.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#dfe3e6] bg-white hover:bg-slate-50 text-xs font-semibold text-[#16263c] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#b94f22]" />
            Exportar Canais
          </button>
          <button
            type="button"
            onClick={() => navigate('/employees')}
            className="px-3.5 py-2 rounded-md border border-[#dfe3e6] bg-white hover:bg-slate-50 text-xs font-semibold text-[#16263c] cursor-pointer"
          >
            Gerir Funcionários &amp; Metas
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-sm font-medium">
          {errorMsg}
        </div>
      )}

      {/* Performance da Equipa de Vendas (Comissões % + Bônus) */}
      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-sm font-bold text-[#16263c] uppercase tracking-wider flex items-center gap-2">
              <Award className="w-4 h-4 text-[#b94f22]" />
              Comissões &amp; Bónus por Vendedor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cálculo automático sobre % da facturação dos clientes atribuídos + bónus configurável.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-md border border-[#dfe3e6] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setAttributionMode('acquired')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  attributionMode === 'acquired'
                    ? 'bg-[#16263c] text-white'
                    : 'text-slate-600 hover:text-[#16263c]'
                }`}
              >
                Quem Trouxe
              </button>
              <button
                type="button"
                onClick={() => setAttributionMode('assigned')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  attributionMode === 'assigned'
                    ? 'bg-[#16263c] text-white'
                    : 'text-slate-600 hover:text-[#16263c]'
                }`}
              >
                Carteira Actual
              </button>
            </div>

            <div className="inline-flex rounded-md border border-[#dfe3e6] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setCommissionBasis('billed')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  commissionBasis === 'billed'
                    ? 'bg-[#b94f22] text-white'
                    : 'text-slate-600 hover:text-[#16263c]'
                }`}
              >
                Base: Facturado
              </button>
              <button
                type="button"
                onClick={() => setCommissionBasis('received')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  commissionBasis === 'received'
                    ? 'bg-[#b94f22] text-white'
                    : 'text-slate-600 hover:text-[#16263c]'
                }`}
              >
                Base: Recebido (Pago)
              </button>
            </div>
          </div>
        </div>

        {sellerPerformance.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">Nenhum funcionário registado ainda.</p>
            <p className="text-xs text-slate-500">
              Registe a sua equipa em <strong>Funcionários &amp; Equipa</strong> e associe os vendedores aos clientes no CRM para calcular comissões e bónus automaticamente.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[840px]">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 font-bold bg-slate-50 border-b border-slate-100">
                  <th className="px-5 py-3">Vendedor</th>
                  <th className="px-4 py-3 text-center">Clientes</th>
                  <th className="px-4 py-3 text-right">Facturado (MZN)</th>
                  <th className="px-4 py-3 text-right">Recebido (MZN)</th>
                  <th className="px-4 py-3 text-center">Meta</th>
                  <th className="px-4 py-3 text-right">Comissão (%)</th>
                  <th className="px-4 py-3 text-center">Bónus</th>
                  <th className="px-5 py-3 text-right">Total a Pagar</th>
                </tr>
              </thead>
              <tbody className="text-xs divide-y divide-slate-100">
                {sellerPerformance.map((row) => (
                  <tr key={row.employee.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#16263c]">{row.employee.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.employee.department}
                        {row.employee.role ? ` · ${row.employee.role}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-center font-mono font-bold text-[#16263c] tabular-nums">
                      {row.clientsCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-slate-700 tabular-nums">
                      {formatMzn(row.billedMzn)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-emerald-700 font-semibold tabular-nums">
                      {formatMzn(row.receivedMzn)}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      {row.employee.monthlyTarget > 0 ? (
                        <div className="space-y-1">
                          <span
                            className={`inline-block font-mono text-[11px] font-bold ${
                              row.targetProgress >= 100 ? 'text-emerald-700' : 'text-slate-600'
                            }`}
                          >
                            {row.targetProgress.toFixed(0)}%
                          </span>
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full mx-auto overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                row.targetProgress >= 100 ? 'bg-emerald-600' : 'bg-[#3e83b8]'
                              }`}
                              style={{ width: `${Math.min(100, row.targetProgress)}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      <div className="font-bold text-[#16263c]">{formatMzn(row.commissionAmount)}</div>
                      <div className="text-[10px] text-slate-400">{row.employee.commissionRate.toFixed(1)}%</div>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      {row.employee.bonusAmount > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setBonusOverrides((prev) => ({
                              ...prev,
                              [row.employee.id]: !row.includeBonus,
                            }))
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-bold font-mono cursor-pointer transition-colors ${
                            row.includeBonus
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200 hover:bg-slate-200'
                          }`}
                          title={row.employee.bonusRule || 'Clique para incluir ou remover bónus'}
                        >
                          {row.includeBonus && <CheckCircle2 className="w-3 h-3" />}
                          {formatMzn(row.employee.bonusAmount)}
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-extrabold text-[#b94f22] tabular-nums">
                      {formatMzn(row.totalPayout)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-bold">
                  <td colSpan={7} className="px-5 py-3 text-right text-slate-600 uppercase tracking-wider">
                    Total Previsto (Comissões + Bónus):
                  </td>
                  <td className="px-5 py-3 text-right font-mono font-extrabold text-[#16263c] tabular-nums">
                    {formatMzn(totalPayoutAllSellers)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Canais de Aquisição */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm">
          <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-widest mb-1 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#3e83b8]" />
            Clientes por Canal de Aquisição
          </h2>
          <p className="text-[11px] text-slate-500 mb-5">
            Distribuição dos clientes registados no CRM por origem comercial.
          </p>
          <div className="h-[280px]">
            {channelPerformance.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={channelPerformance.map((c) => ({ name: c.channel, value: c.clientsCount }))}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={92}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {channelPerformance.map((entry, index) => (
                      <Cell key={`ch-${entry.channel}-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                Sem clientes com canal definido.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm flex flex-col">
          <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-widest mb-1 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#b94f22]" />
            Retorno por Canal (Facturado vs. Recebido)
          </h2>
          <p className="text-[11px] text-slate-500 mb-4">
            Compare quantos clientes e quanta facturação cada canal trouxe para a PrimeWay.
          </p>
          {channelPerformance.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-slate-400 text-xs py-10">
              Atribua canais de aquisição nos clientes do CRM para visualizar o retorno por canal.
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="text-[10px] uppercase text-slate-400 font-bold border-b border-slate-100">
                    <th className="py-2 pr-3">Canal</th>
                    <th className="py-2 px-2 text-center">Clientes</th>
                    <th className="py-2 px-2 text-right">Facturado</th>
                    <th className="py-2 pl-2 text-right">Recebido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {channelPerformance.map((ch) => (
                    <tr key={ch.channel}>
                      <td className="py-2.5 pr-3 font-semibold text-[#16263c]">{ch.channel}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-700 tabular-nums">
                        {ch.clientsCount}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-700 tabular-nums">
                        {formatMzn(ch.billedMzn)}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatMzn(ch.receivedMzn)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Gráficos existentes de Pipeline & Evolução Mensal */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm">
          <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-widest mb-6">
            Pipeline de Oportunidades
          </h2>
          <div className="h-[300px]">
            {oppsStatusData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={oppsStatusData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={100}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {oppsStatusData.map((entry, index) => (
                      <Cell key={`cell-${entry.name}-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs">Sem dados</div>
            )}
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm">
          <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-widest mb-6">
            Facturação de Vendas (Ganhos) por Mês
          </h2>
          <div className="h-[300px]">
            {wonOppsTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={wonOppsTrend}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} tickFormatter={(val) => `MZN ${Number(val) / 1000}k`} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} formatter={(val) => `MZN ${Number(val).toLocaleString()}`} />
                  <Bar dataKey="Total" fill="#b94f22" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-xs text-center px-4">
                Não há dados suficientes. Tente marcar uma oportunidade como &quot;Ganho&quot;.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
