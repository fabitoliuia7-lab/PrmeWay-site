import {
  AccountItem,
  BankAccountItem,
  CompanyProfile,
  FinancialReportsData,
  IncomeStatementData,
  PayableInvoiceItem,
  ReceivableInvoiceItem,
  formatCurrencyDisplay,
} from './types';
import { addMoney, subtractMoney } from './financialEngine';
import { HANDBOOK_CHAPTERS, OPERATOR_CHECKLIST } from '../handbook/handbookContent';

function csvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '').replace(/"/g, '""');
  return `"${raw}"`;
}

export function buildTrialBalanceCsv(
  company: CompanyProfile,
  accounts: AccountItem[],
  emissionDate: string = new Date().toISOString().slice(0, 10)
): string {
  const rows: string[] = [];
  rows.push(['ENTIDADE', company.name].map(csvCell).join(','));
  rows.push(['NUIT', company.nuit].map(csvCell).join(','));
  rows.push(['SECTOR', company.sector].map(csvCell).join(','));
  rows.push(['SEDE', company.location].map(csvCell).join(','));
  rows.push(['RELATÓRIO', 'Balancete Geral de Verificação (PGC-NIRF Moçambique)'].map(csvCell).join(','));
  rows.push(['DATA_EMISSÃO', emissionDate].map(csvCell).join(','));
  rows.push('');
  rows.push(
    ['Código PGC', 'Designação da Conta', 'Natureza', 'Total Débitos (MZN)', 'Total Créditos (MZN)', 'Saldo Líquido (MZN)']
      .map(csvCell)
      .join(',')
  );

  let totalDebits = '0.0000';
  let totalCredits = '0.0000';
  for (const acc of accounts) {
    totalDebits = addMoney(totalDebits, acc.debitTotal);
    totalCredits = addMoney(totalCredits, acc.creditTotal);
    rows.push(
      [acc.code, acc.name, acc.accountType, acc.debitTotal, acc.creditTotal, acc.netBalance]
        .map(csvCell)
        .join(',')
    );
  }
  rows.push(['TOTAL', 'Totais de Controlo do Balancete', '', totalDebits, totalCredits, '0.0000'].map(csvCell).join(','));

  return '\uFEFF' + rows.join('\r\n');
}

export function buildDreCsv(
  company: CompanyProfile,
  reports: FinancialReportsData,
  basis: 'ACCRUAL' | 'CASH' = 'ACCRUAL',
  emissionDate: string = new Date().toISOString().slice(0, 10)
): string {
  const activeDre: IncomeStatementData =
    basis === 'ACCRUAL' ? reports.accrualIncomeStatement : reports.cashIncomeStatement;

  const rows: string[] = [];
  rows.push(['ENTIDADE', company.name].map(csvCell).join(','));
  rows.push(['NUIT', company.nuit].map(csvCell).join(','));
  rows.push(['REGIME', basis === 'ACCRUAL' ? 'Acréscimo (PGC-NIRF)' : 'Caixa (Tesouraria)'].map(csvCell).join(','));
  rows.push(['DATA_EMISSÃO', emissionDate].map(csvCell).join(','));
  rows.push('');
  rows.push(['Secção', 'Código Conta', 'Rubrica Contabilística', 'Montante (MZN)'].map(csvCell).join(','));

  for (const rev of activeDre.revenueItems) {
    rows.push(['RENDIMENTOS', rev.code, rev.name, rev.amount].map(csvCell).join(','));
  }
  rows.push(['TOTAL_RENDIMENTOS', '', 'Total de Rendimentos Operacionais', activeDre.totalRevenue].map(csvCell).join(','));

  for (const exp of activeDre.expenseItems) {
    rows.push(['GASTOS', exp.code, exp.name, `-${exp.amount}`].map(csvCell).join(','));
  }
  rows.push(['TOTAL_GASTOS', '', 'Total de Gastos Operacionais', `-${activeDre.totalExpense}`].map(csvCell).join(','));
  rows.push(['RESULTADO_LÍQUIDO', '', 'Resultado Líquido do Período (DRE)', activeDre.netIncome].map(csvCell).join(','));

  return '\uFEFF' + rows.join('\r\n');
}

function toPdfLiteral(text: string): string {
  const normalized = text
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[\r\n]+/g, ' ');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 40 || code === 41 || code === 92) {
      out += '\\' + normalized[i];
    } else if (code >= 32 && code <= 126) {
      out += normalized[i];
    } else if (code >= 160 && code <= 255) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return `(${out})`;
}

export interface PdfReportLine {
  kind: 'SECTION' | 'TABLE_HEADER' | 'ROW' | 'TOTAL' | 'SPACER' | 'SIGNATURE';
  col1?: string;
  col2?: string;
  col3?: string;
  col4?: string;
  col5?: string;
}

export function buildStatutoryPdfBytes(params: {
  company: CompanyProfile;
  reportTitle: string;
  reportSubtitle: string;
  emissionDate: string;
  lines: PdfReportLine[];
  columnsMode: 'DRE' | 'BALANCETE';
}): Uint8Array {
  const { company, reportTitle, reportSubtitle, emissionDate, lines, columnsMode } = params;
  const streamOps: string[] = [];

  streamOps.push('0.086 0.149 0.235 rg');
  streamOps.push('36 742 523 68 re f');

  streamOps.push('1 1 1 rg');
  streamOps.push('BT /F2 8 Tf 48 794 Td ' + toPdfLiteral('REPUBLICA DE MOCAMBIQUE  |  CONFORMIDADE FISCAL PGC-NIRF (DECRETO N.º 70/2009)') + ' Tj ET');
  streamOps.push('BT /F2 14 Tf 48 775 Td ' + toPdfLiteral(company.name.toUpperCase()) + ' Tj ET');
  streamOps.push(
    'BT /F2 9 Tf 48 756 Td ' +
      toPdfLiteral(`NUIT: ${company.nuit}   |   Sede: ${company.location}   |   Sector: ${company.sector}   |   Moeda: MZN`) +
      ' Tj ET'
  );

  streamOps.push('0.968 0.968 0.953 rg');
  streamOps.push('36 694 523 42 re f');
  streamOps.push('0.875 0.890 0.902 RG 0.7 w 36 694 523 42 re S');
  streamOps.push('0.086 0.149 0.235 rg');
  streamOps.push('BT /F2 11 Tf 48 719 Td ' + toPdfLiteral(reportTitle) + ' Tj ET');
  streamOps.push('0.28 0.33 0.41 rg');
  streamOps.push(
    'BT /F1 8.5 Tf 48 704 Td ' +
      toPdfLiteral(`${reportSubtitle}   |   Data de Emissão: ${emissionDate}`) +
      ' Tj ET'
  );

  let y = 674;
  for (const line of lines) {
    if (y < 75) break;
    if (line.kind === 'SPACER') {
      y -= 8;
      continue;
    }
    if (line.kind === 'SECTION') {
      streamOps.push('0.93 0.95 0.97 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('0.086 0.149 0.235 rg');
      streamOps.push(`BT /F2 8.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
      y -= 18;
      continue;
    }
    if (line.kind === 'TABLE_HEADER') {
      streamOps.push('0.086 0.149 0.235 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('1 1 1 rg');
      if (columnsMode === 'BALANCETE') {
        streamOps.push(`BT /F2 7.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || 'Código') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 82 ${y} Td ` + toPdfLiteral(line.col2 || 'Designação da Conta (PGC-NIRF)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || 'Débito (MZN)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || 'Crédito (MZN)') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || 'Saldo (MZN)') + ' Tj ET');
      } else {
        streamOps.push(`BT /F2 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || 'Código') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 90 ${y} Td ` + toPdfLiteral(line.col2 || 'Rubrica Contabilística (PGC-NIRF)') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || 'Valor (MZN)') + ' Tj ET');
      }
      y -= 18;
      continue;
    }
    if (line.kind === 'ROW') {
      streamOps.push('0.88 0.91 0.94 RG 0.4 w');
      streamOps.push(`36 ${y - 4} 523 0.1 re S`);
      streamOps.push('0.12 0.16 0.23 rg');
      if (columnsMode === 'BALANCETE') {
        const desc = (line.col2 || '').slice(0, 48);
        streamOps.push(`BT /F1 7.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 82 ${y} Td ` + toPdfLiteral(desc) + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
        streamOps.push(`BT /F1 7.5 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || '') + ' Tj ET');
        streamOps.push(`BT /F2 7.5 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || '') + ' Tj ET');
      } else {
        const desc = (line.col2 || '').slice(0, 68);
        streamOps.push(`BT /F1 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F1 8 Tf 90 ${y} Td ` + toPdfLiteral(desc) + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
      }
      y -= 14;
      continue;
    }
    if (line.kind === 'TOTAL') {
      streamOps.push('0.94 0.96 0.98 rg');
      streamOps.push(`36 ${y - 4} 523 16 re f`);
      streamOps.push('0.086 0.149 0.235 RG 0.8 w');
      streamOps.push(`36 ${y + 12} 523 0.1 re S`);
      streamOps.push('0.086 0.149 0.235 rg');
      if (columnsMode === 'BALANCETE') {
        streamOps.push(`BT /F2 8 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 82 ${y} Td ` + toPdfLiteral(line.col2 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 315 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 400 ${y} Td ` + toPdfLiteral(line.col4 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8 Tf 485 ${y} Td ` + toPdfLiteral(line.col5 || '') + ' Tj ET');
      } else {
        streamOps.push(`BT /F2 8.5 Tf 42 ${y} Td ` + toPdfLiteral(line.col1 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8.5 Tf 90 ${y} Td ` + toPdfLiteral(line.col2 || '') + ' Tj ET');
        streamOps.push(`BT /F2 8.5 Tf 455 ${y} Td ` + toPdfLiteral(line.col3 || '') + ' Tj ET');
      }
      y -= 18;
      continue;
    }
    if (line.kind === 'SIGNATURE') {
      y -= 12;
      streamOps.push('0.45 0.50 0.58 RG 0.6 w');
      streamOps.push(`48 ${y} 200 0.1 re S`);
      streamOps.push(`330 ${y} 200 0.1 re S`);
      streamOps.push('0.28 0.33 0.41 rg');
      streamOps.push(`BT /F1 7.5 Tf 48 ${y - 11} Td ` + toPdfLiteral(`A Administração — ${company.shortName}`) + ' Tj ET');
      streamOps.push(`BT /F1 7.5 Tf 330 ${y - 11} Td ` + toPdfLiteral(`Contabilista Certificado (OCAM) — NUIT: ${company.nuit}`) + ' Tj ET');
      y -= 24;
    }
  }

  streamOps.push('0.45 0.50 0.58 rg');
  streamOps.push(
    'BT /F1 7.5 Tf 36 32 Td ' +
      toPdfLiteral(`Documento processado electronicamente — ${company.name} (NUIT: ${company.nuit}) · ${company.location}`) +
      ' Tj ET'
  );

  const contentStream = streamOps.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /MediaBox [0 0 595 842] /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdfString = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdfString.length);
    pdfString += obj;
  }

  const xrefStart = pdfString.length;
  pdfString += `xref\n0 ${objects.length + 1}\n`;
  pdfString += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfString += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfString += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(pdfString.length);
  for (let i = 0; i < pdfString.length; i++) {
    bytes[i] = pdfString.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function buildTrialBalancePdfBytes(
  company: CompanyProfile,
  accounts: AccountItem[],
  emissionDate: string = new Date().toISOString().slice(0, 10)
): Uint8Array {
  let totalDebits = '0.0000';
  let totalCredits = '0.0000';
  for (const acc of accounts) {
    totalDebits = addMoney(totalDebits, acc.debitTotal);
    totalCredits = addMoney(totalCredits, acc.creditTotal);
  }
  const isBalanced = totalDebits === totalCredits;

  const lines: PdfReportLine[] = [
    {
      kind: 'TABLE_HEADER',
      col1: 'Código',
      col2: 'Designação da Conta (PGC-NIRF)',
      col3: 'Débito (MZN)',
      col4: 'Crédito (MZN)',
      col5: 'Saldo (MZN)',
    },
  ];

  for (const acc of accounts) {
    lines.push({
      kind: 'ROW',
      col1: acc.code,
      col2: `${acc.name} [${acc.accountType}]`,
      col3: formatCurrencyDisplay(acc.debitTotal, 'MZN').replace('MZN ', ''),
      col4: formatCurrencyDisplay(acc.creditTotal, 'MZN').replace('MZN ', ''),
      col5: formatCurrencyDisplay(acc.netBalance, 'MZN').replace('MZN ', ''),
    });
  }

  lines.push({ kind: 'SPACER' });
  lines.push({
    kind: 'TOTAL',
    col1: 'TOTAL',
    col2: `Balancete ${isBalanced ? 'Balanceado' : 'Desbalanceado'} (${accounts.length} Contas PGC-NIRF)`,
    col3: formatCurrencyDisplay(totalDebits, 'MZN').replace('MZN ', ''),
    col4: formatCurrencyDisplay(totalCredits, 'MZN').replace('MZN ', ''),
    col5: isBalanced ? 'OK' : 'DIF',
  });
  lines.push({ kind: 'SIGNATURE' });

  return buildStatutoryPdfBytes({
    company,
    reportTitle: `BALANCETE GERAL DE VERIFICAÇÃO (PGC-NIRF) — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Entidade: ${company.name}  |  NUIT: ${company.nuit}`,
    emissionDate,
    lines,
    columnsMode: 'BALANCETE',
  });
}

export function buildDrePdfBytes(
  company: CompanyProfile,
  reports: FinancialReportsData,
  basis: 'ACCRUAL' | 'CASH' = 'ACCRUAL',
  emissionDate: string = new Date().toISOString().slice(0, 10),
  bankAccounts?: BankAccountItem[]
): Uint8Array {
  const activeDre: IncomeStatementData =
    basis === 'ACCRUAL' ? reports.accrualIncomeStatement : reports.cashIncomeStatement;
  const basisLabel =
    basis === 'ACCRUAL' ? 'Regime de Acréscimo (PGC-NIRF)' : 'Regime de Caixa (Tesouraria)';
  const bankSummary =
    bankAccounts && bankAccounts.length > 0
      ? bankAccounts.map((b) => b.bankName.split('—')[0].trim()).join(', ')
      : 'Nedbank Moçambique';

  const lines: PdfReportLine[] = [
    { kind: 'TABLE_HEADER', col1: 'Código', col2: 'Rubrica / Natureza Contabilística (PGC-NIRF)', col3: 'Montante (MZN)' },
    { kind: 'SECTION', col1: '1. RENDIMENTOS E GANHOS OPERACIONAIS (CLASSE 4 PGC-NIRF)' },
  ];

  for (const rev of activeDre.revenueItems) {
    lines.push({ kind: 'ROW', col1: rev.code, col2: rev.name, col3: formatCurrencyDisplay(rev.amount, 'MZN') });
  }
  lines.push({ kind: 'TOTAL', col1: 'SUB-4', col2: 'Total de Rendimentos Operacionais (A)', col3: formatCurrencyDisplay(activeDre.totalRevenue, 'MZN') });
  lines.push({ kind: 'SPACER' });
  lines.push({ kind: 'SECTION', col1: '2. GASTOS E PERDAS OPERACIONAIS E FINANCEIROS (CLASSE 5 PGC-NIRF)' });

  for (const exp of activeDre.expenseItems) {
    lines.push({ kind: 'ROW', col1: exp.code, col2: exp.name, col3: `(${formatCurrencyDisplay(exp.amount, 'MZN')})` });
  }
  lines.push({ kind: 'TOTAL', col1: 'SUB-5', col2: 'Total de Gastos Operacionais (B)', col3: `(${formatCurrencyDisplay(activeDre.totalExpense, 'MZN')})` });
  lines.push({ kind: 'SPACER' });
  lines.push({ kind: 'TOTAL', col1: 'DRE', col2: `RESULTADO LÍQUIDO DO PERÍODO (A - B) — ${company.shortName}`, col3: formatCurrencyDisplay(activeDre.netIncome, 'MZN') });
  lines.push({ kind: 'SPACER' });
  lines.push({ kind: 'SECTION', col1: '3. SÍNTESE DE TESOURARIA E FLUXOS DE CAIXA REALIZADOS' });
  lines.push({ kind: 'ROW', col1: 'CF-01', col2: 'Recebimentos Operacionais de Clientes (Inflows)', col3: `+${formatCurrencyDisplay(reports.cashFlowStatement.operatingInflows, 'MZN')}` });
  lines.push({ kind: 'ROW', col1: 'CF-02', col2: 'Pagamentos a Fornecedores e Pessoal (Outflows)', col3: `-${formatCurrencyDisplay(reports.cashFlowStatement.operatingOutflows, 'MZN')}` });
  lines.push({ kind: 'TOTAL', col1: 'CAIXA', col2: `Disponibilidades Finais em Caixa e Bancos (${bankSummary})`, col3: formatCurrencyDisplay(reports.cashFlowStatement.totalEndingCash, 'MZN') });
  lines.push({ kind: 'SIGNATURE' });

  return buildStatutoryPdfBytes({
    company,
    reportTitle: `DEMONSTRAÇÃO DE RESULTADOS (DRE) — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Entidade: ${company.name}  |  NUIT: ${company.nuit}  |  ${basisLabel}`,
    emissionDate,
    lines,
    columnsMode: 'DRE',
  });
}

export function buildInvoicePdfBytes(
  company: CompanyProfile,
  invoice: PayableInvoiceItem | ReceivableInvoiceItem,
  kind: 'AR' | 'AP',
  emissionDate: string = new Date().toISOString().slice(0, 10),
  bankAccounts?: BankAccountItem[]
): Uint8Array {
  const counterparty =
    kind === 'AR' ? (invoice as ReceivableInvoiceItem).customerName : (invoice as PayableInvoiceItem).vendorName;
  const settledAmount =
    kind === 'AR' ? (invoice as ReceivableInvoiceItem).receivedAmount : (invoice as PayableInvoiceItem).paidAmount;
  const openBalance = subtractMoney(invoice.originalAmount, settledAmount);

  const bankCoordinateRows: PdfReportLine[] =
    bankAccounts && bankAccounts.length > 0
      ? bankAccounts.map((b) => ({
          kind: 'ROW' as const,
          col1: `PGC-${b.glAccountCode}`,
          col2: `${b.bankName} · Conta ${b.accountNumber} · NIB/IBAN ${b.iban}`,
          col3: b.currency,
        }))
      : [
          {
            kind: 'ROW' as const,
            col1: 'NED-1010',
            col2: `Nedbank Moçambique — ${company.name} (Conta MZN)`,
            col3: 'MZN',
          },
        ];

  const lines: PdfReportLine[] = [
    { kind: 'TABLE_HEADER', col1: 'Ref / Código', col2: 'Descrição do Documento Fiscal / Detalhe Contabilístico', col3: 'Montante (MZN)' },
    {
      kind: 'SECTION',
      col1: kind === 'AR' ? '1. DADOS DA FACTURA EMITIDA AO CLIENTE (CONTAS A RECEBER - AR)' : '1. DADOS DA FACTURA DE FORNECEDOR REGISTADA (CONTAS A PAGAR - AP)',
    },
    { kind: 'ROW', col1: 'DOC-NUM', col2: `Número do Documento: ${invoice.invoiceNumber}`, col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN') },
    { kind: 'ROW', col1: kind === 'AR' ? 'CLIENTE' : 'FORNEC', col2: `${kind === 'AR' ? 'Cliente / Entidade Facturada' : 'Fornecedor / Credor'}: ${counterparty}`, col3: invoice.status },
    { kind: 'ROW', col1: 'DATAS', col2: `Emissão: ${invoice.issueDate}  |  Vencimento: ${invoice.dueDate}  |  Pronto Pagamento: ${invoice.earlyDiscountDate || 'N/A'}`, col3: invoice.currency },
    { kind: 'ROW', col1: 'CC-PGC', col2: `Centro de Custo: ${invoice.costCenterCode}`, col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN') },
    { kind: 'SPACER' },
    { kind: 'SECTION', col1: '2. POSIÇÃO DE LIQUIDAÇÃO E SALDO EM ABERTO (METICAL - MZN)' },
    { kind: 'ROW', col1: 'VAL-ORIG', col2: 'Valor Total Original da Factura (MZN)', col3: formatCurrencyDisplay(invoice.originalAmount, 'MZN') },
    { kind: 'ROW', col1: 'VAL-LIQ', col2: kind === 'AR' ? 'Montante Já Recebido (MZN)' : 'Montante Já Pago (MZN)', col3: formatCurrencyDisplay(settledAmount, 'MZN') },
    { kind: 'TOTAL', col1: 'SALDO', col2: `SALDO PENDENTE EM ABERTO (${invoice.status})`, col3: formatCurrencyDisplay(openBalance, 'MZN') },
    { kind: 'SPACER' },
    { kind: 'SECTION', col1: '3. COORDENADAS BANCÁRIAS OFICIAIS PARA LIQUIDAÇÃO (MOÇAMBIQUE)' },
    ...bankCoordinateRows,
    { kind: 'SIGNATURE' },
  ];

  return buildStatutoryPdfBytes({
    company,
    reportTitle:
      kind === 'AR'
        ? `FACTURA COMERCIAL ${invoice.invoiceNumber} — ${company.shortName.toUpperCase()}`
        : `COMPROVATIVO DE FACTURA ${invoice.invoiceNumber} — ${company.shortName.toUpperCase()}`,
    reportSubtitle: `Emitente: ${company.name}  |  NUIT: ${company.nuit}  |  Contraparte: ${counterparty}`,
    emissionDate,
    lines,
    columnsMode: 'DRE',
  });
}

export function triggerFileDownload(content: string | Uint8Array, filename: string, mimeType: string): void {
  const blob =
    typeof content === 'string'
      ? new Blob([content], { type: mimeType })
      : new Blob([new Uint8Array(content)], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function wrapPdfText(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export function buildErpHandbookPdfBytes(emissionDate: string = new Date().toISOString().slice(0, 10)): Uint8Array {
  type EbookLine =
    | { kind: 'CHAPTER'; text: string }
    | { kind: 'SUB'; text: string }
    | { kind: 'HEADING'; text: string }
    | { kind: 'BODY'; text: string }
    | { kind: 'SPACER' };

  const allLines: EbookLine[] = [
    { kind: 'CHAPTER', text: 'MINI-EBOOK DE FORMACAO: PRIMEWAY ERP UNIFICADO' },
    { kind: 'SUB', text: 'Guia Pratico de CRM, Importacoes, Sourcing, Nota de Debito e Contabilidade PGC-NIRF' },
    { kind: 'BODY', text: `Entidade: PrimeWay Invest e Logistica | NUIT: 400892104 | Maputo, Mocambique | Edicao: ${emissionDate}` },
    { kind: 'SPACER' },
  ];

  for (const ch of HANDBOOK_CHAPTERS) {
    allLines.push({ kind: 'CHAPTER', text: `CAPITULO ${ch.number}: ${ch.title.toUpperCase()}` });
    allLines.push({ kind: 'SUB', text: ch.subtitle });
    allLines.push({ kind: 'HEADING', text: 'Objectivo:' });
    for (const l of wrapPdfText(ch.objective, 90)) {
      allLines.push({ kind: 'BODY', text: l });
    }
    allLines.push({ kind: 'HEADING', text: 'Passo a Passo Operacional:' });
    for (let i = 0; i < ch.steps.length; i++) {
      const s = ch.steps[i];
      for (const l of wrapPdfText(`${i + 1}. ${s.title}: ${s.detail}`, 88)) {
        allLines.push({ kind: 'BODY', text: l });
      }
    }
    allLines.push({ kind: 'HEADING', text: `Exemplo Pratico — ${ch.practicalExample.scenario}:` });
    for (const f of ch.practicalExample.flow) {
      for (const l of wrapPdfText(f, 88)) {
        allLines.push({ kind: 'BODY', text: l });
      }
    }
    allLines.push({ kind: 'HEADING', text: 'Boas Praticas:' });
    for (const t of ch.tips) {
      for (const l of wrapPdfText(`* ${t}`, 88)) {
        allLines.push({ kind: 'BODY', text: l });
      }
    }
    allLines.push({ kind: 'SPACER' });
  }

  allLines.push({ kind: 'CHAPTER', text: 'CHECKLIST DO OPERADOR PRIMEWAY (ROTINA DIARIA, SEMANAL E MENSAL)' });
  for (const item of OPERATOR_CHECKLIST) {
    for (const l of wrapPdfText(`[${item.frequency.toUpperCase()}] ${item.task}`, 88)) {
      allLines.push({ kind: 'BODY', text: l });
    }
  }

  const pages: EbookLine[][] = [];
  let currentPage: EbookLine[] = [];
  let yCursor = 735;

  const lineCost = (k: EbookLine['kind']) =>
    k === 'CHAPTER' ? 24 : k === 'SUB' ? 16 : k === 'HEADING' ? 16 : k === 'SPACER' ? 10 : 13;

  for (const line of allLines) {
    const cost = lineCost(line.kind);
    if (yCursor - cost < 64 && currentPage.length > 0) {
      pages.push(currentPage);
      currentPage = [];
      yCursor = 735;
    }
    currentPage.push(line);
    yCursor -= cost;
  }
  if (currentPage.length > 0) pages.push(currentPage);

  const pageStreams = pages.map((pageLines, pageIndex) => {
    const ops: string[] = [];
    // Top banner
    ops.push('0.086 0.149 0.235 rg');
    ops.push('36 762 523 48 re f');
    ops.push('1 1 1 rg');
    ops.push(
      'BT /F2 10 Tf 48 790 Td ' +
        toPdfLiteral('PRIMEWAY INVEST E LOGISTICA  |  MANUAL DE FORMACAO ERP') +
        ' Tj ET'
    );
    ops.push(
      'BT /F1 8 Tf 48 774 Td ' +
        toPdfLiteral(`NUIT: 400892104  |  Maputo, Mocambique  |  Pagina ${pageIndex + 1} de ${pages.length}`) +
        ' Tj ET'
    );

    let y = 735;
    for (const item of pageLines) {
      if (item.kind === 'SPACER') {
        y -= 10;
        continue;
      }
      if (item.kind === 'CHAPTER') {
        ops.push('0.968 0.968 0.953 rg');
        ops.push(`36 ${y - 5} 523 18 re f`);
        ops.push('0.725 0.310 0.133 rg');
        ops.push(`36 ${y - 5} 4 18 re f`);
        ops.push('0.086 0.149 0.235 rg');
        ops.push(`BT /F2 9.5 Tf 46 ${y} Td ` + toPdfLiteral(item.text) + ' Tj ET');
        y -= 22;
      } else if (item.kind === 'SUB') {
        ops.push('0.243 0.514 0.722 rg');
        ops.push(`BT /F2 8 Tf 42 ${y} Td ` + toPdfLiteral(item.text) + ' Tj ET');
        y -= 15;
      } else if (item.kind === 'HEADING') {
        ops.push('0.086 0.149 0.235 rg');
        ops.push(`BT /F2 8.5 Tf 42 ${y} Td ` + toPdfLiteral(item.text) + ' Tj ET');
        y -= 15;
      } else {
        ops.push('0.15 0.20 0.27 rg');
        ops.push(`BT /F1 8 Tf 46 ${y} Td ` + toPdfLiteral(item.text) + ' Tj ET');
        y -= 13;
      }
    }

    ops.push('0.45 0.50 0.58 rg');
    ops.push(
      'BT /F1 7.5 Tf 36 32 Td ' +
        toPdfLiteral(`Mini-eBook Interno PrimeWay ERP  ·  Emitido em ${emissionDate}  ·  NUIT 400892104`) +
        ' Tj ET'
    );
    return ops.join('\n');
  });

  // Objects: 1=Catalog, 2=Pages, 3=Font1(Helvetica), 4=Font2(Helvetica-Bold), then per page: PageObj & ContentObj
  const pageCount = pageStreams.length;
  const pageObjNums: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjNums.push(5 + i * 2);
  }

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
  ];

  for (let i = 0; i < pageCount; i++) {
    const pageNum = 5 + i * 2;
    const contentNum = pageNum + 1;
    const stream = pageStreams[i];
    objects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /MediaBox [0 0 595 842] /Contents ${contentNum} 0 R >>\nendobj\n`
    );
    objects.push(`${contentNum} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
  }

  let pdfString = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdfString.length);
    pdfString += obj;
  }

  const xrefStart = pdfString.length;
  pdfString += `xref\n0 ${objects.length + 1}\n`;
  pdfString += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfString += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfString += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(pdfString.length);
  for (let i = 0; i < pdfString.length; i++) {
    bytes[i] = pdfString.charCodeAt(i) & 0xff;
  }
  return bytes;
}

