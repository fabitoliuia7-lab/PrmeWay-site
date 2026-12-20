import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  Users,
  ShoppingBag,
  FolderKanban,
  Calendar,
  Clock,
  Landmark,
  ArrowRight,
  Ship,
  AlertTriangle,
  FileText,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import { formatCurrencyDisplay } from '../finance/types';
import {
  MODALITY_META,
  PROJECT_STATUS_META,
  type ComputedProcurementProject,
  type ProcurementProject,
} from '../../procurement/types';
import { computeProcurementSchedule } from '../../procurement/schedulerBridge';

interface ShipmentRow {
  id: string;
  title: string;
  clientId: string;
  status: string;
  trackingCode?: string | null;
  loadingPort?: string;
  destinationPort?: string;
  eta?: string;
  amount?: number;
}

interface ProposalSummary {
  total: number;
  openCount: number;
  approvedCount: number;
  convertedCount: number;
  openValueMzn: number;
  approvedValueMzn: number;
  conversionRate: number;
}

function getEtaBadge(eta?: string, status?: string): { label: string; tone: string } | null {
  if (status === 'Customs') {
    return { label: 'Alfândega MZ', tone: 'bg-orange-100 text-orange-800 border-orange-200' };
  }
  if (!eta) return null;
  const target = new Date(`${eta}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return {
      label: `ETA atrasada ${Math.abs(diffDays)}d`,
      tone: 'bg-rose-100 text-rose-800 border-rose-200',
    };
  }
  if (diffDays === 0) {
    return { label: 'Chega hoje', tone: 'bg-amber-100 text-amber-800 border-amber-200' };
  }
  if (diffDays <= 7) {
    return { label: `Chega em ${diffDays}d`, tone: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  return { label: `ETA em ${diffDays}d`, tone: 'bg-blue-50 text-blue-700 border-blue-200' };
}

export default function Dashboard() {
  const { navigate, financeSnapshot, onOpenSourcing } = useErp();
  const [stats, setStats] = useState({
    totalClients: 0,
    totalSales: 0,
    inTransit: 0,
    inCustoms: 0,
    totalOpps: 0,
    totalOppValue: 0,
    pendingTasks: 0,
  });
  const [proposalSummary, setProposalSummary] = useState<ProposalSummary>({
    total: 0,
    openCount: 0,
    approvedCount: 0,
    convertedCount: 0,
    openValueMzn: 0,
    approvedValueMzn: 0,
    conversionRate: 0,
  });
  const [clientsMap, setClientsMap] = useState<Record<string, { name?: string; company?: string }>>({});
  const [activeShipments, setActiveShipments] = useState<ShipmentRow[]>([]);
  const [procurementComputed, setProcurementComputed] = useState<ComputedProcurementProject[]>([]);
  const [oppsData, setOppsData] = useState<any[]>([]);
  const [todayTasks, setTodayTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const COLORS = ['#16263c', '#3e83b8', '#b94f22', '#10b981', '#d97706'];

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const [clientsSnap, salesSnap, oppsSnap, tasksSnap, proposalsSnap, projectsSnap] = await Promise.all([
          getDocs(collection(db, 'clients')),
          getDocs(collection(db, 'sales')),
          getDocs(collection(db, 'opportunities')),
          getDocs(query(collection(db, 'tasks'), where('status', '==', 'Pendente'))),
          getDocs(collection(db, 'sourcing_proposals')),
          getDocs(query(collection(db, 'procurement_projects'), orderBy('updatedAt', 'desc'), limit(50))).catch(() => null),
        ]);

        if (projectsSnap) {
          const loadedProjects: ProcurementProject[] = projectsSnap.docs.map((d) => ({
            ...(d.data() as ProcurementProject),
            id: d.id,
          }));
          setProcurementComputed(loadedProjects.map((p) => computeProcurementSchedule(p)));
        }

        const cMap: Record<string, { name?: string; company?: string }> = {};
        clientsSnap.forEach(d => {
          const data = d.data();
          cMap[d.id] = { name: data.name, company: data.company };
        });
        setClientsMap(cMap);

        let inTransitCount = 0;
        let inCustomsCount = 0;
        const shipments: ShipmentRow[] = [];

        salesSnap.forEach(docSnap => {
          const d = docSnap.data();
          const st = d.status || 'Pending';
          if (st === 'In Transit' || st === 'Em Trânsito') {
            inTransitCount++;
          } else if (st === 'Customs') {
            inCustomsCount++;
          }
          if (st === 'In Transit' || st === 'Customs' || st === 'Purchased') {
            shipments.push({
              id: docSnap.id,
              title: d.title || 'Operação sem título',
              clientId: d.clientId || '',
              status: st,
              trackingCode: d.trackingCode || null,
              loadingPort: d.loadingPort || '',
              destinationPort: d.destinationPort || '',
              eta: d.eta || '',
              amount: Number(d.amount) || 0,
            });
          }
        });

        shipments.sort((a, b) => {
          // Prioritize Customs first, then soonest ETA
          if (a.status === 'Customs' && b.status !== 'Customs') return -1;
          if (b.status === 'Customs' && a.status !== 'Customs') return 1;
          if (a.eta && b.eta) return a.eta.localeCompare(b.eta);
          if (a.eta) return -1;
          if (b.eta) return 1;
          return 0;
        });
        setActiveShipments(shipments.slice(0, 6));

        // Commercial Proposals summary
        let openCount = 0;
        let approvedCount = 0;
        let convertedCount = 0;
        let openValueMzn = 0;
        let approvedValueMzn = 0;
        proposalsSnap.forEach(docSnap => {
          const p = docSnap.data();
          const mzn = Number(p.grandTotalMZN) || 0;
          if (p.convertedSaleId) convertedCount++;
          if (p.status === 'aprovada') {
            approvedCount++;
            approvedValueMzn += mzn;
          } else if (p.status === 'rascunho' || p.status === 'enviada') {
            openCount++;
            openValueMzn += mzn;
          }
        });
        const totalProps = proposalsSnap.size;
        setProposalSummary({
          total: totalProps,
          openCount,
          approvedCount,
          convertedCount,
          openValueMzn,
          approvedValueMzn,
          conversionRate: totalProps > 0 ? Math.round((approvedCount / totalProps) * 100) : 0,
        });

        const oppsCountByStatus: Record<string, number> = {};
        let totalValue = 0;
        oppsSnap.forEach(docSnap => {
          const data = docSnap.data();
          const status = data.status || 'Sem status';
          oppsCountByStatus[status] = (oppsCountByStatus[status] || 0) + 1;

          let val = data.value || 0;
          if (typeof val === 'string') val = parseFloat(val) || 0;
          totalValue += val;
        });

        const oppsChartData = Object.keys(oppsCountByStatus).map(key => ({
          name: key,
          Quantidade: oppsCountByStatus[key],
          value: oppsCountByStatus[key],
        }));
        setOppsData(oppsChartData);

        const tasksList: any[] = [];
        tasksSnap.forEach(docSnap => {
          tasksList.push({ id: docSnap.id, ...docSnap.data() });
        });
        tasksList.sort((a, b) => {
          const dateA = a.date?.toDate?.() || new Date(0);
          const dateB = b.date?.toDate?.() || new Date(0);
          return dateA.getTime() - dateB.getTime();
        });
        setTodayTasks(tasksList.slice(0, 5));

        setStats({
          totalClients: clientsSnap.size,
          totalSales: salesSnap.size,
          inTransit: inTransitCount,
          inCustoms: inCustomsCount,
          totalOpps: oppsSnap.size,
          totalOppValue: totalValue,
          pendingTasks: tasksSnap.size,
        });
      } catch (err) {
        logErpFirestoreError(err, ErpOperationType.LIST, 'erp_dashboard');
      } finally {
        setLoading(false);
      }
    };

    void fetchStats();
  }, []);

  const urgentCount = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return activeShipments.filter(s => {
      if (s.status === 'Customs') return true;
      if (!s.eta) return false;
      const diff = (new Date(`${s.eta}T00:00:00`).getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
      return diff <= 7;
    }).length;
  }, [activeShipments]);

  const procurementStats = useMemo(() => {
    const active = procurementComputed.filter((c) => c.project.status !== 'concluido');
    const atRisk = active.filter(
      (c) => c.project.status === 'em_risco' || c.deadlineAtRisk || c.delayedDaysVsBaseline > 0
    );
    const inCustoms = active.filter((c) => c.project.status === 'alfandega');
    const now = Date.now();
    const horizon = now + 14 * 24 * 60 * 60 * 1000;
    const milestones: {
      projectId: string;
      code: string;
      client: string;
      task: string;
      date: string;
      isCritical: boolean;
    }[] = [];

    active.forEach((c) => {
      c.tasks.forEach((t) => {
        if (t.isSummary || t.percentComplete >= 100) return;
        const ms = new Date(t.finishDate).getTime();
        if (!Number.isNaN(ms) && ms >= now - 2 * 24 * 60 * 60 * 1000 && ms <= horizon) {
          milestones.push({
            projectId: c.project.id,
            code: c.project.code,
            client: c.project.clientCompany,
            task: t.name,
            date: t.finishDate,
            isCritical: t.isCritical,
          });
        }
      });
    });
    milestones.sort((a, b) => a.date.localeCompare(b.date));

    return {
      activeCount: active.length,
      atRiskCount: atRisk.length,
      inCustomsCount: inCustoms.length,
      topActive: active.slice(0, 4),
      milestones: milestones.slice(0, 4),
    };
  }, [procurementComputed]);

  if (loading) {
    return <div className="text-slate-500 p-8">Carregando dashboard...</div>;
  }

  const renderCustomizedLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, value, name }: any) => {
    const RADIAN = Math.PI / 180;
    const radius = innerRadius + (outerRadius - innerRadius) * 1.5;
    const x = cx + radius * Math.cos(-midAngle * RADIAN);
    const y = cy + radius * Math.sin(-midAngle * RADIAN);

    return (
      <text
        x={x}
        y={y}
        fill="#475569"
        textAnchor={x > cx ? 'start' : 'end'}
        dominantBaseline="central"
        fontSize={11}
        fontWeight={600}
      >
        {`${name} (${value})`}
      </text>
    );
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">
            Painel Executivo
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">Visão Geral</h1>
        </div>

        <button
          type="button"
          onClick={() => navigate('/finance')}
          className="inline-flex items-center gap-3 px-4 py-2.5 bg-white border border-[#dfe3e6] hover:border-[#16263c]/50 rounded-lg text-left transition-colors cursor-pointer"
        >
          <div className="w-9 h-9 rounded-md bg-[#16263c] text-white flex items-center justify-center shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Contabilidade &amp; Tesouraria ({financeSnapshot?.company.shortName || 'PGC-NIRF'})
            </div>
            <div className="text-xs font-bold text-[#16263c] tabular-nums">
              {financeSnapshot
                ? `Caixa: ${formatCurrencyDisplay(financeSnapshot.reports.cashFlowStatement.totalEndingCash, 'MZN')} · DRE: ${formatCurrencyDisplay(financeSnapshot.reports.accrualIncomeStatement.netIncome, 'MZN')}`
                : 'Abrir Painel Financeiro, AP/AR & Diário Geral'}
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#b94f22] shrink-0" />
        </button>
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => navigate('/clients')}
          className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm flex items-center justify-between cursor-pointer hover:border-[#16263c]/40 transition-colors"
        >
          <div>
            <p className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider mb-1">
              Total de Clientes
            </p>
            <p className="font-heading text-2xl font-extrabold text-[#16263c]">{stats.totalClients}</p>
          </div>
          <div className="w-11 h-11 rounded-lg bg-[#3e83b8]/10 text-[#3e83b8] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div
          onClick={() => navigate('/opportunities')}
          className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm flex items-center justify-between cursor-pointer hover:border-[#16263c]/40 transition-colors"
        >
          <div>
            <p className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider mb-1">
              Valor em Pipeline
            </p>
            <p className="font-heading text-2xl font-extrabold text-[#b94f22]">
              MZN {stats.totalOppValue.toLocaleString()}
            </p>
          </div>
          <div className="w-11 h-11 rounded-lg bg-[#b94f22]/10 text-[#b94f22] flex items-center justify-center">
            <FolderKanban className="w-5 h-5" />
          </div>
        </div>

        <div
          onClick={() => navigate('/sales')}
          className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm flex items-center justify-between cursor-pointer hover:border-[#16263c]/40 transition-colors"
        >
          <div>
            <p className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider mb-1">
              Operações ({stats.inTransit} trânsito · {stats.inCustoms} alfândega)
            </p>
            <p className="font-heading text-2xl font-extrabold text-[#16263c]">{stats.totalSales}</p>
          </div>
          <div className="w-11 h-11 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <ShoppingBag className="w-5 h-5" />
          </div>
        </div>

        <div
          onClick={() => navigate('/agenda')}
          className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm flex items-center justify-between cursor-pointer hover:border-[#16263c]/40 transition-colors"
        >
          <div>
            <p className="text-[11px] text-slate-500 uppercase font-semibold tracking-wider mb-1">
              Follow-ups Pendentes
            </p>
            <p className="font-heading text-2xl font-extrabold text-amber-600">{stats.pendingTasks}</p>
          </div>
          <div className="w-11 h-11 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
            <Calendar className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Operational Radar: Active Shipments & Proposals Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active Shipments & ETA Alerts */}
        <div className="lg:col-span-2 bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <Ship className="w-4 h-4 text-[#3e83b8]" />
              <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-wider">
                Radar de Embarques &amp; Alertas de Chegada (ETA)
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {urgentCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                  <AlertTriangle className="w-3 h-3" />
                  {urgentCount} atenção
                </span>
              )}
              <button
                type="button"
                onClick={() => navigate('/sales')}
                className="text-xs font-semibold text-[#3e83b8] hover:text-[#16263c] cursor-pointer"
              >
                Ver todas ➔
              </button>
            </div>
          </div>

          {activeShipments.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">
              Nenhum embarque activo em produção, trânsito ou alfândega no momento.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {activeShipments.map(ship => {
                const client = clientsMap[ship.clientId];
                const badge = getEtaBadge(ship.eta, ship.status);
                return (
                  <div
                    key={ship.id}
                    onClick={() => navigate(`/sales/${ship.id}`)}
                    className="px-6 py-3.5 hover:bg-slate-50 transition-colors cursor-pointer flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-[#16263c] truncate">
                          {ship.title}
                        </span>
                        {ship.trackingCode && (
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {ship.trackingCode}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                        <span>{client?.company || client?.name || 'Cliente'}</span>
                        {(ship.loadingPort || ship.destinationPort) && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <MapPin className="w-3 h-3 text-[#3e83b8]" />
                            {ship.loadingPort || 'China'} ➔ {ship.destinationPort || 'Moçambique'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {badge && (
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${badge.tone}`}>
                          {badge.label}
                        </span>
                      )}
                      {ship.eta && (
                        <span className="text-[11px] font-mono text-slate-500">{ship.eta}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Commercial Proposals Conversion Card */}
        <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#b94f22]" />
                <h2 className="font-heading text-xs font-bold text-[#16263c] uppercase tracking-wider">
                  Propostas Comerciais
                </h2>
              </div>
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                {proposalSummary.conversionRate}% aprovação
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                <div className="text-[10px] font-bold uppercase text-slate-400">Em Aberto</div>
                <div className="text-xl font-extrabold text-[#16263c] mt-0.5">
                  {proposalSummary.openCount}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  MZN {proposalSummary.openValueMzn.toLocaleString('pt-MZ', { maximumFractionDigits: 0 })}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                <div className="text-[10px] font-bold uppercase text-emerald-700">Aprovadas</div>
                <div className="text-xl font-extrabold text-emerald-800 mt-0.5">
                  {proposalSummary.approvedCount}
                </div>
                <div className="text-[11px] font-mono text-emerald-700 truncate">
                  MZN {proposalSummary.approvedValueMzn.toLocaleString('pt-MZ', { maximumFractionDigits: 0 })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 bg-[#f7f7f3] px-3 py-2 rounded-md border border-[#dfe3e6]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Convertidas em Operação
              </span>
              <span className="font-mono font-bold text-[#16263c]">
                {proposalSummary.convertedCount} / {proposalSummary.total}
              </span>
            </div>
          </div>

          {onOpenSourcing && (
            <button
              type="button"
              onClick={() => onOpenSourcing('propostas')}
              className="w-full inline-flex items-center justify-center gap-2 bg-[#16263c] hover:bg-[#233856] text-white px-4 py-2.5 rounded-md text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer"
            >
              Gerir Propostas Comerciais
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Procurement Projects Radar (CPM & Upcoming Milestones) */}
      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-sm font-bold text-[#16263c] uppercase tracking-wider flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-[#b94f22]" />
              Projectos de Procurement (CPM &amp; Marcos)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {procurementStats.activeCount} activos · {procurementStats.atRiskCount} em risco / atraso · {procurementStats.inCustomsCount} em alfândega
            </p>
          </div>
          {onOpenSourcing && (
            <button
              type="button"
              onClick={() => onOpenSourcing('projetos')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#16263c] hover:bg-[#233856] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Abrir Módulo Procurement</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 divide-y divide-slate-100">
            {procurementStats.topActive.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">
                Nenhum projecto de procurement registado na nuvem ainda.
              </div>
            ) : (
              procurementStats.topActive.map((c) => {
                const isRisk =
                  c.project.status === 'em_risco' || c.deadlineAtRisk || c.delayedDaysVsBaseline > 0;
                const stMeta = PROJECT_STATUS_META[c.project.status] || PROJECT_STATUS_META.em_execucao;
                return (
                  <div
                    key={c.project.id}
                    onClick={() => onOpenSourcing?.('projetos', c.project.id)}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#16263c]">{c.project.code}</span>
                        <span>·</span>
                        <span>{MODALITY_META[c.project.modality]?.short}</span>
                        <span>·</span>
                        <span className={isRisk ? 'text-[#b94f22] font-semibold' : 'text-slate-600'}>
                          {isRisk
                            ? c.delayedDaysVsBaseline > 0
                              ? `+${c.delayedDaysVsBaseline}d atraso`
                              : 'Prazo em risco'
                            : stMeta.label}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-[#16263c] truncate">{c.project.name}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {c.project.clientCompany} · ETA:{' '}
                        {new Date(c.projectFinishDate).toLocaleDateString('pt-PT', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </div>
                    </div>

                    <div className="w-full sm:w-40 shrink-0">
                      <div className="flex justify-between text-[11px] font-semibold text-slate-700 tabular-nums mb-1">
                        <span>Progresso</span>
                        <span>{c.overallProgressPct}%</span>
                      </div>
                      <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${c.overallProgressPct}%` }}
                          className={`h-full ${isRisk ? 'bg-[#b94f22]' : 'bg-[#3e83b8]'}`}
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="bg-[#f7f7f3] border border-[#dfe3e6] rounded-lg p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#16263c] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#3e83b8]" />
              Marcos Próximos (14 dias)
            </div>
            {procurementStats.milestones.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Sem marcos críticos nos próximos 14 dias.</p>
            ) : (
              procurementStats.milestones.map((m, idx) => (
                <div
                  key={`${m.projectId}-${idx}`}
                  onClick={() => onOpenSourcing?.('projetos', m.projectId)}
                  className="p-2.5 bg-white border border-[#dfe3e6] hover:border-[#3e83b8] rounded-md cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-bold text-[#3e83b8]">{m.code}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {new Date(m.date).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' })}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-[#16263c] line-clamp-1 mt-0.5">{m.task}</div>
                  <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                    <span className="truncate">{m.client}</span>
                    {m.isCritical && (
                      <span className="inline-flex items-center gap-0.5 text-[#b94f22] font-semibold shrink-0">
                        · <AlertTriangle className="w-3 h-3" /> Crítico
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-slate-800 uppercase mb-6">Distribuição do Funil</h2>
          <div className="h-[300px]">
            {oppsData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={oppsData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={95}
                    paddingAngle={4}
                    dataKey="value"
                    label={renderCustomizedLabel}
                  >
                    {oppsData.map((_entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                Nenhuma oportunidade registada
              </div>
            )}
          </div>
        </div>

        <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm">
          <h2 className="font-heading text-sm font-bold text-[#16263c] uppercase tracking-wider mb-6">
            Oportunidades por Estágio
          </h2>
          <div className="h-[300px]">
            {oppsData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={oppsData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip cursor={{ fill: '#f8fafc' }} />
                  <Bar dataKey="Quantidade" fill="#16263c" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                Nenhuma oportunidade registada
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Upcoming Follow-ups */}
      <div className="bg-white p-6 rounded-lg border border-[#dfe3e6] shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <h2 className="font-heading text-sm font-bold text-[#16263c] uppercase tracking-wider">
            Alertas de Follow-up (Agenda)
          </h2>
          <span className="px-3 py-1 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-md border border-amber-200">
            PRÓXIMOS EVENTOS
          </span>
        </div>

        <div className="flex flex-col gap-2 relative">
          <div className="absolute left-[15px] top-4 bottom-0 w-px bg-slate-100" style={{ width: '2px' }} />

          {todayTasks.length > 0 ? (
            todayTasks.map(task => (
              <div key={task.id} className="relative pl-12 py-3 group">
                <div
                  className={`absolute left-0 top-[18px] w-8 h-8 -ml-1 rounded-full border-[3px] border-white flex items-center justify-center text-white ${
                    task.priority === 'Alta'
                      ? 'bg-rose-500'
                      : task.priority === 'Média'
                        ? 'bg-[#b94f22]'
                        : 'bg-[#3e83b8]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                </div>
                <div className="bg-[#f7f7f3] p-4 rounded-lg border border-[#dfe3e6] group-hover:border-[#16263c]/40 transition-colors">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-bold text-[#16263c]">{task.title}</p>
                    <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-white text-slate-600 border border-[#dfe3e6] shrink-0">
                      {task.date?.toDate?.()?.toLocaleString('pt-PT', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      }) || '-'}
                    </span>
                  </div>
                  {task.description && (
                    <p className="text-xs text-slate-500 mt-2 line-clamp-2">{task.description}</p>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="py-12 pl-12 text-slate-400 text-sm">
              Nenhum follow-up pendente.{' '}
              <button
                type="button"
                onClick={() => navigate('/agenda')}
                className="text-[#b94f22] hover:underline font-semibold cursor-pointer"
              >
                Adicionar na agenda.
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
