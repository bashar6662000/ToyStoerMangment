import { Timestamp } from 'firebase/firestore';

export type PartnerKey = 'bashar' | 'abu_assem';
export type UserRole = 'admin' | 'partner' | 'employee';
export type PaymentMethod = 'cash' | 'card' | 'other';
export type PaymentStatus = 'paid' | 'partial' | 'unpaid';
export type SaleStatus = 'completed' | 'partially_returned' | 'returned' | 'cancelled';
export type ExpenseCategory = 'operations' | 'shipping' | 'maintenance' | 'other';
export type ExpenseBorneBy = 'store' | 'bashar' | 'abu_assem' | 'shared';
export type SettlementType =
  | 'payment_from_bashar'
  | 'payment_from_abu_assem'
  | 'payout_dues'
  | 'profit_withdrawal'
  | 'refund'
  | 'adjustment';
export type SettlementDirection = 'in_to_store' | 'out_to_partner';
export type SettlementStatus = 'approved' | 'pending' | 'cancelled';
export type NotificationType =
  | 'sale'
  | 'low_stock'
  | 'out_of_stock'
  | 'batch_added'
  | 'return'
  | 'price_change'
  | 'settlement'
  | 'dues';
export type ReportType = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export type PageId =
  | 'dashboard'
  | 'pos'
  | 'inventory'
  | 'sales'
  | 'returns'
  | 'bashar_account'
  | 'abu_assem_account'
  | 'expenses'
  | 'ledger'
  | 'reports'
  | 'notifications'
  | 'audit'
  | 'settings';

export interface ProfitRates {
  basharPercent: number;
  abuAssemProductPercent: number;
  storePercent: number;
}

export interface ProfitRuleHistoryEntry {
  ruleId: string;
  rates: ProfitRates;
  changedBy: string;
  changedByName: string;
  changedAtIso: string;
  note?: string;
}

export interface UserProfile {
  uid: string;
  username?: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  partnerKey: PartnerKey;
  active: boolean;
  isPrimaryAdmin?: boolean;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StoreSettings {
  storeName: string;
  logoUrl?: string;
  currency: string;
  currencySymbol: string;
  defaultMinStock: number;
  reportScheduleTime?: string;
  invoicePrefix?: string;
  invoiceFooter?: string;
  notificationsEnabled?: boolean;
  activeProfitRuleId: string;
  profitRates: ProfitRates;
  raghedOwnerRates?: ProfitRates;
  profitRuleHistory?: ProfitRuleHistoryEntry[];
  updatedBy: string;
  updatedAt?: Timestamp | string;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  createdBy: string;
  createdAt?: Timestamp | string;
}

export interface Product {
  id: string;
  name: string;
  imageUrl?: string;
  sku: string;
  barcode?: string;
  categoryId: string;
  categoryName?: string;
  description?: string;
  defaultBuyPrice: number;
  defaultSellPrice: number;
  currentStock: number;
  minStock: number;
  ownerPartnerKey: PartnerKey;
  notes?: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface ProductBatch {
  id: string;
  productId: string;
  batchCode: string;
  unitCost: number;
  initialQty: number;
  remainingQty: number;
  ownerPartnerKey: PartnerKey;
  supplierNote?: string;
  receivedAt?: Timestamp | string;
  createdBy: string;
}

export interface ProfitRuleSnapshot {
  ruleId: string;
  basharPercent: number;
  abuAssemProductPercent: number;
  storePercent: number;
  ownerPartnerKey?: PartnerKey;
}

export interface Sale {
  id: string;
  invoiceNumber: string;
  sellerUid: string;
  sellerName: string;
  sellerPartnerKey: PartnerKey;
  customerName?: string;
  subtotal: number;
  discountTotal: number;
  netTotal: number;
  totalCost: number;
  grossProfit: number;
  basharShare: number;
  abuAssemProductShare: number;
  storeShare: number;
  abuAssemTotalShare: number;
  paidAmount: number;
  remainingAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: SaleStatus;
  itemCount: number;
  profitRuleSnapshot: ProfitRuleSnapshot;
  notes?: string;
  dateKey: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SaleItem {
  id: string;
  saleId: string;
  invoiceNumber: string;
  productId: string;
  batchId: string;
  batchCode?: string;
  productName: string;
  sku?: string;
  ownerPartnerKey: PartnerKey;
  sellerPartnerKey: PartnerKey;
  sellerUid: string;
  quantity: number;
  returnedQuantity: number;
  unitSellPrice: number;
  unitCost: number;
  discountAmount: number;
  lineTotal: number;
  lineCost: number;
  lineProfit: number;
  basharShare: number;
  abuAssemProductShare: number;
  storeShare: number;
  abuAssemTotalShare: number;
  profitRuleSnapshot: ProfitRuleSnapshot;
  dateKey: string;
  createdAt?: Timestamp | string;
}

export interface SalesReturn {
  id: string;
  saleId: string;
  invoiceNumber?: string;
  saleItemId: string;
  productId: string;
  productName?: string;
  batchId: string;
  ownerPartnerKey: PartnerKey;
  quantityReturned: number;
  restock: boolean;
  refundAmount: number;
  costReversed: number;
  profitReversed: number;
  basharShareReversed: number;
  abuAssemProductShareReversed: number;
  storeShareReversed: number;
  reason: string;
  processedBy: string;
  processedByName: string;
  dateKey: string;
  createdAt?: Timestamp | string;
}

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  borneBy: ExpenseBorneBy;
  notes?: string;
  expenseDate: string;
  recordedBy: string;
  recordedByName: string;
  createdAt?: Timestamp | string;
}

export interface Settlement {
  id: string;
  type: SettlementType;
  partnerKey: PartnerKey;
  direction: SettlementDirection;
  amount: number;
  method: 'cash' | 'card' | 'bank' | 'other';
  referenceNo?: string;
  notes?: string;
  status: SettlementStatus;
  settlementDate: string;
  recordedBy: string;
  recordedByName: string;
  createdAt?: Timestamp | string;
}

export interface ProfitDistribution {
  id: string;
  saleId: string;
  saleItemId: string;
  invoiceNumber?: string;
  productOwner: PartnerKey;
  sellerPartnerKey: PartnerKey;
  grossProfit: number;
  basharShare: number;
  abuAssemProductShare: number;
  storeShare: number;
  abuAssemTotalShare: number;
  ruleVersionId: string;
  rates: ProfitRuleSnapshot;
  status: 'active' | 'reversed';
  dateKey: string;
  createdAt?: Timestamp | string;
}

export interface FinancialLedgerEntry {
  id: string;
  entryType: 'sale' | 'return' | 'expense' | 'settlement' | 'adjustment' | 'cancellation';
  referenceId: string;
  referenceNumber?: string;
  description: string;
  partnerKey: 'bashar' | 'abu_assem' | 'store';
  debit: number;
  credit: number;
  netEffect: number;
  currency: string;
  recordedBy: string;
  recordedByName: string;
  dateKey: string;
  createdAt?: Timestamp | string;
}

export interface NotificationItem {
  id: string;
  targetPartnerKey: 'bashar' | 'abu_assem' | 'all';
  type: NotificationType;
  title: string;
  body: string;
  readBy: string[];
  referenceId?: string;
  createdBy: string;
  createdAt?: Timestamp | string;
}

export interface DailyReportItemSnapshot {
  productName: string;
  sku: string;
  quantity: number;
  unitSellPrice: number;
  unitCost: number;
  lineTotal: number;
  lineProfit: number;
  ownerPartnerKey: PartnerKey;
  sellerPartnerKey: PartnerKey;
}

export interface DailyReport {
  id: string;
  reportType: ReportType;
  periodKey: string;
  startDate: string;
  endDate: string;
  currency: string;
  currencySymbol?: string;
  storeName: string;
  summary: {
    totalSales: number;
    invoiceCount: number;
    unitsSold: number;
    totalCost: number;
    grossProfit: number;
    expensesTotal: number;
    returnsTotal: number;
    netProfit: number;
  };
  basharSummary: {
    salesTotal: number;
    unitsSold: number;
    costTotal: number;
    profitGenerated: number;
    profitShare: number;
    receivedAmount: number;
    remainingDues: number;
  };
  abuAssemSummary: {
    personalSalesTotal: number;
    basharSalesTotal: number;
    productProfitShare: number;
    storeProfitShare: number;
    totalProfitShare: number;
    receivedAmount: number;
    remainingDues: number;
  };
  itemsSnapshot?: DailyReportItemSnapshot[];
  storagePath?: string;
  generatedBy: string;
  generatedByName: string;
  isAutoScheduled: boolean;
  createdAt?: Timestamp | string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  beforeData?: Record<string, unknown>;
  afterData?: Record<string, unknown>;
  reason?: string;
  createdAt?: Timestamp | string;
}

export interface CartItem {
  productId: string;
  productName: string;
  sku: string;
  imageUrl?: string;
  ownerPartnerKey: PartnerKey;
  batchId: string;
  batchCode: string;
  unitCost: number;
  maxQty: number;
  quantity: number;
  unitSellPrice: number;
  discountAmount: number;
}
