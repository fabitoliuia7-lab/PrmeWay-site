export const ACQUISITION_CHANNELS = [
  'WhatsApp',
  'Redes Sociais',
  'Site / Calculadora',
  'Indicação',
  'Prospecção Direta',
  'Evento / Feira',
  'Outro',
] as const;

export type AcquisitionChannel = (typeof ACQUISITION_CHANNELS)[number];

export const EMPLOYEE_DEPARTMENTS = [
  'Vendas',
  'Sourcing',
  'Financeiro',
  'Operações',
  'Administração',
] as const;

export type EmployeeDepartment = (typeof EMPLOYEE_DEPARTMENTS)[number];

export interface ErpEmployeeRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  department: EmployeeDepartment;
  role: string;
  status: 'Ativo' | 'Inativo';
  commissionRate: number; // % sobre faturamento (0 - 100)
  monthlyTarget: number;  // Meta mensal MZN
  bonusAmount: number;    // Bônus configurável MZN
  bonusRule: string;      // Regra / observação do bônus
  createdAt?: unknown;
  updatedAt?: unknown;
}
