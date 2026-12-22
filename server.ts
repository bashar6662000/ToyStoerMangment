import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || 'Raghed').trim();
const ADMIN_USERNAME_KEY = ADMIN_USERNAME.toLowerCase();
const ENV_ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const DATA_DIR = path.resolve(__dirname, 'data');
const DB_FILE = path.resolve(DATA_DIR, 'app_db.json');

type PartnerKey = 'bashar' | 'abu_assem';
type UserRole = 'admin' | 'partner' | 'employee';

interface StoredUser {
  uid: string;
  username: string;
  usernameKey: string;
  displayName: string;
  email: string;
  phone?: string;
  role: UserRole;
  partnerKey: PartnerKey;
  active: boolean;
  isPrimaryAdmin?: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface ProfitRates {
  basharPercent: number;
  abuAssemProductPercent: number;
  storePercent: number;
}

interface StoreDb {
  users: StoredUser[];
  settings: {
    storeName: string;
    logoUrl: string;
    currency: string;
    currencySymbol: string;
    defaultMinStock: number;
    reportScheduleTime: string;
    invoicePrefix: string;
    invoiceFooter: string;
    notificationsEnabled: boolean;
    activeProfitRuleId: string;
    profitRates: ProfitRates;
    raghedOwnerRates: ProfitRates;
    profitRuleHistory: Array<{
      ruleId: string;
      rates: ProfitRates;
      changedBy: string;
      changedByName: string;
      changedAtIso: string;
      note?: string;
    }>;
    updatedBy: string;
    updatedAt: string;
  };
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  productBatches: Array<Record<string, unknown>>;
  sales: Array<Record<string, unknown>>;
  saleItems: Array<Record<string, unknown>>;
  returns: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  settlements: Array<Record<string, unknown>>;
  profitDistributions: Array<Record<string, unknown>>;
  financialLedger: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  dailyReports: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signToken(payload: { uid: string; username: string; role: UserRole; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token: string): { uid: string; username: string; role: UserRole; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

const CANDY_ZONE_LOGO = '/assets/aistudio/20e8f09f-86df-437d-bd86-91109ae10c8a_d509f8e9.png';
const DEFAULT_BASHAR_RATES: ProfitRates = {
  basharPercent: 33.33,
  abuAssemProductPercent: 33.33,
  storePercent: 33.34,
};
const DEFAULT_RAGHED_RATES: ProfitRates = {
  basharPercent: 0,
  abuAssemProductPercent: 50,
  storePercent: 50,
};

function defaultDb(): StoreDb {
  return {
    users: [],
    settings: {
      storeName: 'Candy Zone',
      logoUrl: CANDY_ZONE_LOGO,
      currency: 'USD',
      currencySymbol: '$',
      defaultMinStock: 3,
      reportScheduleTime: '22:00',
      invoicePrefix: 'INV',
      invoiceFooter: 'شكراً لزيارتكم Candy Zone! الاستبدال والاسترجاع خلال 7 أيام مع إحضار الفاتورة.',
      notificationsEnabled: true,
      activeProfitRuleId: 'rule_candy_zone_thirds_halves',
      profitRates: { ...DEFAULT_BASHAR_RATES },
      raghedOwnerRates: { ...DEFAULT_RAGHED_RATES },
      profitRuleHistory: [],
      updatedBy: 'system',
      updatedAt: new Date().toISOString(),
    },
    categories: [],
    products: [],
    productBatches: [],
    sales: [],
    saleItems: [],
    returns: [],
    expenses: [],
    settlements: [],
    profitDistributions: [],
    financialLedger: [],
    notifications: [],
    dailyReports: [],
    auditLogs: [],
  };
}

let dbCache: StoreDb | null = null;
let writeQueue: Promise<void> = Promise.resolve();
const revokedTokens = new Set<string>();

function loadDb(): StoreDb {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreDb>;
      const merged = { ...defaultDb(), ...parsed };
      let migrated = false;
      if (merged.settings.activeProfitRuleId === 'rule_default_40_40_20') {
        merged.settings.profitRates = { ...DEFAULT_BASHAR_RATES };
        merged.settings.raghedOwnerRates = { ...DEFAULT_RAGHED_RATES };
        merged.settings.activeProfitRuleId = 'rule_candy_zone_thirds_halves';
        migrated = true;
      }
      if (!merged.settings.raghedOwnerRates) {
        merged.settings.raghedOwnerRates = { ...DEFAULT_RAGHED_RATES };
        migrated = true;
      }
      if (
        merged.settings.logoUrl === '/src/assets/images/store_logo_mark_1797755010872.jpg' ||
        merged.settings.logoUrl === '/assets/aistudio/WhatsApp_Image_2026-12-20_at_11.37.09_97d4db13.jpeg' ||
        merged.settings.logoUrl === '/assets/candy-zone-logo.png'
      ) {
        merged.settings.logoUrl = CANDY_ZONE_LOGO;
        migrated = true;
      }
      if (merged.settings.storeName === 'Toy Store Manager') {
        merged.settings.storeName = 'Candy Zone';
        migrated = true;
      }
      dbCache = merged;
      if (migrated) persistDbAtomic(dbCache);
      return dbCache;
    } catch {
      dbCache = defaultDb();
      return dbCache;
    }
  }
  dbCache = defaultDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), 'utf8');
  return dbCache;
}

function persistDbAtomic(db: StoreDb): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function withDbLock<T>(fn: (db: StoreDb) => T | Promise<T>): Promise<T> {
  const run = writeQueue.then(async () => {
    const db = loadDb();
    const res = await fn(db);
    persistDbAtomic(db);
    return res;
  });
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function toSafeUser(u: StoredUser) {
  return {
    uid: u.uid,
    username: u.username,
    displayName: u.displayName,
    email: u.email,
    phone: u.phone || '',
    role: u.role,
    partnerKey: u.partnerKey,
    active: u.active,
    isPrimaryAdmin: Boolean(u.isPrimaryAdmin),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function partnerLabelAr(key: string): string {
  if (key === 'bashar') return 'بشار';
  if (key === 'abu_assem') return 'رغيد';
  if (key === 'store') return 'المحل';
  return 'الجميع';
}

function ensureEnvAdmin(db: StoreDb): void {
  if (!ENV_ADMIN_PASSWORD) return;
  const existing = db.users.find((u) => u.usernameKey === ADMIN_USERNAME_KEY);
  const hashed = hashPassword(ENV_ADMIN_PASSWORD);
  const now = new Date().toISOString();
  if (!existing) {
    db.users.push({
      uid: 'usr_admin_primary',
      username: ADMIN_USERNAME,
      usernameKey: ADMIN_USERNAME_KEY,
      displayName: ADMIN_USERNAME,
      email: `${ADMIN_USERNAME_KEY}@store.local`,
      role: 'admin',
      partnerKey: 'abu_assem',
      active: true,
      isPrimaryAdmin: true,
      passwordSalt: hashed.salt,
      passwordHash: hashed.hash,
      createdAt: now,
      updatedAt: now,
    });
    persistDbAtomic(db);
  }
}

function pushAudit(
  db: StoreDb,
  actor: StoredUser,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  extra?: { beforeData?: Record<string, unknown>; afterData?: Record<string, unknown>; reason?: string }
) {
  db.auditLogs.unshift({
    id: genId('aud'),
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    action: action.slice(0, 64),
    entityType: entityType.slice(0, 40),
    entityId: entityId.slice(0, 128),
    summary: summary.slice(0, 400),
    beforeData: extra?.beforeData,
    afterData: extra?.afterData,
    reason: extra?.reason?.slice(0, 300),
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) db.auditLogs.length = 500;
}

function pushNotification(
  db: StoreDb,
  actorUid: string,
  input: {
    targetPartnerKey: 'bashar' | 'abu_assem' | 'all';
    type: string;
    title: string;
    body: string;
    referenceId?: string;
  }
) {
  db.notifications.unshift({
    id: genId('ntf'),
    targetPartnerKey: input.targetPartnerKey,
    type: input.type,
    title: input.title.slice(0, 140),
    body: input.body.slice(0, 1000),
    readBy: [],
    referenceId: input.referenceId,
    createdBy: actorUid,
    createdAt: new Date().toISOString(),
  });
  if (db.notifications.length > 200) db.notifications.length = 200;
}

function calculateProfitSplit(
  unitSellPrice: number,
  unitCost: number,
  quantity: number,
  discountAmount: number,
  rates: ProfitRates
) {
  const safeQty = Math.max(0, quantity);
  const subtotal = round2(unitSellPrice * safeQty);
  const safeDiscount = Math.min(Math.max(0, round2(discountAmount)), subtotal);
  const lineTotal = round2(subtotal - safeDiscount);
  const lineCost = round2(Math.max(0, unitCost) * safeQty);
  const lineProfit = round2(lineTotal - lineCost);

  const isExactThirds =
    Math.abs(rates.basharPercent - 33.33) < 0.02 &&
    Math.abs(rates.abuAssemProductPercent - 33.33) < 0.02 &&
    Math.abs(rates.storePercent - 33.34) < 0.02;

  const basharShare = isExactThirds
    ? round2(lineProfit / 3)
    : round2(lineProfit * (rates.basharPercent / 100));
  const abuAssemProductShare = isExactThirds
    ? round2(lineProfit / 3)
    : round2(lineProfit * (rates.abuAssemProductPercent / 100));
  const storeShare = round2(lineProfit - basharShare - abuAssemProductShare);
  const abuAssemTotalShare = round2(abuAssemProductShare + storeShare);

  return { lineTotal, lineCost, lineProfit, basharShare, abuAssemProductShare, storeShare, abuAssemTotalShare };
}

// Initialize DB at boot
ensureEnvAdmin(loadDb());

const app = express();
app.use(express.json({ limit: '5mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

interface AuthedRequest extends express.Request {
  user?: StoredUser;
  token?: string;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || revokedTokens.has(token)) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة. يرجى تسجيل الدخول مجدداً.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'جلسة غير صالحة. يرجى تسجيل الدخول مجدداً.' });
    return;
  }
  const db = loadDb();
  const user = db.users.find((u) => u.uid === payload.uid && u.active);
  if (!user) {
    res.status(401).json({ error: 'الحساب غير موجود أو موقوف.' });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      res.status(403).json({ error: 'هذا الإجراء متاح لمدير النظام فقط.' });
      return;
    }
    next();
  });
}

function requirePartnerOrAdmin(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'partner') {
      res.status(403).json({ error: 'لا تملك صلاحية تنفيذ هذا الإجراء.' });
      return;
    }
    next();
  });
}

function isValidRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'partner' || value === 'employee';
}

function roleLabelAr(role: UserRole): string {
  if (role === 'admin') return 'مدير النظام (رغيد)';
  if (role === 'partner') return 'شريك';
  return 'موظف عادي';
}

function redactProfitSnapshotForPartner(snap: unknown, pk: PartnerKey): Record<string, unknown> {
  const s = (snap && typeof snap === 'object' ? snap : {}) as Record<string, unknown>;
  return {
    ruleId: s.ruleId || '',
    basharPercent: pk === 'bashar' ? Number(s.basharPercent || 0) : 0,
    abuAssemProductPercent: pk === 'abu_assem' ? Number(s.abuAssemProductPercent || 0) : 0,
    storePercent: pk === 'abu_assem' ? Number(s.storePercent || 0) : 0,
    ownerPartnerKey: s.ownerPartnerKey,
  };
}

const ZERO_PROFIT_SNAPSHOT = {
  ruleId: '',
  basharPercent: 0,
  abuAssemProductPercent: 0,
  storePercent: 0,
};

// ==================== AUTH ROUTES ====================
app.get('/api/auth/status', (_req, res) => {
  const db = loadDb();
  const hasPrimary = db.users.some((u) => u.usernameKey === ADMIN_USERNAME_KEY || u.isPrimaryAdmin);
  res.json({
    adminUsername: ADMIN_USERNAME,
    needsAdminSetup: !ENV_ADMIN_PASSWORD && !hasPrimary,
  });
});

// One-time bootstrap route for claiming the primary admin account (Raghed)
app.post('/api/auth/setup', async (req, res) => {
  try {
    const password = String(req.body?.password || '');
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }
    const result = await withDbLock((db) => {
      if (ENV_ADMIN_PASSWORD) {
        return { error: 'تم إعداد حساب المدير مسبقاً عبر إعدادات الخادم.', status: 403 as const };
      }
      const alreadyExists = db.users.some((u) => u.usernameKey === ADMIN_USERNAME_KEY || u.isPrimaryAdmin);
      if (alreadyExists) {
        return { error: 'تم تفعيل حساب المدير مسبقاً. يرجى تسجيل الدخول.', status: 409 as const };
      }
      const { salt, hash } = hashPassword(password);
      const now = new Date().toISOString();
      const adminUser: StoredUser = {
        uid: 'usr_admin_primary',
        username: ADMIN_USERNAME,
        usernameKey: ADMIN_USERNAME_KEY,
        displayName: ADMIN_USERNAME,
        email: `${ADMIN_USERNAME_KEY}@store.local`,
        role: 'admin',
        partnerKey: 'abu_assem',
        active: true,
        isPrimaryAdmin: true,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(adminUser);
      pushAudit(db, adminUser, 'setup_admin', 'users', adminUser.uid, `تفعيل حساب المدير الأساسي (${ADMIN_USERNAME})`);
      const token = signToken({
        uid: adminUser.uid,
        username: adminUser.username,
        role: adminUser.role,
        exp: Date.now() + SESSION_TTL_MS,
      });
      return { token, user: toSafeUser(adminUser), status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ token: result.token, user: result.user });
  } catch (err) {
    console.error('Setup error:', err);
    res.status(500).json({ error: 'تعذّر إتمام إعداد حساب المدير.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!rawUsername || !password) {
      res.status(400).json({ error: 'يرجى إدخال اسم المستخدم وكلمة المرور.' });
      return;
    }
    const usernameKey = rawUsername.toLowerCase();
    const db = loadDb();

    // If ADMIN_PASSWORD env var is set, it always overrides the stored hash for the primary admin
    if (ENV_ADMIN_PASSWORD && usernameKey === ADMIN_USERNAME_KEY) {
      if (!safeEqualStrings(password, ENV_ADMIN_PASSWORD)) {
        res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
        return;
      }
      const admin = db.users.find((u) => u.usernameKey === ADMIN_USERNAME_KEY);
      if (!admin) {
        res.status(500).json({ error: 'حساب المدير غير مهيأ.' });
        return;
      }
      const token = signToken({
        uid: admin.uid,
        username: admin.username,
        role: admin.role,
        exp: Date.now() + SESSION_TTL_MS,
      });
      res.json({ token, user: toSafeUser(admin) });
      return;
    }

    const user = db.users.find((u) => u.usernameKey === usernameKey);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'تم إيقاف هذا الحساب. يرجى مراجعة المدير.' });
      return;
    }
    const token = signToken({
      uid: user.uid,
      username: user.username,
      role: user.role,
      exp: Date.now() + SESSION_TTL_MS,
    });
    res.json({ token, user: toSafeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء تسجيل الدخول.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: toSafeUser(req.user!) });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.token) revokedTokens.add(req.token);
  res.json({ ok: true });
});

// ==================== USER MANAGEMENT (ADMIN ONLY) ====================
app.get('/api/users', requireAdmin, (_req, res) => {
  const db = loadDb();
  res.json({ users: db.users.map(toSafeUser) });
});

app.post('/api/users', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || username).trim().slice(0, 80);
    const phone = String(req.body?.phone || '').trim().slice(0, 32);
    const role: UserRole = isValidRole(req.body?.role) ? req.body.role : 'employee';
    const partnerKey: PartnerKey = req.body?.partnerKey === 'abu_assem' ? 'abu_assem' : 'bashar';

    if (!/^[a-zA-Z0-9_.\-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً أو رقماً بدون مسافات.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      return;
    }

    const usernameKey = username.toLowerCase();
    const result = await withDbLock((db) => {
      if (db.users.some((u) => u.usernameKey === usernameKey)) {
        return { error: 'اسم المستخدم مستخدم بالفعل.', status: 409 as const };
      }
      const { salt, hash } = hashPassword(password);
      const now = new Date().toISOString();
      const newUser: StoredUser = {
        uid: genId('usr'),
        username,
        usernameKey,
        displayName,
        email: `${usernameKey}@store.local`,
        phone,
        role,
        partnerKey,
        active: true,
        isPrimaryAdmin: false,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(newUser);
      pushAudit(
        db,
        req.user!,
        'create_user',
        'users',
        newUser.uid,
        `إنشاء حساب جديد: ${newUser.displayName} (@${newUser.username}) - ${roleLabelAr(role)}`
      );
      return { user: toSafeUser(newUser), status: 201 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ user: result.user });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'تعذّر إنشاء الحساب.' });
  }
});

app.patch('/api/users/:uid', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const uid = String(req.params.uid || '');
    const result = await withDbLock((db) => {
      const target = db.users.find((u) => u.uid === uid);
      if (!target) return { error: 'المستخدم غير موجود.', status: 404 as const };

      if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
        target.displayName = req.body.displayName.trim().slice(0, 80);
      }
      if (typeof req.body?.phone === 'string') {
        target.phone = req.body.phone.trim().slice(0, 32);
      }
      if (!target.isPrimaryAdmin) {
        if (isValidRole(req.body?.role)) {
          target.role = req.body.role;
        }
        if (typeof req.body?.active === 'boolean') {
          target.active = req.body.active;
        }
      }
      if (req.body?.partnerKey === 'bashar' || req.body?.partnerKey === 'abu_assem') {
        target.partnerKey = req.body.partnerKey;
      }
      if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length > 0) {
        if (req.body.newPassword.length < 6) {
          return { error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.', status: 400 as const };
        }
        const hashed = hashPassword(req.body.newPassword);
        target.passwordSalt = hashed.salt;
        target.passwordHash = hashed.hash;
      }
      target.updatedAt = new Date().toISOString();
      pushAudit(db, req.user!, 'update_user', 'users', target.uid, `تعديل بيانات الحساب @${target.username}`);
      return { user: toSafeUser(target), status: 200 as const };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ user: result.user });
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'تعذّر تحديث الحساب.' });
  }
});

app.delete('/api/users/:uid', requireAdmin, async (req: AuthedRequest, res) => {
  const uid = String(req.params.uid || '');
  const result = await withDbLock((db) => {
    const idx = db.users.findIndex((u) => u.uid === uid);
    if (idx < 0) return { error: 'المستخدم غير موجود.', status: 404 as const };
    const target = db.users[idx];
    if (target.isPrimaryAdmin || target.uid === req.user!.uid) {
      return { error: 'لا يمكن حذف حساب المدير الأساسي أو الحساب الحالي.', status: 400 as const };
    }
    db.users.splice(idx, 1);
    pushAudit(db, req.user!, 'delete_user', 'users', target.uid, `حذف الحساب @${target.username}`);
    return { ok: true, status: 200 as const };
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

// ==================== STORE DATA SNAPSHOT (ROLE-SCOPED & REDACTED) ====================
app.get('/api/data', requireAuth, (req: AuthedRequest, res) => {
  const db = loadDb();
  const user = req.user!;
  const today = todayKey();

  // 1) Admin (Raghed): full visibility across everything
  if (user.role === 'admin') {
    res.json({
      settings: db.settings,
      categories: db.categories,
      products: db.products,
      batches: db.productBatches,
      sales: db.sales,
      saleItems: db.saleItems,
      returns: db.returns,
      expenses: db.expenses,
      settlements: db.settlements,
      ledger: db.financialLedger,
      reports: db.dailyReports,
      notifications: db.notifications,
      auditLogs: db.auditLogs,
      users: db.users.map(toSafeUser),
    });
    return;
  }

  // 2) Regular Employee: sales only — zero profits, zero costs, zero partner shares, zero financials
  if (user.role === 'employee') {
    const safeSettings = {
      storeName: db.settings.storeName,
      logoUrl: db.settings.logoUrl,
      currency: db.settings.currency,
      currencySymbol: db.settings.currencySymbol,
      defaultMinStock: db.settings.defaultMinStock,
      invoicePrefix: db.settings.invoicePrefix,
      invoiceFooter: db.settings.invoiceFooter,
      notificationsEnabled: false,
      activeProfitRuleId: '',
      profitRates: { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
      raghedOwnerRates: { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
      profitRuleHistory: [],
      updatedBy: '',
      updatedAt: db.settings.updatedAt,
    };

    const safeProducts = db.products.map((p) => ({
      ...p,
      defaultBuyPrice: 0,
    }));

    const safeBatches = db.productBatches.map((b) => ({
      ...b,
      unitCost: 0,
    }));

    const safeSales = db.sales.map((s) => ({
      ...s,
      totalCost: 0,
      grossProfit: 0,
      basharShare: 0,
      abuAssemProductShare: 0,
      storeShare: 0,
      abuAssemTotalShare: 0,
      profitRuleSnapshot: ZERO_PROFIT_SNAPSHOT,
    }));

    const safeSaleItems = db.saleItems.map((i) => ({
      ...i,
      unitCost: 0,
      lineCost: 0,
      lineProfit: 0,
      basharShare: 0,
      abuAssemProductShare: 0,
      storeShare: 0,
      abuAssemTotalShare: 0,
      profitRuleSnapshot: ZERO_PROFIT_SNAPSHOT,
    }));

    res.json({
      settings: safeSettings,
      categories: db.categories,
      products: safeProducts,
      batches: safeBatches,
      sales: safeSales,
      saleItems: safeSaleItems,
      returns: [],
      expenses: [],
      settlements: [],
      ledger: [],
      reports: [],
      notifications: [],
      auditLogs: [],
      users: [toSafeUser(user)],
    });
    return;
  }

  // 3) Partner (Bashar): sees today's total sales + ONLY own profits/dues/products cost
  const pk = user.partnerKey;
  const ownSaleIds = new Set(
    db.saleItems
      .filter((i) => i.ownerPartnerKey === pk || i.sellerPartnerKey === pk || i.dateKey === today)
      .map((i) => String(i.saleId))
  );

  const partnerSettings = {
    ...db.settings,
    profitRates: {
      basharPercent: pk === 'bashar' ? db.settings.profitRates.basharPercent : 0,
      abuAssemProductPercent: pk === 'abu_assem' ? db.settings.profitRates.abuAssemProductPercent : 0,
      storePercent: pk === 'abu_assem' ? db.settings.profitRates.storePercent : 0,
    },
    raghedOwnerRates:
      pk === 'abu_assem'
        ? db.settings.raghedOwnerRates
        : { basharPercent: 0, abuAssemProductPercent: 0, storePercent: 0 },
    profitRuleHistory: [],
  };

  const partnerProducts = db.products.map((p) =>
    p.ownerPartnerKey === pk ? p : { ...p, defaultBuyPrice: 0 }
  );

  const partnerBatches = db.productBatches.map((b) =>
    b.ownerPartnerKey === pk ? b : { ...b, unitCost: 0 }
  );

  const partnerSales = db.sales
    .filter(
      (s) =>
        s.dateKey === today ||
        s.sellerPartnerKey === pk ||
        s.sellerUid === user.uid ||
        ownSaleIds.has(String(s.id))
    )
    .map((s) => ({
      ...s,
      totalCost: 0,
      grossProfit: 0,
      basharShare: pk === 'bashar' ? s.basharShare : 0,
      abuAssemProductShare: pk === 'abu_assem' ? s.abuAssemProductShare : 0,
      storeShare: pk === 'abu_assem' ? s.storeShare : 0,
      abuAssemTotalShare: pk === 'abu_assem' ? s.abuAssemTotalShare : 0,
      profitRuleSnapshot: redactProfitSnapshotForPartner(s.profitRuleSnapshot, pk),
    }));

  const partnerSaleItems = db.saleItems
    .filter((i) => i.dateKey === today || i.ownerPartnerKey === pk || i.sellerPartnerKey === pk)
    .map((i) => {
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
        profitRuleSnapshot: redactProfitSnapshotForPartner(i.profitRuleSnapshot, pk),
      };
    });

  const partnerReturns = db.returns
    .filter((r) => r.ownerPartnerKey === pk)
    .map((r) => ({
      ...r,
      basharShareReversed: pk === 'bashar' ? r.basharShareReversed : 0,
      abuAssemProductShareReversed: pk === 'abu_assem' ? r.abuAssemProductShareReversed : 0,
      storeShareReversed: pk === 'abu_assem' ? r.storeShareReversed : 0,
    }));

  res.json({
    settings: partnerSettings,
    categories: db.categories,
    products: partnerProducts,
    batches: partnerBatches,
    sales: partnerSales,
    saleItems: partnerSaleItems,
    returns: partnerReturns,
    expenses: db.expenses.filter((e) => e.borneBy === pk || e.borneBy === 'shared'),
    settlements: db.settlements.filter((s) => s.partnerKey === pk),
    ledger: db.financialLedger.filter((l) => l.partnerKey === pk),
    reports: [],
    notifications: db.notifications.filter((n) => n.targetPartnerKey === 'all' || n.targetPartnerKey === pk),
    auditLogs: [],
    users: [toSafeUser(user)],
  });
});

// ==================== SETTINGS ====================
app.put('/api/settings', requireAdmin, async (req: AuthedRequest, res) => {
  const body = req.body || {};
  const result = await withDbLock((db) => {
    const cur = db.settings;
    const nextRates: ProfitRates = body.profitRates || cur.profitRates;
    const nextRaghedRates: ProfitRates = body.raghedOwnerRates || cur.raghedOwnerRates || DEFAULT_RAGHED_RATES;
    const sum = Number(nextRates.basharPercent) + Number(nextRates.abuAssemProductPercent) + Number(nextRates.storePercent);
    const raghedSum = Number(nextRaghedRates.basharPercent) + Number(nextRaghedRates.abuAssemProductPercent) + Number(nextRaghedRates.storePercent);
    if (Math.abs(sum - 100) > 0.05) {
      return { error: 'يجب أن يساوي مجموع نسب منتجات بشار 100%.', status: 400 as const };
    }
    if (Math.abs(raghedSum - 100) > 0.05) {
      return { error: 'يجب أن يساوي مجموع نسب منتجات رغيد 100%.', status: 400 as const };
    }
    const prevRaghed = cur.raghedOwnerRates || DEFAULT_RAGHED_RATES;
    const ratesChanged =
      nextRates.basharPercent !== cur.profitRates.basharPercent ||
      nextRates.abuAssemProductPercent !== cur.profitRates.abuAssemProductPercent ||
      nextRates.storePercent !== cur.profitRates.storePercent ||
      nextRaghedRates.basharPercent !== prevRaghed.basharPercent ||
      nextRaghedRates.abuAssemProductPercent !== prevRaghed.abuAssemProductPercent ||
      nextRaghedRates.storePercent !== prevRaghed.storePercent;

    const nextRuleId = ratesChanged ? genId('rule') : cur.activeProfitRuleId;
    const nextHistory = ratesChanged
      ? [
          {
            ruleId: nextRuleId,
            rates: nextRates,
            changedBy: req.user!.uid,
            changedByName: req.user!.displayName,
            changedAtIso: new Date().toISOString(),
            note: typeof body.reason === 'string' ? body.reason : 'تحديث نسب توزيع الأرباح',
          },
          ...cur.profitRuleHistory,
        ].slice(0, 30)
      : cur.profitRuleHistory;

    db.settings = {
      storeName: String(body.storeName ?? cur.storeName).trim().slice(0, 100) || cur.storeName,
      logoUrl: String(body.logoUrl ?? cur.logoUrl).trim().slice(0, 500),
      currency: String(body.currency ?? cur.currency).trim().toUpperCase().slice(0, 8) || 'USD',
      currencySymbol: String(body.currencySymbol ?? cur.currencySymbol).trim().slice(0, 8) || '$',
      defaultMinStock: Math.max(0, Number(body.defaultMinStock ?? cur.defaultMinStock)),
      reportScheduleTime: String(body.reportScheduleTime ?? cur.reportScheduleTime).slice(0, 16),
      invoicePrefix: String(body.invoicePrefix ?? cur.invoicePrefix).trim().slice(0, 16) || 'INV',
      invoiceFooter: String(body.invoiceFooter ?? cur.invoiceFooter).slice(0, 300),
      notificationsEnabled: typeof body.notificationsEnabled === 'boolean' ? body.notificationsEnabled : cur.notificationsEnabled,
      activeProfitRuleId: nextRuleId,
      profitRates: nextRates,
      raghedOwnerRates: nextRaghedRates,
      profitRuleHistory: nextHistory,
      updatedBy: req.user!.uid,
      updatedAt: new Date().toISOString(),
    };
    pushAudit(
      db,
      req.user!,
      ratesChanged ? 'update_profit_rates' : 'update_settings',
      'settings',
      'store',
      ratesChanged
        ? `تعديل نسب الأرباح — بشار: ${nextRates.basharPercent}%/${nextRates.abuAssemProductPercent}%/${nextRates.storePercent}% · رغيد: ${nextRaghedRates.basharPercent}%/${nextRaghedRates.abuAssemProductPercent}%/${nextRaghedRates.storePercent}%`
        : `تحديث إعدادات المحل (${db.settings.storeName})`,
      { reason: body.reason }
    );
    return { settings: db.settings, status: 200 as const };
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ settings: result.settings });
});

// ==================== CATEGORIES ====================
app.post('/api/categories', requirePartnerOrAdmin, async (req: AuthedRequest, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  if (!name) {
    res.status(400).json({ error: 'اسم التصنيف مطلوب.' });
    return;
  }
  const cat = await withDbLock((db) => {
    const item = {
      id: genId('cat'),
      name,
      description: String(req.body?.description || '').trim().slice(0, 240),
      createdBy: req.user!.uid,
      createdAt: new Date().toISOString(),
    };
    db.categories.push(item);
    return item;
  });
  res.status(201).json({ category: cat });
});

app.delete('/api/categories/:id', requireAdmin, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  await withDbLock((db) => {
    const found = db.categories.find((c) => c.id === id);
    db.categories = db.categories.filter((c) => c.id !== id);
    if (found) pushAudit(db, req.user!, 'delete_category', 'categories', id, `حذف التصنيف: ${String(found.name)}`);
  });
  res.json({ ok: true });
});

// ==================== PRODUCTS & BATCHES ====================
app.post('/api/products', requirePartnerOrAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 140);
  const sku = String(b.sku || '').trim().slice(0, 60);
  if (!name || !sku) {
    res.status(400).json({ error: 'اسم المنتج ورقم SKU مطلوبان.' });
    return;
  }
  const ownerPartnerKey: PartnerKey =
    req.user!.role === 'admin'
      ? b.ownerPartnerKey === 'abu_assem'
        ? 'abu_assem'
        : 'bashar'
      : req.user!.partnerKey;
  const qty = Math.max(0, Math.floor(Number(b.initialQty) || 0));
  const buyPrice = round2(Math.max(0, Number(b.buyPrice) || 0));
  const sellPrice = round2(Math.max(0, Number(b.sellPrice) || 0));

  const product = await withDbLock((db) => {
    const now = new Date().toISOString();
    const pid = genId('prd');
    const prod = {
      id: pid,
      name,
      imageUrl: String(b.imageUrl || '').trim().slice(0, 500),
      sku,
      barcode: String(b.barcode || '').trim().slice(0, 80),
      categoryId: String(b.categoryId || 'general'),
      categoryName: String(b.categoryName || 'عام').slice(0, 80),
      description: String(b.description || '').trim().slice(0, 600),
      defaultBuyPrice: buyPrice,
      defaultSellPrice: sellPrice,
      currentStock: qty,
      minStock: Math.max(0, Math.floor(Number(b.minStock) || 0)),
      ownerPartnerKey,
      notes: String(b.notes || '').trim().slice(0, 500),
      active: true,
      createdBy: req.user!.uid,
      createdAt: now,
      updatedAt: now,
    };
    db.products.push(prod);
    if (qty > 0) {
      db.productBatches.push({
        id: genId('bat'),
        productId: pid,
        batchCode: `B-${todayKey().replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`,
        unitCost: buyPrice,
        initialQty: qty,
        remainingQty: qty,
        ownerPartnerKey,
        supplierNote: String(b.supplierNote || 'دفعة افتتاحية').slice(0, 240),
        receivedAt: now,
        createdBy: req.user!.uid,
      });
      pushNotification(db, req.user!.uid, {
        targetPartnerKey: ownerPartnerKey,
        type: 'batch_added',
        title: `دفعة جديدة: ${name}`,
        body: `تمت إضافة ${qty} قطعة بتكلفة ${buyPrice} للقطعة (مالك: ${partnerLabelAr(ownerPartnerKey)}).`,
        referenceId: pid,
      });
    }
    pushAudit(db, req.user!, 'create_product', 'products', pid, `إضافة منتج: ${name} (${qty} قطعة)`);
    return prod;
  });
  res.status(201).json({ product });
});

app.patch('/api/products/:id', requirePartnerOrAdmin, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const b = req.body || {};
  const result = await withDbLock((db) => {
    const prod = db.products.find((p) => p.id === id);
    if (!prod) return { error: 'المنتج غير موجود.', status: 404 as const };
    if (req.user!.role !== 'admin' && prod.ownerPartnerKey !== req.user!.partnerKey) {
      return { error: 'لا تملك صلاحية تعديل هذا المنتج.', status: 403 as const };
    }
    const prevSell = Number(prod.defaultSellPrice);
    const nextSell = round2(Math.max(0, Number(b.defaultSellPrice ?? prevSell)));
    prod.name = String(b.name ?? prod.name).trim().slice(0, 140);
    prod.imageUrl = String(b.imageUrl ?? prod.imageUrl ?? '').trim().slice(0, 500);
    prod.sku = String(b.sku ?? prod.sku).trim().slice(0, 60);
    prod.barcode = String(b.barcode ?? prod.barcode ?? '').trim().slice(0, 80);
    prod.categoryId = String(b.categoryId ?? prod.categoryId);
    prod.categoryName = String(b.categoryName ?? prod.categoryName ?? 'عام').slice(0, 80);
    prod.description = String(b.description ?? prod.description ?? '').trim().slice(0, 600);
    prod.defaultBuyPrice = round2(Math.max(0, Number(b.defaultBuyPrice ?? prod.defaultBuyPrice)));
    prod.defaultSellPrice = nextSell;
    prod.minStock = Math.max(0, Math.floor(Number(b.minStock ?? prod.minStock)));
    prod.notes = String(b.notes ?? prod.notes ?? '').trim().slice(0, 500);
    if (typeof b.active === 'boolean') prod.active = b.active;
    if (req.user!.role === 'admin' && (b.ownerPartnerKey === 'bashar' || b.ownerPartnerKey === 'abu_assem')) {
      prod.ownerPartnerKey = b.ownerPartnerKey;
    }
    prod.updatedAt = new Date().toISOString();

    if (prevSell !== nextSell) {
      pushNotification(db, req.user!.uid, {
        targetPartnerKey: 'all',
        type: 'price_change',
        title: `تعديل سعر: ${String(prod.name)}`,
        body: `تم تعديل سعر البيع من ${prevSell} إلى ${nextSell}.`,
        referenceId: id,
      });
    }
    pushAudit(db, req.user!, prevSell !== nextSell ? 'price_change' : 'update_product', 'products', id, `تعديل المنتج: ${String(prod.name)}`);
    return { product: prod, status: 200 as const };
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ product: result.product });
});

app.post('/api/products/:id/batches', requirePartnerOrAdmin, async (req: AuthedRequest, res) => {
  const pid = String(req.params.id || '');
  const qty = Math.floor(Number(req.body?.qty) || 0);
  const unitCost = round2(Math.max(0, Number(req.body?.unitCost) || 0));
  if (qty <= 0) {
    res.status(400).json({ error: 'الكمية يجب أن تكون أكبر من صفر.' });
    return;
  }
  const result = await withDbLock((db) => {
    const prod = db.products.find((p) => p.id === pid);
    if (!prod) return { error: 'المنتج غير موجود.', status: 404 as const };
    if (req.user!.role !== 'admin' && prod.ownerPartnerKey !== req.user!.partnerKey) {
      return { error: 'لا تملك صلاحية إضافة دفعة لهذا المنتج.', status: 403 as const };
    }
    const batchCode =
      String(req.body?.batchCode || '').trim() ||
      `B-${todayKey().replace(/-/g, '').slice(2)}-${Math.floor(100 + Math.random() * 900)}`;
    const now = new Date().toISOString();
    const batch = {
      id: genId('bat'),
      productId: pid,
      batchCode: batchCode.slice(0, 60),
      unitCost,
      initialQty: qty,
      remainingQty: qty,
      ownerPartnerKey: prod.ownerPartnerKey,
      supplierNote: String(req.body?.supplierNote || '').trim().slice(0, 240),
      receivedAt: now,
      createdBy: req.user!.uid,
    };
    db.productBatches.push(batch);
    prod.currentStock = Number(prod.currentStock || 0) + qty;
    prod.updatedAt = now;
    pushAudit(db, req.user!, 'add_batch', 'productBatches', batch.id, `إضافة دفعة ${batchCode} للمنتج ${String(prod.name)}: ${qty} × ${unitCost}`);
    pushNotification(db, req.user!.uid, {
      targetPartnerKey: prod.ownerPartnerKey === 'bashar' ? 'bashar' : 'abu_assem',
      type: 'batch_added',
      title: `دفعة مخزون جديدة: ${String(prod.name)}`,
      body: `رقم الدفعة: ${batchCode} · الكمية: ${qty} قطعة · تكلفة القطعة: ${unitCost}.`,
      referenceId: pid,
    });
    return { batch, status: 201 as const };
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json({ batch: result.batch });
});

// ==================== POS SALES (ATOMIC UNDER LOCK) ====================
app.post('/api/sales', requireAuth, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const cart = Array.isArray(b.cart) ? b.cart : [];
  if (cart.length === 0) {
    res.status(400).json({ error: 'السلة فارغة.' });
    return;
  }
  const sellerPartnerKey: PartnerKey =
    req.user!.role === 'admin'
      ? b.sellerPartnerKey === 'bashar'
        ? 'bashar'
        : 'abu_assem'
      : req.user!.role === 'employee'
        ? 'abu_assem'
        : req.user!.partnerKey;
  const sellerName =
    req.user!.role === 'employee'
      ? req.user!.displayName.slice(0, 80)
      : String(b.sellerName || partnerLabelAr(sellerPartnerKey)).slice(0, 80);
  const paymentMethod = b.paymentMethod === 'card' || b.paymentMethod === 'other' ? b.paymentMethod : 'cash';

  const result = await withDbLock((db) => {
    const prodDeductions = new Map<string, number>();
    const batchDeductions = new Map<string, number>();
    for (const line of cart) {
      const qty = Math.floor(Number(line.quantity) || 0);
      if (qty <= 0) return { error: 'إحدى الكميات غير صالحة.', status: 400 as const };
      prodDeductions.set(line.productId, (prodDeductions.get(line.productId) || 0) + qty);
      batchDeductions.set(line.batchId, (batchDeductions.get(line.batchId) || 0) + qty);
    }

    for (const [bid, needed] of batchDeductions.entries()) {
      const batch = db.productBatches.find((x) => x.id === bid);
      if (!batch || Number(batch.remainingQty || 0) < needed) {
        return { error: `الكمية غير متوفرة في الدفعة المحددة (المتاح: ${batch ? Number(batch.remainingQty) : 0}).`, status: 400 as const };
      }
    }
    for (const [pid, needed] of prodDeductions.entries()) {
      const prod = db.products.find((x) => x.id === pid);
      if (!prod || Number(prod.currentStock || 0) < needed) {
        return { error: `المخزون غير كافٍ للمنتج ${prod ? String(prod.name) : ''}.`, status: 400 as const };
      }
    }

    const basharOwnerRates = db.settings.profitRates || DEFAULT_BASHAR_RATES;
    const raghedOwnerRates = db.settings.raghedOwnerRates || DEFAULT_RAGHED_RATES;
    const rateSnap = { ruleId: db.settings.activeProfitRuleId, ...basharOwnerRates };
    const sym = db.settings.currencySymbol || '$';
    const now = new Date().toISOString();
    const dateKey = todayKey();
    const saleId = genId('sal');
    const invoiceNumber = `${db.settings.invoicePrefix || 'INV'}-${dateKey.replace(/-/g, '').slice(2)}-${Math.floor(1000 + Math.random() * 9000)}`;

    let subtotal = 0;
    let discountTotal = 0;
    let netTotal = 0;
    let totalCost = 0;
    let grossProfit = 0;
    let basharShareTotal = 0;
    let abuAssemProdTotal = 0;
    let storeShareTotal = 0;
    let itemCount = 0;

    // Deduct stock first
    for (const [bid, d] of batchDeductions.entries()) {
      const batch = db.productBatches.find((x) => x.id === bid)!;
      batch.remainingQty = Number(batch.remainingQty) - d;
    }
    for (const [pid, d] of prodDeductions.entries()) {
      const prod = db.products.find((x) => x.id === pid)!;
      const newStock = Number(prod.currentStock) - d;
      prod.currentStock = newStock;
      prod.updatedAt = now;
      if (newStock === 0) {
        pushNotification(db, req.user!.uid, {
          targetPartnerKey: 'all',
          type: 'out_of_stock',
          title: `نفاد المخزون: ${String(prod.name)}`,
          body: `نفدت الكمية بالكامل من المنتج ${String(prod.name)}. يرجى توريد دفعة جديدة.`,
          referenceId: pid,
        });
      } else if (newStock <= Number(prod.minStock || 0)) {
        pushNotification(db, req.user!.uid, {
          targetPartnerKey: 'all',
          type: 'low_stock',
          title: `تنبيه انخفاض المخزون: ${String(prod.name)}`,
          body: `المتبقي من ${String(prod.name)} هو ${newStock} قطعة (الحد الأدنى: ${Number(prod.minStock || 0)}).`,
          referenceId: pid,
        });
      }
    }

    for (const line of cart) {
      const qty = Math.floor(Number(line.quantity));
      const prod = db.products.find((x) => x.id === line.productId)!;
      const batch = db.productBatches.find((x) => x.id === line.batchId)!;
      const unitCost = round2(Number(batch.unitCost));
      const requestedSellPrice = round2(Math.max(0, Number(line.unitSellPrice) || 0));
      const unitSellPrice =
        req.user!.role === 'employee' ? round2(Number(prod.defaultSellPrice || 0)) : requestedSellPrice;
      const lineSub = round2(unitSellPrice * qty);
      const disc =
        req.user!.role === 'employee'
          ? 0
          : Math.min(round2(Math.max(0, Number(line.discountAmount) || 0)), lineSub);
      const ownerKey = prod.ownerPartnerKey as PartnerKey;
      const lineRates = ownerKey === 'abu_assem' ? raghedOwnerRates : basharOwnerRates;
      const lineRateSnap = { ruleId: db.settings.activeProfitRuleId, ...lineRates, ownerPartnerKey: ownerKey };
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
      db.saleItems.unshift({
        id: itemId,
        saleId,
        invoiceNumber,
        productId: prod.id,
        batchId: batch.id,
        batchCode: batch.batchCode,
        productName: prod.name,
        sku: prod.sku,
        ownerPartnerKey: ownerKey,
        sellerPartnerKey,
        sellerUid: req.user!.uid,
        quantity: qty,
        returnedQuantity: 0,
        unitSellPrice,
        unitCost,
        discountAmount: disc,
        ...calc,
        profitRuleSnapshot: lineRateSnap,
        dateKey,
        createdAt: now,
      });

      db.profitDistributions.unshift({
        id: genId('dst'),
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
        createdAt: now,
      });

      if (calc.basharShare !== 0) {
        db.financialLedger.unshift({
          id: genId('ldg'),
          entryType: 'sale',
          referenceId: saleId,
          referenceNumber: invoiceNumber,
          description: `حصة بشار من بيع ${String(prod.name)} (${qty} قطعة)`,
          partnerKey: 'bashar',
          debit: calc.basharShare < 0 ? Math.abs(calc.basharShare) : 0,
          credit: calc.basharShare > 0 ? calc.basharShare : 0,
          netEffect: calc.basharShare,
          currency: db.settings.currency,
          recordedBy: req.user!.uid,
          recordedByName: req.user!.displayName,
          dateKey,
          createdAt: now,
        });
      }
      if (calc.abuAssemTotalShare !== 0) {
        db.financialLedger.unshift({
          id: genId('ldg'),
          entryType: 'sale',
          referenceId: saleId,
          referenceNumber: invoiceNumber,
          description: `حصة رغيد والمحل من بيع ${String(prod.name)} (${qty} قطعة)`,
          partnerKey: 'abu_assem',
          debit: calc.abuAssemTotalShare < 0 ? Math.abs(calc.abuAssemTotalShare) : 0,
          credit: calc.abuAssemTotalShare > 0 ? calc.abuAssemTotalShare : 0,
          netEffect: calc.abuAssemTotalShare,
          currency: db.settings.currency,
          recordedBy: req.user!.uid,
          recordedByName: req.user!.displayName,
          dateKey,
          createdAt: now,
        });
      }

      if (ownerKey === 'bashar') {
        pushNotification(db, req.user!.uid, {
          targetPartnerKey: 'bashar',
          type: 'sale',
          title: `مبروك بشار! تم بيع ${String(prod.name)}`,
          body: `🎉 مبروك بشار!\nتم بيع منتج من منتجاتك.\nاسم المنتج: ${String(prod.name)}\nالكمية: ${qty}\nسعر البيع: ${calc.lineTotal}${sym}\nتكلفة المنتج: ${calc.lineCost}${sym}\nالربح: ${calc.lineProfit}${sym}\nحصتك: ${calc.basharShare}${sym}\nالمخزون المتبقي: ${Number(prod.currentStock)} قطع.`,
          referenceId: saleId,
        });
      } else {
        pushNotification(db, req.user!.uid, {
          targetPartnerKey: 'abu_assem',
          type: 'sale',
          title: `بيع جديد: ${String(prod.name)}`,
          body: `تم بيع ${qty} قطعة بواسطة ${sellerName} بقيمة ${calc.lineTotal}${sym} (ربح: ${calc.lineProfit}${sym} · حصة رغيد: ${calc.abuAssemProductShare}${sym} · حصة المحل: ${calc.storeShare}${sym}).`,
          referenceId: saleId,
        });
      }
    }

    const rawPaid = b.paidAmount === undefined || b.paidAmount === null ? netTotal : Number(b.paidAmount);
    const paidAmount = Number.isFinite(rawPaid) ? Math.min(Math.max(0, round2(rawPaid)), netTotal) : netTotal;
    const remainingAmount = round2(netTotal - paidAmount);
    const paymentStatus = remainingAmount <= 0.009 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    db.sales.unshift({
      id: saleId,
      invoiceNumber,
      sellerUid: req.user!.uid,
      sellerName,
      sellerPartnerKey,
      customerName: String(b.customerName || '').trim().slice(0, 100),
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
      profitRuleSnapshot: rateSnap,
      notes: String(b.notes || '').trim().slice(0, 400),
      dateKey,
      createdAt: now,
      updatedAt: now,
    });

    pushAudit(db, req.user!, 'create_sale', 'sales', saleId, `إصدار فاتورة ${invoiceNumber} بإجمالي ${netTotal}${sym}`);
    return { saleId, invoiceNumber, status: 201 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json({ saleId: result.saleId, invoiceNumber: result.invoiceNumber });
});

app.patch('/api/sales/:id/payment', requireAdmin, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  const result = await withDbLock((db) => {
    const sale = db.sales.find((s) => s.id === id);
    if (!sale) return { error: 'الفاتورة غير موجودة.', status: 404 as const };
    const netTotal = Number(sale.netTotal || 0);
    const paidAmount = Math.min(Math.max(0, round2(Number(req.body?.paidAmount) || 0)), netTotal);
    const remainingAmount = round2(netTotal - paidAmount);
    sale.paidAmount = paidAmount;
    sale.remainingAmount = remainingAmount;
    sale.paymentStatus = remainingAmount <= 0.009 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
    sale.updatedAt = new Date().toISOString();
    pushAudit(db, req.user!, 'update_sale_payment', 'sales', id, `تحديث سداد الفاتورة ${String(sale.invoiceNumber)}: ${paidAmount} / ${netTotal}`);
    return { sale, status: 200 as const };
  });
  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json({ sale: result.sale });
});

// ==================== RETURNS ====================
app.post('/api/returns', requirePartnerOrAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const saleItemId = String(b.saleItemId || '');
  const qty = Math.floor(Number(b.returnQty) || 0);
  const restock = Boolean(b.restock);
  const reason = String(b.reason || '').trim().slice(0, 300);
  if (qty <= 0 || !reason) {
    res.status(400).json({ error: 'الكمية المرتجعة وسبب الإرجاع مطلوبان.' });
    return;
  }

  const result = await withDbLock((db) => {
    const item = db.saleItems.find((i) => i.id === saleItemId);
    if (!item) return { error: 'بند الفاتورة غير موجود.', status: 404 as const };
    if (
      req.user!.role !== 'admin' &&
      item.ownerPartnerKey !== req.user!.partnerKey &&
      item.sellerPartnerKey !== req.user!.partnerKey
    ) {
      return { error: 'لا تملك صلاحية تسجيل مرتجع لهذا البند.', status: 403 as const };
    }
    const sale = db.sales.find((s) => s.id === item.saleId);
    const avail = Number(item.quantity) - Number(item.returnedQuantity);
    if (qty > avail) return { error: `الكمية المتاحة للإرجاع فقط: ${avail}.`, status: 400 as const };

    const ratio = qty / Number(item.quantity);
    const refundAmount = round2(Number(item.lineTotal) * ratio);
    const costReversed = round2(Number(item.lineCost) * ratio);
    const profitReversed = round2(Number(item.lineProfit) * ratio);
    const basharShareReversed = round2(Number(item.basharShare) * ratio);
    const abuAssemProductShareReversed = round2(Number(item.abuAssemProductShare) * ratio);
    const storeShareReversed = round2(profitReversed - basharShareReversed - abuAssemProductShareReversed);

    const newReturned = Number(item.returnedQuantity) + qty;
    item.returnedQuantity = newReturned;
    const now = new Date().toISOString();
    const dateKey = todayKey();
    if (sale) {
      sale.status = newReturned >= Number(item.quantity) ? 'returned' : 'partially_returned';
      sale.updatedAt = now;
    }

    if (restock) {
      const prod = db.products.find((p) => p.id === item.productId);
      if (prod) {
        prod.currentStock = Number(prod.currentStock || 0) + qty;
        prod.updatedAt = now;
      }
      const batch = db.productBatches.find((x) => x.id === item.batchId);
      if (batch) {
        batch.remainingQty = Math.min(Number(batch.initialQty), Number(batch.remainingQty) + qty);
      }
    }

    const retId = genId('ret');
    db.returns.unshift({
      id: retId,
      saleId: item.saleId,
      invoiceNumber: item.invoiceNumber,
      saleItemId: item.id,
      productId: item.productId,
      productName: item.productName,
      batchId: item.batchId,
      ownerPartnerKey: item.ownerPartnerKey,
      quantityReturned: qty,
      restock,
      refundAmount,
      costReversed,
      profitReversed,
      basharShareReversed,
      abuAssemProductShareReversed,
      storeShareReversed,
      reason,
      processedBy: req.user!.uid,
      processedByName: req.user!.displayName,
      dateKey,
      createdAt: now,
    });

    if (basharShareReversed !== 0) {
      db.financialLedger.unshift({
        id: genId('ldg'),
        entryType: 'return',
        referenceId: retId,
        referenceNumber: item.invoiceNumber,
        description: `عكس حصة بشار بسبب إرجاع ${qty} × ${String(item.productName)}`,
        partnerKey: 'bashar',
        debit: basharShareReversed > 0 ? basharShareReversed : 0,
        credit: basharShareReversed < 0 ? Math.abs(basharShareReversed) : 0,
        netEffect: -basharShareReversed,
        currency: db.settings.currency,
        recordedBy: req.user!.uid,
        recordedByName: req.user!.displayName,
        dateKey,
        createdAt: now,
      });
    }
    const aaRev = round2(abuAssemProductShareReversed + storeShareReversed);
    if (aaRev !== 0) {
      db.financialLedger.unshift({
        id: genId('ldg'),
        entryType: 'return',
        referenceId: retId,
        referenceNumber: item.invoiceNumber,
        description: `عكس حصة رغيد والمحل بسبب إرجاع ${qty} × ${String(item.productName)}`,
        partnerKey: 'abu_assem',
        debit: aaRev > 0 ? aaRev : 0,
        credit: aaRev < 0 ? Math.abs(aaRev) : 0,
        netEffect: -aaRev,
        currency: db.settings.currency,
        recordedBy: req.user!.uid,
        recordedByName: req.user!.displayName,
        dateKey,
        createdAt: now,
      });
    }

    pushAudit(db, req.user!, 'sales_return', 'returns', retId, `إرجاع ${qty} من ${String(item.productName)}`, { reason });
    pushNotification(db, req.user!.uid, {
      targetPartnerKey: 'all',
      type: 'return',
      title: `تم تسجيل مرتجع: ${String(item.productName)}`,
      body: `الكمية المرتجعة: ${qty} · الفاتورة: ${String(item.invoiceNumber)} · السبب: ${reason}`,
      referenceId: retId,
    });
    return { returnId: retId, status: 201 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json({ returnId: result.returnId });
});

// ==================== EXPENSES & SETTLEMENTS (ADMIN ONLY) ====================
app.post('/api/expenses', requireAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const amount = round2(Math.max(0.01, Number(b.amount) || 0));
  const title = String(b.title || '').trim().slice(0, 140);
  if (!title || amount <= 0) {
    res.status(400).json({ error: 'بيانات المصروف غير مكتملة.' });
    return;
  }
  const id = await withDbLock((db) => {
    const expId = genId('exp');
    const now = new Date().toISOString();
    const expenseDate = String(b.expenseDate || todayKey()).slice(0, 16);
    const borneBy = b.borneBy === 'bashar' || b.borneBy === 'abu_assem' || b.borneBy === 'shared' ? b.borneBy : 'store';
    db.expenses.unshift({
      id: expId,
      title,
      category: ['operations', 'shipping', 'maintenance', 'other'].includes(b.category) ? b.category : 'operations',
      amount,
      borneBy,
      notes: String(b.notes || '').trim().slice(0, 400),
      expenseDate,
      recordedBy: req.user!.uid,
      recordedByName: req.user!.displayName,
      createdAt: now,
    });
    if (borneBy === 'shared') {
      const half = round2(amount / 2);
      const other = round2(amount - half);
      db.financialLedger.unshift(
        { id: genId('ldg'), entryType: 'expense', referenceId: expId, description: `مصروف مشترك (نصف): ${title}`, partnerKey: 'bashar', debit: half, credit: 0, netEffect: -half, currency: db.settings.currency, recordedBy: req.user!.uid, recordedByName: req.user!.displayName, dateKey: expenseDate, createdAt: now },
        { id: genId('ldg'), entryType: 'expense', referenceId: expId, description: `مصروف مشترك (نصف): ${title}`, partnerKey: 'abu_assem', debit: other, credit: 0, netEffect: -other, currency: db.settings.currency, recordedBy: req.user!.uid, recordedByName: req.user!.displayName, dateKey: expenseDate, createdAt: now }
      );
    } else {
      db.financialLedger.unshift({ id: genId('ldg'), entryType: 'expense', referenceId: expId, description: `مصروف: ${title}`, partnerKey: borneBy, debit: amount, credit: 0, netEffect: -amount, currency: db.settings.currency, recordedBy: req.user!.uid, recordedByName: req.user!.displayName, dateKey: expenseDate, createdAt: now });
    }
    pushAudit(db, req.user!, 'create_expense', 'expenses', expId, `مصروف: ${title} (${amount})`);
    return expId;
  });
  res.status(201).json({ id });
});

app.post('/api/settlements', requireAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const amount = round2(Math.max(0.01, Number(b.amount) || 0));
  if (amount <= 0) {
    res.status(400).json({ error: 'المبلغ غير صالح.' });
    return;
  }
  const id = await withDbLock((db) => {
    const stlId = genId('stl');
    const now = new Date().toISOString();
    const partnerKey: PartnerKey = b.partnerKey === 'abu_assem' ? 'abu_assem' : 'bashar';
    const direction = b.direction === 'in_to_store' ? 'in_to_store' : 'out_to_partner';
    const settlementDate = String(b.settlementDate || todayKey()).slice(0, 16);
    db.settlements.unshift({
      id: stlId,
      type: b.type || 'payout_dues',
      partnerKey,
      direction,
      amount,
      method: b.method || 'cash',
      referenceNo: String(b.referenceNo || '').trim().slice(0, 60),
      notes: String(b.notes || '').trim().slice(0, 400),
      status: 'approved',
      settlementDate,
      recordedBy: req.user!.uid,
      recordedByName: req.user!.displayName,
      createdAt: now,
    });
    const isOut = direction === 'out_to_partner';
    db.financialLedger.unshift({
      id: genId('ldg'),
      entryType: 'settlement',
      referenceId: stlId,
      referenceNumber: String(b.referenceNo || '').trim().slice(0, 60),
      description: `${isOut ? 'صرف/سحب' : 'دفعة مستلمة'} - ${partnerLabelAr(partnerKey)}`,
      partnerKey,
      debit: isOut ? amount : 0,
      credit: isOut ? 0 : amount,
      netEffect: isOut ? -amount : amount,
      currency: db.settings.currency,
      recordedBy: req.user!.uid,
      recordedByName: req.user!.displayName,
      dateKey: settlementDate,
      createdAt: now,
    });
    pushAudit(db, req.user!, 'create_settlement', 'settlements', stlId, `تسوية ${partnerLabelAr(partnerKey)}: ${amount}`);
    pushNotification(db, req.user!.uid, {
      targetPartnerKey: partnerKey,
      type: 'settlement',
      title: `تسوية مالية جديدة (${partnerLabelAr(partnerKey)})`,
      body: `تم تسجيل حركة بقيمة ${amount} (${isOut ? 'صرف/تسديد مستحقات' : 'دفعة مستلمة'}).`,
      referenceId: stlId,
    });
    return stlId;
  });
  res.status(201).json({ id });
});

// ==================== NOTIFICATIONS ====================
app.post('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '');
  await withDbLock((db) => {
    const n = db.notifications.find((x) => x.id === id);
    if (n) {
      const readBy = Array.isArray(n.readBy) ? (n.readBy as string[]) : [];
      if (!readBy.includes(req.user!.uid)) n.readBy = [...readBy, req.user!.uid].slice(0, 50);
    }
  });
  res.json({ ok: true });
});

// ==================== REPORTS ====================
app.post('/api/reports', requireAdmin, async (req: AuthedRequest, res) => {
  const b = req.body || {};
  const report = await withDbLock((db) => {
    const startDate = String(b.startDate || todayKey()).slice(0, 16);
    const endDate = String(b.endDate || todayKey()).slice(0, 16);
    const reportType = ['daily', 'weekly', 'monthly', 'yearly', 'custom'].includes(b.reportType) ? b.reportType : 'daily';
    const periodKey = startDate === endDate ? startDate : `${startDate}_${endDate}`;
    const reportId = `${reportType}_${periodKey}_${Date.now().toString(36).slice(-4)}`;

    const periodSales = db.sales.filter((s) => String(s.dateKey) >= startDate && String(s.dateKey) <= endDate);
    const periodItems = db.saleItems.filter((i) => String(i.dateKey) >= startDate && String(i.dateKey) <= endDate);
    const periodReturns = db.returns.filter((r) => String(r.dateKey) >= startDate && String(r.dateKey) <= endDate);
    const periodExpenses = db.expenses.filter((e) => String(e.expenseDate) >= startDate && String(e.expenseDate) <= endDate);
    const periodSettlements = db.settlements.filter((s) => String(s.settlementDate) >= startDate && String(s.settlementDate) <= endDate && s.status === 'approved');

    let totalSales = 0, unitsSold = 0, totalCost = 0, grossProfit = 0;
    let basharSalesTotal = 0, basharUnits = 0, basharCost = 0, basharProfitGenerated = 0, basharProfitShare = 0;
    let abuAssemPersonalSalesTotal = 0, abuAssemProductShare = 0, storeProfitShare = 0;
    const itemsSnapshot: Array<Record<string, unknown>> = [];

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
    const basharReceived = round2(periodSettlements.filter((s) => s.partnerKey === 'bashar' && s.direction === 'out_to_partner').reduce((sum, s) => sum + Number(s.amount || 0), 0));
    const abuAssemReceived = round2(periodSettlements.filter((s) => s.partnerKey === 'abu_assem' && s.direction === 'out_to_partner').reduce((sum, s) => sum + Number(s.amount || 0), 0));

    const rpt = {
      id: reportId,
      reportType,
      periodKey,
      startDate,
      endDate,
      currency: db.settings.currency,
      currencySymbol: db.settings.currencySymbol,
      storeName: db.settings.storeName,
      summary: { totalSales, invoiceCount: periodSales.length, unitsSold, totalCost, grossProfit, expensesTotal, returnsTotal, netProfit: round2(grossProfit - expensesTotal) },
      basharSummary: { salesTotal: basharSalesTotal, unitsSold: basharUnits, costTotal: basharCost, profitGenerated: basharProfitGenerated, profitShare: basharProfitShare, receivedAmount: basharReceived, remainingDues: round2(basharProfitShare - basharReceived) },
      abuAssemSummary: { personalSalesTotal: abuAssemPersonalSalesTotal, basharSalesTotal, productProfitShare: abuAssemProductShare, storeProfitShare, totalProfitShare: round2(abuAssemProductShare + storeProfitShare), receivedAmount: abuAssemReceived, remainingDues: round2(abuAssemProductShare + storeProfitShare - abuAssemReceived) },
      itemsSnapshot: itemsSnapshot.slice(0, 150),
      generatedBy: req.user!.uid,
      generatedByName: req.user!.displayName,
      isAutoScheduled: false,
      createdAt: new Date().toISOString(),
    };
    db.dailyReports.unshift(rpt);
    pushAudit(db, req.user!, 'generate_report', 'dailyReports', reportId, `إنشاء تقرير ${reportType} (${periodKey})`);
    return rpt;
  });
  res.status(201).json({ report });
});

// ==================== EXPLICIT SEED STARTER CATALOG ====================
app.post('/api/seed', requireAdmin, async (req: AuthedRequest, res) => {
  await withDbLock((db) => {
    if (db.products.length > 0) return;
    const now = new Date().toISOString();
    db.categories = [
      { id: 'cat_vehicles', name: 'سيارات وتحكم عن بُعد', description: 'سيارات سباق ومركبات أطفال', createdBy: req.user!.uid, createdAt: now },
      { id: 'cat_blocks', name: 'مكعبات وبناء', description: 'ألعاب التركيب والهندسة للأطفال', createdBy: req.user!.uid, createdAt: now },
      { id: 'cat_stem', name: 'ألعاب تعليمية وروبوتات', description: 'روبوتات وألعاب تنمية المهارات', createdBy: req.user!.uid, createdAt: now },
      { id: 'cat_plush', name: 'دمى ومحشوات', description: 'دببة ودمى قماشية آمنة', createdBy: req.user!.uid, createdAt: now },
    ];
    const items = [
      { id: 'prd_rc_car_01', name: 'سيارة ريموت كنترول دفع رباعي', sku: 'TOY-RC-101', barcode: '628100100101', categoryId: 'cat_vehicles', categoryName: 'سيارات وتحكم عن بُعد', imageUrl: '/src/assets/images/toy_rc_car_1797755011440.jpg', buy: 10, sell: 20, qty: 12, min: 4, owner: 'bashar' },
      { id: 'prd_blocks_01', name: 'مجموعة مكعبات معمارية خشبية', sku: 'TOY-BL-204', barcode: '628100100204', categoryId: 'cat_blocks', categoryName: 'مكعبات وبناء', imageUrl: '/src/assets/images/toy_building_blocks_1797755011800.jpg', buy: 14, sell: 28, qty: 9, min: 3, owner: 'abu_assem' },
      { id: 'prd_robot_01', name: 'روبوت تعليمي تفاعلي للأطفال', sku: 'TOY-RB-309', barcode: '628100100309', categoryId: 'cat_stem', categoryName: 'ألعاب تعليمية وروبوتات', imageUrl: '/src/assets/images/toy_robot_edu_1797755010165.jpg', buy: 22, sell: 40, qty: 3, min: 4, owner: 'bashar' },
      { id: 'prd_plush_01', name: 'دب محشو محبوك ناعم', sku: 'TOY-PL-412', barcode: '628100100412', categoryId: 'cat_plush', categoryName: 'دمى ومحشوات', imageUrl: '/src/assets/images/toy_plush_bear_1797755010669.jpg', buy: 8, sell: 18, qty: 15, min: 5, owner: 'abu_assem' },
    ];
    for (const p of items) {
      db.products.push({
        id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, categoryId: p.categoryId, categoryName: p.categoryName,
        imageUrl: p.imageUrl, defaultBuyPrice: p.buy, defaultSellPrice: p.sell, currentStock: p.qty, minStock: p.min,
        ownerPartnerKey: p.owner, notes: 'منتج افتراضي أولي', active: true, createdBy: req.user!.uid, createdAt: now, updatedAt: now,
      });
      db.productBatches.push({
        id: `bat_${p.id}`, productId: p.id, batchCode: `INIT-${p.sku.slice(-3)}`, unitCost: p.buy,
        initialQty: p.qty, remainingQty: p.qty, ownerPartnerKey: p.owner, supplierNote: 'دفعة افتتاحية أولية', receivedAt: now, createdBy: req.user!.uid,
      });
    }
    pushAudit(db, req.user!, 'seed_starter_catalog', 'products', 'starter', 'تهيئة الكتالوج الأولي (4 منتجات + 4 دفعات)');
  });
  res.json({ ok: true });
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Vite 8 still emits an HMR WebSocket connection in /@vite/client even when ws: false in middlewareMode.
    // Keep Vite's real client utilities (updateStyle, removeStyle, injectQuery) while disabling the WebSocket connect call.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const patched = transformed.code
          .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR WebSocket disabled */')
          .replaceAll('await wsTransport.connect(handlers);', 'return;')
          .replace('else throw new SendBeforeConnectError("send was called before connect");', 'else return;')
          .replace('else throw new SendBeforeConnectError("invoke was called before connect");', 'else return;');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Toy Store Manager server running on http://localhost:${PORT}`);
  });
}

void startServer();
