import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreDataProvider, useStoreData } from './context/StoreDataContext';
import { LoginView } from './components/LoginView';
import { AppLayout } from './components/AppLayout';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/PWAControls';
import { PageId } from './types/store';
import { DashboardPage } from './pages/DashboardPage';
import { POSPage } from './pages/POSPage';
import { InventoryPage } from './pages/InventoryPage';
import { SalesPage } from './pages/SalesPage';
import { ReturnsPage } from './pages/ReturnsPage';
import { PartnerAccountPage } from './pages/PartnerAccountPage';
import { ExpensesSettlementsPage } from './pages/ExpensesSettlementsPage';
import { LedgerPage } from './pages/LedgerPage';
import { ReportsPage } from './pages/ReportsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { SettingsPage } from './pages/SettingsPage';

function OwnerRecoveryBanner() {
  const { adminUsername, restorePrimaryAdmin } = useAuth();
  const { refreshAll, notify } = useStoreData();
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (dismissed) return null;

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    setBusy(true);
    try {
      await restorePrimaryAdmin(newPassword);
      setNewPassword('');
      await refreshAll();
      notify('success', `تمت استعادة حساب المدير (${adminUsername}) بنجاح! يمكنك الآن تسجيل الدخول به في أي وقت.`);
      setDismissed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّرت استعادة حساب المدير.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/80 dark:bg-teal-950/30 p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-teal-800 dark:text-teal-200">
            استعادة حساب المدير ({adminUsername})
          </p>
          <p className="mt-1 text-xs text-teal-700 dark:text-teal-300">
            أدخل كلمة مرور جديدة (6 أحرف على الأقل) لإعادة تفعيل حساب {adminUsername} مع بقاء جميع المنتجات والمبيعات كما هي.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-xs text-teal-700 dark:text-teal-300 hover:underline self-start sm:self-center cursor-pointer"
        >
          إخفاء
        </button>
      </div>
      <form onSubmit={(e) => void handleRestore(e)} className="mt-3 flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          dir="ltr"
          value={newPassword}
          onChange={(e) => {
            setNewPassword(e.target.value);
            if (error) setError(null);
          }}
          placeholder="كلمة مرور جديدة لحساب Raghed"
          className="flex-1 rounded-lg border border-teal-200 dark:border-teal-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          استعادة الحساب
        </button>
      </form>
      {error && <p className="mt-2 text-xs text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
}

function AppContent() {
  const { authReady, profile, isOwnerRecoverySession } = useAuth();
  const { dataError } = useStoreData();
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [quickScanSeq, setQuickScanSeq] = useState(0);

  const handleNavigate = (page: PageId) => {
    setQuickScanSeq(0);
    setActivePage(page);
  };

  const handleQuickScan = () => {
    setActivePage('pos');
    setQuickScanSeq((n) => n + 1);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B1120]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-teal-700 dark:text-teal-400" />
          <p className="text-xs font-medium text-slate-500">جاري تجهيز نظام إدارة محل الألعاب...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginView />;
  }

  const renderPage = () => {
    const role = profile.role;
    const isAdmin = role === 'admin';
    const isEmployee = role === 'employee';
    const pk = profile.partnerKey;

    if (isEmployee) {
      if (activePage === 'pos') return <POSPage autoOpenScannerKey={quickScanSeq} />;
      if (activePage === 'sales') return <SalesPage />;
      return <DashboardPage onNavigate={handleNavigate} />;
    }

    switch (activePage) {
      case 'dashboard':
        return <DashboardPage onNavigate={handleNavigate} />;
      case 'pos':
        return <POSPage autoOpenScannerKey={quickScanSeq} />;
      case 'inventory':
        return <InventoryPage />;
      case 'sales':
        return <SalesPage />;
      case 'returns':
        return <ReturnsPage />;
      case 'bashar_account':
        return isAdmin || pk === 'bashar' ? (
          <PartnerAccountPage partnerKey="bashar" />
        ) : (
          <DashboardPage onNavigate={handleNavigate} />
        );
      case 'abu_assem_account':
        return isAdmin || pk === 'abu_assem' ? (
          <PartnerAccountPage partnerKey="abu_assem" />
        ) : (
          <DashboardPage onNavigate={handleNavigate} />
        );
      case 'expenses':
        return isAdmin ? <ExpensesSettlementsPage /> : <DashboardPage onNavigate={handleNavigate} />;
      case 'ledger':
        return isAdmin ? <LedgerPage /> : <DashboardPage onNavigate={handleNavigate} />;
      case 'reports':
        return isAdmin ? <ReportsPage /> : <DashboardPage onNavigate={handleNavigate} />;
      case 'notifications':
        return <NotificationsPage />;
      case 'audit':
        return isAdmin ? <AuditLogsPage /> : <DashboardPage onNavigate={handleNavigate} />;
      case 'settings':
        return isAdmin ? <SettingsPage /> : <DashboardPage onNavigate={handleNavigate} />;
    }
  };

  return (
    <AppLayout activePage={activePage} onNavigate={handleNavigate} onQuickScan={handleQuickScan}>
      {isOwnerRecoverySession && <OwnerRecoveryBanner />}
      {dataError && (
        <div className="mb-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
          {dataError}
        </div>
      )}
      {renderPage()}
    </AppLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <StoreDataProvider>
            <AppContent />
            <ToastContainer />
            <OfflineIndicator />
          </StoreDataProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
