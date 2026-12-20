import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../firebase';
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  UserCheck,
  Award,
  Percent,
  Target,
  Mail,
  Phone,
  Save,
} from 'lucide-react';
import { ErpOperationType, logErpFirestoreError } from '../ErpContext';
import {
  EMPLOYEE_DEPARTMENTS,
  EmployeeDepartment,
  ErpEmployeeRecord,
} from '../constants/commercial';

function formatMzn(value: number): string {
  return `MZN ${(Number(value) || 0).toLocaleString('pt-MZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  department: 'Vendas' as EmployeeDepartment,
  role: 'Consultor Comercial',
  status: 'Ativo' as 'Ativo' | 'Inativo',
  commissionRate: '5',
  monthlyTarget: '0',
  bonusAmount: '0',
  bonusRule: 'Ao atingir 100% da meta mensal',
};

export default function EmployeesList() {
  const [employees, setEmployees] = useState<ErpEmployeeRecord[]>([]);
  const [clientCounts, setClientCounts] = useState<Record<string, { acquired: number; assigned: number }>>({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('Todos');
  const [statusFilter, setStatusFilter] = useState<string>('Todos');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<ErpEmployeeRecord | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const qEmp = query(collection(db, 'employees'), orderBy('name'));
    const unsubEmp = onSnapshot(
      qEmp,
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            email: String(d.email || ''),
            phone: String(d.phone || ''),
            department: (d.department || 'Vendas') as EmployeeDepartment,
            role: String(d.role || ''),
            status: (d.status === 'Inativo' ? 'Inativo' : 'Ativo') as 'Ativo' | 'Inativo',
            commissionRate: Number(d.commissionRate) || 0,
            monthlyTarget: Number(d.monthlyTarget) || 0,
            bonusAmount: Number(d.bonusAmount) || 0,
            bonusRule: String(d.bonusRule || ''),
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
          };
        });
        setEmployees(list);
        setLoading(false);
      },
      (error) => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'employees');
        setLoading(false);
      }
    );

    const unsubClients = onSnapshot(
      collection(db, 'clients'),
      (snapshot) => {
        const counts: Record<string, { acquired: number; assigned: number }> = {};
        snapshot.docs.forEach((docSnap) => {
          const d = docSnap.data();
          if (d.acquiredByEmployeeId) {
            const eid = String(d.acquiredByEmployeeId);
            if (!counts[eid]) counts[eid] = { acquired: 0, assigned: 0 };
            counts[eid].acquired += 1;
          }
          if (d.assignedEmployeeId) {
            const eid = String(d.assignedEmployeeId);
            if (!counts[eid]) counts[eid] = { acquired: 0, assigned: 0 };
            counts[eid].assigned += 1;
          }
        });
        setClientCounts(counts);
      },
      (error) => {
        logErpFirestoreError(error, ErpOperationType.LIST, 'clients');
      }
    );

    return () => {
      unsubEmp();
      unsubClients();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((emp) => {
      if (departmentFilter !== 'Todos' && emp.department !== departmentFilter) return false;
      if (statusFilter !== 'Todos' && emp.status !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.name.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        emp.role.toLowerCase().includes(q) ||
        emp.phone.toLowerCase().includes(q)
      );
    });
  }, [employees, searchTerm, departmentFilter, statusFilter]);

  const summary = useMemo(() => {
    const active = employees.filter((e) => e.status === 'Ativo');
    const salesTeam = active.filter((e) => e.department === 'Vendas');
    const avgCommission =
      salesTeam.length > 0
        ? salesTeam.reduce((acc, e) => acc + e.commissionRate, 0) / salesTeam.length
        : 0;
    const totalTarget = salesTeam.reduce((acc, e) => acc + e.monthlyTarget, 0);
    return {
      totalActive: active.length,
      salesCount: salesTeam.length,
      avgCommission,
      totalTarget,
    };
  }, [employees]);

  const handleOpenNew = () => {
    setEditingEmployee(null);
    setFormData(EMPTY_FORM);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (emp: ErpEmployeeRecord) => {
    setEditingEmployee(emp);
    setFormData({
      name: emp.name,
      email: emp.email,
      phone: emp.phone,
      department: emp.department,
      role: emp.role,
      status: emp.status,
      commissionRate: String(emp.commissionRate),
      monthlyTarget: String(emp.monthlyTarget),
      bonusAmount: String(emp.bonusAmount),
      bonusRule: emp.bonusRule,
    });
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formData.name.trim();
    if (!cleanName) {
      setErrorMsg('Informe o nome completo do funcionário.');
      return;
    }

    const parsedCommission = Math.min(100, Math.max(0, Number(formData.commissionRate) || 0));
    const parsedTarget = Math.max(0, Number(formData.monthlyTarget) || 0);
    const parsedBonus = Math.max(0, Number(formData.bonusAmount) || 0);

    const emailTrimmed = formData.email.trim();
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      setErrorMsg('Informe um endereço de e-mail válido ou deixe em branco.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    const payload = {
      name: cleanName.slice(0, 200),
      email: emailTrimmed.slice(0, 254),
      phone: formData.phone.trim().slice(0, 64),
      department: formData.department,
      role: formData.role.trim().slice(0, 120),
      status: formData.status,
      commissionRate: parsedCommission,
      monthlyTarget: parsedTarget,
      bonusAmount: parsedBonus,
      bonusRule: formData.bonusRule.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingEmployee) {
        await updateDoc(doc(db, 'employees', editingEmployee.id), payload);
      } else {
        const newId = crypto.randomUUID();
        await setDoc(doc(db, 'employees', newId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      setIsModalOpen(false);
    } catch (err) {
      logErpFirestoreError(
        err,
        editingEmployee ? ErpOperationType.UPDATE : ErpOperationType.CREATE,
        editingEmployee ? `employees/${editingEmployee.id}` : 'employees'
      );
      setErrorMsg('Erro ao guardar funcionário. Verifique os campos e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (employeeId: string) => {
    try {
      await deleteDoc(doc(db, 'employees', employeeId));
      setConfirmDeleteId(null);
    } catch (err) {
      logErpFirestoreError(err, ErpOperationType.DELETE, `employees/${employeeId}`);
      setErrorMsg('Não foi possível remover o funcionário.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#3e83b8] block mb-1">
            Equipa &amp; Comissões
          </span>
          <h1 className="font-heading text-2xl font-bold text-[#16263c]">
            Funcionários &amp; Equipa de Vendas
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Registo de vendedores e colaboradores com taxa de comissão sobre facturação, meta mensal e bónus configurável.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenNew}
          className="flex items-center gap-2 bg-[#16263c] text-white px-4 py-2.5 rounded-md font-semibold text-xs uppercase tracking-wider hover:bg-[#233856] transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo Funcionário
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Funcionários Activos</span>
            <UserCheck className="w-4 h-4 text-[#3e83b8]" />
          </div>
          <div className="mt-2 text-2xl font-heading font-bold text-[#16263c] tabular-nums">
            {summary.totalActive}
          </div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Equipa de Vendas</span>
            <Award className="w-4 h-4 text-[#b94f22]" />
          </div>
          <div className="mt-2 text-2xl font-heading font-bold text-[#16263c] tabular-nums">
            {summary.salesCount}
          </div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Comissão Média (Vendas)</span>
            <Percent className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-heading font-bold text-[#16263c] tabular-nums">
            {summary.avgCommission.toFixed(1)}%
          </div>
        </div>
        <div className="bg-white rounded-lg border border-[#dfe3e6] p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Meta Mensal da Equipa</span>
            <Target className="w-4 h-4 text-[#3e83b8]" />
          </div>
          <div className="mt-2 text-lg font-heading font-bold text-[#16263c] font-mono tabular-nums truncate">
            {formatMzn(summary.totalTarget)}
          </div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white rounded-lg border border-[#dfe3e6] shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 max-w-md bg-white px-3 py-2 rounded-md border border-slate-200">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Buscar por nome, cargo, e-mail ou telefone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="flex-1 outline-none text-slate-700 bg-transparent text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="Todos">Departamento (Todos)</option>
              {EMPLOYEE_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-md border border-slate-200 bg-white text-xs text-slate-700"
            >
              <option value="Todos">Estado (Todos)</option>
              <option value="Ativo">Activo</option>
              <option value="Inativo">Inactivo</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">A carregar equipa...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">Nenhum funcionário registado ainda.</p>
            <p className="text-xs text-slate-500">
              Registe os seus vendedores para atribuir clientes no CRM, acompanhar comissões (%) e gerir bónus.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="text-[10px] uppercase text-slate-400 font-bold bg-slate-50 border-b border-slate-100">
                  <th className="px-5 py-3">Funcionário</th>
                  <th className="px-5 py-3">Departamento / Cargo</th>
                  <th className="px-5 py-3 text-right">Comissão %</th>
                  <th className="px-5 py-3 text-right">Meta Mensal</th>
                  <th className="px-5 py-3 text-right">Bónus Configurado</th>
                  <th className="px-5 py-3 text-center">Clientes (Trouxe / Carteira)</th>
                  <th className="px-5 py-3 text-center">Estado</th>
                  <th className="px-5 py-3 text-right">Acções</th>
                </tr>
              </thead>
              <tbody className="text-sm divide-y divide-slate-100">
                {filtered.map((emp) => {
                  const counts = clientCounts[emp.id] || { acquired: 0, assigned: 0 };
                  const isDeleting = confirmDeleteId === emp.id;

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#16263c]">{emp.name}</div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 mt-0.5">
                          {emp.phone && (
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Phone className="w-3 h-3" />
                              {emp.phone}
                            </span>
                          )}
                          {emp.email && (
                            <span className="inline-flex items-center gap-1">
                              <Mail className="w-3 h-3" />
                              {emp.email}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="text-xs font-bold text-[#16263c]">{emp.department}</div>
                        <div className="text-[11px] text-slate-500">{emp.role || '-'}</div>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-emerald-700 tabular-nums">
                        {emp.commissionRate.toFixed(1)}%
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {emp.monthlyTarget > 0 ? formatMzn(emp.monthlyTarget) : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="font-mono text-xs font-bold text-[#b94f22] tabular-nums">
                          {emp.bonusAmount > 0 ? formatMzn(emp.bonusAmount) : '—'}
                        </div>
                        {emp.bonusAmount > 0 && emp.bonusRule && (
                          <div className="text-[10px] text-slate-400 truncate max-w-[180px] ml-auto" title={emp.bonusRule}>
                            {emp.bonusRule}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-center font-mono text-xs text-[#16263c] tabular-nums">
                        <span className="font-bold">{counts.acquired}</span>
                        <span className="text-slate-400 mx-1">/</span>
                        <span>{counts.assigned}</span>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            emp.status === 'Ativo'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {emp.status === 'Ativo' ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(emp)}
                            className="p-1.5 rounded text-slate-400 hover:text-[#16263c] hover:bg-slate-100 cursor-pointer"
                            title="Editar funcionário"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {isDeleting ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(emp.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(emp.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Remover funcionário"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Criar / Editar Funcionário */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-xl border border-[#dfe3e6] p-6 max-w-xl w-full shadow-2xl relative my-8">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 p-1.5 rounded-md hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#3e83b8]">
                Registo de Equipa
              </span>
              <h2 className="font-heading text-xl font-bold text-[#16263c]">
                {editingEmployee ? 'Editar Funcionário' : 'Novo Funcionário / Vendedor'}
              </h2>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Nome Completo *
                  </label>
                  <input
                    required
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Ex: Carlos Nhantumbo"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#3e83b8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Departamento *
                  </label>
                  <select
                    value={formData.department}
                    onChange={(e) =>
                      setFormData({ ...formData, department: e.target.value as EmployeeDepartment })
                    }
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    {EMPLOYEE_DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Cargo / Função
                  </label>
                  <input
                    type="text"
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                    placeholder="Ex: Executivo de Vendas"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+258 84..."
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider mb-1">
                    E-mail Corporativo
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="vendedor@primewayinvest.com"
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#f7f7f3] border border-[#dfe3e6] space-y-3">
                <div className="text-xs font-bold text-[#16263c] uppercase tracking-wider">
                  Remuneração Variável (Comissão &amp; Bónus)
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Comissão (% Facturação)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={formData.commissionRate}
                      onChange={(e) => setFormData({ ...formData, commissionRate: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Meta Mensal (MZN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={formData.monthlyTarget}
                      onChange={(e) => setFormData({ ...formData, monthlyTarget: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Bónus (MZN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={formData.bonusAmount}
                      onChange={(e) => setFormData({ ...formData, bonusAmount: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Critério / Observação do Bónus
                    </label>
                    <input
                      type="text"
                      value={formData.bonusRule}
                      onChange={(e) => setFormData({ ...formData, bonusRule: e.target.value })}
                      placeholder="Ex: Bónus ao atingir 100% da meta mensal"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Estado
                    </label>
                    <select
                      value={formData.status}
                      onChange={(e) =>
                        setFormData({ ...formData, status: e.target.value as 'Ativo' | 'Inativo' })
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-md text-xs font-semibold"
                    >
                      <option value="Ativo">Activo</option>
                      <option value="Inativo">Inactivo</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-md bg-[#16263c] text-white hover:bg-[#233856] text-xs font-semibold uppercase tracking-wider disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'A guardar...' : editingEmployee ? 'Actualizar' : 'Guardar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
