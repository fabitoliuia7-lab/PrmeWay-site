import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  Plus,
  Search,
  Download,
  Ship,
  Copy,
  FileText,
  Calendar,
  ArrowRight,
  Package,
} from 'lucide-react';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import { exportToCsv } from '../../utils/exportCsv';
import { useUiFeedback } from '../../components/UiFeedbackContext';

const STATUS_FILTERS: Array<{ code: string; label: string }> = [
  { code: 'ALL', label: 'Todos' },
  { code: 'Pending', label: 'Pendente' },
  { code: 'Negotiating', label: 'Negociação' },
  { code: 'Purchased', label: 'Comprado China' },
  { code: 'In Transit', label: 'Em Trânsito' },
  { code: 'Customs', label: 'Alfândega MZ' },
  { code: 'Delivered', label: 'Entregue' },
  { code: 'Cancelled', label: 'Cancelado' },
];

export default function SalesList() {
  const { navigate } = useErp();
  const { toastSuccess, toastInfo } = useUiFeedback();
  const [sales, setSales] = useState<any[]>([]);
  const [clients, setClients] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  useEffect(() => {
    const unsubscribeClients = onSnapshot(
      collection(db, 'clients'),
      snapshot => {
        const clientsMap: Record<string, any> = {};
        snapshot.forEach(d => {
          clientsMap[d.id] = d.data();
        });
        setClients(clientsMap);
      },
      error => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'clients');
      }
    );

    const q = query(collection(db, 'sales'), orderBy('createdAt', 'desc'));
    const unsubscribeSales = onSnapshot(
      q,
      snapshot => {
        const data = snapshot.docs.map(d => ({
          id: d.id,
          ...d.data(),
        }));
        setSales(data);
        setLoading(false);
      },
      error => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'sales');
        setLoading(false);
      }
    );

    return () => {
      unsubscribeClients();
      unsubscribeSales();
    };
  }, []);

  const kpis = useMemo(() => {
    let prep = 0;
    let transit = 0;
    let customs = 0;
    let delivered = 0;
    let totalMzn = 0;
    for (const s of sales) {
      if (s.status !== 'Cancelled') {
        totalMzn += Number(s.amount) || 0;
      }
      if (s.status === 'Pending' || s.status === 'Negotiating' || s.status === 'Purchased') {
        prep += 1;
      } else if (s.status === 'In Transit') {
        transit += 1;
      } else if (s.status === 'Customs') {
        customs += 1;
      } else if (s.status === 'Delivered') {
        delivered += 1;
      }
    }
    return { total: sales.length, prep, transit, customs, delivered, totalMzn };
  }, [sales]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return sales.filter(s => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (!term) return true;
      const client = clients[s.clientId];
      return (
        (s.title || '').toLowerCase().includes(term) ||
        (client?.name || '').toLowerCase().includes(term) ||
        (client?.company || '').toLowerCase().includes(term) ||
        (s.trackingCode || '').toLowerCase().includes(term) ||
        (s.proposalNumber || '').toLowerCase().includes(term) ||
        (s.containerOrBl || '').toLowerCase().includes(term)
      );
    });
  }, [sales, clients, searchTerm, statusFilter]);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Pending':
        return 'bg-amber-100 text-amber-800';
      case 'Negotiating':
        return 'bg-indigo-100 text-indigo-800';
      case 'Purchased':
        return 'bg-sky-100 text-sky-800';
      case 'In Transit':
        return 'bg-blue-100 text-blue-800';
      case 'Customs':
        return 'bg-orange-100 text-orange-800';
      case 'Delivered':
        return 'bg-emerald-100 text-emerald-800';
      case 'Cancelled':
        return 'bg-slate-100 text-slate-600';
      default:
        return 'bg-slate-100 text-slate-600';
    }
  };

  const translateStatus = (status: string) => {
    switch (status) {
      case 'Pending':
        return 'PENDENTE';
      case 'Negotiating':
        return 'NEGOCIANDO';
      case 'Purchased':
        return 'COMPRADO';
      case 'In Transit':
        return 'EM TRÂNSITO';
      case 'Customs':
        return 'ALFÂNDEGA';
      case 'Delivered':
        return 'ENTREGUE';
      case 'Cancelled':
        return 'CANCELADO';
      default:
        return String(status || '').toUpperCase();
    }
  };

  const handleCopyCode = async (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      toastSuccess(`Código ${code} copiado!`);
    } catch {
      toastInfo(`Rastreio: ${code}`);
    }
  };

  const handleExportExcel = () => {
    const headers = [
      'Referência',
      'Proposta',
      'Cliente',
      'Empresa',
      'Tipo de Serviço',
      'Status',
      'Rastreio',
      'Contentor/BL',
      'Incoterm',
      'Origem',
      'Destino',
      'ETD',
      'ETA',
      'Volume (CBM)',
      'Peso (kg)',
      'Valor (MZN)',
      'Valor (USD)',
    ];

    const rows = filtered.map(s => {
      const client = clients[s.clientId];
      return [
        s.title || '',
        s.proposalNumber || '',
        client?.name || '',
        client?.company || '',
        s.type || '',
        translateStatus(s.status),
        s.trackingCode || '',
        s.containerOrBl || '',
        s.incoterm || '',
        s.loadingPort || '',
        s.destinationPort || '',
        s.etd || '',
        s.eta || '',
        s.totalCbm ?? '',
        s.totalWeightKg ?? '',
        s.amount ?? 0,
        s.amountUSD ?? '',
      ];
    });

    exportToCsv(`primeway-operacoes-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    toastSuccess(`${filtered.length} operação(ões) exportadas para Excel (CSV).`);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">
            Operações &amp; Embarques
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Importações e Vendas
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 bg-white border border-[#dfe3e6] text-[#16263c] px-3.5 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider hover:bg-slate-50 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#3e83b8]" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => navigate('/sales/new')}
            className="inline-flex items-center gap-2 bg-[#16263c] text-white px-4 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider hover:bg-[#233856] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova Operação
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Total Operações
          </div>
          <div className="text-2xl font-bold text-[#16263c] mt-1">{kpis.total}</div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-600">
            Preparação / China
          </div>
          <div className="text-2xl font-bold text-sky-700 mt-1">{kpis.prep}</div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
            Em Trânsito
          </div>
          <div className="text-2xl font-bold text-blue-700 mt-1">{kpis.transit}</div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-orange-600">
            Alfândega MZ / Entregue
          </div>
          <div className="text-2xl font-bold text-[#16263c] mt-1">
            <span className="text-orange-600">{kpis.customs}</span>
            <span className="text-slate-300 mx-1.5">/</span>
            <span className="text-emerald-600">{kpis.delivered}</span>
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 bg-[#16263c] rounded-lg p-4 text-white">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
            Carteira Activa (MZN)
          </div>
          <div className="text-lg font-bold mt-1 truncate">
            MZN {kpis.totalMzn.toLocaleString('pt-MZ', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Filters & Table Card */}
      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 space-y-3 bg-slate-50/50">
          <div className="flex items-center gap-3 w-full md:w-2/3">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Buscar por referência, cliente, proposta, código de rastreio ou BL/contentor..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="flex-1 outline-none text-slate-700 bg-transparent text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map(f => {
              const active = statusFilter === f.code;
              return (
                <button
                  key={f.code}
                  type="button"
                  onClick={() => setStatusFilter(f.code)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#16263c] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Carregando dados...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-sm flex flex-col items-center gap-2">
            <Package className="w-8 h-8 text-slate-300" />
            <span>Nenhuma operação encontrada com os filtros atuais.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px]">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 font-bold bg-slate-50 border-b border-slate-100">
                  <th className="px-5 py-3">Referência &amp; Proposta</th>
                  <th className="px-5 py-3">Cliente</th>
                  <th className="px-5 py-3">Rota &amp; Rastreio</th>
                  <th className="px-5 py-3">ETA</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-100">
                {filtered.map(sale => {
                  const client = clients[sale.clientId];
                  return (
                    <tr
                      key={sale.id}
                      onClick={() => navigate(`/sales/${sale.id}`)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#16263c]">{sale.title}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                          <span>{sale.type}</span>
                          {sale.proposalNumber && (
                            <span className="inline-flex items-center gap-1 text-[#3e83b8] font-medium">
                              <FileText className="w-3 h-3" />
                              {sale.proposalNumber}
                            </span>
                          )}
                          {sale.containerOrBl && (
                            <span className="font-mono text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                              {sale.containerOrBl}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-800">
                          {client?.name || 'Cliente Desconhecido'}
                        </div>
                        {client?.company && (
                          <div className="text-xs text-slate-400">{client.company}</div>
                        )}
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="flex flex-col gap-1">
                          {(sale.loadingPort || sale.destinationPort) && (
                            <div className="inline-flex items-center gap-1 text-xs text-slate-600">
                              <Ship className="w-3.5 h-3.5 text-[#3e83b8] shrink-0" />
                              <span className="truncate max-w-[110px]">
                                {sale.loadingPort || 'China'}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[130px]">
                                {sale.destinationPort || 'Moçambique'}
                              </span>
                            </div>
                          )}
                          {sale.trackingCode ? (
                            <button
                              type="button"
                              onClick={e => handleCopyCode(e, sale.trackingCode)}
                              className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[#16263c] font-mono text-[11px] font-semibold transition-colors cursor-pointer"
                              title="Copiar código de rastreio"
                            >
                              {sale.trackingCode}
                              <Copy className="w-2.5 h-2.5 text-slate-400" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Sem rastreio</span>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {sale.eta ? (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {sale.eta}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold tracking-wide ${getStatusColor(
                            sale.status
                          )}`}
                        >
                          {translateStatus(sale.status)}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="font-bold text-[#16263c]">
                          {sale.amount ? `MZN ${Number(sale.amount).toLocaleString()}` : '—'}
                        </div>
                        {sale.amountUSD ? (
                          <div className="text-[11px] text-slate-400 font-mono">
                            US$ {Number(sale.amountUSD).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
