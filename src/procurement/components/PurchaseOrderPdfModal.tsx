import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileCheck2,
  Loader2,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { logoBase64 } from '../../logoBase64';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import type { CommercialProposal, Supplier, SupplierContact } from '../../sourcing/types';
import type { ProcurementProject } from '../types';

export interface PoLineItem {
  id: string;
  description: string;
  hsCode: string;
  quantity: number;
  unit: string;
  unitPriceUSD: number;
  specs: string;
}

interface PurchaseOrderPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  project?: ProcurementProject | null;
  proposal?: CommercialProposal | null;
  suppliers?: Supplier[];
  contacts?: SupplierContact[];
}

function fmtUsd(val: number): string {
  return `$${(Number(val) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const PurchaseOrderPdfModal: React.FC<PurchaseOrderPdfModalProps> = ({
  isOpen,
  onClose,
  project,
  proposal,
  suppliers = [],
  contacts = [],
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const { toastSuccess, toastError } = useUiFeedback();
  const [downloading, setDownloading] = useState(false);
  const [showEditor, setShowEditor] = useState(true);

  const matchedSupplier = useMemo(() => {
    const name = (project?.supplierName || '').trim().toLowerCase();
    if (!name) return suppliers[0] || null;
    return (
      suppliers.find(
        (s) =>
          s.companyName.toLowerCase() === name ||
          s.companyName.toLowerCase().includes(name) ||
          name.includes(s.companyName.toLowerCase())
      ) || null
    );
  }, [project?.supplierName, suppliers]);

  const primaryContact = useMemo(() => {
    if (!matchedSupplier) return null;
    const list = contacts.filter((c) => c.supplierId === matchedSupplier.id);
    return list.find((c) => c.isPrimary) || list[0] || null;
  }, [matchedSupplier, contacts]);

  const [poNumber, setPoNumber] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [requiredShipDate, setRequiredShipDate] = useState('');
  const [vendorCompany, setVendorCompany] = useState('');
  const [vendorChineseName, setVendorChineseName] = useState('');
  const [vendorAddress, setVendorAddress] = useState('');
  const [vendorContact, setVendorContact] = useState('');
  const [vendorEmailOrWechat, setVendorEmailOrWechat] = useState('');
  const [incoterm, setIncoterm] = useState('FOB');
  const [loadingPort, setLoadingPort] = useState('Ningbo / Guangzhou, China');
  const [destinationPort, setDestinationPort] = useState('Port of Maputo, Mozambique');
  const [paymentTerms, setPaymentTerms] = useState(
    '30% T/T deposit upon Proforma Invoice confirmation; 70% T/T balance after passing Pre-Shipment Quality Inspection (QC) and against copy of Bill of Lading.'
  );
  const [packingInstructions, setPackingInstructions] = useState(
    'Export-standard seaworthy packaging. Each carton/pallet must display shipping mark: PRIMEWAY / MAPUTO + Carton No. + Gross/Net Weight & CBM.'
  );
  const [qcTerms, setQcTerms] = useState(
    'Seller shall notify Buyer 5 working days prior to completion for PrimeWay Pre-Shipment Inspection (photos, measurements, serial numbers & loading verification).'
  );
  const [items, setItems] = useState<PoLineItem[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const year = new Date().getFullYear();
    const refSeed = (project?.code || proposal?.proposalNumber || String(Date.now()).slice(-4))
      .replace(/^PW-(PRJ|PROP)-/i, '')
      .replace(/[^A-Z0-9-]/gi, '');
    setPoNumber(`PO-PW-${year}-${refSeed.slice(-6) || '001'}`);
    setIssueDate(new Date().toISOString().slice(0, 10));

    // Estimate target ETD (~25 days from issue date)
    const shipD = new Date();
    shipD.setDate(shipD.getDate() + 25);
    setRequiredShipDate(shipD.toISOString().slice(0, 10));

    setVendorCompany(
      matchedSupplier?.companyName ||
        project?.supplierName ||
        'China Export Supplier Co., Ltd.'
    );
    setVendorChineseName(matchedSupplier?.chineseName || '');
    setVendorAddress(
      [matchedSupplier?.city, matchedSupplier?.province, matchedSupplier?.country || 'P.R. China']
        .filter(Boolean)
        .join(', ')
    );
    setVendorContact(
      primaryContact ? `${primaryContact.name}${primaryContact.role ? ` (${primaryContact.role})` : ''}` : 'Export Sales Manager'
    );
    setVendorEmailOrWechat(
      [
        primaryContact?.email,
        primaryContact?.wechat ? `WeChat: ${primaryContact.wechat}` : '',
        primaryContact?.whatsapp ? `WhatsApp: ${primaryContact.whatsapp}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    );

    const rawIncoterm = (project?.incoterm || proposal?.incoterm || 'FOB').toUpperCase();
    setIncoterm(rawIncoterm === 'DDP' ? 'FOB' : rawIncoterm);
    setLoadingPort(project?.loadingPort || proposal?.loadingPort || 'Guangzhou / Ningbo, China');
    setDestinationPort(project?.destinationPort || proposal?.destinationPort || 'Port of Maputo, Mozambique');

    if (proposal && proposal.items.length > 0) {
      setItems(
        proposal.items.map((it, idx) => ({
          id: it.id || `line-${idx + 1}`,
          description: it.name,
          hsCode: it.hsCode || '',
          quantity: Math.max(1, Number(it.quantity) || 1),
          unit: it.unit || 'pcs',
          unitPriceUSD: Math.max(0, Number(it.unitPriceUSD) || 0),
          specs: it.description || '',
        }))
      );
    } else if (project) {
      const fobBudget = project.tasks
        .filter((t) => t.outlineLevel === 2 && t.costCategory === 'mercadoria_fob')
        .reduce((s, t) => s + (Number(t.plannedCostUSD) || 0), 0);
      setItems([
        {
          id: 'line-1',
          description: project.name,
          hsCode: '',
          quantity: 1,
          unit: 'lot',
          unitPriceUSD: Number(fobBudget.toFixed(2)),
          specs: `Ref. Project ${project.code}`,
        },
      ]);
    } else {
      setItems([
        {
          id: 'line-1',
          description: 'Commercial Goods as per Agreed Specification',
          hsCode: '',
          quantity: 1,
          unit: 'lot',
          unitPriceUSD: 0,
          specs: '',
        },
      ]);
    }
  }, [isOpen, project, proposal, matchedSupplier, primaryContact]);

  if (!isOpen) return null;

  const subtotalUSD = items.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unitPriceUSD) || 0), 0);

  const handleSelectSupplier = (supplierId: string) => {
    const sup = suppliers.find((s) => s.id === supplierId);
    if (!sup) return;
    const ctList = contacts.filter((c) => c.supplierId === sup.id);
    const ct = ctList.find((c) => c.isPrimary) || ctList[0];
    setVendorCompany(sup.companyName);
    setVendorChineseName(sup.chineseName || '');
    setVendorAddress([sup.city, sup.province, sup.country || 'P.R. China'].filter(Boolean).join(', '));
    setVendorContact(ct ? `${ct.name}${ct.role ? ` (${ct.role})` : ''}` : 'Export Sales Manager');
    setVendorEmailOrWechat(
      [ct?.email, ct?.wechat ? `WeChat: ${ct.wechat}` : '', ct?.whatsapp ? `WhatsApp: ${ct.whatsapp}` : '']
        .filter(Boolean)
        .join(' · ')
    );
  };

  const handleUpdateItem = (id: string, patch: Partial<PoLineItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}`,
        description: '',
        hsCode: '',
        quantity: 1,
        unit: 'pcs',
        unitPriceUSD: 0,
        specs: '',
      },
    ]);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return;
    setDownloading(true);
    try {
      const dataUrl = await toJpeg(sheetRef.current, {
        quality: 0.96,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pdfW = pdf.internal.pageSize.getWidth();
      const pdfH = pdf.internal.pageSize.getHeight();
      const imgProps = pdf.getImageProperties(dataUrl);
      const renderedH = (imgProps.height * pdfW) / imgProps.width;

      let heightLeft = renderedH;
      let position = 0;
      pdf.addImage(dataUrl, 'JPEG', 0, position, pdfW, renderedH);
      heightLeft -= pdfH;
      while (heightLeft > 2) {
        position -= pdfH;
        pdf.addPage();
        pdf.addImage(dataUrl, 'JPEG', 0, position, pdfW, renderedH);
        heightLeft -= pdfH;
      }

      const safeFile = poNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
      pdf.save(`${safeFile}_PrimeWay_Purchase_Order.pdf`);
      toastSuccess(`Purchase Order ${poNumber} transferida em PDF.`);
    } catch (err) {
      console.error('PO PDF export error:', err);
      toastError('Não foi possível gerar o PDF. Use o botão Imprimir para guardar como PDF.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyPlainText = async () => {
    const lines = [
      `PURCHASE ORDER: ${poNumber}`,
      `Date: ${issueDate} | Target Shipment (ETD): ${requiredShipDate || 'TBD'}`,
      `Buyer: PrimeWay Invest & Logística, SU, Lda. (Maputo, Mozambique | NUIT 401760681)`,
      `Seller: ${vendorCompany}${vendorChineseName ? ` (${vendorChineseName})` : ''}`,
      `Trade Terms: ${incoterm} ${loadingPort} -> ${destinationPort}`,
      '',
      'ORDER ITEMS:',
      ...items.map(
        (it, idx) =>
          `${idx + 1}. ${it.description}${it.hsCode ? ` [HS ${it.hsCode}]` : ''} — Qty: ${it.quantity} ${it.unit} x ${fmtUsd(it.unitPriceUSD)} = ${fmtUsd(it.quantity * it.unitPriceUSD)}`
      ),
      '',
      `TOTAL ORDER VALUE (${incoterm}): ${fmtUsd(subtotalUSD)} USD`,
      `Payment Terms: ${paymentTerms}`,
      `Packing: ${packingInstructions}`,
      `QC Inspection: ${qcTerms}`,
      '',
      'Please stamp and return the Proforma Invoice (PI) with bank coordinates and production schedule.',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toastSuccess('Texto da Purchase Order copiado em inglês para WeChat / Email.');
    } catch {
      toastError('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-slate-100 rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        {/* Modal Top Toolbar */}
        <div className="bg-[#16263c] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2.5">
            <FileCheck2 size={18} className="text-[#e88a5d]" />
            <div>
              <h3 className="text-sm font-bold leading-tight">
                Ordem de Compra Internacional — Purchase Order (EN)
              </h3>
              <p className="text-[11px] text-slate-300">
                Documento oficial em inglês para enviar ao fornecedor na China · {poNumber}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEditor((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              {showEditor ? 'Ocultar Editor' : 'Editar Campos'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPlainText()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Copy size={13} />
              <span>Copiar WeChat / Email</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer size={13} />
              <span>Imprimir</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#b94f22] hover:bg-[#9c401a] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              <span>{downloading ? 'A gerar PDF...' : 'Transferir PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Fechar"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Quick Inline Editor (No-Print) */}
          {showEditor && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 no-print">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <span className="text-xs font-bold text-[#16263c]">
                  Personalizar Dados da Purchase Order (actualiza a pré-visualização em tempo real)
                </span>
                {suppliers.length > 0 && (
                  <select
                    onChange={(e) => handleSelectSupplier(e.target.value)}
                    defaultValue=""
                    className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-700"
                  >
                    <option value="" disabled>
                      Carregar fornecedor do Sourcing...
                    </option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.companyName} ({s.city || s.country})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">PO Number</label>
                  <input
                    type="text"
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Target Shipment (ETD)</label>
                  <input
                    type="date"
                    value={requiredShipDate}
                    onChange={(e) => setRequiredShipDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Incoterm</label>
                  <select
                    value={incoterm}
                    onChange={(e) => setIncoterm(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="EXW">EXW (Ex Works)</option>
                    <option value="FOB">FOB (Free On Board)</option>
                    <option value="CIF">CIF (Cost, Insurance & Freight)</option>
                    <option value="CFR">CFR (Cost & Freight)</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Supplier Company Name</label>
                  <input
                    type="text"
                    value={vendorCompany}
                    onChange={(e) => setVendorCompany(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Chinese Name (Optional)</label>
                  <input
                    type="text"
                    value={vendorChineseName}
                    onChange={(e) => setVendorChineseName(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Supplier Contact</label>
                  <input
                    type="text"
                    value={vendorContact}
                    onChange={(e) => setVendorContact(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Port of Loading (China)</label>
                  <input
                    type="text"
                    value={loadingPort}
                    onChange={(e) => setLoadingPort(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Port of Destination</label>
                  <input
                    type="text"
                    value={destinationPort}
                    onChange={(e) => setDestinationPort(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {/* Editable PO Line Items */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Order Line Items ({items.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#16263c] cursor-pointer"
                  >
                    <Plus size={12} /> Add Line
                  </button>
                </div>
                <div className="space-y-2">
                  {items.map((it) => (
                    <div
                      key={it.id}
                      className="grid grid-cols-12 gap-2 items-center text-xs bg-slate-50 p-2 rounded-lg border border-slate-200/70"
                    >
                      <input
                        type="text"
                        value={it.description}
                        onChange={(e) => handleUpdateItem(it.id, { description: e.target.value })}
                        placeholder="Item description in English"
                        className="col-span-12 sm:col-span-4 px-2 py-1 border border-slate-200 rounded bg-white"
                      />
                      <input
                        type="text"
                        value={it.hsCode}
                        onChange={(e) => handleUpdateItem(it.id, { hsCode: e.target.value })}
                        placeholder="HS Code"
                        className="col-span-4 sm:col-span-2 px-2 py-1 border border-slate-200 rounded bg-white font-mono"
                      />
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) => handleUpdateItem(it.id, { quantity: Math.max(0, Number(e.target.value) || 0) })}
                        placeholder="Qty"
                        className="col-span-3 sm:col-span-1 px-2 py-1 border border-slate-200 rounded bg-white tabular-nums"
                      />
                      <input
                        type="text"
                        value={it.unit}
                        onChange={(e) => handleUpdateItem(it.id, { unit: e.target.value })}
                        placeholder="Unit"
                        className="col-span-3 sm:col-span-1 px-2 py-1 border border-slate-200 rounded bg-white"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={it.unitPriceUSD}
                        onChange={(e) => handleUpdateItem(it.id, { unitPriceUSD: Math.max(0, Number(e.target.value) || 0) })}
                        placeholder="Unit USD"
                        className="col-span-5 sm:col-span-2 px-2 py-1 border border-slate-200 rounded bg-white tabular-nums"
                      />
                      <div className="col-span-5 sm:col-span-1 text-right font-mono font-semibold text-slate-700 tabular-nums">
                        {fmtUsd(it.quantity * it.unitPriceUSD)}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(it.id)}
                        disabled={items.length <= 1}
                        className="col-span-2 sm:col-span-1 flex justify-end text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                        title="Remover linha"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Payment Terms (EN)</label>
                  <textarea
                    rows={2}
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Packing & Shipping Marks (EN)
                  </label>
                  <textarea
                    rows={2}
                    value={packingInstructions}
                    onChange={(e) => setPackingInstructions(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg resize-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Printable A4 Purchase Order Document */}
          <div
            ref={sheetRef}
            className="bg-white mx-auto max-w-[820px] shadow-md border border-slate-200 p-8 sm:p-10 text-slate-900 space-y-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-6 border-b-2 border-[#16263c] pb-5">
              <div className="space-y-1.5">
                <img
                  src={logoBase64}
                  alt="PrimeWay Invest & Logística"
                  className="h-11 w-auto object-contain"
                />
                <div className="text-[11px] text-slate-600 leading-relaxed pt-1">
                  <div className="font-bold text-[#16263c]">PrimeWay Invest &amp; Logística, SU, Lda.</div>
                  <div>Maputo, Republic of Mozambique · NUIT: 401760681</div>
                  <div>Email: comercial@primewayinvest.com · Global Sourcing &amp; Procurement</div>
                </div>
              </div>

              <div className="text-right space-y-1 shrink-0">
                <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#b94f22]">
                  Official Buyer Order
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[#16263c]">
                  PURCHASE ORDER
                </h1>
                <div className="text-xs font-mono font-bold text-slate-800 pt-1">{poNumber}</div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  Issue Date: {issueDate}
                  {requiredShipDate ? ` · Target ETD: ${requiredShipDate}` : ''}
                </div>
                {(project?.code || proposal?.proposalNumber) && (
                  <div className="text-[11px] text-slate-500 font-mono">
                    Ref: {[project?.code, proposal?.proposalNumber].filter(Boolean).join(' / ')}
                  </div>
                )}
              </div>
            </div>

            {/* Seller & Logistics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
              <div className="p-4 bg-slate-50 rounded-lg border border-slate-200/80 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Vendor / Seller (China)
                </div>
                <div className="font-bold text-sm text-[#16263c]">{vendorCompany}</div>
                {vendorChineseName && <div className="text-slate-600">{vendorChineseName}</div>}
                {vendorAddress && <div className="text-slate-600">{vendorAddress}</div>}
                {vendorContact && <div className="text-slate-700 pt-1">Attn: {vendorContact}</div>}
                {vendorEmailOrWechat && <div className="text-slate-500 text-[11px]">{vendorEmailOrWechat}</div>}
              </div>

              <div className="p-4 bg-slate-50 rounded-lg border border-slate-200/80 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Shipping &amp; Trade Terms
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Trade Term (Incoterm):</span>
                  <span className="font-bold text-[#16263c]">{incoterm}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Port of Loading:</span>
                  <span className="font-semibold text-slate-800 text-right">{loadingPort}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Port of Destination:</span>
                  <span className="font-semibold text-slate-800 text-right">{destinationPort}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Currency:</span>
                  <span className="font-semibold text-slate-800">USD (United States Dollars)</span>
                </div>
              </div>
            </div>

            {/* Items Table */}
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#16263c] text-white text-[11px]">
                    <th className="py-2.5 px-3 text-left font-semibold w-10">#</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Description &amp; Specifications</th>
                    <th className="py-2.5 px-3 text-left font-semibold w-24">HS Code</th>
                    <th className="py-2.5 px-3 text-right font-semibold w-20">Qty</th>
                    <th className="py-2.5 px-3 text-right font-semibold w-28">Unit Price</th>
                    <th className="py-2.5 px-3 text-right font-semibold w-32">Total (USD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((it, idx) => (
                    <tr key={it.id} className="align-top">
                      <td className="py-3 px-3 text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{it.description || '—'}</div>
                        {it.specs && <div className="text-[11px] text-slate-500 mt-0.5">{it.specs}</div>}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600">{it.hsCode || '—'}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-800">
                        {it.quantity.toLocaleString('en-US')} {it.unit}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {fmtUsd(it.unitPriceUSD)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#16263c]">
                        {fmtUsd(it.quantity * it.unitPriceUSD)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-300">
                    <td colSpan={5} className="py-3 px-3 text-right font-bold text-xs uppercase tracking-wider text-slate-700">
                      Total Order Amount ({incoterm} USD)
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-extrabold text-sm tabular-nums text-[#b94f22]">
                      {fmtUsd(subtotalUSD)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Terms & Conditions */}
            <div className="space-y-3 text-[11px] text-slate-700 border-t border-slate-200 pt-4 leading-relaxed">
              <div>
                <span className="font-bold text-[#16263c] uppercase tracking-wider text-[10px] block mb-0.5">
                  1. Payment Terms
                </span>
                <p>{paymentTerms}</p>
              </div>
              <div>
                <span className="font-bold text-[#16263c] uppercase tracking-wider text-[10px] block mb-0.5">
                  2. Packaging &amp; Shipping Marks
                </span>
                <p>{packingInstructions}</p>
              </div>
              <div>
                <span className="font-bold text-[#16263c] uppercase tracking-wider text-[10px] block mb-0.5">
                  3. Quality Control &amp; Mandatory Export Documents
                </span>
                <p>{qcTerms}</p>
                <p className="mt-1 text-slate-600">
                  Required shipping documents upon dispatch: Signed Commercial Invoice (CI), Detailed Packing List (PL with carton weights &amp; CBM), Original Bill of Lading / Telex Release (or AWB), and Certificate of Origin / Inspection Certificate where applicable.
                </p>
              </div>
            </div>

            {/* Dual Signature Block */}
            <div className="grid grid-cols-2 gap-10 pt-8 text-xs">
              <div className="border-t border-slate-400 pt-2">
                <div className="font-bold text-[#16263c]">Authorized Buyer Signature &amp; Stamp</div>
                <div className="text-[11px] text-slate-500">PrimeWay Invest &amp; Logística, SU, Lda.</div>
              </div>
              <div className="border-t border-slate-400 pt-2">
                <div className="font-bold text-[#16263c]">Confirmed &amp; Accepted by Seller</div>
                <div className="text-[11px] text-slate-500">{vendorCompany} (Company Chop &amp; Date)</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
