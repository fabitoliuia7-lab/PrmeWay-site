import React, { useEffect, useMemo, useState } from 'react';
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
import { jsPDF } from 'jspdf';
import { logoBase64 } from '../../logoBase64';
import { useUiFeedback } from '../../components/UiFeedbackContext';
import type { CommercialProposal, ProductItem, Supplier, SupplierContact } from '../../sourcing/types';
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
  products?: ProductItem[];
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
  products = [],
  suppliers = [],
  contacts = [],
}) => {
  const { toastSuccess, toastError } = useUiFeedback();
  const [downloading, setDownloading] = useState(false);
  const [showEditor, setShowEditor] = useState(true);
  const [selectedCatalogProductId, setSelectedCatalogProductId] = useState('');
  const [selectedCatalogVariantId, setSelectedCatalogVariantId] = useState('');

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

  const selectedPoCatalogProduct = useMemo(
    () => products.find((p) => p.id === selectedCatalogProductId) || null,
    [products, selectedCatalogProductId]
  );

  const handleAddFromCatalog = () => {
    if (!selectedPoCatalogProduct) return;
    const variants = selectedPoCatalogProduct.variants || [];
    const baseEnName = selectedPoCatalogProduct.nameEn?.trim() || selectedPoCatalogProduct.namePt;

    const toLine = (variant?: (typeof variants)[number]): PoLineItem => {
      const specsParts = [
        variant?.sku ? `SKU: ${variant.sku}` : '',
        variant?.spec || '',
        selectedPoCatalogProduct.material || '',
      ].filter(Boolean);
      const unitMap: Record<string, string> = {
        unidade: 'pcs',
        rolo: 'roll',
        caixa: 'box',
        metro: 'm',
        m2: 'm²',
        kg: 'kg',
        set: 'set',
        par: 'pair',
      };
      const rawUnit = selectedPoCatalogProduct.priceUnit || 'unidade';
      return {
        id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: variant ? `${baseEnName} — ${variant.label}` : baseEnName,
        hsCode: selectedPoCatalogProduct.hsCode || '',
        quantity: variant?.moq || selectedPoCatalogProduct.moq || 1,
        unit: unitMap[rawUnit] || rawUnit,
        unitPriceUSD: variant
          ? Number(variant.indicativePrice) || 0
          : Number(selectedPoCatalogProduct.indicativePrice) || 0,
        specs: specsParts.join(' · '),
      };
    };

    let added: PoLineItem[] = [];
    if (variants.length > 0) {
      if (selectedCatalogVariantId === '__ALL__') {
        added = variants.map((v) => toLine(v));
      } else {
        const chosen = variants.find((v) => v.id === selectedCatalogVariantId) || variants[0];
        added = [toLine(chosen)];
      }
    } else {
      added = [toLine()];
    }

    setItems((prev) => {
      const isPlaceholder =
        prev.length === 1 &&
        prev[0].unitPriceUSD === 0 &&
        (!prev[0].description.trim() || prev[0].description.startsWith('Commercial Goods'));
      return isPlaceholder ? added : [...prev, ...added];
    });
    setSelectedCatalogProductId('');
    setSelectedCatalogVariantId('');
  };

  const renderNonLatinLineToPng = (text: string, fontSizePt: number, colorHex: string) => {
    const scale = 4;
    const fontPx = Math.round(fontSizePt * 1.333 * scale);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const fontStack = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Heiti SC", sans-serif';
    ctx.font = `500 ${fontPx}px ${fontStack}`;
    const metrics = ctx.measureText(text);
    const pad = 4 * scale;
    canvas.width = Math.max(10, Math.ceil(metrics.width + pad * 2));
    canvas.height = Math.max(10, Math.ceil(fontPx * 1.45));
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `500 ${fontPx}px ${fontStack}`;
    ctx.fillStyle = colorHex;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, pad, canvas.height / 2);
    const widthMm = (canvas.width / scale) * 0.264583;
    const heightMm = (canvas.height / scale) * 0.264583;
    return { dataUrl: canvas.toDataURL('image/png'), widthMm, heightMm };
  };

  const hasNonLatin = (value: string) => /[^\u0000-\u00FF]/.test(value);

  const sanitizePdfText = (value: string) =>
    (value || '')
      .replace(/\u2014/g, '-')
      .replace(/\u2013/g, '-')
      .replace(/\u00B7/g, ' | ')
      .replace(/\u2022/g, ' - ')
      .replace(/[^\u0020-\u00FF\n\r\t]/g, '');

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth(); // 210mm
      const pageH = pdf.internal.pageSize.getHeight(); // 297mm
      const marginL = 15;
      const marginR = 15;
      const contentW = pageW - marginL - marginR; // 180mm
      const rightX = pageW - marginR; // 195mm
      const bottomLimit = pageH - 18;

      const NAVY: [number, number, number] = [22, 38, 60];
      const RUST: [number, number, number] = [185, 79, 34];
      const SLATE_900: [number, number, number] = [15, 23, 42];
      const SLATE_700: [number, number, number] = [51, 65, 85];
      const SLATE_500: [number, number, number] = [100, 116, 139];
      const SLATE_400: [number, number, number] = [148, 163, 184];
      const CARD_BG: [number, number, number] = [248, 250, 252];
      const BORDER: [number, number, number] = [226, 232, 240];

      let y = 15;

      const ensureSpace = (neededMm: number, onNewPage?: () => void) => {
        if (y + neededMm > bottomLimit) {
          pdf.addPage();
          y = 16;
          if (onNewPage) onNewPage();
        }
      };

      // --- HEADER ---
      const headerTopY = y;
      let leftBlockBottomY = headerTopY;

      try {
        const logoProps = pdf.getImageProperties(logoBase64);
        const logoH = 12.5;
        const logoW = Math.min(36, (logoProps.width / logoProps.height) * logoH);
        pdf.addImage(logoBase64, 'JPEG', marginL, headerTopY, logoW, logoH);
        leftBlockBottomY = headerTopY + logoH + 3.5;
      } catch {
        leftBlockBottomY = headerTopY + 2;
      }

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(...NAVY);
      pdf.text('PrimeWay Invest & Logística, SU, Lda.', marginL, leftBlockBottomY);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...SLATE_500);
      pdf.text('Maputo, Republic of Mozambique  |  NUIT: 401760681', marginL, leftBlockBottomY + 4.2);
      pdf.text('Email: comercial@primewayinvest.com  |  Global Sourcing & Procurement', marginL, leftBlockBottomY + 8.4);
      leftBlockBottomY += 11;

      // Right header metadata
      let rightBlockY = headerTopY + 3;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...RUST);
      pdf.text('OFFICIAL BUYER ORDER', rightX, rightBlockY, { align: 'right' });

      rightBlockY += 7.5;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(19);
      pdf.setTextColor(...NAVY);
      pdf.text('PURCHASE ORDER', rightX, rightBlockY, { align: 'right' });

      rightBlockY += 5.5;
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(...SLATE_900);
      pdf.text(sanitizePdfText(poNumber), rightX, rightBlockY, { align: 'right' });

      rightBlockY += 4.5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...SLATE_500);
      const dateLine = `Issue Date: ${issueDate}${requiredShipDate ? `  |  Target ETD: ${requiredShipDate}` : ''}`;
      pdf.text(dateLine, rightX, rightBlockY, { align: 'right' });

      const refParts = [project?.code, proposal?.proposalNumber].filter(Boolean);
      if (refParts.length > 0) {
        rightBlockY += 4.2;
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8);
        pdf.text(`Ref: ${sanitizePdfText(refParts.join(' / '))}`, rightX, rightBlockY, { align: 'right' });
      }

      y = Math.max(leftBlockBottomY, rightBlockY + 3.5);
      pdf.setDrawColor(...NAVY);
      pdf.setLineWidth(0.7);
      pdf.line(marginL, y, rightX, y);
      y += 6;

      // --- TWO-COLUMN INFO CARDS ---
      const cardGap = 6;
      const cardW = (contentW - cardGap) / 2; // 87mm each
      const cardPad = 4;
      const innerCardW = cardW - cardPad * 2; // 79mm

      // Pre-calculate left card content height
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      const vendorCompanyLines = pdf.splitTextToSize(sanitizePdfText(vendorCompany || '-'), innerCardW);

      const chineseImg =
        vendorChineseName.trim() && hasNonLatin(vendorChineseName)
          ? renderNonLatinLineToPng(vendorChineseName.trim(), 8.5, '#475569')
          : null;
      const latinChineseLines =
        vendorChineseName.trim() && !chineseImg
          ? pdf.splitTextToSize(sanitizePdfText(vendorChineseName.trim()), innerCardW)
          : [];

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.2);
      const vendorAddrLines = vendorAddress.trim()
        ? pdf.splitTextToSize(sanitizePdfText(vendorAddress.trim()), innerCardW)
        : [];
      const vendorContactLines = vendorContact.trim()
        ? pdf.splitTextToSize(`Attn: ${sanitizePdfText(vendorContact.trim())}`, innerCardW)
        : [];
      const vendorExtraLines = vendorEmailOrWechat.trim()
        ? pdf.splitTextToSize(sanitizePdfText(vendorEmailOrWechat.trim()), innerCardW)
        : [];

      let leftCardH = cardPad + 4.5; // header label
      leftCardH += vendorCompanyLines.length * 4.5 + 1;
      if (chineseImg) leftCardH += Math.min(5.2, chineseImg.heightMm) + 1.2;
      if (latinChineseLines.length) leftCardH += latinChineseLines.length * 3.8 + 0.8;
      if (vendorAddrLines.length) leftCardH += vendorAddrLines.length * 3.8 + 1;
      if (vendorContactLines.length) leftCardH += vendorContactLines.length * 3.8 + 1.4;
      if (vendorExtraLines.length) leftCardH += vendorExtraLines.length * 3.6 + 0.6;
      leftCardH += cardPad;

      // Pre-calculate right card rows
      const termRows: Array<{ label: string; value: string; bold?: boolean }> = [
        { label: 'Trade Term (Incoterm):', value: sanitizePdfText(incoterm), bold: true },
        { label: 'Port of Loading:', value: sanitizePdfText(loadingPort || '-') },
        { label: 'Port of Destination:', value: sanitizePdfText(destinationPort || '-') },
        { label: 'Currency:', value: 'USD (United States Dollars)' },
      ];
      const termValueMaxW = 45;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.2);
      const wrappedTermRows = termRows.map((row) => ({
        ...row,
        lines: pdf.splitTextToSize(row.value, termValueMaxW) as string[],
      }));
      let rightCardH = cardPad + 4.5;
      wrappedTermRows.forEach((row) => {
        rightCardH += Math.max(1, row.lines.length) * 4.0 + 1.4;
      });
      rightCardH += cardPad;

      const cardsH = Math.max(leftCardH, rightCardH, 32);

      // Draw both card backgrounds & borders
      pdf.setFillColor(...CARD_BG);
      pdf.setDrawColor(...BORDER);
      pdf.setLineWidth(0.3);
      pdf.roundedRect(marginL, y, cardW, cardsH, 2, 2, 'FD');
      pdf.roundedRect(marginL + cardW + cardGap, y, cardW, cardsH, 2, 2, 'FD');

      // Render Left Card
      let ly = y + cardPad + 2.5;
      const lx = marginL + cardPad;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(...SLATE_400);
      pdf.text('VENDOR / SELLER (CHINA)', lx, ly);
      ly += 4.8;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(...NAVY);
      pdf.text(vendorCompanyLines, lx, ly);
      ly += vendorCompanyLines.length * 4.5 + 0.6;

      if (chineseImg) {
        const maxW = innerCardW;
        const drawH = Math.min(4.8, chineseImg.heightMm);
        const ratio = drawH / chineseImg.heightMm;
        const drawW = Math.min(maxW, chineseImg.widthMm * ratio);
        pdf.addImage(chineseImg.dataUrl, 'PNG', lx - 0.5, ly - 3.2, drawW, drawH);
        ly += drawH + 1.2;
      } else if (latinChineseLines.length) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.2);
        pdf.setTextColor(...SLATE_700);
        pdf.text(latinChineseLines, lx, ly);
        ly += latinChineseLines.length * 3.8 + 0.8;
      }

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.2);
      if (vendorAddrLines.length) {
        pdf.setTextColor(...SLATE_700);
        pdf.text(vendorAddrLines, lx, ly);
        ly += vendorAddrLines.length * 3.8 + 1;
      }
      if (vendorContactLines.length) {
        pdf.setTextColor(...SLATE_900);
        pdf.text(vendorContactLines, lx, ly + 0.4);
        ly += vendorContactLines.length * 3.8 + 1.2;
      }
      if (vendorExtraLines.length) {
        pdf.setFontSize(7.6);
        pdf.setTextColor(...SLATE_500);
        pdf.text(vendorExtraLines, lx, ly);
      }

      // Render Right Card
      const rx = marginL + cardW + cardGap + cardPad;
      const rRightX = marginL + cardW + cardGap + cardW - cardPad;
      let ry = y + cardPad + 2.5;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(...SLATE_400);
      pdf.text('SHIPPING & TRADE TERMS', rx, ry);
      ry += 5;

      wrappedTermRows.forEach((row) => {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(...SLATE_500);
        pdf.text(row.label, rx, ry);

        pdf.setFont('helvetica', row.bold ? 'bold' : 'normal');
        pdf.setFontSize(8.2);
        pdf.setTextColor(...(row.bold ? NAVY : SLATE_900));
        row.lines.forEach((line, i) => {
          pdf.text(line, rRightX, ry + i * 3.8, { align: 'right' });
        });
        ry += Math.max(1, row.lines.length) * 4.0 + 1.4;
      });

      y += cardsH + 7;

      // --- ORDER ITEMS TABLE ---
      // Column widths summing to 180mm
      const colW = {
        idx: 10,
        desc: 74,
        hs: 24,
        qty: 20,
        unit: 25,
        total: 27,
      };
      const colX = {
        idx: marginL,
        desc: marginL + colW.idx,
        hs: marginL + colW.idx + colW.desc,
        qty: marginL + colW.idx + colW.desc + colW.hs,
        unit: marginL + colW.idx + colW.desc + colW.hs + colW.qty,
        total: marginL + colW.idx + colW.desc + colW.hs + colW.qty + colW.unit,
      };

      const drawTableHeader = () => {
        const headerH = 8.5;
        pdf.setFillColor(...NAVY);
        pdf.rect(marginL, y, contentW, headerH, 'F');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(255, 255, 255);
        const textY = y + 5.6;
        pdf.text('#', colX.idx + 3, textY);
        pdf.text('Description & Specifications', colX.desc + 2, textY);
        pdf.text('HS Code', colX.hs + 2, textY);
        pdf.text('Qty', colX.qty + colW.qty - 2, textY, { align: 'right' });
        pdf.text('Unit Price', colX.unit + colW.unit - 2, textY, { align: 'right' });
        pdf.text('Total (USD)', colX.total + colW.total - 3, textY, { align: 'right' });
        y += headerH;
      };

      drawTableHeader();

      items.forEach((it, idx) => {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        const descLines = pdf.splitTextToSize(sanitizePdfText(it.description || '-'), colW.desc - 4) as string[];
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.5);
        const specsLines = it.specs.trim()
          ? (pdf.splitTextToSize(sanitizePdfText(it.specs.trim()), colW.desc - 4) as string[])
          : [];
        const qtyStr = `${(Number(it.quantity) || 0).toLocaleString('en-US')} ${sanitizePdfText(it.unit || '')}`.trim();
        const qtyLines = pdf.splitTextToSize(qtyStr, colW.qty - 3) as string[];

        const descBlockH = descLines.length * 4.0 + (specsLines.length > 0 ? specsLines.length * 3.5 + 1.2 : 0);
        const rowH = Math.max(10.5, descBlockH + 5.5, qtyLines.length * 3.8 + 5.5);

        ensureSpace(rowH + 10, drawTableHeader);

        // Subtle zebra tint for even rows
        if (idx % 2 === 1) {
          pdf.setFillColor(252, 253, 255);
          pdf.rect(marginL, y, contentW, rowH, 'F');
        }

        // Left/right border + bottom divider
        pdf.setDrawColor(...BORDER);
        pdf.setLineWidth(0.25);
        pdf.line(marginL, y, marginL, y + rowH);
        pdf.line(rightX, y, rightX, y + rowH);
        pdf.line(marginL, y + rowH, rightX, y + rowH);

        const topTextY = y + 4.8;

        // #
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.2);
        pdf.setTextColor(...SLATE_500);
        pdf.text(String(idx + 1), colX.idx + 3, topTextY);

        // Description + specs
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(...SLATE_900);
        pdf.text(descLines, colX.desc + 2, topTextY);
        if (specsLines.length > 0) {
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(7.5);
          pdf.setTextColor(...SLATE_500);
          pdf.text(specsLines, colX.desc + 2, topTextY + descLines.length * 4.0 + 0.6);
        }

        // HS Code
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8);
        pdf.setTextColor(...SLATE_700);
        pdf.text(sanitizePdfText(it.hsCode || '-'), colX.hs + 2, topTextY);

        // Qty
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.2);
        pdf.setTextColor(...SLATE_900);
        qtyLines.forEach((qLine, qi) => {
          pdf.text(qLine, colX.qty + colW.qty - 2, topTextY + qi * 3.8, { align: 'right' });
        });

        // Unit Price
        pdf.setFont('courier', 'normal');
        pdf.setFontSize(8.2);
        pdf.setTextColor(...SLATE_900);
        pdf.text(fmtUsd(it.unitPriceUSD), colX.unit + colW.unit - 2, topTextY, { align: 'right' });

        // Line Total
        pdf.setFont('courier', 'bold');
        pdf.setFontSize(8.5);
        pdf.setTextColor(...NAVY);
        pdf.text(fmtUsd(it.quantity * it.unitPriceUSD), colX.total + colW.total - 3, topTextY, { align: 'right' });

        y += rowH;
      });

      // Table Total Footer
      const totalRowH = 10;
      ensureSpace(totalRowH + 8);
      pdf.setFillColor(...CARD_BG);
      pdf.setDrawColor(...BORDER);
      pdf.setLineWidth(0.3);
      pdf.rect(marginL, y, contentW, totalRowH, 'FD');
      pdf.setDrawColor(148, 163, 184);
      pdf.setLineWidth(0.45);
      pdf.line(marginL, y, rightX, y);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(...SLATE_700);
      pdf.text(
        `TOTAL ORDER AMOUNT (${sanitizePdfText(incoterm)} USD)`,
        colX.total - 4,
        y + 6.4,
        { align: 'right' }
      );

      pdf.setFont('courier', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(...RUST);
      pdf.text(fmtUsd(subtotalUSD), colX.total + colW.total - 3, y + 6.5, { align: 'right' });
      y += totalRowH + 8;

      // --- TERMS & CONDITIONS ---
      pdf.setDrawColor(...BORDER);
      pdf.setLineWidth(0.3);
      pdf.line(marginL, y, rightX, y);
      y += 5.5;

      const sections = [
        { title: '1. PAYMENT TERMS', paragraphs: [paymentTerms] },
        { title: '2. PACKAGING & SHIPPING MARKS', paragraphs: [packingInstructions] },
        {
          title: '3. QUALITY CONTROL & MANDATORY EXPORT DOCUMENTS',
          paragraphs: [
            qcTerms,
            'Required shipping documents upon dispatch: Signed Commercial Invoice (CI), Detailed Packing List (PL with carton weights & CBM), Original Bill of Lading / Telex Release (or AWB), and Certificate of Origin / Inspection Certificate where applicable.',
          ],
        },
      ];

      sections.forEach((sec) => {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.2);
        const wrappedParas = sec.paragraphs
          .filter((p) => p && p.trim())
          .map((p) => pdf.splitTextToSize(sanitizePdfText(p.trim()), contentW) as string[]);
        const neededH = 5.5 + wrappedParas.reduce((sum, lines) => sum + lines.length * 4.0 + 1.8, 0) + 3;
        ensureSpace(neededH);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(...NAVY);
        pdf.text(sec.title, marginL, y);
        y += 4.2;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(8.2);
        wrappedParas.forEach((lines, pi) => {
          pdf.setTextColor(...(pi === 0 ? SLATE_700 : SLATE_500));
          pdf.text(lines, marginL, y);
          y += lines.length * 4.0 + 1.8;
        });
        y += 2.5;
      });

      // --- DUAL SIGNATURE BLOCK ---
      ensureSpace(34);
      y += 14;
      const sigGap = 16;
      const sigW = (contentW - sigGap) / 2; // 82mm each
      const sig2X = marginL + sigW + sigGap;

      pdf.setDrawColor(...SLATE_400);
      pdf.setLineWidth(0.35);
      pdf.line(marginL, y, marginL + sigW, y);
      pdf.line(sig2X, y, sig2X + sigW, y);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(...NAVY);
      pdf.text('Authorized Buyer Signature & Stamp', marginL, y + 4.5);
      pdf.text('Confirmed & Accepted by Seller', sig2X, y + 4.5);

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.8);
      pdf.setTextColor(...SLATE_500);
      pdf.text('PrimeWay Invest & Logística, SU, Lda.', marginL, y + 8.8);
      const sellerSigLines = pdf.splitTextToSize(
        `${sanitizePdfText(vendorCompany)} (Company Chop & Date)`,
        sigW
      ) as string[];
      pdf.text(sellerSigLines, sig2X, y + 8.8);

      // --- PAGE FOOTERS ---
      const totalPages = pdf.getNumberOfPages();
      for (let p = 1; p <= totalPages; p++) {
        pdf.setPage(p);
        pdf.setDrawColor(...BORDER);
        pdf.setLineWidth(0.2);
        pdf.line(marginL, pageH - 12.5, rightX, pageH - 12.5);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.2);
        pdf.setTextColor(...SLATE_400);
        pdf.text(
          `PrimeWay Invest & Logística, SU, Lda.  |  Official Purchase Order ${sanitizePdfText(poNumber)}`,
          marginL,
          pageH - 8.5
        );
        pdf.text(`Page ${p} of ${totalPages}`, rightX, pageH - 8.5, { align: 'right' });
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
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:static print:bg-white print:p-0 print:block">
      <div className="bg-slate-100 rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 print:bg-white print:rounded-none print:shadow-none print:border-0 print:max-w-none print:max-h-none print:overflow-visible">
        {/* Modal Top Toolbar */}
        <div className="bg-[#16263c] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0 no-print print:hidden">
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

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 print:p-0 print:overflow-visible">
          {/* Quick Inline Editor (No-Print) */}
          {showEditor && (
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4 no-print print:hidden">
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Order Line Items ({items.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {products.length > 0 && (
                      <>
                        <select
                          value={selectedCatalogProductId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            setSelectedCatalogProductId(pid);
                            const prod = products.find((p) => p.id === pid);
                            setSelectedCatalogVariantId(prod?.variants?.[0]?.id || '');
                          }}
                          className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-slate-50 text-slate-700 max-w-[200px]"
                        >
                          <option value="">Add from Catalog...</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nameEn || p.namePt}
                              {p.variants && p.variants.length > 0 ? ` [${p.variants.length} var.]` : ''}
                            </option>
                          ))}
                        </select>
                        {selectedPoCatalogProduct && (selectedPoCatalogProduct.variants?.length || 0) > 0 && (
                          <select
                            value={selectedCatalogVariantId}
                            onChange={(e) => setSelectedCatalogVariantId(e.target.value)}
                            className="px-2 py-1 text-xs border border-amber-300 rounded-md bg-amber-50/70 text-slate-800 max-w-[200px]"
                          >
                            {(selectedPoCatalogProduct.variants || []).map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label} (${Number(v.indicativePrice).toFixed(2)})
                              </option>
                            ))}
                            {(selectedPoCatalogProduct.variants?.length || 0) > 1 && (
                              <option value="__ALL__">
                                + All {selectedPoCatalogProduct.variants?.length} variants
                              </option>
                            )}
                          </select>
                        )}
                        {selectedPoCatalogProduct && (
                          <button
                            type="button"
                            onClick={handleAddFromCatalog}
                            className="px-2.5 py-1 rounded-md bg-[#16263c] hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Insert
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#16263c] cursor-pointer whitespace-nowrap"
                    >
                      <Plus size={12} /> Add Blank Line
                    </button>
                  </div>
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
            className="bg-white mx-auto max-w-[820px] shadow-md border border-slate-200 p-8 sm:p-10 text-slate-900 space-y-6 print:shadow-none print:border-0 print:max-w-none print:p-4"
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
