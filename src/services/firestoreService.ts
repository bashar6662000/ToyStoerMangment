import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  arrayUnion,
} from 'firebase/firestore';
import {
  createAuthUserWithoutSwitchingSession,
  db,
  ensureFirestoreOnline,
  formatFirebaseAuthErrorAr,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
  usernameToAuthEmail,
} from '../lib/firebase';
import {
  AuditLog,
  CartItem,
  Category,
  DailyReport,
  Expense,
  ExpenseBorneBy,
  ExpenseCategory,
  FinancialLedgerEntry,
  NotificationItem,
  PartnerKey,
  PaymentMethod,
  Product,
  ProductBatch,
  ProfitRates,
  ReportType,
  Sale,
  SaleItem,
  SalesReturn,
  Settlement,
  SettlementDirection,
  SettlementStatus,
  SettlementType,
  StoreSettings,
  UserProfile,
  UserRole,
} from '../types/store';
import { GENERATED_ASSETS } from '../lib/formatters';
import {
  calculateProfitSplit,
  calculateReturnReversal,
  DEFAULT_BASHAR_OWNER_RATES,
  DEFAULT_RAGHED_OWNER_RATES as ENGINE_RAGHED_OWNER_RATES,
  getRatesForOwner,
  round2,
} from '../lib/profitEngine';

export const DEFAULT_PROFIT_RATES: ProfitRates = { ...DEFAULT_BASHAR_OWNER_RATES };
export const DEFAULT_RAGHED_OWNER_RATES: ProfitRates = { ...ENGINE_RAGHED_OWNER_RATES };

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'Candy Zone',
  logoUrl: GENERATED_ASSETS.logoMark,
  currency: 'USD',
  currencySymbol: '$',
  defaultMinStock: 3,
  reportScheduleTime: '22:00',
  invoicePrefix: 'INV',
  invoiceFooter: 'شكراً لزيارتكم Candy Zone! الاستبدال والاسترجاع خلال 7 أيام مع إحضار الفاتورة.',
  notificationsEnabled: true,
  activeProfitRuleId: 'rule_candy_zone_thirds_halves',
  profitRates: DEFAULT_PROFIT_RATES,
  raghedOwnerRates: DEFAULT_RAGHED_OWNER_RATES,
  profitRuleHistory: [],
  updatedBy: 'system',
};

export interface StoreSnapshot {
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  batches: ProductBatch[];
  sales: Sale[];
  saleItems: SaleItem[];
  returns: SalesReturn[];
  expenses: Expense[];
  settlements: Settlement[];
  ledger: FinancialLedgerEntry[];
  reports: DailyReport[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  users: UserProfile[];
}

const ZERO_PROFIT_SNAPSHOT = {
  ruleId: '',
  basharPercent: 0,
  abuAssemProductPercent: 0,
  storePercent: 0,
};

function genId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function utcStartOfToday(): Timestamp {
  const now = new Date();
  return Timestamp.fromDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())));
}

function partnerLabelAr(key: string): string {
  if (key === 'bashar') return 'بشار';
  if (key === 'abu_assem') return 'رغيد';
  if (key === 'store') return 'المحل';
  return 'الجميع';
}

function tsMillis(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && 'seconds' in val && typeof (val as { seconds: unknown }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function sortDescBy<T extends Record<string, unknown>>(arr: T[], field: string): T[] {
  return [...arr].sort((a, b) => tsMillis(b[field]) - tsMillis(a[field]));
}

function dedupeById<T extends { id: string }>(arr: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of arr) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function redactSnapshotForPartner(snap: unknown, pk: PartnerKey) {
  const s = (snap && typeof snap === 'object' ? snap : {}) as Record<string, unknown>;
  return {
    ruleId: String(s.ruleId || ''),
    basharPercent: pk === 'bashar' ? Number(s.basharPercent || 0) : 0,
    abuAssemProductPercent: pk === 'abu_assem' ? Number(s.abuAssemProductPercent || 0) : 0,
    storePercent: pk === 'abu_assem' ? Number(s.storePercent || 0) : 0,
    ownerPartnerKey: s.ownerPartnerKey === 'abu_assem' ? ('abu_assem' as PartnerKey) : s.ownerPartnerKey === 'bashar' ? ('bashar' as PartnerKey) : undefined,
  };
}

function buildAuditDoc(
  actor: UserProfile,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  extra?: { beforeData?: Record<string, unknown>; afterData?: Record<string, unknown>; reason?: string }
): Record<string, unknown> {
  return stripUndefined({
    actorUid: actor.uid,
    actorName: (actor.displayName || actor.username || 'user').slice(0, 80),
    actorRole: actor.role.slice(0, 24),
    action: action.slice(0, 64),
    entityType: entityType.slice(0, 40),
    entityId: entityId.slice(0, 128),
    summary: summary.slice(0, 400),
    beforeData: extra?.beforeData,
    afterData: extra?.afterData,
    reason: extra?.reason ? extra.reason.slice(0, 300) : undefined,
    createdAt: serverTimestamp(),
  });
}

function buildNotificationDoc(
  actorUid: string,
  input: {
    targetPartnerKey: 'bashar' | 'abu_assem' | 'all';
    type: string;
    title: string;
    body: string;
    referenceId?: string;
  }
): Record<string, unknown> {
  return stripUndefined({
    targetPartnerKey: input.targetPartnerKey,
    type: input.type,
    title: input.title.slice(0, 140),
    body: input.body.slice(0, 1000),
    readBy: [],
    referenceId: input.referenceId ? input.referenceId.slice(0, 128) : undefined,
    createdBy: actorUid,
    createdAt: serverTimestamp(),
  });
}

async function withOfflineRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isFirestoreOfflineError(err) || attempt === retries) {
        throw err;
      }
      await ensureFirestoreOnline();
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function listCollection<T extends { id: string }>(
  colName: string,
  constraints: Parameters<typeof query>[1][]
): Promise<T[]> {
  try {
    const snap = await withOfflineRetry(() => getDocs(query(collection(db, colName), ...constraints)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

async function getSettingsDoc(): Promise<StoreSettings> {
  try {
    const snap = await withOfflineRetry(() => getDoc(doc(db, 'settings', 'store')));
    if (!snap.exists()) return DEFAULT_SETTINGS;
    const data = snap.data() as Partial<StoreSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...data,
      profitRates: data.profitRates || DEFAULT_PROFIT_RATES,
      raghedOwnerRates: data.raghedOwnerRates || DEFAULT_RAGHED_OWNER_RATES,
      profitRuleHistory: Array.isArray(data.profitRuleHistory) ? data.profitRuleHistory : [],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store');
  }
}

// ==================== SNAPSHOT (ROLE-SCOPED & REDACTED) ====================
export async function fetchStoreSnapshot(profile: UserProfile): Promise<StoreSnapshot> {
  const [settings, categories, products, batches] = await Promise.all([
    getSettingsDoc(),
    listCollection<Category>('categories', [limit(150)]),
    listCollection<Product>('products', [limit(500)]),
    listCollection<ProductBatch>('productBatches', [limit(800)]),
  ]);

  if (profile.role === 'admin') {
    const [
      sales,
      saleItems,
      returns,
      expenses,
      settlements,
      ledger,
      reports,
      notifications,
      auditLogs,
      usersSnap,
    ] = await Promise.all([
      listCollection<Sale>('sales', [limit(500)]),
      listCollection<SaleItem>('saleItems', [limit(1000)]),
      listCollection<SalesReturn>('returns', [limit(300)]),
      listCollection<Expense>('expenses', [limit(300)]),
      listCollection<Settlement>('settlements', [limit(300)]),
      listCollection<FinancialLedgerEntry>('financialLedger', [limit(600)]),
      listCollection<DailyReport>('dailyReports', [limit(200)]),
      listCollection<NotificationItem>('notifications', [limit(200)]),
      listCollection<AuditLog>('auditLogs', [limit(300)]),
      getDocs(query(collection(db, 'users'), limit(100))).catch((err) =>
        handleFirestoreError(err, OperationType.LIST, 'users')
      ),
    ]);

    const users: UserProfile[] = usersSnap.docs.map((d) => d.data() as UserProfile);

    return {
      settings,
      categories,
      products,
      batches,
      sales: sortDescBy(sales as unknown as Record<string, unknown>[], 'createdAt') as unknown as Sale[],
      saleItems: sortDescBy(saleItems as unknown as Record<string, unknown>[], 'createdAt') as unknown as SaleItem[],
      returns: sortDescBy(returns as unknown as Record<string, unknown>[], 'createdAt') as unknown as SalesReturn[],
      expenses: sortDescBy(expenses as unknown as Record<string, unknown>[], 'createdAt') as unknown as Expense[],
      settlements: sortDescBy(settlements as unknown as Record<string, unknown>[], 'createdAt') as unknown as Settlement[],
      ledger: sortDescBy(ledger as unknown as Record<string, unknown>[], 'createdAt') as unknown as FinancialLedgerEntry[],
      reports: sortDescBy(reports as unknown as Record<string, unknown>[], 'createdAt') as unknown as DailyReport[],
      notifications: sortDescBy(notifications as unknown as Record<string, unknown>[], 'createdAt') as unknown as NotificationItem[],
      auditLogs: sortDescBy(auditLogs as unknown as Record<string, unknown>[], 'createdAt') as unknown as AuditLog[],
      users,
    };
  }

  if (profile.role === 'employee') {
    const [sales, saleItems] = await Promise.all([
      listCollection<Sale>('sales', [where('sellerUid', '==', profile.uid), limit(200)]),
      listCollection<SaleItem>('saleItems', [where('sellerUid', '==', profile.uid), limit(400)]),
    ]);

    return {
      settings: {
        ...DEFAULT_SETTINGS,
        storeName: settings.storeName,
        logoUrl: settings.logoUrl,
        currency: settings.currency,
        currencySymbol: settings.currencySymbol,
        defaultMinStock: settings.defaultMinStock,
        invoicePrefix: settings.invoicePrefix,
        invoiceFooter: settings.invoiceFooter,
        notificationsEnabled: false,
        activeProfitRuleId: '',
        profitRates: { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
        raghedOwnerRates: { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
        profitRuleHistory: [],
        updatedBy: '',
      },
      categories,
      products: products.map((p) => ({ ...p, defaultBuyPrice: 0 })),
      batches: batches.map((b) => ({ ...b, unitCost: 0 })),
      sales: (sortDescBy(sales as unknown as Record<string, unknown>[], 'createdAt') as unknown as Sale[]).map((s) => ({
        ...s,
        totalCost: 0,
        grossProfit: 0,
        basharShare: 0,
        abuAssemProductShare: 0,
        storeShare: 0,
        abuAssemTotalShare: 0,
        profitRuleSnapshot: ZERO_PROFIT_SNAPSHOT,
      })),
      saleItems: (sortDescBy(saleItems as unknown as Record<string, unknown>[], 'createdAt') as unknown as SaleItem[]).map((i) => ({
        ...i,
        unitCost: 0,
        lineCost: 0,
        lineProfit: 0,
        basharShare: 0,
        abuAssemProductShare: 0,
        storeShare: 0,
        abuAssemTotalShare: 0,
        profitRuleSnapshot: ZERO_PROFIT_SNAPSHOT,
      })),
      returns: [],
      expenses: [],
      settlements: [],
      ledger: [],
      reports: [],
      notifications: [],
      auditLogs: [],
      users: [profile],
    };
  }

  // Partner (Bashar): sees today's total sales + ONLY own profits/dues/product costs
  const pk = profile.partnerKey;
  const todayUtc = utcStartOfToday();

  const todayStr = todayKey();
  const safePartnerList = async <T extends { id: string }>(
    colName: string,
    constraints: Parameters<typeof query>[1][],
    label: string
  ): Promise<T[]> => {
    try {
      return await listCollection<T>(colName, constraints);
    } catch (err) {
      console.warn(`Partner scoped query skipped (${label}):`, err);
      return [];
    }
  };

  const [
    salesByPartner,
    salesRecent,
    itemsByOwner,
    itemsBySeller,
    itemsRecent,
    returns,
    ownExpenses,
    sharedExpenses,
    settlements,
    ledger,
    notifAll,
    notifOwn,
  ] = await Promise.all([
    listCollection<Sale>('sales', [where('sellerPartnerKey', '==', pk), limit(300)]),
    safePartnerList<Sale>('sales', [where('createdAt', '>=', todayUtc), limit(200)], 'sales_today'),
    listCollection<SaleItem>('saleItems', [where('ownerPartnerKey', '==', pk), limit(400)]),
    listCollection<SaleItem>('saleItems', [where('sellerPartnerKey', '==', pk), limit(400)]),
    safePartnerList<SaleItem>('saleItems', [where('createdAt', '>=', todayUtc), limit(300)], 'saleItems_today'),
    listCollection<SalesReturn>('returns', [where('ownerPartnerKey', '==', pk), limit(200)]),
    listCollection<Expense>('expenses', [where('borneBy', '==', pk), limit(150)]),
    listCollection<Expense>('expenses', [where('borneBy', '==', 'shared'), limit(150)]),
    listCollection<Settlement>('settlements', [where('partnerKey', '==', pk), limit(200)]),
    listCollection<FinancialLedgerEntry>('financialLedger', [where('partnerKey', '==', pk), limit(300)]),
    listCollection<NotificationItem>('notifications', [where('targetPartnerKey', '==', 'all'), limit(100)]),
    listCollection<NotificationItem>('notifications', [where('targetPartnerKey', '==', pk), limit(100)]),
  ]);

  const salesToday = salesRecent.filter((s) => s.dateKey === todayStr);
  const itemsToday = itemsRecent.filter((i) => i.dateKey === todayStr);

  const mergedSales = dedupeById([...salesByPartner, ...salesToday]).map((s) => ({
    ...s,
    totalCost: 0,
    grossProfit: 0,
    basharShare: pk === 'bashar' ? s.basharShare : 0,
    abuAssemProductShare: pk === 'abu_assem' ? s.abuAssemProductShare : 0,
    storeShare: pk === 'abu_assem' ? s.storeShare : 0,
    abuAssemTotalShare: pk === 'abu_assem' ? s.abuAssemTotalShare : 0,
    profitRuleSnapshot: redactSnapshotForPartner(s.profitRuleSnapshot, pk),
  }));

  const mergedItems = dedupeById([...itemsByOwner, ...itemsBySeller, ...itemsToday]).map((i) => {
    const isOwner = i.ownerPartnerKey === pk;
    return {
      ...i,
      unitCost: isOwner ? i.unitCost : 0,
      lineCost: isOwner ? i.lineCost : 0,
      lineProfit: isOwner ? i.lineProfit : 0,
      basharShare: pk === 'bashar' ? i.basharShare : 0,
      abuAssemProductShare: pk === 'abu_assem' ? i.abuAssemProductShare : 0,
      storeShare: pk === 'abu_assem' ? i.storeShare : 0,
      abuAssemTotalShare: pk === 'abu_assem' ? i.abuAssemTotalShare : 0,
      profitRuleSnapshot: redactSnapshotForPartner(i.profitRuleSnapshot, pk),
    };
  });

  const mergedReturns = returns.map((r) => ({
    ...r,
    basharShareReversed: pk === 'bashar' ? r.basharShareReversed : 0,
    abuAssemProductShareReversed: pk === 'abu_assem' ? r.abuAssemProductShareReversed : 0,
    storeShareReversed: pk === 'abu_assem' ? r.storeShareReversed : 0,
  }));

  return {
    settings: {
      ...settings,
      profitRates: {
        basharPercent: pk === 'bashar' ? settings.profitRates.basharPercent : 0,
        abuAssemProductPercent: pk === 'abu_assem' ? settings.profitRates.abuAssemProductPercent : 0,
        storePercent: pk === 'abu_assem' ? settings.profitRates.storePercent : 0,
      },
      raghedOwnerRates:
        pk === 'abu_assem'
          ? settings.raghedOwnerRates || DEFAULT_RAGHED_OWNER_RATES
          : { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
      profitRuleHistory: [],
    },
    categories,
    products: products.map((p) => (p.ownerPartnerKey === pk ? p : { ...p, defaultBuyPrice: 0 })),
    batches: batches.map((b) => (b.ownerPartnerKey === pk ? b : { ...b, unitCost: 0 })),
    sales: sortDescBy(mergedSales as unknown as Record<string, unknown>[], 'createdAt') as unknown as Sale[],
    saleItems: sortDescBy(mergedItems as unknown as Record<string, unknown>[], 'createdAt') as unknown as SaleItem[],
    returns: sortDescBy(mergedReturns as unknown as Record<string, unknown>[], 'createdAt') as unknown as SalesReturn[],
    expenses: sortDescBy(dedupeById([...ownExpenses, ...sharedExpenses]) as unknown as Record<string, unknown>[], 'createdAt') as unknown as Expense[],
    settlements: sortDescBy(settlements as unknown as Record<string, unknown>[], 'createdAt') as unknown as Settlement[],
    ledger: sortDescBy(ledger as unknown as Record<string, unknown>[], 'createdAt') as unknown as FinancialLedgerEntry[],
    reports: [],
    notifications: sortDescBy(dedupeById([...notifAll, ...notifOwn]) as unknown as Record<string, unknown>[], 'createdAt') as unknown as NotificationItem[],
    auditLogs: [],
    users: [profile],
  };
}

// ==================== SETTINGS ====================
export async function saveStoreSettings(
  actor: UserProfile,
  data: Partial<StoreSettings>,
  current: StoreSettings,
  reason?: string
): Promise<StoreSettings> {
  const nextRates: ProfitRates = data.profitRates || current.profitRates || DEFAULT_PROFIT_RATES;
  const prevRaghed = current.raghedOwnerRates || DEFAULT_RAGHED_OWNER_RATES;
  const nextRaghedRates: ProfitRates = data.raghedOwnerRates || prevRaghed;

  const ratesChanged =
    nextRates.basharPercent !== current.profitRates.basharPercent ||
    nextRates.abuAssemProductPercent !== current.profitRates.abuAssemProductPercent ||
    nextRates.storePercent !== current.profitRates.storePercent ||
    nextRaghedRates.basharPercent !== prevRaghed.basharPercent ||
    nextRaghedRates.abuAssemProductPercent !== prevRaghed.abuAssemProductPercent ||
    nextRaghedRates.storePercent !== prevRaghed.storePercent;

  const nextRuleId = ratesChanged ? genId('rule') : current.activeProfitRuleId || 'rule_candy_zone_thirds_halves';
  const nextHistory = ratesChanged
    ? [
        {
          ruleId: nextRuleId,
          rates: { ...nextRates },
          changedBy: actor.uid,
          changedByName: actor.displayName,
          changedAtIso: new Date().toISOString(),
          note: (reason || 'تحديث نسب توزيع الأرباح').slice(0, 200),
        },
        ...(current.profitRuleHistory || []),
      ].slice(0, 30)
    : (current.profitRuleHistory || []).slice(0, 30);

  const payload = stripUndefined({
    storeName: String(data.storeName ?? current.storeName).trim().slice(0, 100) || 'Candy Zone',
    logoUrl: String(data.logoUrl ?? current.logoUrl ?? GENERATED_ASSETS.logoMark).trim().slice(0, 500),
    currency: String(data.currency ?? current.currency).trim().toUpperCase().slice(0, 8) || 'USD',
    currencySymbol: String(data.currencySymbol ?? current.currencySymbol).trim().slice(0, 8) || '$',
    defaultMinStock: Math.max(0, Math.min(10000, Number(data.defaultMinStock ?? current.defaultMinStock) || 0)),
    reportScheduleTime: String(data.reportScheduleTime ?? current.reportScheduleTime ?? '22:00').slice(0, 16),
    invoicePrefix: String(data.invoicePrefix ?? current.invoicePrefix ?? 'INV').trim().slice(0, 16) || 'INV',
    invoiceFooter: String(data.invoiceFooter ?? current.invoiceFooter ?? '').slice(0, 300),
    notificationsEnabled:
      typeof data.notificationsEnabled === 'boolean'
        ? data.notificationsEnabled
        : current.notificationsEnabled ?? true,
    activeProfitRuleId: nextRuleId,
    profitRates: {
      basharPercent: Number(nextRates.basharPercent) || 0,
      abuAssemProductPercent: Number(nextRates.abuAssemProductPercent) || 0,
      storePercent: Number(nextRates.storePercent) || 0,
    },
    raghedOwnerRates: {
      basharPercent: Number(nextRaghedRates.basharPercent) || 0,
      abuAssemProductPercent: Number(nextRaghedRates.abuAssemProductPercent) || 0,
      storePercent: Number(nextRaghedRates.storePercent) || 0,
    },
    profitRuleHistory: nextHistory,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'store'), payload);
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(
        actor,
        ratesChanged ? 'update_profit_rates' : 'update_settings',
        'settings',
        'store',
        ratesChanged
          ? `تعديل نسب الأرباح — بشار: ${nextRates.basharPercent}%/${nextRates.abuAssemProductPercent}%/${nextRates.storePercent}% · رغيد: ${nextRaghedRates.basharPercent}%/${nextRaghedRates.abuAssemProductPercent}%/${nextRaghedRates.storePercent}%`
          : `تحديث إعدادات المحل (${String(payload.storeName)})`,
        { reason }
      )
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/store');
  }

  return { ...(payload as unknown as StoreSettings), updatedAt: new Date().toISOString() };
}

// ==================== PRODUCT IMAGE COMPRESSION (NO STORAGE SETUP NEEDED) ====================
const MAX_PRODUCT_IMAGE_CHARS = 115000;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة.'));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر فتح ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadProductImage(_productId: string, file: File): Promise<string> {
  const isImageByType = file.type.startsWith('image/');
  const isImageByExt = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || '');
  if (!isImageByType && !isImageByExt) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP).');
  }

  const sizes = [320, 260, 200];
  const qualities = [0.76, 0.64, 0.52, 0.38];

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('المتصفح لا يدعم ضغط الصورة.');

  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  let drawSource: CanvasImageSource | null = null;
  let sourceW = 0;
  let sourceH = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        drawSource = bitmap;
        sourceW = bitmap.width;
        sourceH = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!drawSource) {
      objectUrl = URL.createObjectURL(file);
      let img: HTMLImageElement;
      try {
        img = await loadImageElement(objectUrl);
      } catch {
        const rawDataUrl = await fileToDataUrl(file);
        img = await loadImageElement(rawDataUrl);
      }
      drawSource = img;
      sourceW = img.naturalWidth || img.width;
      sourceH = img.naturalHeight || img.height;
    }

    if (!sourceW || !sourceH) {
      throw new Error('تعذّر قراءة أبعاد الصورة.');
    }

    for (const maxDim of sizes) {
      const ratio = Math.min(1, maxDim / Math.max(sourceW, sourceH));
      const width = Math.max(1, Math.round(sourceW * ratio));
      const height = Math.max(1, Math.round(sourceH * ratio));
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(drawSource, 0, 0, width, height);

      for (const quality of qualities) {
        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed.length <= MAX_PRODUCT_IMAGE_CHARS) {
          return compressed;
        }
      }
    }

    throw new Error('حجم الصورة كبير جداً، يرجى اختيار صورة أصغر.');
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

// ==================== USERS (ADMIN) ====================
export async function fetchAllUsers(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function createUserAccount(
  actor: UserProfile,
  input: {
    username: string;
    password: string;
    displayName: string;
    phone?: string;
    role: UserRole;
    partnerKey: PartnerKey;
  }
): Promise<UserProfile> {
  const username = input.username.trim();
  const email = usernameToAuthEmail(username);
  let newUid: string;
  try {
    newUid = await createAuthUserWithoutSwitchingSession(email, input.password);
  } catch (err) {
    throw new Error(formatFirebaseAuthErrorAr(err));
  }

  const userDoc: Record<string, unknown> = stripUndefined({
    uid: newUid,
    username: username.slice(0, 40),
    displayName: (input.displayName.trim() || username).slice(0, 80),
    email: email.slice(0, 160),
    phone: input.phone?.trim() ? input.phone.trim().slice(0, 32) : undefined,
    role: input.role,
    partnerKey: input.role === 'employee' ? 'abu_assem' : input.partnerKey,
    active: true,
    isPrimaryAdmin: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', newUid), userDoc);
    if (input.role === 'admin') {
      batch.set(doc(db, 'admins', newUid), {
        uid: newUid,
        grantedBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(
        actor,
        'create_user',
        'users',
        newUid,
        `إنشاء حساب جديد: ${String(userDoc.displayName)} (@${username})`
      )
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }

  return {
    ...(userDoc as unknown as UserProfile),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function updateUserRole(
  actor: UserProfile,
  targetUid: string,
  updates: {
    displayName?: string;
    phone?: string;
    role?: UserRole;
    partnerKey?: PartnerKey;
    active?: boolean;
  }
): Promise<void> {
  const userRef = doc(db, 'users', targetUid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) throw new Error('المستخدم غير موجود.');
    const cur = snap.data() as UserProfile;

    const patch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
      patch.displayName = updates.displayName.trim().slice(0, 80);
    }
    if (typeof updates.phone === 'string') {
      patch.phone = updates.phone.trim().slice(0, 32);
    }
    if (!cur.isPrimaryAdmin) {
      if (updates.role) patch.role = updates.role;
      if (typeof updates.active === 'boolean') patch.active = updates.active;
    }
    if (updates.partnerKey) patch.partnerKey = updates.partnerKey;

    const batch = writeBatch(db);
    batch.update(userRef, patch);

    if (!cur.isPrimaryAdmin && updates.role && updates.role !== cur.role) {
      const adminRef = doc(db, 'admins', targetUid);
      if (updates.role === 'admin') {
        batch.set(adminRef, {
          uid: targetUid,
          grantedBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      } else if (cur.role === 'admin') {
        batch.delete(adminRef);
      }
    }

    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'update_user', 'users', targetUid, `تعديل بيانات الحساب @${cur.username || cur.displayName}`)
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function deleteUserAccount(actor: UserProfile, targetUid: string): Promise<void> {
  if (targetUid === actor.uid) throw new Error('لا يمكن حذف الحساب الحالي.');
  try {
    const userRef = doc(db, 'users', targetUid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return;
    const cur = snap.data() as UserProfile;
    if (cur.isPrimaryAdmin) throw new Error('لا يمكن حذف حساب المدير الأساسي.');

    const batch = writeBatch(db);
    if (cur.role === 'admin') {
      batch.delete(doc(db, 'admins', targetUid));
    }
    batch.delete(userRef);
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'delete_user', 'users', targetUid, `حذف الحساب @${cur.username || cur.displayName}`)
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${targetUid}`);
  }
}

// ==================== CATEGORIES ====================
export async function createCategory(actor: UserProfile, name: string, description = ''): Promise<string> {
  const id = genId('cat');
  try {
    await setDoc(
      doc(db, 'categories', id),
      stripUndefined({
        name: name.trim().slice(0, 80),
        description: description.trim() ? description.trim().slice(0, 240) : undefined,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `categories/${id}`);
  }
}

export async function deleteCategory(actor: UserProfile, id: string, name: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'categories', id));
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'delete_category', 'categories', id, `حذف التصنيف: ${name}`)
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${id}`);
  }
}

// ==================== PRODUCTS & BATCHES ====================
export async function createProductWithInitialBatch(
  actor: UserProfile,
  input: {
    name: string;
    imageUrl?: string;
    sku: string;
    barcode?: string;
    categoryId: string;
    categoryName: string;
    description?: string;
    buyPrice: number;
    sellPrice: number;
    initialQty: number;
    minStock: number;
    ownerPartnerKey: PartnerKey;
    notes?: string;
    supplierNote?: string;
  }
): Promise<string> {
  const pid = genId('prd');
  const trimmedBarcode = input.barcode?.trim() || '';
  if (trimmedBarcode) {
    const dupSnap = await getDocs(
      query(collection(db, 'products'), where('barcode', '==', trimmedBarcode), limit(2))
    );
    const existingDup = dupSnap.docs[0];
    if (existingDup) {
      const dupData = existingDup.data() as Product;
      throw new Error(`الباركود (${trimmedBarcode}) مسجّل مسبقاً للمنتج «${dupData.name}». يمكنك إضافة دفعة جديدة له أو تعديله بدلاً من تكراره.`);
    }
  }
  const ownerPartnerKey: PartnerKey = input.ownerPartnerKey === 'bashar' ? 'bashar' : 'abu_assem';
  const qty = Math.max(0, Math.floor(Number(input.initialQty) || 0));
  const buyPrice = round2(Math.max(0, Number(input.buyPrice) || 0));
  const sellPrice = round2(Math.max(0, Number(input.sellPrice) || 0));

  const prodData = stripUndefined({
    name: input.name.trim().slice(0, 140),
    imageUrl: input.imageUrl?.trim() ? input.imageUrl.trim().slice(0, 120000) : GENERATED_ASSETS.defaultProduct,
    sku: input.sku.trim().slice(0, 60),
    barcode: input.barcode?.trim() ? input.barcode.trim().slice(0, 80) : undefined,
    categoryId: (input.categoryId || 'general').slice(0, 128),
    categoryName: (input.categoryName || 'عام').slice(0, 80),
    description: input.description?.trim() ? input.description.trim().slice(0, 600) : undefined,
    defaultBuyPrice: buyPrice,
    defaultSellPrice: sellPrice,
    currentStock: qty,
    minStock: Math.max(0, Math.floor(Number(input.minStock) || 0)),
    ownerPartnerKey,
    notes: input.notes?.trim() ? input.notes.trim().slice(0, 500) : undefined,
    active: true,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'products', pid), prodData);

    if (qty > 0) {
      const bid = genId('bat');
      batch.set(
        doc(db, 'productBatches', bid),
        stripUndefined({
          productId: pid,
          batchCode: `B-${todayKey().replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`,
          unitCost: buyPrice,
          initialQty: qty,
          remainingQty: qty,
          ownerPartnerKey,
          supplierNote: (input.supplierNote || 'دفعة افتتاحية').slice(0, 240),
          receivedAt: serverTimestamp(),
          createdBy: actor.uid,
        })
      );
      batch.set(
        doc(db, 'notifications', genId('ntf')),
        buildNotificationDoc(actor.uid, {
          targetPartnerKey: ownerPartnerKey,
          type: 'batch_added',
          title: `دفعة جديدة: ${input.name}`,
          body: `تمت إضافة ${qty} قطعة بتكلفة ${buyPrice} للقطعة (مالك: ${partnerLabelAr(ownerPartnerKey)}).`,
          referenceId: pid,
        })
      );
    }

    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'create_product', 'products', pid, `إضافة منتج: ${input.name} (${qty} قطعة)`)
    );
    await batch.commit();
    return pid;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${pid}`);
  }
}

export async function updateProductDetails(
  actor: UserProfile,
  existingProduct: Product,
  updates: {
    name: string;
    imageUrl?: string;
    sku: string;
    barcode?: string;
    categoryId: string;
    categoryName: string;
    description?: string;
    defaultBuyPrice: number;
    defaultSellPrice: number;
    minStock: number;
    ownerPartnerKey: PartnerKey;
    notes?: string;
    active: boolean;
  }
): Promise<void> {
  const prevSell = Number(existingProduct.defaultSellPrice);
  const nextSell = round2(Math.max(0, Number(updates.defaultSellPrice) || 0));
  const trimmedBarcode = (updates.barcode || '').trim();
  if (trimmedBarcode) {
    const dupSnap = await getDocs(
      query(collection(db, 'products'), where('barcode', '==', trimmedBarcode), limit(3))
    );
    const otherDup = dupSnap.docs.find((d) => d.id !== existingProduct.id);
    if (otherDup) {
      const dupData = otherDup.data() as Product;
      throw new Error(`الباركود (${trimmedBarcode}) مسجّل مسبقاً للمنتج «${dupData.name}». لا يمكن تكرار نفس الباركود.`);
    }
  }

  const patch: Record<string, unknown> = {
    name: updates.name.trim().slice(0, 140),
    imageUrl: (updates.imageUrl || '').trim().slice(0, 120000) || GENERATED_ASSETS.defaultProduct,
    sku: updates.sku.trim().slice(0, 60),
    barcode: (updates.barcode || '').trim().slice(0, 80),
    categoryId: (updates.categoryId || 'general').slice(0, 128),
    categoryName: (updates.categoryName || 'عام').slice(0, 80),
    description: (updates.description || '').trim().slice(0, 600),
    defaultBuyPrice: round2(Math.max(0, Number(updates.defaultBuyPrice) || 0)),
    defaultSellPrice: nextSell,
    minStock: Math.max(0, Math.floor(Number(updates.minStock) || 0)),
    notes: (updates.notes || '').trim().slice(0, 500),
    active: Boolean(updates.active),
    updatedAt: serverTimestamp(),
  };
  if (actor.role === 'admin' || actor.role === 'partner') {
    patch.ownerPartnerKey = updates.ownerPartnerKey === 'bashar' ? 'bashar' : 'abu_assem';
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', existingProduct.id), patch);
    if (prevSell !== nextSell) {
      batch.set(
        doc(db, 'notifications', genId('ntf')),
        buildNotificationDoc(actor.uid, {
          targetPartnerKey: 'all',
          type: 'price_change',
          title: `تعديل سعر: ${String(patch.name)}`,
          body: `تم تعديل سعر البيع من ${prevSell} إلى ${nextSell}.`,
          referenceId: existingProduct.id,
        })
      );
    }
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(
        actor,
        prevSell !== nextSell ? 'price_change' : 'update_product',
        'products',
        existingProduct.id,
        `تعديل المنتج: ${String(patch.name)}`
      )
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${existingProduct.id}`);
  }
}

export async function deleteProductWithBatches(
  actor: UserProfile,
  product: Product
): Promise<void> {
  try {
    const batchSnap = await getDocs(
      query(collection(db, 'productBatches'), where('productId', '==', product.id), limit(500))
    );

    const refsToDelete = batchSnap.docs.map((d) => d.ref);
    const CHUNK = 400;

    // Delete excess batches first if a product ever exceeds one Firestore batch limit
    while (refsToDelete.length > CHUNK) {
      const slice = refsToDelete.splice(0, CHUNK);
      const chunkBatch = writeBatch(db);
      for (const ref of slice) {
        chunkBatch.delete(ref);
      }
      await chunkBatch.commit();
    }

    const batch = writeBatch(db);
    for (const ref of refsToDelete) {
      batch.delete(ref);
    }
    batch.delete(doc(db, 'products', product.id));
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(
        actor,
        'delete_product',
        'products',
        product.id,
        `حذف المنتج: ${product.name} (${product.sku}) مع ${batchSnap.size} دفعة`
      )
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
  }
}

export async function addNewProductBatch(
  actor: UserProfile,
  product: Product,
  input: { unitCost: number; qty: number; batchCode?: string; supplierNote?: string }
): Promise<string> {
  const qty = Math.floor(Number(input.qty) || 0);
  const unitCost = round2(Math.max(0, Number(input.unitCost) || 0));
  if (qty <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');

  const batchId = genId('bat');
  const batchCode = (
    input.batchCode?.trim() ||
    `B-${todayKey().replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`
  ).slice(0, 60);

  try {
    await runTransaction(db, async (tx) => {
      const prodRef = doc(db, 'products', product.id);
      const prodSnap = await tx.get(prodRef);
      if (!prodSnap.exists()) throw new Error('المنتج غير موجود.');
      const curProd = prodSnap.data() as Product;
      const newStock = Number(curProd.currentStock || 0) + qty;

      tx.set(
        doc(db, 'productBatches', batchId),
        stripUndefined({
          productId: product.id,
          batchCode,
          unitCost,
          initialQty: qty,
          remainingQty: qty,
          ownerPartnerKey: curProd.ownerPartnerKey,
          supplierNote: (input.supplierNote || '').trim().slice(0, 240),
          receivedAt: serverTimestamp(),
          createdBy: actor.uid,
        })
      );
      tx.update(prodRef, { currentStock: newStock, updatedAt: serverTimestamp() });
      tx.set(
        doc(db, 'notifications', genId('ntf')),
        buildNotificationDoc(actor.uid, {
          targetPartnerKey: curProd.ownerPartnerKey === 'bashar' ? 'bashar' : 'abu_assem',
          type: 'batch_added',
          title: `دفعة مخزون جديدة: ${curProd.name}`,
          body: `رقم الدفعة: ${batchCode} · الكمية: ${qty} قطعة · تكلفة القطعة: ${unitCost}.`,
          referenceId: product.id,
        })
      );
      tx.set(
        doc(db, 'auditLogs', genId('aud')),
        buildAuditDoc(actor, 'add_batch', 'productBatches', batchId, `إضافة دفعة ${batchCode} للمنتج ${curProd.name}: ${qty} × ${unitCost}`)
      );
    });
    return batchId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${product.id}/batches`);
  }
}

// ==================== NOTIFICATIONS ====================
export async function markNotificationRead(notificationId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      readBy: arrayUnion(uid),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

// ==================== POS SALES (ATOMIC FIRESTORE TRANSACTION) ====================
export async function executeSaleTransaction(params: {
  actor: UserProfile;
  cart: CartItem[];
  sellerPartnerKey: PartnerKey;
  sellerName: string;
  customerName?: string;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  notes?: string;
  settings: StoreSettings;
}): Promise<{ saleId: string; invoiceNumber: string }> {
  const { actor, cart, paymentMethod } = params;
  if (cart.length === 0) throw new Error('السلة فارغة.');

  const sellerPartnerKey: PartnerKey =
    actor.role === 'admin'
      ? params.sellerPartnerKey
      : actor.role === 'employee'
        ? 'abu_assem'
        : actor.partnerKey;
  const sellerName = (actor.role === 'employee' ? actor.displayName : params.sellerName || partnerLabelAr(sellerPartnerKey)).slice(0, 80);

  const dateKey = todayKey();
  const saleId = genId('sal');
  const invoiceNumber = `${params.settings.invoicePrefix || 'INV'}-${dateKey.replace(/-/g, '').slice(2)}-${Math.floor(1000 + Math.random() * 9000)}`;

  try {
    await runTransaction(db, async (tx) => {
      // 1) Read settings, products, and batches first (Firestore transaction rule: all reads before writes!)
      const settingsSnap = await tx.get(doc(db, 'settings', 'store'));
      const liveSettings = settingsSnap.exists()
        ? ({ ...DEFAULT_SETTINGS, ...(settingsSnap.data() as Partial<StoreSettings>) } as StoreSettings)
        : DEFAULT_SETTINGS;

      const prodDeductions = new Map<string, number>();
      const batchDeductions = new Map<string, number>();
      for (const line of cart) {
        const qty = Math.floor(Number(line.quantity) || 0);
        if (qty <= 0) throw new Error('إحدى الكميات غير صالحة.');
        prodDeductions.set(line.productId, (prodDeductions.get(line.productId) || 0) + qty);
        batchDeductions.set(line.batchId, (batchDeductions.get(line.batchId) || 0) + qty);
      }

      const prodMap = new Map<string, Product>();
      for (const pid of prodDeductions.keys()) {
        const pSnap = await tx.get(doc(db, 'products', pid));
        if (!pSnap.exists()) throw new Error('أحد المنتجات غير موجود.');
        prodMap.set(pid, { id: pSnap.id, ...(pSnap.data() as Omit<Product, 'id'>) });
      }

      const batchMap = new Map<string, ProductBatch>();
      for (const bid of batchDeductions.keys()) {
        const bSnap = await tx.get(doc(db, 'productBatches', bid));
        if (!bSnap.exists()) throw new Error('إحدى الدفعات غير موجودة.');
        batchMap.set(bid, { id: bSnap.id, ...(bSnap.data() as Omit<ProductBatch, 'id'>) });
      }

      // Validate sufficient stock
      for (const [bid, needed] of batchDeductions.entries()) {
        const b = batchMap.get(bid)!;
        if (Number(b.remainingQty || 0) < needed) {
          throw new Error(`الكمية غير متوفرة في الدفعة المحددة (المتاح: ${Number(b.remainingQty || 0)}).`);
        }
      }
      for (const [pid, needed] of prodDeductions.entries()) {
        const p = prodMap.get(pid)!;
        if (Number(p.currentStock || 0) < needed) {
          throw new Error(`المخزون غير كافٍ للمنتج ${p.name}.`);
        }
      }

      // 2) Perform all writes
      const sym = liveSettings.currencySymbol || '$';
      const baseRateSnap = {
        ruleId: liveSettings.activeProfitRuleId || 'rule_candy_zone_thirds_halves',
        ...liveSettings.profitRates,
      };

      for (const [bid, d] of batchDeductions.entries()) {
        const b = batchMap.get(bid)!;
        tx.update(doc(db, 'productBatches', bid), {
          remainingQty: Number(b.remainingQty) - d,
        });
      }

      const newStockMap = new Map<string, number>();
      for (const [pid, d] of prodDeductions.entries()) {
        const p = prodMap.get(pid)!;
        const newStock = Number(p.currentStock) - d;
        newStockMap.set(pid, newStock);
        tx.update(doc(db, 'products', pid), {
          currentStock: newStock,
          updatedAt: serverTimestamp(),
        });
        if (newStock === 0) {
          tx.set(
            doc(db, 'notifications', genId('ntf')),
            buildNotificationDoc(actor.uid, {
              targetPartnerKey: 'all',
              type: 'out_of_stock',
              title: `نفاد المخزون: ${p.name}`,
              body: `نفدت الكمية بالكامل من المنتج ${p.name}. يرجى توريد دفعة جديدة.`,
              referenceId: pid,
            })
          );
        } else if (newStock <= Number(p.minStock || 0)) {
          tx.set(
            doc(db, 'notifications', genId('ntf')),
            buildNotificationDoc(actor.uid, {
              targetPartnerKey: 'all',
              type: 'low_stock',
              title: `تنبيه انخفاض المخزون: ${p.name}`,
              body: `المتبقي من ${p.name} هو ${newStock} قطعة (الحد الأدنى: ${Number(p.minStock || 0)}).`,
              referenceId: pid,
            })
          );
        }
      }

      let subtotal = 0;
      let discountTotal = 0;
      let netTotal = 0;
      let totalCost = 0;
      let grossProfit = 0;
      let basharShareTotal = 0;
      let abuAssemProdTotal = 0;
      let storeShareTotal = 0;
      let itemCount = 0;

      for (const line of cart) {
        const qty = Math.floor(Number(line.quantity));
        const prod = prodMap.get(line.productId)!;
        const batch = batchMap.get(line.batchId)!;
        const unitCost = round2(Number(batch.unitCost));
        const requestedSell = round2(Math.max(0, Number(line.unitSellPrice) || 0));
        const unitSellPrice = actor.role === 'employee' ? round2(Number(prod.defaultSellPrice || 0)) : requestedSell;
        const lineSub = round2(unitSellPrice * qty);
        const disc = actor.role === 'employee' ? 0 : Math.min(round2(Math.max(0, Number(line.discountAmount) || 0)), lineSub);
        const ownerKey: PartnerKey = prod.ownerPartnerKey;
        const lineRates = getRatesForOwner(ownerKey, liveSettings);
        const lineRateSnap = {
          ruleId: liveSettings.activeProfitRuleId || 'rule_candy_zone_thirds_halves',
          ...lineRates,
          ownerPartnerKey: ownerKey,
        };
        const calc = calculateProfitSplit(unitSellPrice, unitCost, qty, disc, lineRates);

        subtotal = round2(subtotal + lineSub);
        discountTotal = round2(discountTotal + disc);
        netTotal = round2(netTotal + calc.lineTotal);
        totalCost = round2(totalCost + calc.lineCost);
        grossProfit = round2(grossProfit + calc.lineProfit);
        basharShareTotal = round2(basharShareTotal + calc.basharShare);
        abuAssemProdTotal = round2(abuAssemProdTotal + calc.abuAssemProductShare);
        storeShareTotal = round2(storeShareTotal + calc.storeShare);
        itemCount += qty;

        const itemId = genId('sli');
        tx.set(
          doc(db, 'saleItems', itemId),
          stripUndefined({
            saleId,
            invoiceNumber,
            productId: prod.id,
            batchId: batch.id,
            batchCode: batch.batchCode,
            productName: prod.name,
            sku: prod.sku,
            ownerPartnerKey: ownerKey,
            sellerPartnerKey,
            sellerUid: actor.uid,
            quantity: qty,
            returnedQuantity: 0,
            unitSellPrice,
            unitCost,
            discountAmount: disc,
            lineTotal: calc.lineTotal,
            lineCost: calc.lineCost,
            lineProfit: calc.lineProfit,
            basharShare: calc.basharShare,
            abuAssemProductShare: calc.abuAssemProductShare,
            storeShare: calc.storeShare,
            abuAssemTotalShare: calc.abuAssemTotalShare,
            profitRuleSnapshot: lineRateSnap,
            dateKey,
            createdAt: serverTimestamp(),
          })
        );

        tx.set(doc(db, 'profitDistributions', genId('dst')), {
          saleId,
          saleItemId: itemId,
          invoiceNumber,
          productOwner: ownerKey,
          sellerPartnerKey,
          grossProfit: calc.lineProfit,
          basharShare: calc.basharShare,
          abuAssemProductShare: calc.abuAssemProductShare,
          storeShare: calc.storeShare,
          abuAssemTotalShare: calc.abuAssemTotalShare,
          ruleVersionId: lineRateSnap.ruleId,
          rates: lineRateSnap,
          status: 'active',
          dateKey,
          createdAt: serverTimestamp(),
        });

        if (calc.basharShare !== 0) {
          tx.set(doc(db, 'financialLedger', genId('ldg')), {
            entryType: 'sale',
            referenceId: saleId,
            referenceNumber: invoiceNumber,
            description: `حصة بشار من بيع ${prod.name} (${qty} قطعة)`.slice(0, 300),
            partnerKey: 'bashar',
            debit: calc.basharShare < 0 ? Math.abs(calc.basharShare) : 0,
            credit: calc.basharShare > 0 ? calc.basharShare : 0,
            netEffect: calc.basharShare,
            currency: liveSettings.currency || 'USD',
            recordedBy: actor.uid,
            recordedByName: actor.displayName.slice(0, 80),
            dateKey,
            createdAt: serverTimestamp(),
          });
        }
        if (calc.abuAssemTotalShare !== 0) {
          tx.set(doc(db, 'financialLedger', genId('ldg')), {
            entryType: 'sale',
            referenceId: saleId,
            referenceNumber: invoiceNumber,
            description: `حصة رغيد والمحل من بيع ${prod.name} (${qty} قطعة)`.slice(0, 300),
            partnerKey: 'abu_assem',
            debit: calc.abuAssemTotalShare < 0 ? Math.abs(calc.abuAssemTotalShare) : 0,
            credit: calc.abuAssemTotalShare > 0 ? calc.abuAssemTotalShare : 0,
            netEffect: calc.abuAssemTotalShare,
            currency: liveSettings.currency || 'USD',
            recordedBy: actor.uid,
            recordedByName: actor.displayName.slice(0, 80),
            dateKey,
            createdAt: serverTimestamp(),
          });
        }

        const remainingStock = newStockMap.get(prod.id) ?? 0;
        if (ownerKey === 'bashar') {
          tx.set(
            doc(db, 'notifications', genId('ntf')),
            buildNotificationDoc(actor.uid, {
              targetPartnerKey: 'bashar',
              type: 'sale',
              title: `مبروك بشار! تم بيع ${prod.name}`,
              body: `تم بيع منتج من منتجاتك: ${prod.name}\nالكمية: ${qty}\nسعر البيع: ${calc.lineTotal}${sym}\nتكلفة المنتج: ${calc.lineCost}${sym}\nالربح: ${calc.lineProfit}${sym}\nحصتك: ${calc.basharShare}${sym}\nالمخزون المتبقي: ${remainingStock} قطع.`,
              referenceId: saleId,
            })
          );
        } else {
          tx.set(
            doc(db, 'notifications', genId('ntf')),
            buildNotificationDoc(actor.uid, {
              targetPartnerKey: 'abu_assem',
              type: 'sale',
              title: `بيع جديد: ${prod.name}`,
              body: `تم بيع ${qty} قطعة بواسطة ${sellerName} بقيمة ${calc.lineTotal}${sym} (ربح: ${calc.lineProfit}${sym} · حصة رغيد: ${calc.abuAssemProductShare}${sym} · حصة المحل: ${calc.storeShare}${sym}).`,
              referenceId: saleId,
            })
          );
        }
      }

      const rawPaid = Number.isFinite(params.paidAmount) ? params.paidAmount : netTotal;
      const paidAmount = Math.min(Math.max(0, round2(rawPaid)), netTotal);
      const remainingAmount = round2(netTotal - paidAmount);
      const paymentStatus = remainingAmount <= 0.009 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

      tx.set(
        doc(db, 'sales', saleId),
        stripUndefined({
          invoiceNumber,
          sellerUid: actor.uid,
          sellerName,
          sellerPartnerKey,
          customerName: params.customerName?.trim() ? params.customerName.trim().slice(0, 100) : undefined,
          subtotal,
          discountTotal,
          netTotal,
          totalCost,
          grossProfit,
          basharShare: basharShareTotal,
          abuAssemProductShare: abuAssemProdTotal,
          storeShare: storeShareTotal,
          abuAssemTotalShare: round2(abuAssemProdTotal + storeShareTotal),
          paidAmount,
          remainingAmount,
          paymentMethod,
          paymentStatus,
          status: 'completed',
          itemCount,
          profitRuleSnapshot: baseRateSnap,
          notes: params.notes?.trim() ? params.notes.trim().slice(0, 400) : undefined,
          dateKey,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      tx.set(
        doc(db, 'auditLogs', genId('aud')),
        buildAuditDoc(actor, 'create_sale', 'sales', saleId, `إصدار فاتورة ${invoiceNumber} بإجمالي ${netTotal}${sym}`)
      );
    });
    return { saleId, invoiceNumber };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sales/${saleId}`);
  }
}

export async function updateSalePayment(
  actor: UserProfile,
  sale: Sale,
  newPaidAmount: number
): Promise<void> {
  const netTotal = Number(sale.netTotal || 0);
  const paidAmount = Math.min(Math.max(0, round2(newPaidAmount)), netTotal);
  const remainingAmount = round2(netTotal - paidAmount);
  const paymentStatus = remainingAmount <= 0.009 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sales', sale.id), {
      paidAmount,
      remainingAmount,
      paymentStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'update_sale_payment', 'sales', sale.id, `تحديث سداد الفاتورة ${sale.invoiceNumber}: ${paidAmount} / ${netTotal}`)
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sales/${sale.id}`);
  }
}

// ==================== SALES RETURNS ====================
export async function executeReturnTransaction(params: {
  actor: UserProfile;
  saleItem: SaleItem;
  returnQty: number;
  restock: boolean;
  reason: string;
  currency: string;
}): Promise<string> {
  const { actor, saleItem, restock, currency } = params;
  const qty = Math.floor(Number(params.returnQty) || 0);
  const reason = params.reason.trim().slice(0, 300);
  if (qty <= 0 || !reason) throw new Error('الكمية المرتجعة وسبب الإرجاع مطلوبان.');

  const retId = genId('ret');
  const dateKey = todayKey();

  try {
    await runTransaction(db, async (tx) => {
      const itemRef = doc(db, 'saleItems', saleItem.id);
      const saleRef = doc(db, 'sales', saleItem.saleId);
      const prodRef = doc(db, 'products', saleItem.productId);
      const batchRef = doc(db, 'productBatches', saleItem.batchId);

      const [itemSnap, saleSnap, prodSnap, batchSnap] = await Promise.all([
        tx.get(itemRef),
        tx.get(saleRef),
        restock ? tx.get(prodRef) : Promise.resolve(null),
        restock ? tx.get(batchRef) : Promise.resolve(null),
      ]);

      if (!itemSnap.exists()) throw new Error('بند الفاتورة غير موجود.');
      const liveItem = { id: itemSnap.id, ...(itemSnap.data() as Omit<SaleItem, 'id'>) };
      const avail = Number(liveItem.quantity) - Number(liveItem.returnedQuantity);
      if (qty > avail) throw new Error(`الكمية المتاحة للإرجاع فقط: ${avail}.`);

      const rev = calculateReturnReversal(liveItem, qty);
      const newReturned = Number(liveItem.returnedQuantity) + qty;

      tx.update(itemRef, { returnedQuantity: newReturned });
      if (saleSnap.exists()) {
        tx.update(saleRef, {
          status: newReturned >= Number(liveItem.quantity) ? 'returned' : 'partially_returned',
          updatedAt: serverTimestamp(),
        });
      }

      if (restock && prodSnap?.exists()) {
        const curProd = prodSnap.data() as Product;
        tx.update(prodRef, {
          currentStock: Number(curProd.currentStock || 0) + qty,
          updatedAt: serverTimestamp(),
        });
      }
      if (restock && batchSnap?.exists()) {
        const curBatch = batchSnap.data() as ProductBatch;
        tx.update(batchRef, {
          remainingQty: Math.min(Number(curBatch.initialQty), Number(curBatch.remainingQty) + qty),
        });
      }

      tx.set(doc(db, 'returns', retId), {
        saleId: liveItem.saleId,
        invoiceNumber: liveItem.invoiceNumber,
        saleItemId: liveItem.id,
        productId: liveItem.productId,
        productName: liveItem.productName,
        batchId: liveItem.batchId,
        ownerPartnerKey: liveItem.ownerPartnerKey,
        quantityReturned: qty,
        restock,
        refundAmount: rev.refundAmount,
        costReversed: rev.costReversed,
        profitReversed: rev.profitReversed,
        basharShareReversed: rev.basharShareReversed,
        abuAssemProductShareReversed: rev.abuAssemProductShareReversed,
        storeShareReversed: rev.storeShareReversed,
        reason,
        processedBy: actor.uid,
        processedByName: actor.displayName.slice(0, 80),
        dateKey,
        createdAt: serverTimestamp(),
      });

      if (rev.basharShareReversed !== 0) {
        tx.set(doc(db, 'financialLedger', genId('ldg')), {
          entryType: 'return',
          referenceId: retId,
          referenceNumber: liveItem.invoiceNumber,
          description: `عكس حصة بشار بسبب إرجاع ${qty} × ${liveItem.productName}`.slice(0, 300),
          partnerKey: 'bashar',
          debit: rev.basharShareReversed > 0 ? rev.basharShareReversed : 0,
          credit: rev.basharShareReversed < 0 ? Math.abs(rev.basharShareReversed) : 0,
          netEffect: -rev.basharShareReversed,
          currency: currency || 'USD',
          recordedBy: actor.uid,
          recordedByName: actor.displayName.slice(0, 80),
          dateKey,
          createdAt: serverTimestamp(),
        });
      }

      const aaRev = round2(rev.abuAssemProductShareReversed + rev.storeShareReversed);
      if (aaRev !== 0) {
        tx.set(doc(db, 'financialLedger', genId('ldg')), {
          entryType: 'return',
          referenceId: retId,
          referenceNumber: liveItem.invoiceNumber,
          description: `عكس حصة رغيد والمحل بسبب إرجاع ${qty} × ${liveItem.productName}`.slice(0, 300),
          partnerKey: 'abu_assem',
          debit: aaRev > 0 ? aaRev : 0,
          credit: aaRev < 0 ? Math.abs(aaRev) : 0,
          netEffect: -aaRev,
          currency: currency || 'USD',
          recordedBy: actor.uid,
          recordedByName: actor.displayName.slice(0, 80),
          dateKey,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(
        doc(db, 'notifications', genId('ntf')),
        buildNotificationDoc(actor.uid, {
          targetPartnerKey: 'all',
          type: 'return',
          title: `تم تسجيل مرتجع: ${liveItem.productName}`,
          body: `الكمية المرتجعة: ${qty} · الفاتورة: ${liveItem.invoiceNumber} · السبب: ${reason}`,
          referenceId: retId,
        })
      );
      tx.set(
        doc(db, 'auditLogs', genId('aud')),
        buildAuditDoc(actor, 'sales_return', 'returns', retId, `إرجاع ${qty} من ${liveItem.productName}`, { reason })
      );
    });
    return retId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `returns/${retId}`);
  }
}

// ==================== EXPENSES ====================
export async function createExpense(
  actor: UserProfile,
  input: {
    title: string;
    category: ExpenseCategory;
    amount: number;
    borneBy: ExpenseBorneBy;
    notes?: string;
    expenseDate: string;
    currency: string;
  }
): Promise<string> {
  const expId = genId('exp');
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));
  const title = input.title.trim().slice(0, 140);

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'expenses', expId),
      stripUndefined({
        title,
        category: input.category,
        amount,
        borneBy: input.borneBy,
        notes: input.notes?.trim() ? input.notes.trim().slice(0, 400) : undefined,
        expenseDate: input.expenseDate.slice(0, 16),
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        createdAt: serverTimestamp(),
      })
    );

    if (input.borneBy === 'shared') {
      const half = round2(amount / 2);
      const other = round2(amount - half);
      batch.set(doc(db, 'financialLedger', genId('ldg')), {
        entryType: 'expense',
        referenceId: expId,
        description: `مصروف مشترك (نصف): ${title}`.slice(0, 300),
        partnerKey: 'bashar',
        debit: half,
        credit: 0,
        netEffect: -half,
        currency: input.currency || 'USD',
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        dateKey: input.expenseDate.slice(0, 16),
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'financialLedger', genId('ldg')), {
        entryType: 'expense',
        referenceId: expId,
        description: `مصروف مشترك (نصف): ${title}`.slice(0, 300),
        partnerKey: 'abu_assem',
        debit: other,
        credit: 0,
        netEffect: -other,
        currency: input.currency || 'USD',
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        dateKey: input.expenseDate.slice(0, 16),
        createdAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'financialLedger', genId('ldg')), {
        entryType: 'expense',
        referenceId: expId,
        description: `مصروف: ${title}`.slice(0, 300),
        partnerKey: input.borneBy,
        debit: amount,
        credit: 0,
        netEffect: -amount,
        currency: input.currency || 'USD',
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        dateKey: input.expenseDate.slice(0, 16),
        createdAt: serverTimestamp(),
      });
    }

    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'create_expense', 'expenses', expId, `مصروف: ${title} (${amount})`)
    );
    await batch.commit();
    return expId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${expId}`);
  }
}

// ==================== SETTLEMENTS ====================
export async function createSettlement(
  actor: UserProfile,
  input: {
    type: SettlementType;
    partnerKey: PartnerKey;
    direction: SettlementDirection;
    amount: number;
    method: 'cash' | 'card' | 'bank' | 'other';
    referenceNo?: string;
    notes?: string;
    status: SettlementStatus;
    settlementDate: string;
    currency: string;
  }
): Promise<string> {
  const stlId = genId('stl');
  const amount = round2(Math.max(0.01, Number(input.amount) || 0));
  const isOut = input.direction === 'out_to_partner';

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'settlements', stlId),
      stripUndefined({
        type: input.type,
        partnerKey: input.partnerKey,
        direction: input.direction,
        amount,
        method: input.method,
        referenceNo: input.referenceNo?.trim() ? input.referenceNo.trim().slice(0, 60) : undefined,
        notes: input.notes?.trim() ? input.notes.trim().slice(0, 400) : undefined,
        status: input.status || 'approved',
        settlementDate: input.settlementDate.slice(0, 16),
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        createdAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(db, 'financialLedger', genId('ldg')),
      stripUndefined({
        entryType: 'settlement',
        referenceId: stlId,
        referenceNumber: input.referenceNo?.trim() ? input.referenceNo.trim().slice(0, 60) : undefined,
        description: `${isOut ? 'صرف/سحب' : 'دفعة مستلمة'} - ${partnerLabelAr(input.partnerKey)}`,
        partnerKey: input.partnerKey,
        debit: isOut ? amount : 0,
        credit: isOut ? 0 : amount,
        netEffect: isOut ? -amount : amount,
        currency: input.currency || 'USD',
        recordedBy: actor.uid,
        recordedByName: actor.displayName.slice(0, 80),
        dateKey: input.settlementDate.slice(0, 16),
        createdAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(db, 'notifications', genId('ntf')),
      buildNotificationDoc(actor.uid, {
        targetPartnerKey: input.partnerKey,
        type: 'settlement',
        title: `تسوية مالية جديدة (${partnerLabelAr(input.partnerKey)})`,
        body: `تم تسجيل حركة بقيمة ${amount} (${isOut ? 'صرف/تسديد مستحقات' : 'دفعة مستلمة'}).`,
        referenceId: stlId,
      })
    );
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'create_settlement', 'settlements', stlId, `تسوية ${partnerLabelAr(input.partnerKey)}: ${amount}`)
    );
    await batch.commit();
    return stlId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `settlements/${stlId}`);
  }
}

// ==================== REPORTS ====================
export async function generateAndArchiveReport(params: {
  actor: UserProfile;
  reportType: ReportType;
  startDate: string;
  endDate: string;
  settings: StoreSettings;
  sales: Sale[];
  saleItems: SaleItem[];
  returns: SalesReturn[];
  expenses: Expense[];
  settlements: Settlement[];
}): Promise<DailyReport> {
  const { actor, reportType, startDate, endDate, settings } = params;
  const periodKey = startDate === endDate ? startDate : `${startDate}_${endDate}`;
  const reportId = `${reportType}_${periodKey}_${Date.now().toString(36).slice(-4)}`.replace(/[^a-zA-Z0-9_\-]/g, '_');

  const periodSales = params.sales.filter((s) => s.dateKey >= startDate && s.dateKey <= endDate);
  const periodItems = params.saleItems.filter((i) => i.dateKey >= startDate && i.dateKey <= endDate);
  const periodReturns = params.returns.filter((r) => r.dateKey >= startDate && r.dateKey <= endDate);
  const periodExpenses = params.expenses.filter((e) => e.expenseDate >= startDate && e.expenseDate <= endDate);
  const periodSettlements = params.settlements.filter(
    (s) => s.settlementDate >= startDate && s.settlementDate <= endDate && s.status === 'approved'
  );

  let totalSales = 0,
    unitsSold = 0,
    totalCost = 0,
    grossProfit = 0;
  let basharSalesTotal = 0,
    basharUnits = 0,
    basharCost = 0,
    basharProfitGenerated = 0,
    basharProfitShare = 0;
  let abuAssemPersonalSalesTotal = 0,
    abuAssemProductShare = 0,
    storeProfitShare = 0;
  const itemsSnapshot: DailyReport['itemsSnapshot'] = [];

  for (const item of periodItems) {
    const qty = Number(item.quantity || 0);
    const activeQty = Math.max(0, qty - Number(item.returnedQuantity || 0));
    if (activeQty <= 0) continue;
    const ratio = qty > 0 ? activeQty / qty : 0;
    const lineTotal = round2(Number(item.lineTotal || 0) * ratio);
    const lineCost = round2(Number(item.lineCost || 0) * ratio);
    const lineProfit = round2(Number(item.lineProfit || 0) * ratio);
    const bShare = round2(Number(item.basharShare || 0) * ratio);
    const aaProd = round2(Number(item.abuAssemProductShare || 0) * ratio);
    const stShare = round2(Number(item.storeShare || 0) * ratio);

    totalSales = round2(totalSales + lineTotal);
    unitsSold += activeQty;
    totalCost = round2(totalCost + lineCost);
    grossProfit = round2(grossProfit + lineProfit);

    if (item.sellerPartnerKey === 'bashar') {
      basharSalesTotal = round2(basharSalesTotal + lineTotal);
      basharUnits += activeQty;
      basharCost = round2(basharCost + lineCost);
    } else {
      abuAssemPersonalSalesTotal = round2(abuAssemPersonalSalesTotal + lineTotal);
    }
    if (item.ownerPartnerKey === 'bashar') basharProfitGenerated = round2(basharProfitGenerated + lineProfit);
    basharProfitShare = round2(basharProfitShare + bShare);
    abuAssemProductShare = round2(abuAssemProductShare + aaProd);
    storeProfitShare = round2(storeProfitShare + stShare);

    itemsSnapshot.push({
      productName: item.productName,
      sku: item.sku || '',
      quantity: activeQty,
      unitSellPrice: item.unitSellPrice,
      unitCost: item.unitCost,
      lineTotal,
      lineProfit,
      ownerPartnerKey: item.ownerPartnerKey,
      sellerPartnerKey: item.sellerPartnerKey,
    });
  }

  const expensesTotal = round2(periodExpenses.reduce((s, e) => s + Number(e.amount || 0), 0));
  const returnsTotal = round2(periodReturns.reduce((s, r) => s + Number(r.refundAmount || 0), 0));
  const basharReceived = round2(
    periodSettlements
      .filter((s) => s.partnerKey === 'bashar' && s.direction === 'out_to_partner')
      .reduce((sum, s) => sum + Number(s.amount || 0), 0)
  );
  const abuAssemReceived = round2(
    periodSettlements
      .filter((s) => s.partnerKey === 'abu_assem' && s.direction === 'out_to_partner')
      .reduce((sum, s) => sum + Number(s.amount || 0), 0)
  );

  const reportPayload = {
    reportType,
    periodKey: periodKey.slice(0, 40),
    startDate: startDate.slice(0, 16),
    endDate: endDate.slice(0, 16),
    currency: settings.currency || 'USD',
    currencySymbol: settings.currencySymbol || '$',
    storeName: settings.storeName || 'Candy Zone',
    summary: {
      totalSales,
      invoiceCount: periodSales.length,
      unitsSold,
      totalCost,
      grossProfit,
      expensesTotal,
      returnsTotal,
      netProfit: round2(grossProfit - expensesTotal),
    },
    basharSummary: {
      salesTotal: basharSalesTotal,
      unitsSold: basharUnits,
      costTotal: basharCost,
      profitGenerated: basharProfitGenerated,
      profitShare: basharProfitShare,
      receivedAmount: basharReceived,
      remainingDues: round2(basharProfitShare - basharReceived),
    },
    abuAssemSummary: {
      personalSalesTotal: abuAssemPersonalSalesTotal,
      basharSalesTotal,
      productProfitShare: abuAssemProductShare,
      storeProfitShare,
      totalProfitShare: round2(abuAssemProductShare + storeProfitShare),
      receivedAmount: abuAssemReceived,
      remainingDues: round2(abuAssemProductShare + storeProfitShare - abuAssemReceived),
    },
    itemsSnapshot: itemsSnapshot.slice(0, 150),
    generatedBy: actor.uid,
    generatedByName: actor.displayName.slice(0, 80),
    isAutoScheduled: false,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'dailyReports', reportId), reportPayload);
    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'generate_report', 'dailyReports', reportId, `إنشاء تقرير ${reportType} (${periodKey})`)
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `dailyReports/${reportId}`);
  }

  return {
    id: reportId,
    ...(reportPayload as unknown as Omit<DailyReport, 'id'>),
    createdAt: new Date().toISOString(),
  };
}

// ==================== STARTER CATALOG SEED (EXPLICIT ADMIN ACTION) ====================
export async function seedInitialStarterCatalog(actor: UserProfile, _settings: StoreSettings): Promise<void> {
  try {
    const existing = await getDocs(query(collection(db, 'products'), limit(1)));
    if (!existing.empty) return;

    const batch = writeBatch(db);
    const categories = [
      { id: 'cat_vehicles', name: 'سيارات وتحكم عن بُعد', description: 'سيارات سباق ومركبات أطفال' },
      { id: 'cat_blocks', name: 'مكعبات وبناء', description: 'ألعاب التركيب والهندسة للأطفال' },
      { id: 'cat_stem', name: 'ألعاب تعليمية وروبوتات', description: 'روبوتات وألعاب تنمية المهارات' },
      { id: 'cat_plush', name: 'دمى ومحشوات', description: 'دببة ودمى قماشية آمنة' },
    ];
    for (const c of categories) {
      batch.set(doc(db, 'categories', c.id), {
        name: c.name,
        description: c.description,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    const items: Array<{
      id: string;
      name: string;
      sku: string;
      barcode: string;
      categoryId: string;
      categoryName: string;
      imageUrl: string;
      buy: number;
      sell: number;
      qty: number;
      min: number;
      owner: PartnerKey;
    }> = [
      { id: 'prd_rc_car_01', name: 'سيارة ريموت كنترول دفع رباعي', sku: 'TOY-RC-101', barcode: '628100100101', categoryId: 'cat_vehicles', categoryName: 'سيارات وتحكم عن بُعد', imageUrl: GENERATED_ASSETS.rcCar, buy: 10, sell: 20, qty: 12, min: 4, owner: 'bashar' },
      { id: 'prd_blocks_01', name: 'مجموعة مكعبات معمارية خشبية', sku: 'TOY-BL-204', barcode: '628100100204', categoryId: 'cat_blocks', categoryName: 'مكعبات وبناء', imageUrl: GENERATED_ASSETS.buildingBlocks, buy: 14, sell: 28, qty: 9, min: 3, owner: 'abu_assem' },
      { id: 'prd_robot_01', name: 'روبوت تعليمي تفاعلي للأطفال', sku: 'TOY-RB-309', barcode: '628100100309', categoryId: 'cat_stem', categoryName: 'ألعاب تعليمية وروبوتات', imageUrl: GENERATED_ASSETS.robotEdu, buy: 22, sell: 40, qty: 3, min: 4, owner: 'bashar' },
      { id: 'prd_plush_01', name: 'دب محشو محبوك ناعم', sku: 'TOY-PL-412', barcode: '628100100412', categoryId: 'cat_plush', categoryName: 'دمى ومحشوات', imageUrl: GENERATED_ASSETS.plushBear, buy: 8, sell: 18, qty: 15, min: 5, owner: 'abu_assem' },
    ];
    for (const p of items) {
      batch.set(doc(db, 'products', p.id), {
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        categoryId: p.categoryId,
        categoryName: p.categoryName,
        imageUrl: p.imageUrl,
        defaultBuyPrice: p.buy,
        defaultSellPrice: p.sell,
        currentStock: p.qty,
        minStock: p.min,
        ownerPartnerKey: p.owner,
        notes: 'منتج افتراضي أولي',
        active: true,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'productBatches', `bat_${p.id}`), {
        productId: p.id,
        batchCode: `INIT-${p.sku.slice(-3)}`,
        unitCost: p.buy,
        initialQty: p.qty,
        remainingQty: p.qty,
        ownerPartnerKey: p.owner,
        supplierNote: 'دفعة افتتاحية أولية',
        receivedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }

    batch.set(
      doc(db, 'auditLogs', genId('aud')),
      buildAuditDoc(actor, 'seed_starter_catalog', 'products', 'starter', 'تهيئة الكتالوج الأولي (4 منتجات + 4 دفعات)')
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products');
  }
}
