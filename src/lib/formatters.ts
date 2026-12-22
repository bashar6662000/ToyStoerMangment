import { ExpenseBorneBy, ExpenseCategory, PartnerKey, PaymentMethod, PaymentStatus, SaleStatus, SettlementType } from '../types/store';

export function formatMoney(amount: number, symbol = '$'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  const sign = safe < 0 ? '-' : '';
  return `${sign}${symbol}${formatted}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Number.isFinite(value) ? value : 0);
}

export function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateAr(isoOrDate: Date | { toDate?: () => Date } | string | undefined): string {
  if (!isoOrDate) return '—';
  let date: Date;
  if (typeof isoOrDate === 'string') {
    date = new Date(isoOrDate.length === 10 ? `${isoOrDate}T12:00:00` : isoOrDate);
  } else if (typeof (isoOrDate as { toDate?: () => Date }).toDate === 'function') {
    date = (isoOrDate as { toDate: () => Date }).toDate();
  } else {
    date = isoOrDate as Date;
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDateTimeAr(val: Date | { toDate?: () => Date } | string | undefined): string {
  if (!val) return '—';
  let date: Date;
  if (typeof val === 'string') {
    date = new Date(val);
  } else if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    date = (val as { toDate: () => Date }).toDate();
  } else {
    date = val as Date;
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function partnerLabel(key: PartnerKey | 'store' | 'all'): string {
  switch (key) {
    case 'bashar':
      return 'بشار';
    case 'abu_assem':
      return 'رغيد';
    case 'store':
      return 'المحل';
    case 'all':
      return 'الجميع';
  }
}

export function paymentMethodLabel(method: PaymentMethod | 'bank'): string {
  switch (method) {
    case 'cash':
      return 'نقدي (Cash)';
    case 'card':
      return 'بطاقة (Card)';
    case 'bank':
      return 'تحويل بنكي';
    default:
      return 'أخرى';
  }
}

export function paymentStatusLabel(status: PaymentStatus): string {
  switch (status) {
    case 'paid':
      return 'مدفوعة بالكامل';
    case 'partial':
      return 'مدفوعة جزئياً';
    case 'unpaid':
      return 'غير مدفوعة';
  }
}

export function saleStatusLabel(status: SaleStatus): string {
  switch (status) {
    case 'completed':
      return 'مكتملة';
    case 'partially_returned':
      return 'مرتجع جزئي';
    case 'returned':
      return 'مرتجع كامل';
    case 'cancelled':
      return 'ملغاة';
  }
}

export function expenseCategoryLabel(cat: ExpenseCategory): string {
  switch (cat) {
    case 'operations':
      return 'مصاريف تشغيل المحل';
    case 'shipping':
      return 'شحن ونقل';
    case 'maintenance':
      return 'صيانة';
    default:
      return 'مصاريف أخرى';
  }
}

export function borneByLabel(val: ExpenseBorneBy): string {
  switch (val) {
    case 'store':
      return 'المحل';
    case 'bashar':
      return 'بشار';
    case 'abu_assem':
      return 'رغيد';
    case 'shared':
      return 'مناصفة بين الشريكين';
  }
}

export function settlementTypeLabel(type: SettlementType): string {
  switch (type) {
    case 'payment_from_bashar':
      return 'دفعة مستلمة من بشار';
    case 'payment_from_abu_assem':
      return 'دفعة مستلمة من رغيد';
    case 'payout_dues':
      return 'تسديد مستحقات';
    case 'profit_withdrawal':
      return 'سحب أرباح';
    case 'refund':
      return 'إرجاع أموال';
    case 'adjustment':
      return 'تسوية حساب';
  }
}

export function generateInvoiceNumber(prefix = 'INV'): string {
  const now = new Date();
  const datePart = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${datePart}-${rand}`;
}

export function generateDocId(prefix = 'id'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function parseDateRangeStart(filter: 'today' | 'week' | 'month' | 'year' | 'custom', customStart?: string): string {
  const now = new Date();
  if (filter === 'today') return todayDateKey();
  if (filter === 'week') {
    const d = new Date(now);
    d.setDate(now.getDate() - 6);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (filter === 'month') {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  }
  if (filter === 'year') {
    return `${now.getFullYear()}-01-01`;
  }
  return customStart || '2020-01-01';
}

export const GENERATED_ASSETS = {
  loginHero: '/src/assets/images/login_store_hero_1797755011468.jpg',
  logoMark: '/assets/aistudio/20e8f09f-86df-437d-bd86-91109ae10c8a_d509f8e9.png',
  defaultProduct: '/src/assets/images/default_toy_placeholder_1797882972835.jpg',
  rcCar: '/src/assets/images/toy_rc_car_1797755011440.jpg',
  buildingBlocks: '/src/assets/images/toy_building_blocks_1797755011800.jpg',
  robotEdu: '/src/assets/images/toy_robot_edu_1797755010165.jpg',
  plushBear: '/src/assets/images/toy_plush_bear_1797755010669.jpg',
};
