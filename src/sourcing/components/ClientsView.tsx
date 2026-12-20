import React, { useState, useMemo } from 'react';
import {
  Users,
  Plus,
  Search,
  Phone,
  Mail,
  MapPin,
  Edit3,
  Trash2,
  X,
  RefreshCw,
  Link2,
  ExternalLink,
  CheckCircle2,
  UploadCloud,
} from 'lucide-react';
import { SourcingClient, CrmClientSummary } from '../types';
import { generateNextId } from '../idGenerator';

interface ClientsViewProps {
  clients: SourcingClient[];
  crmClients?: CrmClientSummary[];
  isAdmin?: boolean;
  isSyncingCrm?: boolean;
  crmSyncMessage?: string | null;
  onDismissSyncMessage?: () => void;
  onSaveClient: (client: SourcingClient) => void;
  onDeleteClient: (clientId: string) => void;
  onSyncClientToCrm?: (client: SourcingClient) => Promise<void> | void;
  onSyncWithCrm?: () => Promise<void> | void;
  onOpenCrmClient?: (crmClientId?: string) => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  clients,
  crmClients = [],
  isAdmin = false,
  isSyncingCrm = false,
  crmSyncMessage = null,
  onDismissSyncMessage,
  onSaveClient,
  onDeleteClient,
  onSyncClientToCrm,
  onSyncWithCrm,
  onOpenCrmClient,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [crmFilter, setCrmFilter] = useState<'todos' | 'linked' | 'unlinked'>('todos');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<SourcingClient | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [formData, setFormData] = useState<Partial<SourcingClient>>({
    name: '',
    company: '',
    nuit: '',
    phone: '',
    email: '',
    city: 'Maputo',
    address: '',
    notes: '',
    crmClientId: '',
  });

  const linkedCount = useMemo(
    () => clients.filter(c => Boolean(c.crmClientId)).length,
    [clients]
  );

  const filteredClients = useMemo(() => {
    return clients.filter(c => {
      if (crmFilter === 'linked' && !c.crmClientId) return false;
      if (crmFilter === 'unlinked' && c.crmClientId) return false;

      const search = searchTerm.toLowerCase();
      if (!search) return true;
      return (
        c.id.toLowerCase().includes(search) ||
        c.name.toLowerCase().includes(search) ||
        c.company.toLowerCase().includes(search) ||
        c.city.toLowerCase().includes(search) ||
        c.nuit.toLowerCase().includes(search) ||
        c.email.toLowerCase().includes(search) ||
        c.phone.toLowerCase().includes(search)
      );
    });
  }, [clients, searchTerm, crmFilter]);

  const handleOpenNew = () => {
    const nextId = generateNextId('CLI', clients);
    setEditingClient(null);
    setFormError(null);
    setFormData({
      id: nextId,
      name: '',
      company: '',
      nuit: '',
      phone: '',
      email: '',
      city: 'Maputo',
      address: '',
      notes: '',
      crmClientId: '',
      createdAt: new Date().toISOString(),
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (client: SourcingClient) => {
    setEditingClient(client);
    setFormError(null);
    setFormData({ ...client });
    setIsModalOpen(true);
  };

  const handleSelectExistingCrmClient = (crmId: string) => {
    if (!crmId) {
      setFormData(prev => ({ ...prev, crmClientId: '' }));
      return;
    }
    const found = crmClients.find(c => c.id === crmId);
    if (!found) return;

    setFormData(prev => ({
      ...prev,
      crmClientId: found.id,
      name: found.name || prev.name || '',
      company: found.company || found.name || prev.company || '',
      email: found.email || prev.email || '',
      phone: found.phone || prev.phone || '',
      nuit: found.nuit || prev.nuit || '',
      city: found.city || prev.city || 'Maputo',
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim() && !formData.company?.trim()) {
      setFormError('Preencha o nome do cliente ou da empresa.');
      return;
    }

    const saved: SourcingClient = {
      id: formData.id || generateNextId('CLI', clients),
      name: (formData.name || formData.company || 'Cliente').trim(),
      company: (formData.company || formData.name || '').trim(),
      nuit: (formData.nuit || '').trim(),
      phone: (formData.phone || '').trim(),
      email: (formData.email || '').trim(),
      city: (formData.city || 'Maputo').trim(),
      address: (formData.address || '').trim(),
      notes: (formData.notes || '').trim(),
      crmClientId: formData.crmClientId ? formData.crmClientId.trim() : undefined,
      createdAt: formData.createdAt || new Date().toISOString(),
    };

    onSaveClient(saved);
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-heading font-extrabold text-2xl text-slate-900 tracking-tight flex items-center gap-2">
            <Users className="text-corp-blue" size={26} />
            Clientes em Moçambique
          </h2>
          <p className="text-xs text-slate-500">
            Base integrada com o ERP CRM ({linkedCount}/{clients.length} vinculados) para pedidos de sourcing, propostas e facturação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {isAdmin && onSyncWithCrm && (
            <button
              type="button"
              disabled={isSyncingCrm}
              onClick={() => void onSyncWithCrm()}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#16263c] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              title="Puxar clientes recentes do ERP CRM e actualizar vínculos"
            >
              <RefreshCw size={14} className={isSyncingCrm ? 'animate-spin text-[#3e83b8]' : 'text-[#3e83b8]'} />
              Sincronizar CRM
            </button>
          )}
          {onOpenCrmClient && (
            <button
              type="button"
              onClick={() => onOpenCrmClient()}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              <ExternalLink size={14} className="text-slate-500" />
              Abrir ERP CRM
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenNew}
            className="btn-modern-primary flex items-center gap-2 text-xs font-bold uppercase tracking-wider !py-2.5 px-4 cursor-pointer"
          >
            <Plus size={16} /> Novo Cliente
          </button>
        </div>
      </div>

      {/* Sync Feedback Banner */}
      {crmSyncMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            <span>{crmSyncMessage}</span>
          </div>
          {onDismissSyncMessage && (
            <button
              type="button"
              onClick={onDismissSyncMessage}
              className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {/* Search & Filter */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Pesquisar por CLI-0001, empresa, contacto, NUIT ou cidade..."
            className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-corp-blue"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setCrmFilter('todos')}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              crmFilter === 'todos'
                ? 'bg-[#16263c] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Todos ({clients.length})
          </button>
          <button
            type="button"
            onClick={() => setCrmFilter('linked')}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              crmFilter === 'linked'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            CRM ({linkedCount})
          </button>
          <button
            type="button"
            onClick={() => setCrmFilter('unlinked')}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
              crmFilter === 'unlinked'
                ? 'bg-amber-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Sem vínculo ({clients.length - linkedCount})
          </button>
        </div>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredClients.length === 0 ? (
          <div className="col-span-full py-16 text-center bg-white rounded-2xl border border-slate-200 text-slate-400">
            Nenhum cliente encontrado.
          </div>
        ) : (
          filteredClients.map(c => {
            const isDeleting = confirmDeleteId === c.id;
            const crmRecord = c.crmClientId
              ? crmClients.find(crm => crm.id === c.crmClientId)
              : undefined;

            return (
              <div
                key={c.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:shadow-md transition-all space-y-3 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-xs font-bold bg-blue-50 text-corp-blue px-2 py-0.5 rounded border border-blue-100">
                        {c.id}
                      </span>
                      {c.crmClientId ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <Link2 size={10} />
                          CRM{crmRecord?.status ? ` · ${crmRecord.status}` : ''}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                          Apenas Sourcing
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(c)}
                        className="p-1 text-slate-400 hover:text-corp-blue rounded-lg cursor-pointer"
                        title="Editar"
                      >
                        <Edit3 size={14} />
                      </button>
                      {isDeleting ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteClient(c.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(c.id)}
                          className="p-1 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                          title="Remover"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="font-bold text-base text-slate-900">{c.company}</h3>
                  <p className="text-xs text-slate-500 font-medium">Contacto: {c.name}</p>

                  <div className="space-y-1.5 pt-3 text-xs text-slate-600">
                    {c.nuit && (
                      <div className="flex items-center gap-2">
                        <span className="text-slate-400">NUIT:</span>
                        <strong className="font-mono text-slate-800">{c.nuit}</strong>
                      </div>
                    )}
                    {c.city && (
                      <div className="flex items-center gap-1.5">
                        <MapPin size={13} className="text-corp-orange" />
                        <span>{c.city}</span>
                      </div>
                    )}
                    {c.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone size={13} className="text-slate-400" />
                        <a href={`tel:${c.phone}`} className="hover:underline font-mono">
                          {c.phone}
                        </a>
                      </div>
                    )}
                    {c.email && (
                      <div className="flex items-center gap-1.5">
                        <Mail size={13} className="text-slate-400" />
                        <a href={`mailto:${c.email}`} className="hover:underline truncate">
                          {c.email}
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  {c.notes && (
                    <p className="text-[11px] text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-100 italic">
                      {c.notes}
                    </p>
                  )}

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    {c.crmClientId ? (
                      onOpenCrmClient ? (
                        <button
                          type="button"
                          onClick={() => onOpenCrmClient(c.crmClientId)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#16263c] hover:text-[#3e83b8] transition-colors cursor-pointer"
                        >
                          <ExternalLink size={12} />
                          Ver Ficha no CRM
                        </button>
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          Sincronizado com ERP CRM
                        </span>
                      )
                    ) : isAdmin && onSyncClientToCrm ? (
                      <button
                        type="button"
                        disabled={isSyncingCrm}
                        onClick={() => void onSyncClientToCrm(c)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#b94f22] hover:text-[#9c411b] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <UploadCloud size={13} />
                        Enviar / Vincular ao CRM
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Registo local</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl relative my-8">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="absolute top-5 right-5 text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-corp-blue text-white flex items-center justify-center shadow-md">
                <Users size={24} />
              </div>
              <div>
                <h3 className="font-heading font-bold text-xl text-slate-900 uppercase tracking-tight">
                  {editingClient ? `Editar Cliente (${formData.id})` : 'Novo Cliente em Moçambique'}
                </h3>
                <p className="text-xs text-slate-500">
                  Sincronizado automaticamente com o ERP CRM para propostas e facturação.
                </p>
              </div>
            </div>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              {crmClients.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <label className="block text-[11px] font-bold text-[#16263c] uppercase tracking-wider flex items-center gap-1.5">
                    <Link2 size={13} className="text-[#3e83b8]" />
                    Vincular a Cliente do ERP CRM
                  </label>
                  <select
                    value={formData.crmClientId || ''}
                    onChange={e => handleSelectExistingCrmClient(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white text-slate-700"
                  >
                    <option value="">Criar automaticamente novo cliente no CRM</option>
                    {crmClients.map(crm => (
                      <option key={crm.id} value={crm.id}>
                        {crm.company ? `${crm.company} — ${crm.name}` : crm.name}
                        {crm.status ? ` (${crm.status})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nome da Empresa / Razão Social *</label>
                <input
                  type="text"
                  required
                  value={formData.company}
                  onChange={e => setFormData({ ...formData, company: e.target.value })}
                  placeholder="Ex: Construções Delta Lda"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pessoa de Contacto</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    placeholder="Ex: João Tembe"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">NUIT</label>
                  <input
                    type="text"
                    value={formData.nuit}
                    onChange={e => setFormData({ ...formData, nuit: e.target.value })}
                    placeholder="Ex: 400123987"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone / WhatsApp</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+258 84 000 0000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                    placeholder="compras@empresa.co.mz"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cidade</label>
                  <input
                    type="text"
                    value={formData.city}
                    onChange={e => setFormData({ ...formData, city: e.target.value })}
                    placeholder="Maputo, Beira, Nampula..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Endereço Físico</label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={e => setFormData({ ...formData, address: e.target.value })}
                    placeholder="Av. 24 de Julho, 123"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações Internas</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={e => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Histórico de pagamentos, perfil de carga preferencial..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              {isAdmin && (
                <p className="text-[11px] text-slate-500 bg-blue-50/60 border border-blue-100 rounded-lg px-3 py-2">
                  Ao guardar, este cliente será automaticamente sincronizado na base do ERP CRM.
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-semibold text-xs cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-modern-primary !py-2.5 px-6 text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  {editingClient ? 'Actualizar e Sincronizar' : 'Guardar e Sincronizar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
