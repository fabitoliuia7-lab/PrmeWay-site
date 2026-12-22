import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Building2, 
  Package, 
  ClipboardList, 
  FileText, 
  Scale, 
  FolderDown, 
  Users, 
  Settings as SettingsIcon, 
  LayoutDashboard, 
  ArrowLeft,
  Cloud,
  CloudOff,
  RefreshCw,
  Lock,
  FileCheck2,
  FolderKanban
} from 'lucide-react';
import { 
  Supplier, 
  SupplierContact, 
  ProductItem, 
  ProductVariant,
  ProductSupplierRelation, 
  SourcingOrder, 
  Quotation, 
  CatalogDocument, 
  SourcingClient, 
  CrmClientSummary,
  SourcingSettings,
  CommercialProposal
} from './types';
import { 
  loadSourcingData, 
  saveSourcingData, 
  resetToDefaultSeed,
  loadSourcingFromFirestore,
  loadCrmClientsForSourcing,
  syncCrmClientsIntoSourcing,
  persistClientWithCrmSync,
  persistSupplierAndContacts,
  removeSupplierFromFirestore,
  persistProduct,
  removeProductFromFirestore,
  persistRelation,
  removeRelationFromFirestore,
  persistOrder,
  removeOrderFromFirestore,
  persistQuotation,
  removeQuotationFromFirestore,
  persistDocument,
  removeDocumentFromFirestore,
  persistProposal,
  removeProposalFromFirestore,
  removeClientFromFirestore,
  persistSourcingSettings,
  resetSourcingFirestoreToSeed,
} from './storage';
import { generateNextId } from './idGenerator';
import { calculateProposalTotals } from './utils/proposalCalc';
import { DashboardView } from './components/DashboardView';
import { SuppliersView } from './components/SuppliersView';
import { ProductsView } from './components/ProductsView';
import { OrdersView } from './components/OrdersView';
import { QuotationsView } from './components/QuotationsView';
import { ProposalCompareView } from './components/ProposalCompareView';
import { ProposalsView } from './components/ProposalsView';
import { CatalogsDocumentsView } from './components/CatalogsDocumentsView';
import { ClientsView } from './components/ClientsView';
import { SettingsView } from './components/SettingsView';
import { CommercialProposalModal } from './components/CommercialProposalModal';
import { ProcurementProjectsView } from '../procurement/components/ProcurementProjectsView';
import type { ProcurementProject } from '../procurement/types';
import {
  deleteProcurementProjectFromFirestore,
  loadLocalProcurementProjects,
  loadProcurementProjectsFromFirestore,
  saveLocalProcurementProjects,
  saveProcurementProjectToFirestore,
} from '../procurement/storage';
import { createProcurementProjectFromProposal } from '../procurement/templates';
import './sourcing-ui.css';

export interface SourcingModuleProps {
  onBackToCalculator: () => void;
  onInjectIntoCalculator: (data: {
    productName: string;
    fobPriceUSD: number;
    quantity: number;
    weightKg: number;
    cbm: number;
    hsCode?: string;
    customsDutyRate?: number;
    surtaxRate?: number;
    vatRate?: number;
    iceRate?: number;
    freightEstimateUSD?: number;
    supplierName?: string;
    imageUrl?: string;
  }) => void;
  isAdmin?: boolean;
  isAuthReady?: boolean;
  isAuthenticated?: boolean;
  onOpenLogin?: () => void;
  onOpenCrmClient?: (crmClientId?: string) => void;
  onOpenErpSale?: (saleId?: string) => void;
  initialTab?: string;
  initialProjectId?: string | null;
  onConsumeInitialProjectId?: () => void;
  pendingSimulatorProject?: ProcurementProject | null;
  onConsumePendingSimulatorProject?: () => void;
}

export const SourcingModule: React.FC<SourcingModuleProps> = ({
  onBackToCalculator,
  onInjectIntoCalculator,
  isAdmin = false,
  isAuthReady = false,
  isAuthenticated = false,
  onOpenLogin,
  onOpenCrmClient,
  onOpenErpSale,
  initialTab,
  initialProjectId,
  onConsumeInitialProjectId,
  pendingSimulatorProject,
  onConsumePendingSimulatorProject,
}) => {
  // Navigation
  const [activeTab, setActiveTab] = useState<string>(initialTab || 'dashboard');
  const [compareOrderId, setCompareOrderId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Data State
  const [data, setData] = useState(() => loadSourcingData());
  const dataRef = useRef(data);
  dataRef.current = data;

  const [crmClients, setCrmClients] = useState<CrmClientSummary[]>([]);
  const crmClientsRef = useRef(crmClients);
  crmClientsRef.current = crmClients;
  const [crmSyncMessage, setCrmSyncMessage] = useState<string | null>(null);
  const [isSyncingCrm, setIsSyncingCrm] = useState(false);

  // Procurement Projects State (CPM/PERT Execution Layer)
  const [procurementProjects, setProcurementProjects] = useState<ProcurementProject[]>(() =>
    loadLocalProcurementProjects()
  );
  const procurementProjectsRef = useRef(procurementProjects);
  procurementProjectsRef.current = procurementProjects;
  const [initialProjectIdToOpen, setInitialProjectIdToOpen] = useState<string | null>(
    initialProjectId || null
  );

  useEffect(() => {
    if (initialProjectId) {
      setInitialProjectIdToOpen(initialProjectId);
      setActiveTab('projetos');
      onConsumeInitialProjectId?.();
    }
  }, [initialProjectId, onConsumeInitialProjectId]);

  useEffect(() => {
    if (pendingSimulatorProject) {
      setProcurementProjects((prev) => {
        const exists = prev.some((p) => p.id === pendingSimulatorProject.id);
        return exists ? prev : [pendingSimulatorProject, ...prev];
      });
      setInitialProjectIdToOpen(pendingSimulatorProject.id);
      setActiveTab('projetos');
      onConsumePendingSimulatorProject?.();
    }
  }, [pendingSimulatorProject, onConsumePendingSimulatorProject]);

  const [cloudStatus, setCloudStatus] = useState<'idle' | 'loading' | 'saving' | 'synced' | 'error'>('idle');
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Keep local offline cache mirrored whenever state changes
  useEffect(() => {
    saveSourcingData(data);
  }, [data]);

  useEffect(() => {
    saveLocalProcurementProjects(procurementProjects);
  }, [procurementProjects]);

  const syncFromCloud = useCallback(async () => {
    if (!isAuthReady || !isAdmin) return;
    setCloudStatus('loading');
    setCloudError(null);
    try {
      const [{ store, crmClients: loadedCrm }, loadedProjects] = await Promise.all([
        loadSourcingFromFirestore(),
        loadProcurementProjectsFromFirestore(),
      ]);
      setData(store);
      setCrmClients(loadedCrm);
      setProcurementProjects(loadedProjects);
      setCloudStatus('synced');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao sincronizar Sourcing com a nuvem.';
      setCloudError(message);
      setCloudStatus('error');
    }
  }, [isAuthReady, isAdmin]);

  useEffect(() => {
    if (isAuthReady && isAdmin) {
      void syncFromCloud();
    } else if (isAuthReady && !isAdmin) {
      setCloudStatus('idle');
      setCloudError(null);
    }
  }, [isAuthReady, isAdmin, syncFromCloud]);

  const runCloudMutation = async (fn: () => Promise<void>) => {
    if (!isAdmin) return;
    setCloudStatus('saving');
    setCloudError(null);
    try {
      await fn();
      setCloudStatus('synced');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao guardar alteração na nuvem.';
      setCloudError(message);
      setCloudStatus('error');
    }
  };

  // Commercial Proposal Modal State
  const [proposalModal, setProposalModal] = useState<{
    isOpen: boolean;
    order: SourcingOrder | null;
    quote: Quotation | null;
  }>({
    isOpen: false,
    order: null,
    quote: null
  });
  const [draftProposalToEdit, setDraftProposalToEdit] = useState<CommercialProposal | null>(null);

  // --- Handlers: Suppliers ---
  const handleSaveSupplier = (supplier: Supplier, contacts: SupplierContact[]) => {
    const previousContactsForSupplier = dataRef.current.contacts
      .filter(c => c.supplierId === supplier.id)
      .map(c => c.id);
    const nextContactIds = new Set(contacts.map(c => c.id));
    const removedContactIds = previousContactsForSupplier.filter(id => !nextContactIds.has(id));

    setData(prev => {
      const existsIndex = prev.suppliers.findIndex(s => s.id === supplier.id);
      const newSuppliers = [...prev.suppliers];
      if (existsIndex >= 0) {
        newSuppliers[existsIndex] = supplier;
      } else {
        newSuppliers.unshift(supplier);
      }

      const otherContacts = prev.contacts.filter(c => c.supplierId !== supplier.id);
      const newContacts = [...otherContacts, ...contacts];

      return {
        ...prev,
        suppliers: newSuppliers,
        contacts: newContacts
      };
    });

    void runCloudMutation(() => persistSupplierAndContacts(supplier, contacts, removedContactIds));
  };

  const handleDeleteSupplier = (supplierId: string) => {
    const contactIds = dataRef.current.contacts.filter(c => c.supplierId === supplierId).map(c => c.id);
    const relationIds = dataRef.current.relations.filter(r => r.supplierId === supplierId).map(r => r.id);

    setData(prev => ({
      ...prev,
      suppliers: prev.suppliers.filter(s => s.id !== supplierId),
      contacts: prev.contacts.filter(c => c.supplierId !== supplierId),
      relations: prev.relations.filter(r => r.supplierId !== supplierId)
    }));

    void runCloudMutation(() => removeSupplierFromFirestore(supplierId, contactIds, relationIds));
  };

  // --- Handlers: Products ---
  const handleSaveProduct = (product: ProductItem) => {
    setData(prev => {
      const existsIndex = prev.products.findIndex(p => p.id === product.id);
      const newProducts = [...prev.products];
      if (existsIndex >= 0) {
        newProducts[existsIndex] = product;
      } else {
        newProducts.unshift(product);
      }
      return { ...prev, products: newProducts };
    });

    void runCloudMutation(() => persistProduct(product));
  };

  const handleDeleteProduct = (productId: string) => {
    const relationIds = dataRef.current.relations.filter(r => r.productId === productId).map(r => r.id);

    setData(prev => ({
      ...prev,
      products: prev.products.filter(p => p.id !== productId),
      relations: prev.relations.filter(r => r.productId !== productId)
    }));

    void runCloudMutation(() => removeProductFromFirestore(productId, relationIds));
  };

  // --- Handlers: Product-Supplier Relations ---
  const handleSaveRelation = (relation: ProductSupplierRelation) => {
    setData(prev => {
      const existsIndex = prev.relations.findIndex(r => r.id === relation.id);
      const newRelations = [...prev.relations];
      if (existsIndex >= 0) {
        newRelations[existsIndex] = relation;
      } else {
        newRelations.unshift(relation);
      }
      return { ...prev, relations: newRelations };
    });

    void runCloudMutation(() => persistRelation(relation));
  };

  const handleDeleteRelation = (relationId: string) => {
    setData(prev => ({
      ...prev,
      relations: prev.relations.filter(r => r.id !== relationId)
    }));

    void runCloudMutation(() => removeRelationFromFirestore(relationId));
  };

  // --- Handlers: Orders ---
  const handleSaveOrder = (order: SourcingOrder) => {
    setData(prev => {
      const existsIndex = prev.orders.findIndex(o => o.id === order.id);
      const newOrders = [...prev.orders];
      if (existsIndex >= 0) {
        newOrders[existsIndex] = order;
      } else {
        newOrders.unshift(order);
      }
      return { ...prev, orders: newOrders };
    });

    void runCloudMutation(() => persistOrder(order));
  };

  const handleDeleteOrder = (orderId: string) => {
    setData(prev => ({
      ...prev,
      orders: prev.orders.filter(o => o.id !== orderId)
    }));

    void runCloudMutation(() => removeOrderFromFirestore(orderId));
  };

  // --- Handlers: Quotations ---
  const handleSaveQuote = (quote: Quotation) => {
    setData(prev => {
      const existsIndex = prev.quotes.findIndex(q => q.id === quote.id);
      const newQuotes = [...prev.quotes];
      if (existsIndex >= 0) {
        newQuotes[existsIndex] = quote;
      } else {
        newQuotes.unshift(quote);
      }
      return { ...prev, quotes: newQuotes };
    });

    void runCloudMutation(() => persistQuotation(quote));
  };

  const handleDeleteQuote = (quoteId: string) => {
    setData(prev => ({
      ...prev,
      quotes: prev.quotes.filter(q => q.id !== quoteId)
    }));

    void runCloudMutation(() => removeQuotationFromFirestore(quoteId));
  };

  // --- Handlers: Documents ---
  const handleSaveDocument = (docItem: CatalogDocument) => {
    setData(prev => {
      const existsIndex = prev.documents.findIndex(d => d.id === docItem.id);
      const newDocs = [...prev.documents];
      if (existsIndex >= 0) {
        newDocs[existsIndex] = docItem;
      } else {
        newDocs.unshift(docItem);
      }
      return { ...prev, documents: newDocs };
    });

    void runCloudMutation(() => persistDocument(docItem));
  };

  const handleDeleteDocument = (docId: string) => {
    setData(prev => ({
      ...prev,
      documents: prev.documents.filter(d => d.id !== docId)
    }));

    void runCloudMutation(() => removeDocumentFromFirestore(docId));
  };

  // --- Handlers: Commercial Proposals ---
  const handleSaveProposal = (proposal: CommercialProposal) => {
    setData(prev => {
      const list = prev.proposals || [];
      const existsIndex = list.findIndex(p => p.id === proposal.id);
      const next = [...list];
      if (existsIndex >= 0) {
        next[existsIndex] = proposal;
      } else {
        next.unshift(proposal);
      }
      return { ...prev, proposals: next };
    });

    void runCloudMutation(async () => {
      await persistProposal(proposal);
    });
  };

  const handleDeleteProposal = (proposalId: string) => {
    setData(prev => ({
      ...prev,
      proposals: (prev.proposals || []).filter(p => p.id !== proposalId)
    }));

    void runCloudMutation(() => removeProposalFromFirestore(proposalId));
  };

  const handlePromoteQuoteToMultiProductProposal = () => {
    if (!proposalModal.order || !proposalModal.quote) return;
    const order = proposalModal.order;
    const quote = proposalModal.quote;
    const product = data.products.find(p => p.id === quote.productId);
    const client = data.clients.find(c => c.id === order.clientId);

    const usdRate = data.settings.exchangeRates.USD_MZN || data.settings.exchangeRates.USD_TO_MZN || 64;
    const cnyRate = data.settings.exchangeRates.USD_CNY || data.settings.exchangeRates.USD_TO_CNY || 7.23;
    let unitPriceUSD = quote.unitPrice || 0;
    if (quote.currency === 'CNY') unitPriceUSD = Number((unitPriceUSD / cnyRate).toFixed(2));
    else if (quote.currency === 'MZN') unitPriceUSD = Number((unitPriceUSD / usdRate).toFixed(2));

    const qty = quote.quotedQuantity ?? quote.quantity ?? order.quantity ?? 1;
    const freightUSD = quote.estimatedFreightUSD ?? quote.estimatedFreight ?? 0;
    const insuranceUSD = quote.estimatedInsuranceUSD ?? quote.estimatedInsurance ?? 0;

    const draftItem = {
      id: `ITEM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      productId: product?.id,
      name: product?.namePt || order.requestedProduct,
      description: product?.description || order.description || '',
      hsCode: product?.hsCode || '',
      unit: product?.priceUnit || 'unidade',
      quantity: qty,
      unitPriceUSD,
      cbmUnit: product?.dimensions?.cbmUnit || 0.05,
      weightKg: product?.weightKg || 1,
      customsDutyRate: product?.customsDutyRate ?? 20,
      surtaxRate: product?.surtaxRate ?? 0,
      iceRate: product?.iceRate ?? 0,
      vatRate: product?.vatRate ?? 16,
    };

    const totals = calculateProposalTotals({
      items: [draftItem],
      freightUSD,
      insuranceUSD,
      serviceFeeUSD: 0,
      localClearanceUSD: 0,
      exchangeRateUsdMzn: usdRate,
      includeCustomsTaxes: true,
    });

    const nextId = generateNextId('PROP', data.proposals || []);
    const numSeq = nextId.replace('PROP-', '');
    const now = new Date().toISOString();
    const validity = new Date();
    validity.setDate(validity.getDate() + 15);

    const promoted: CommercialProposal = {
      id: nextId,
      proposalNumber: `PW-PROP-${new Date().getFullYear()}-${numSeq}`,
      title: `Proposta ${order.requestedProduct} (${order.id})`,
      status: 'rascunho',
      clientId: client?.id,
      crmClientId: client?.crmClientId || null,
      clientName: client?.name || '',
      clientCompany: client?.company || client?.name || 'Cliente',
      clientNuit: client?.nuit || '',
      clientEmail: client?.email || '',
      clientPhone: client?.phone || '',
      clientCity: client?.city || 'Maputo',
      incoterm: quote.incoterm || 'CIF',
      loadingPort: quote.loadingPort || 'Guangzhou',
      destinationPort: quote.destinationPort || order.mozambiqueDestination || 'Porto de Maputo (CFM)',
      exchangeRateUsdMzn: usdRate,
      freightUSD,
      insuranceUSD,
      serviceFeeUSD: 0,
      localClearanceUSD: 0,
      includeCustomsTaxes: true,
      paymentTerms: quote.paymentTerms || '50% na adjudicação, 50% antes do embarque',
      validityDate: quote.validityDate || quote.validUntil || validity.toISOString().slice(0, 10),
      deliveryEstimateDays: quote.estimatedDeliveryDays || 45,
      notes: quote.notes || '',
      items: totals.items,
      subtotalMerchandiseUSD: totals.subtotalMerchandiseUSD,
      totalCifUSD: totals.totalCifUSD,
      totalCustomsTaxesUSD: totals.totalCustomsTaxesUSD,
      grandTotalUSD: totals.grandTotalUSD,
      grandTotalMZN: totals.grandTotalMZN,
      totalCbm: totals.totalCbm,
      totalWeightKg: totals.totalWeightKg,
      createdBy: 'PrimeWay Admin',
      createdAt: now,
      updatedAt: now,
    };

    setProposalModal({ isOpen: false, order: null, quote: null });
    setDraftProposalToEdit(promoted);
    setActiveTab('propostas');
  };

  // --- Handlers: Clients (Bi-directional CRM Sync) ---
  const handleSaveClient = (client: SourcingClient) => {
    setData(prev => {
      const existsIndex = prev.clients.findIndex(c => c.id === client.id);
      const newClients = [...prev.clients];
      if (existsIndex >= 0) {
        newClients[existsIndex] = client;
      } else {
        newClients.unshift(client);
      }
      return { ...prev, clients: newClients };
    });

    if (!isAdmin) return;

    void runCloudMutation(async () => {
      const result = await persistClientWithCrmSync(client, crmClientsRef.current);
      setData(prev => ({
        ...prev,
        clients: prev.clients.map(c => (c.id === result.sourcingClient.id ? result.sourcingClient : c)),
      }));
      setCrmClients(prev => {
        const idx = prev.findIndex(c => c.id === result.crmClient.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = result.crmClient;
          return next;
        }
        return [result.crmClient, ...prev];
      });
      setCrmSyncMessage(
        result.createdInCrm
          ? `Cliente ${result.sourcingClient.company} guardado e criado automaticamente no CRM.`
          : `Cliente ${result.sourcingClient.company} actualizado e sincronizado com o CRM.`
      );
    });
  };

  const handleSyncSingleClientToCrm = async (client: SourcingClient) => {
    if (!isAdmin) return;
    setIsSyncingCrm(true);
    setCrmSyncMessage(null);
    try {
      await runCloudMutation(async () => {
        const result = await persistClientWithCrmSync(client, crmClientsRef.current);
        setData(prev => ({
          ...prev,
          clients: prev.clients.map(c => (c.id === result.sourcingClient.id ? result.sourcingClient : c)),
        }));
        setCrmClients(prev => {
          const idx = prev.findIndex(c => c.id === result.crmClient.id);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = result.crmClient;
            return next;
          }
          return [result.crmClient, ...prev];
        });
        setCrmSyncMessage(
          result.createdInCrm
            ? `Cliente ${result.sourcingClient.company} enviado para o CRM com sucesso.`
            : `Cliente ${result.sourcingClient.company} vinculado ao registo existente no CRM.`
        );
      });
    } finally {
      setIsSyncingCrm(false);
    }
  };

  const handleSyncWithCrm = async () => {
    if (!isAdmin) return;
    setIsSyncingCrm(true);
    setCrmSyncMessage(null);
    try {
      const latestCrm = await loadCrmClientsForSourcing();
      const synced = await syncCrmClientsIntoSourcing(dataRef.current.clients, latestCrm);
      setData(prev => ({ ...prev, clients: synced.clients }));
      setCrmClients(synced.crmClients);
      if (synced.importedCount > 0 || synced.linkedCount > 0) {
        setCrmSyncMessage(
          `Sincronização CRM concluída: ${synced.importedCount} importado(s) do CRM e ${synced.linkedCount} vínculo(s) actualizado(s).`
        );
      } else {
        setCrmSyncMessage(`Clientes já estão sincronizados com o CRM (${synced.crmClients.length} no CRM).`);
      }
    } finally {
      setIsSyncingCrm(false);
    }
  };

  const handleDeleteClient = (clientId: string) => {
    setData(prev => ({
      ...prev,
      clients: prev.clients.filter(c => c.id !== clientId)
    }));

    void runCloudMutation(() => removeClientFromFirestore(clientId));
  };

  // --- Handlers: Settings & Reset ---
  const handleSaveSettings = (settings: SourcingSettings) => {
    setData(prev => ({ ...prev, settings, config: settings }));
    void runCloudMutation(() => persistSourcingSettings(settings));
  };

  const handleResetSeedData = () => {
    const previous = dataRef.current;
    const fresh = resetToDefaultSeed();
    setData(fresh);
    if (isAdmin) {
      void runCloudMutation(async () => {
        await resetSourcingFirestoreToSeed(previous);
      });
    }
  };

  // --- Calculator State Injection Actions ---
  const handleSendProductToCalculator = (
    product: ProductItem,
    relation?: ProductSupplierRelation,
    variant?: ProductVariant
  ) => {
    let priceUSD = 10;
    let supplierName: string | undefined = undefined;
    const cnyRate = data.settings.exchangeRates.USD_CNY || data.settings.exchangeRates.USD_TO_CNY || 7.23;
    const mznRate = data.settings.exchangeRates.USD_MZN || data.settings.exchangeRates.USD_TO_MZN || 64;

    if (variant && variant.indicativePrice > 0) {
      const curr = variant.currency || product.currency || 'USD';
      if (curr === 'CNY') {
        priceUSD = Number((variant.indicativePrice / cnyRate).toFixed(2));
      } else if (curr === 'MZN') {
        priceUSD = Number((variant.indicativePrice / mznRate).toFixed(2));
      } else {
        priceUSD = variant.indicativePrice;
      }
      if (product.defaultSupplierId) {
        const supp = data.suppliers.find(s => s.id === product.defaultSupplierId);
        supplierName = supp?.companyName;
      }
    } else if (relation) {
      if (relation.currency === 'USD') {
        priceUSD = relation.indicativePrice;
      } else if (relation.currency === 'CNY') {
        priceUSD = Number((relation.indicativePrice / cnyRate).toFixed(2));
      } else if (relation.currency === 'MZN') {
        priceUSD = Number((relation.indicativePrice / mznRate).toFixed(2));
      }
      const supp = data.suppliers.find(s => s.id === relation.supplierId);
      supplierName = supp?.companyName;
    } else if (product.indicativePrice && product.indicativePrice > 0) {
      if (product.currency === 'CNY') {
        priceUSD = Number((product.indicativePrice / cnyRate).toFixed(2));
      } else if (product.currency === 'MZN') {
        priceUSD = Number((product.indicativePrice / mznRate).toFixed(2));
      } else {
        priceUSD = product.indicativePrice;
      }
      if (product.defaultSupplierId) {
        const supp = data.suppliers.find(s => s.id === product.defaultSupplierId);
        supplierName = supp?.companyName;
      }
    }

    const productImage = product.images && product.images.length > 0 && product.images[0] !== '/IMG-20260215-WA0003.jpg' && product.images[0].trim() !== ''
      ? product.images[0]
      : undefined;

    onInjectIntoCalculator({
      productName: variant ? `${product.namePt} — ${variant.label}` : product.namePt,
      fobPriceUSD: priceUSD,
      quantity: variant?.moq || relation?.moq || product.moq || 10,
      weightKg: (variant?.weightKg && variant.weightKg > 0 ? variant.weightKg : product.weightKg) || 1,
      cbm: (variant?.cbmUnit && variant.cbmUnit > 0 ? variant.cbmUnit : product.dimensions?.cbmUnit) || 0.05,
      hsCode: product.hsCode,
      customsDutyRate: product.customsDutyRate,
      surtaxRate: product.surtaxRate,
      vatRate: product.vatRate,
      iceRate: product.iceRate,
      supplierName,
      imageUrl: productImage
    });
  };

  const handleSendQuoteToCalculator = (quote: Quotation) => {
    const product = data.products.find(p => p.id === quote.productId);
    const supplier = data.suppliers.find(s => s.id === quote.supplierId);

    let priceUSD = quote.unitPrice;
    if (quote.currency === 'CNY') {
      const rate = data.settings.exchangeRates.USD_TO_CNY || 7.23;
      priceUSD = Number((quote.unitPrice / rate).toFixed(2));
    } else if (quote.currency === 'MZN') {
      const rate = data.settings.exchangeRates.USD_TO_MZN || 64;
      priceUSD = Number((quote.unitPrice / rate).toFixed(2));
    }

    const productImage = product && product.images && product.images.length > 0 && product.images[0] !== '/IMG-20260215-WA0003.jpg' && product.images[0].trim() !== ''
      ? product.images[0]
      : undefined;

    onInjectIntoCalculator({
      productName: product ? product.namePt : `Item Cotado (${quote.id})`,
      fobPriceUSD: priceUSD,
      quantity: quote.quotedQuantity || quote.quantity || 1,
      weightKg: product?.weightKg || 5,
      cbm: product?.dimensions?.cbmUnit || 0.1,
      hsCode: product?.hsCode,
      customsDutyRate: product?.customsDutyRate,
      surtaxRate: product?.surtaxRate,
      vatRate: product?.vatRate,
      iceRate: product?.iceRate,
      freightEstimateUSD: quote.estimatedFreightUSD,
      supplierName: supplier?.companyName,
      imageUrl: productImage
    });
  };

  // --- Handlers: Procurement Projects ---
  const handleSaveProcurementProject = (project: ProcurementProject) => {
    setProcurementProjects(prev => {
      const idx = prev.findIndex(p => p.id === project.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = project;
        return next;
      }
      return [project, ...prev];
    });
    void runCloudMutation(async () => {
      await saveProcurementProjectToFirestore(project);
    });
  };

  const handleDeleteProcurementProject = (projectId: string) => {
    setProcurementProjects(prev => prev.filter(p => p.id !== projectId));
    void runCloudMutation(async () => {
      await deleteProcurementProjectFromFirestore(projectId);
    });
  };

  const handleOpenOrCreateProjectFromProposal = (proposal: CommercialProposal) => {
    const existing = procurementProjectsRef.current.find(p => p.proposalId === proposal.id);
    if (existing) {
      setInitialProjectIdToOpen(existing.id);
      setActiveTab('projetos');
      return;
    }

    const id = `PRJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const year = new Date().getFullYear();
    const seq = procurementProjectsRef.current.length + 1;
    const code = `PW-PRJ-${year}-${String(seq).padStart(3, '0')}`;
    const modality = (proposal.totalCbm || 0) >= 15 ? 'maritimo_fcl' : 'grupagem_lcl';

    const created = createProcurementProjectFromProposal({
      id,
      code,
      proposal,
      modality,
    });

    handleSaveProcurementProject(created);
    setInitialProjectIdToOpen(created.id);
    setActiveTab('projetos');
  };

  const projectsByProposalId = procurementProjects.reduce<Record<string, string>>((acc, p) => {
    if (p.proposalId) acc[p.proposalId] = p.id;
    return acc;
  }, {});

  // Nav Items
  const navItems = [
    { id: 'dashboard', label: 'Painel', icon: LayoutDashboard },
    { id: 'fornecedores', label: 'Fornecedores', icon: Building2, count: data.suppliers.length },
    { id: 'produtos', label: 'Produtos', icon: Package, count: data.products.length },
    { id: 'pedidos', label: 'Pedidos', icon: ClipboardList, count: data.orders.length },
    { id: 'cotacoes', label: 'Cotações', icon: FileText, count: data.quotes.length },
    { id: 'comparacao', label: 'Comparar', icon: Scale },
    { id: 'propostas', label: 'Propostas', icon: FileCheck2, count: (data.proposals || []).length },
    { id: 'projetos', label: 'Projectos', icon: FolderKanban, count: procurementProjects.length },
    { id: 'documentos', label: 'Documentos', icon: FolderDown, count: data.documents.length },
    { id: 'clientes', label: 'Clientes', icon: Users, count: data.clients.length },
    { id: 'configuracoes', label: 'Definições', icon: SettingsIcon }
  ];

  return (
    <div className="pw-sourcing min-h-screen bg-slate-50/50 pb-20">
      {/* Sourcing Sub-Toolbar (CorporateHeader remains active above) */}
      <div className="bg-[#16263c] text-white border-b border-slate-700/60 sticky top-0 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3 py-2">
            <div className="flex items-center gap-2 min-w-0 flex-1 overflow-x-auto scrollbar-none text-xs font-medium">
              <button
                type="button"
                onClick={onBackToCalculator}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Voltar para a Calculadora Principal"
              >
                <ArrowLeft size={14} />
                <span>Calculadora</span>
              </button>

              <div className="h-5 w-px bg-white/15 shrink-0 mx-1" />

              {navItems.map(item => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      setActiveTab(item.id);
                      if (item.id !== 'comparacao') setCompareOrderId(undefined);
                    }}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#b94f22] text-white font-semibold shadow-sm'
                        : 'text-slate-300 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Icon size={14} className={isActive ? 'text-white' : 'text-slate-400'} />
                    <span>{item.label}</span>
                    {item.count !== undefined && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${
                          isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center shrink-0">
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => void syncFromCloud()}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    cloudStatus === 'error'
                      ? 'bg-red-500/20 text-red-200 border border-red-400/40'
                      : cloudStatus === 'loading' || cloudStatus === 'saving'
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                        : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30'
                  }`}
                  title="Sincronização em nuvem (Firestore)"
                >
                  {cloudStatus === 'loading' || cloudStatus === 'saving' ? (
                    <RefreshCw size={12} className="animate-spin" />
                  ) : cloudStatus === 'error' ? (
                    <CloudOff size={12} />
                  ) : (
                    <Cloud size={12} />
                  )}
                  <span className="hidden md:inline">
                    {cloudStatus === 'loading'
                      ? 'A carregar...'
                      : cloudStatus === 'saving'
                        ? 'A guardar...'
                        : cloudStatus === 'error'
                          ? 'Erro nuvem'
                          : 'Sincronizado'}
                  </span>
                </button>
              ) : (
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white/10 text-slate-200 whitespace-nowrap">
                  <Lock size={12} />
                  <span className="hidden md:inline">Modo local</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Sourcing Content Area */}
      <main id="conteudo-principal" tabIndex={-1} className="pw-sourcing__main max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {isAuthReady && !isAdmin && (
          <div className="mb-5 p-4 rounded-xl border border-amber-200 bg-amber-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-950">
            <div>
              <strong className="font-bold">Aviso de persistência:</strong>{' '}
              {isAuthenticated
                ? 'Apenas contas de Administrador sincronizam os dados de Sourcing na base de dados em nuvem (Firestore). Alterações aqui ficam apenas temporárias neste navegador.'
                : 'Está no modo de demonstração local. Inicie sessão como Administrador para gravar permanentemente fornecedores, produtos e pedidos na nuvem.'}
            </div>
            {!isAuthenticated && onOpenLogin && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="shrink-0 px-3.5 py-2 rounded-lg bg-[#1A284F] text-white font-bold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Iniciar Sessão
              </button>
            )}
          </div>
        )}

        {cloudStatus === 'error' && cloudError && (
          <div className="mb-5 p-4 rounded-xl border border-red-200 bg-red-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-red-900">
            <div>
              <strong className="font-bold">Falha ao sincronizar com a base de dados:</strong>{' '}
              <span>Verifique a sua ligação ou permissões de administrador antes de continuar.</span>
            </div>
            <button
              type="button"
              onClick={() => void syncFromCloud()}
              className="shrink-0 px-3.5 py-1.5 rounded-lg bg-red-700 text-white font-bold hover:bg-red-800 transition-colors cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            suppliers={data.suppliers}
            products={data.products}
            orders={data.orders}
            quotes={data.quotes}
            proposals={data.proposals}
            procurementProjects={procurementProjects}
            clients={data.clients}
            onNavigateTab={(tab, orderId) => {
              if (tab === 'calculadora') {
                onBackToCalculator();
              } else {
                if (tab === 'comparacao') setCompareOrderId(orderId);
                setActiveTab(tab);
              }
            }}
            onOpenProject={(projectId) => {
              setInitialProjectIdToOpen(projectId);
              setActiveTab('projetos');
            }}
            onOpenNewOrder={() => setActiveTab('pedidos')}
            onOpenNewSupplier={() => setActiveTab('fornecedores')}
            onOpenNewProduct={() => setActiveTab('produtos')}
            onSendProductToCalculator={prod => handleSendProductToCalculator(prod)}
          />
        )}

        {activeTab === 'fornecedores' && (
          <SuppliersView
            suppliers={data.suppliers}
            contacts={data.contacts}
            onSaveSupplier={handleSaveSupplier}
            onDeleteSupplier={handleDeleteSupplier}
          />
        )}

        {activeTab === 'produtos' && (
          <ProductsView
            products={data.products}
            suppliers={data.suppliers}
            relations={data.relations}
            categories={data.settings.productCategories}
            defaultPorts={data.settings.defaultChinesePorts || data.settings.defaultLoadingPorts}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onSaveRelation={handleSaveRelation}
            onDeleteRelation={handleDeleteRelation}
            onSendToCalculator={handleSendProductToCalculator}
          />
        )}

        {activeTab === 'pedidos' && (
          <OrdersView
            orders={data.orders}
            clients={data.clients}
            products={data.products}
            destinations={data.settings.mozambiqueDestinations}
            onSaveOrder={handleSaveOrder}
            onDeleteOrder={handleDeleteOrder}
            onOpenCrmClient={onOpenCrmClient}
            onNavigateToQuotes={orderId => {
              setCompareOrderId(orderId);
              setActiveTab('comparacao');
            }}
          />
        )}

        {activeTab === 'cotacoes' && (
          <QuotationsView
            quotes={data.quotes}
            orders={data.orders}
            suppliers={data.suppliers}
            products={data.products}
            defaultPorts={data.settings.defaultChinesePorts || data.settings.defaultLoadingPorts}
            destinations={data.settings.mozambiqueDestinations}
            onSaveQuote={handleSaveQuote}
            onDeleteQuote={handleDeleteQuote}
            onSendQuoteToCalculator={handleSendQuoteToCalculator}
            onNavigateToCompare={orderId => {
              setCompareOrderId(orderId);
              setActiveTab('comparacao');
            }}
          />
        )}

        {activeTab === 'comparacao' && (
          <ProposalCompareView
            orders={data.orders}
            quotes={data.quotes}
            suppliers={data.suppliers}
            products={data.products}
            clients={data.clients}
            preselectedOrderId={compareOrderId}
            onSendQuoteToCalculator={handleSendQuoteToCalculator}
            onOpenCommercialProposalModal={(order, quote) => {
              setProposalModal({
                isOpen: true,
                order,
                quote
              });
            }}
          />
        )}

        {activeTab === 'propostas' && (
          <ProposalsView
            proposals={data.proposals || []}
            products={data.products}
            relations={data.relations}
            clients={data.clients}
            crmClients={crmClients}
            suppliers={data.suppliers}
            contacts={data.contacts}
            settings={data.settings}
            onSaveProposal={handleSaveProposal}
            onDeleteProposal={handleDeleteProposal}
            onOpenCrmClient={onOpenCrmClient}
            initialDraftProposal={draftProposalToEdit}
            onConsumeInitialDraft={() => setDraftProposalToEdit(null)}
            projectsByProposalId={projectsByProposalId}
            onOpenOrCreateProject={handleOpenOrCreateProjectFromProposal}
          />
        )}

        {activeTab === 'projetos' && (
          <ProcurementProjectsView
            projects={procurementProjects}
            proposals={data.proposals || []}
            products={data.products}
            clients={data.clients}
            suppliers={data.suppliers}
            contacts={data.contacts}
            defaultExchangeRate={data.settings.exchangeRates.USD_MZN || data.settings.exchangeRates.USD_TO_MZN || 64}
            initialProjectId={initialProjectIdToOpen}
            onConsumeInitialProjectId={() => setInitialProjectIdToOpen(null)}
            onOpenErpSale={onOpenErpSale}
            onSaveProject={handleSaveProcurementProject}
            onDeleteProject={handleDeleteProcurementProject}
          />
        )}

        {activeTab === 'documentos' && (
          <CatalogsDocumentsView
            documents={data.documents}
            suppliers={data.suppliers}
            products={data.products}
            onSaveDocument={handleSaveDocument}
            onDeleteDocument={handleDeleteDocument}
          />
        )}

        {activeTab === 'clientes' && (
          <ClientsView
            clients={data.clients}
            crmClients={crmClients}
            isAdmin={isAdmin}
            isSyncingCrm={isSyncingCrm}
            crmSyncMessage={crmSyncMessage}
            onDismissSyncMessage={() => setCrmSyncMessage(null)}
            onSaveClient={handleSaveClient}
            onDeleteClient={handleDeleteClient}
            onSyncClientToCrm={handleSyncSingleClientToCrm}
            onSyncWithCrm={handleSyncWithCrm}
            onOpenCrmClient={onOpenCrmClient}
          />
        )}

        {activeTab === 'configuracoes' && (
          <SettingsView
            settings={data.settings}
            onSaveSettings={handleSaveSettings}
            onResetSeedData={handleResetSeedData}
          />
        )}
      </main>

      {/* Commercial Proposal Printable Modal */}
      {proposalModal.isOpen && proposalModal.order && proposalModal.quote && (
        <CommercialProposalModal
          isOpen={proposalModal.isOpen}
          order={proposalModal.order}
          quote={proposalModal.quote}
          supplier={data.suppliers.find(s => s.id === proposalModal.quote?.supplierId)}
          product={data.products.find(p => p.id === proposalModal.quote?.productId)}
          client={data.clients.find(c => c.id === proposalModal.order?.clientId)}
          settings={data.settings}
          onClose={() => setProposalModal({ isOpen: false, order: null, quote: null })}
          onSaveToHistory={handlePromoteQuoteToMultiProductProposal}
        />
      )}
    </div>
  );
};
