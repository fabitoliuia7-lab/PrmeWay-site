import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from '../../firebase';
import { Plus, Search, ChevronRight, Download } from 'lucide-react';
import { ErpOperationType, logErpFirestoreError, useErp } from '../ErpContext';
import { ACQUISITION_CHANNELS, ErpEmployeeRecord } from '../constants/commercial';
import { exportToCsv } from '../../utils/exportCsv';
import { useUiFeedback } from '../../components/UiFeedbackContext';

export default function ClientsList() {
  const [clients, setClients] = useState<any[]>([]);
  const [employees, setEmployees] = useState<ErpEmployeeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState<string>('todos');
  const [channelFilter, setChannelFilter] = useState<string>('todos');
  const { navigate } = useErp();
  const { toastSuccess, toastWarning } = useUiFeedback();

  useEffect(() => {
    const q = query(collection(db, 'clients'), orderBy('name'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        }));
        setClients(data);
        setLoading(false);
      },
      (error) => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'clients');
        setLoading(false);
      }
    );

    const qEmp = query(collection(db, 'employees'), orderBy('name'));
    const unsubEmp = onSnapshot(
      qEmp,
      (snapshot) => {
        setEmployees(
          snapshot.docs.map(docSnap => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<ErpEmployeeRecord, 'id'>),
          }))
        );
      },
      (error) => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'employees');
      }
    );

    return () => {
      unsubscribe();
      unsubEmp();
    };
  }, []);

  const filtered = clients.filter(c => {
    if (employeeFilter === 'sem_vendedor') {
      if (c.acquiredByEmployeeId || c.assignedEmployeeId) return false;
    } else if (employeeFilter !== 'todos') {
      if (c.acquiredByEmployeeId !== employeeFilter && c.assignedEmployeeId !== employeeFilter) {
        return false;
      }
    }

    if (channelFilter === 'sem_canal') {
      if (c.acquisitionChannel) return false;
    } else if (channelFilter !== 'todos') {
      if (c.acquisitionChannel !== channelFilter) return false;
    }

    const q = searchTerm.toLowerCase();
    if (!q) return true;
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.company || '').toLowerCase().includes(q) ||
      (c.sourcingClientId || '').toLowerCase().includes(q) ||
      (c.nuit || '').toLowerCase().includes(q) ||
      (c.acquiredByEmployeeName || '').toLowerCase().includes(q) ||
      (c.assignedEmployeeName || '').toLowerCase().includes(q) ||
      (c.acquisitionChannel || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">CRM &amp; Sourcing</span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">Gestão de Clientes</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (filtered.length === 0) {
                toastWarning('Não existem clientes filtrados para exportar.');
                return;
              }
              exportToCsv(
                'primeway_clientes_crm.csv',
                [
                  'Nome',
                  'Empresa',
                  'NUIT',
                  'Email',
                  'Telefone',
                  'Cidade',
                  'Sector',
                  'Status',
                  'Canal de Aquisição',
                  'Detalhe do Canal',
                  'Vendedor Responsável',
                  'Código Sourcing',
                ],
                filtered.map(c => [
                  c.name || '',
                  c.company || '',
                  c.nuit || '',
                  c.email || '',
                  c.phone || '',
                  c.city || '',
                  c.sector || '',
                  c.status || '',
                  c.acquisitionChannel || '',
                  c.acquisitionDetail || '',
                  c.assignedEmployeeName || c.acquiredByEmployeeName || '',
                  c.sourcingClientId || '',
                ])
              );
              toastSuccess(`Exportados ${filtered.length} cliente(s) para Excel (CSV).`);
            }}
            className="flex items-center gap-2 bg-white text-[#16263c] border border-slate-200 hover:border-[#3e83b8] hover:text-[#3e83b8] px-3.5 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Exportar Excel
          </button>

          <button
            type="button"
            onClick={() => navigate('/clients/new')}
            className="flex items-center gap-2 bg-[#16263c] text-white px-4 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider hover:bg-[#233856] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Cliente
          </button>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex items-center gap-2.5 flex-1 max-w-md bg-white px-3 py-2 rounded-md border border-slate-200">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Buscar por nome, empresa, NUIT, vendedor ou canal..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="flex-1 outline-none text-slate-700 bg-transparent text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="todos">Vendedor (Todos)</option>
              <option value="sem_vendedor">Sem vendedor atribuído</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="todos">Canal de Aquisição (Todos)</option>
              <option value="sem_canal">Sem canal definido</option>
              {ACQUISITION_CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Carregando clientes...</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">Nenhum cliente encontrado.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 font-bold bg-slate-50 border-b border-slate-100">
                  <th className="px-5 py-3">Cliente</th>
                  <th className="px-5 py-3">Contacto</th>
                  <th className="px-5 py-3">Vendedor &amp; Origem</th>
                  <th className="px-5 py-3">Sourcing</th>
                  <th className="px-5 py-3 text-right">Status</th>
                  <th className="px-5 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-100">
                {filtered.map(client => {
                  const sellerName = client.assignedEmployeeName || client.acquiredByEmployeeName;
                  return (
                    <tr
                      key={client.id}
                      onClick={() => navigate(`/clients/${client.id}`)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900">{client.name}</div>
                        <div className="text-xs text-slate-500">
                          {client.company || 'Sem empresa'}
                          {client.city ? ` · ${client.city}` : ''}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-600 text-xs">
                        {client.email || client.phone || '-'}
                      </td>
                      <td className="px-5 py-3">
                        <div className="text-xs font-semibold text-[#16263c]">
                          {sellerName || <span className="text-slate-400 font-normal">Direto / Sem vendedor</span>}
                        </div>
                        {client.acquisitionChannel && (
                          <div className="text-[11px] text-[#3e83b8] font-medium mt-0.5">
                            {client.acquisitionChannel}
                            {client.acquisitionDetail ? ` · ${client.acquisitionDetail}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {client.sourcingClientId ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-[#16263c] border border-blue-100 font-mono text-[11px] font-bold">
                            {client.sourcingClientId}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Sincroniza ao abrir</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold ${
                          client.status === 'Ativo' || client.status === 'Ganho' || client.status === 'Active'
                            ? 'bg-emerald-100 text-emerald-700'
                            : client.status === 'Novo' || client.status === 'Qualificado' || client.status === 'Lead'
                              ? 'bg-[#3e83b8]/15 text-[#16263c]'
                              : client.status === 'Perdido'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-100 text-slate-600'
                        }`}>
                          {client.status === 'Active' || client.status === 'Ativo'
                            ? 'ACTIVO'
                            : client.status === 'Inativo'
                              ? 'INACTIVO'
                              : client.status === 'Em Contato'
                                ? 'EM CONTACTO'
                                : client.status === 'Lead'
                                  ? 'LEAD'
                                  : (client.status || 'INACTIVO').toUpperCase()}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <ChevronRight className="w-4 h-4 text-slate-400 inline-block" />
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
