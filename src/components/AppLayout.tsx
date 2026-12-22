import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  ReceiptText,
  RotateCcw,
  Wallet,
  Banknote,
  BookOpenText,
  FileBarChart2,
  Bell,
  History,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  RefreshCw,
  ScanBarcode,
} from 'lucide-react';
import { PageId } from '../types/store';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useStoreData } from '../context/StoreDataContext';
import { GENERATED_ASSETS, partnerLabel } from '../lib/formatters';
import { PWAInstallButton } from './PWAControls';

interface NavItem {
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
  badge?: number;
}

export function AppLayout({
  activePage,
  onNavigate,
  onQuickScan,
  children,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  onQuickScan?: () => void;
  children: React.ReactNode;
}) {
  const { profile, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { settings, unreadCount, refreshAll, loading } = useStoreData();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isAdmin = profile?.role === 'admin';
  const isEmployee = profile?.role === 'employee';
  const isPartner = profile?.role === 'partner';
  const pk = profile?.partnerKey;

  const navGroups: Array<{ title: string; items: NavItem[] }> = isEmployee
    ? [
        {
          title: 'المبيعات',
          items: [
            { id: 'dashboard', label: 'ملخص المبيعات', icon: LayoutDashboard },
            { id: 'pos', label: 'نقطة البيع (POS)', icon: ShoppingCart },
            { id: 'sales', label: 'سجل المبيعات والفواتير', icon: ReceiptText },
          ],
        },
      ]
    : isPartner
      ? [
          {
            title: 'العمليات اليومية',
            items: [
              { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
              { id: 'pos', label: 'نقطة البيع (POS)', icon: ShoppingCart },
              { id: 'inventory', label: 'المنتجات والمخزون', icon: Package },
              { id: 'sales', label: 'سجل المبيعات والفواتير', icon: ReceiptText },
              { id: 'returns', label: 'المرتجعات والإلغاءات', icon: RotateCcw },
            ],
          },
          {
            title: 'حسابي',
            items: [
              {
                id: pk === 'abu_assem' ? 'abu_assem_account' : 'bashar_account',
                label: pk === 'abu_assem' ? 'حساب رغيد' : 'حساب بشار',
                icon: Wallet,
              },
              { id: 'notifications', label: 'الإشعارات', icon: Bell, badge: unreadCount },
            ],
          },
        ]
      : [
          {
            title: 'العمليات اليومية',
            items: [
              { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
              { id: 'pos', label: 'نقطة البيع (POS)', icon: ShoppingCart },
              { id: 'inventory', label: 'المنتجات والمخزون', icon: Package },
              { id: 'sales', label: 'سجل المبيعات والفواتير', icon: ReceiptText },
              { id: 'returns', label: 'المرتجعات والإلغاءات', icon: RotateCcw },
            ],
          },
          {
            title: 'الحسابات والشراكة',
            items: [
              { id: 'bashar_account', label: 'حساب بشار', icon: Wallet },
              { id: 'abu_assem_account', label: 'حساب رغيد', icon: Wallet },
              { id: 'expenses', label: 'المصاريف والتسويات', icon: Banknote },
              { id: 'ledger', label: 'دفتر الحسابات (Ledger)', icon: BookOpenText },
            ],
          },
          {
            title: 'التقارير والنظام',
            items: [
              { id: 'reports', label: 'التقارير والأرشيف', icon: FileBarChart2 },
              { id: 'notifications', label: 'الإشعارات', icon: Bell, badge: unreadCount },
              { id: 'audit', label: 'سجل العمليات (Audit)', icon: History, adminOnly: true },
              { id: 'settings', label: 'الإعدادات', icon: Settings },
            ],
          },
        ];

  const activeLabel =
    navGroups.flatMap((g) => g.items).find((i) => i.id === activePage)?.label || 'لوحة التحكم';

  const handleSelect = (id: PageId) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800">
      {/* Brand header */}
      <div className="flex items-center justify-between gap-3 px-4 h-16 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={settings.logoUrl || GENERATED_ASSETS.logoMark}
            alt={settings.storeName}
            referrerPolicy="no-referrer"
            className="h-10 w-auto max-w-[125px] object-contain shrink-0"
          />
          <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {settings.storeName}
          </span>
        </div>
        <button
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          aria-label="إغلاق القائمة"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.title}>
            <p className="px-3 mb-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-teal-700 dark:text-teal-300 tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom user footer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
        <PWAInstallButton />
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile?.displayName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {profile?.username ? `@${profile.username} · ` : ''}
              {isAdmin
                ? 'مدير النظام'
                : isEmployee
                  ? 'موظف مبيعات'
                  : `شريك · ${profile ? partnerLabel(profile.partnerKey) : ''}`}
            </p>
          </div>
          <button
            onClick={() => void logout()}
            className="p-2 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
            title="تسجيل الخروج"
            aria-label="تسجيل الخروج"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[85vw] h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/50"
            onClick={() => setDrawerOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-zone top bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 flex items-center justify-between gap-4 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="فتح القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {activeLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void refreshAll()}
              disabled={loading}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
              title="تحديث البيانات"
              aria-label="تحديث البيانات"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
              aria-label="تبديل المظهر"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {onQuickScan && (
              <button
                onClick={onQuickScan}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-950/70 px-3 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="مسح باركود بالكاميرا"
                aria-label="مسح باركود بالكاميرا"
              >
                <ScanBarcode className="h-4 w-4" />
                <span className="hidden sm:inline">مسح باركود</span>
              </button>
            )}
            <button
              onClick={() => handleSelect('pos')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              بيع جديد
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
