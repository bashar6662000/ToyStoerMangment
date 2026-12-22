import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  AuditLog,
  Category,
  DailyReport,
  Expense,
  FinancialLedgerEntry,
  NotificationItem,
  Product,
  ProductBatch,
  Sale,
  SaleItem,
  SalesReturn,
  Settlement,
  StoreSettings,
  UserProfile,
} from '../types/store';
import { DEFAULT_SETTINGS, fetchStoreSnapshot } from '../services/firestoreService';
import { isFirestoreOfflineError } from '../lib/firebase';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface StoreDataContextValue {
  loading: boolean;
  dataError: string | null;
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
  unreadCount: number;
  toasts: ToastMessage[];
  refreshAll: () => Promise<void>;
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;
  dismissToast: (id: string) => void;
}

const StoreDataContext = createContext<StoreDataContextValue>({
  loading: true,
  dataError: null,
  settings: DEFAULT_SETTINGS,
  categories: [],
  products: [],
  batches: [],
  sales: [],
  saleItems: [],
  returns: [],
  expenses: [],
  settlements: [],
  ledger: [],
  reports: [],
  notifications: [],
  auditLogs: [],
  users: [],
  unreadCount: 0,
  toasts: [],
  refreshAll: async () => {},
  notify: () => {},
  dismissToast: () => {},
});

export function StoreDataProvider({ children }: { children: React.ReactNode }) {
  const { authReady, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [saleItems, setSaleItems] = useState<SaleItem[]>([]);
  const [returns, setReturns] = useState<SalesReturn[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [ledger, setLedger] = useState<FinancialLedgerEntry[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setDataError(null);
    try {
      const snap = await fetchStoreSnapshot(profile);
      setSettings(snap.settings || DEFAULT_SETTINGS);
      setCategories(snap.categories || []);
      setProducts(snap.products || []);
      setBatches(snap.batches || []);
      setSales(snap.sales || []);
      setSaleItems(snap.saleItems || []);
      setReturns(snap.returns || []);
      setExpenses(snap.expenses || []);
      setSettlements(snap.settlements || []);
      setLedger(snap.ledger || []);
      setReports(snap.reports || []);
      setNotifications(snap.notifications || []);
      setAuditLogs(snap.auditLogs || []);
      setUsers(snap.users || [profile]);
    } catch (err) {
      console.error('Data load error:', err);
      if (isFirestoreOfflineError(err)) {
        setDataError('تعذّر الاتصال بقاعدة البيانات حالياً (الاتصال منقطع أو غير مستقر). تحقق من الإنترنت واضغط تحديث.');
      } else {
        setDataError(err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل البيانات من الخادم.');
      }
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    if (!authReady) return;
    if (!profile) {
      setCategories([]);
      setProducts([]);
      setBatches([]);
      setSales([]);
      setSaleItems([]);
      setReturns([]);
      setExpenses([]);
      setSettlements([]);
      setLedger([]);
      setReports([]);
      setNotifications([]);
      setAuditLogs([]);
      setUsers([]);
      setDataError(null);
      setLoading(false);
      return;
    }
    void refreshAll();
    const handleOnline = () => {
      void refreshAll();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authReady, profile, refreshAll]);

  const uid = profile?.uid;
  const unreadCount = uid ? notifications.filter((n) => !n.readBy?.includes(uid)).length : 0;

  return (
    <StoreDataContext.Provider
      value={{
        loading,
        dataError,
        settings,
        categories,
        products,
        batches,
        sales,
        saleItems,
        returns,
        expenses,
        settlements,
        ledger,
        reports,
        notifications,
        auditLogs,
        users,
        unreadCount,
        toasts,
        refreshAll,
        notify,
        dismissToast,
      }}
    >
      {children}
    </StoreDataContext.Provider>
  );
}

export function useStoreData() {
  return useContext(StoreDataContext);
}
