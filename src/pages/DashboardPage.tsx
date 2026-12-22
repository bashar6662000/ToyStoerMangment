import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { PackagePlus, ShoppingCart, Loader2, ArrowLeft } from 'lucide-react';
import { useStoreData } from '../context/StoreDataContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { computePartnerSummaries, round2 } from '../lib/profitEngine';
import {
  formatDateAr,
  formatMoney,
  formatNumber,
  parseDateRangeStart,
  partnerLabel,
  paymentStatusLabel,
  todayDateKey,
} from '../lib/formatters';
import { seedInitialStarterCatalog } from '../services/firestoreService';
import { PageId } from '../types/store';
import { ProductImage } from '../components/ProductImage';

type DateRangeFilter = 'today' | 'week' | 'month' | 'year' | 'custom';

export function DashboardPage({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { products, batches, sales, saleItems, returns, expenses, settlements, settings, loading, notify, refreshAll } =
    useStoreData();

  const [range, setRange] = useState<DateRangeFilter>('month');
  const [customStart, setCustomStart] = useState(parseDateRangeStart('month'));
  const [customEnd, setCustomEnd] = useState(todayDateKey());
  const [seeding, setSeeding] = useState(false);

  const sym = settings.currencySymbol || '$';
  const today = todayDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;
  const startKey = range === 'custom' ? customStart : parseDateRangeStart(range);
  const endKey = range === 'custom' ? customEnd : today;

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor = isDark ? '#94A3B8' : '#64748B';

  const role = profile?.role || 'employee';
  const isAdmin = role === 'admin';
  const isPartner = role === 'partner';
  const isEmployee = role === 'employee';
  const pk = profile?.partnerKey || 'bashar';

  const metrics = useMemo(() => {
    const filteredItems = saleItems.filter((i) => i.dateKey >= startKey && i.dateKey <= endKey);
    const filteredExpenses = expenses.filter((e) => e.expenseDate >= startKey && e.expenseDate <= endKey);

    let todaySales = 0;
    let todayUnits = 0;
    let todayOwnProfit = 0;
    let monthSales = 0;
    let rangeProfit = 0;
    let rangeOwnProfit = 0;
    let rangeUnits = 0;
    let rangeSales = 0;

    const dailyMap = new Map<string, { date: string; sales: number; profit: number; ownProfit: number }>();
    const monthlyMap = new Map<string, { month: string; profit: number; bashar: number; abuAssem: number }>();
    const productSalesMap = new Map<string, { name: string; qty: number; revenue: number }>();

    for (const item of saleItems) {
      const activeQty = Math.max(0, item.quantity - item.returnedQuantity);
      if (activeQty <= 0) continue;
      const ratio = item.quantity > 0 ? activeQty / item.quantity : 0;
      const lineTotal = round2(item.lineTotal * ratio);
      const lineProfit = round2(item.lineProfit * ratio);
      const ownShare = round2(
        (pk === 'bashar' ? item.basharShare : item.abuAssemTotalShare) * ratio
      );

      if (item.dateKey === today) {
        todaySales = round2(todaySales + lineTotal);
        todayUnits += activeQty;
        todayOwnProfit = round2(todayOwnProfit + ownShare);
      }
      if (item.dateKey >= monthStart) monthSales = round2(monthSales + lineTotal);

      const mKey = item.dateKey.slice(0, 7);
      const mRow = monthlyMap.get(mKey) || { month: mKey, profit: 0, bashar: 0, abuAssem: 0 };
      mRow.profit = round2(mRow.profit + lineProfit);
      mRow.bashar = round2(mRow.bashar + item.basharShare * ratio);
      mRow.abuAssem = round2(mRow.abuAssem + item.abuAssemTotalShare * ratio);
      monthlyMap.set(mKey, mRow);
    }

    for (const item of filteredItems) {
      const activeQty = Math.max(0, item.quantity - item.returnedQuantity);
      if (activeQty <= 0) continue;
      const ratio = item.quantity > 0 ? activeQty / item.quantity : 0;
      const lineTotal = round2(item.lineTotal * ratio);
      const lineProfit = round2(item.lineProfit * ratio);
      const ownShare = round2(
        (pk === 'bashar' ? item.basharShare : item.abuAssemTotalShare) * ratio
      );

      rangeSales = round2(rangeSales + lineTotal);
      rangeProfit = round2(rangeProfit + lineProfit);
      rangeOwnProfit = round2(rangeOwnProfit + ownShare);
      rangeUnits += activeQty;

      const dRow = dailyMap.get(item.dateKey) || { date: item.dateKey.slice(5), sales: 0, profit: 0, ownProfit: 0 };
      dRow.sales = round2(dRow.sales + lineTotal);
      dRow.profit = round2(dRow.profit + lineProfit);
      dRow.ownProfit = round2(dRow.ownProfit + ownShare);
      dailyMap.set(item.dateKey, dRow);

      const pRow = productSalesMap.get(item.productId) || { name: item.productName, qty: 0, revenue: 0 };
      pRow.qty += activeQty;
      pRow.revenue = round2(pRow.revenue + lineTotal);
      productSalesMap.set(item.productId, pRow);
    }

    const todayInvoicesCount = sales.filter((s) => s.dateKey === today).length;

    // Inventory cost value computed accurately from remaining batch quantities!
    let inventoryCostValue = 0;
    let totalPiecesInStock = 0;
    for (const b of batches) {
      if (b.remainingQty > 0) {
        inventoryCostValue = round2(inventoryCostValue + b.remainingQty * b.unitCost);
        totalPiecesInStock += b.remainingQty;
      }
    }
    if (batches.length === 0) {
      for (const p of products) {
        inventoryCostValue = round2(inventoryCostValue + p.currentStock * p.defaultBuyPrice);
        totalPiecesInStock += p.currentStock;
      }
    }

    const partnersRange = computePartnerSummaries(filteredItems, returns, filteredExpenses, []);
    const partnersAllTime = computePartnerSummaries(saleItems, returns, expenses, settlements);

    const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
    const bestSellers = Array.from(productSalesMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 6);

    const lowStock = products.filter((p) => p.active && p.currentStock <= p.minStock).sort((a, b) => a.currentStock - b.currentStock);

    const distributionPie = [
      { name: 'بشار', value: Math.max(0, partnersRange.bashar.productProfitShare), color: '#0F766E' },
      { name: 'رغيد (بضاعة)', value: Math.max(0, partnersRange.abuAssem.productProfitShare), color: '#2563EB' },
      { name: 'حصة المحل', value: Math.max(0, partnersRange.abuAssem.storeProfitShare), color: '#D97706' },
    ].filter((x) => x.value > 0);

    return {
      todaySales,
      todayUnits,
      todayInvoicesCount,
      todayOwnProfit,
      monthSales,
      rangeSales,
      rangeProfit,
      rangeOwnProfit,
      rangeUnits,
      inventoryCostValue,
      totalPiecesInStock,
      partnersRange,
      partnersAllTime,
      dailySeries,
      monthlySeries,
      bestSellers,
      lowStock,
      distributionPie,
    };
  }, [saleItems, sales, batches, products, returns, expenses, settlements, startKey, endKey, today, monthStart, pk]);

  const handleSeed = async () => {
    if (!profile) return;
    setSeeding(true);
    try {
      await seedInitialStarterCatalog(profile, settings);
      await refreshAll();
      notify('success', 'تمت تهيئة الكتالوج الأولي', 'تمت إضافة 4 تصنيفات و4 منتجات مع دفعاتها الافتتاحية.');
    } catch (err) {
      notify('error', 'تعذرت التهيئة', err instanceof Error ? err.message : 'يرجى المحاولة لاحقاً.');
    } finally {
      setSeeding(false);
    }
  };

  if (loading && products.length === 0) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Empty catalog onboarding banner (Admin only) */}
      {isAdmin && products.length === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              مرحباً بك في {settings.storeName}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              قاعدة البيانات جاهزة وفارغة. يمكنك إضافة منتجاتك يدوياً أو تهيئة كتالوج أولي (سيارة ريموت، مكعبات، روبوت، دب محشو) للبدء فوراً.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              إضافة منتج
            </button>
            <button
              onClick={() => void handleSeed()}
              disabled={seeding}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {seeding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              تهيئة الكتالوج الأولي
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
          {([
            { id: 'today', label: 'اليوم' },
            { id: 'week', label: 'الأسبوع' },
            { id: 'month', label: 'الشهر' },
            { id: 'year', label: 'السنة' },
            { id: 'custom', label: 'فترة مخصصة' },
          ] as Array<{ id: DateRangeFilter; label: string }>).map((btn) => (
            <button
              key={btn.id}
              onClick={() => setRange(btn.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                range === btn.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {range === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-slate-800 dark:text-slate-200"
            />
            <span className="text-slate-400">إلى</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-slate-800 dark:text-slate-200"
            />
          </div>
        )}
      </div>

      {/* Primary KPI Grid — Role-Scoped */}
      {isEmployee ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KpiCard label="مبيعات اليوم" value={formatMoney(metrics.todaySales, sym)} tone="accent" />
          <KpiCard label="فواتير اليوم" value={formatNumber(metrics.todayInvoicesCount)} />
          <KpiCard label="القطع المباعة اليوم" value={formatNumber(metrics.todayUnits)} />
          <KpiCard label="إجمالي مبيعات الفترة" value={formatMoney(metrics.rangeSales, sym)} sub={`${formatNumber(metrics.rangeUnits)} قطعة`} />
        </div>
      ) : isPartner ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KpiCard label="مبيعات اليوم" value={formatMoney(metrics.todaySales, sym)} sub={`${metrics.todayInvoicesCount} فاتورة اليوم`} />
          <KpiCard
            label={`أرباح ${partnerLabel(pk)} اليوم`}
            value={formatMoney(metrics.todayOwnProfit, sym)}
            tone="positive"
          />
          <KpiCard
            label={`أرباح ${partnerLabel(pk)} (الفترة)`}
            value={formatMoney(metrics.rangeOwnProfit, sym)}
            tone="positive"
          />
          <KpiCard
            label={`مستحقات ${partnerLabel(pk)} الحالية`}
            value={formatMoney(
              pk === 'bashar'
                ? metrics.partnersAllTime.bashar.netDuesRemaining
                : metrics.partnersAllTime.abuAssem.netDuesRemaining,
              sym
            )}
            tone="accent"
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            <KpiCard label="مبيعات اليوم" value={formatMoney(metrics.todaySales, sym)} />
            <KpiCard label="مبيعات الشهر" value={formatMoney(metrics.monthSales, sym)} />
            <KpiCard label="إجمالي الأرباح (الفترة)" value={formatMoney(metrics.rangeProfit, sym)} tone="positive" />
            <KpiCard label="القطع المباعة (الفترة)" value={formatNumber(metrics.rangeUnits)} sub={`${sales.filter((s) => s.dateKey >= startKey && s.dateKey <= endKey).length} فاتورة`} />
            <KpiCard label="قيمة المخزون بالتكلفة" value={formatMoney(metrics.inventoryCostValue, sym)} sub={`${formatNumber(metrics.totalPiecesInStock)} قطعة · ${products.length} صنف`} />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <KpiCard
              label="أرباح بشار (الفترة)"
              value={formatMoney(metrics.partnersRange.bashar.totalProfitShare, sym)}
              sub="ثلث أرباح منتجات بشار"
            />
            <KpiCard
              label="أرباح رغيد والمحل (الفترة)"
              value={formatMoney(metrics.partnersRange.abuAssem.totalProfitShare, sym)}
              sub="ثلثا منتجات بشار · 100% من منتجات رغيد"
            />
            <KpiCard
              label="مستحقات بشار الحالية"
              value={formatMoney(metrics.partnersAllTime.bashar.netDuesRemaining, sym)}
              tone={metrics.partnersAllTime.bashar.netDuesRemaining > 0 ? 'accent' : 'neutral'}
            />
            <KpiCard
              label="مستحقات رغيد الحالية"
              value={formatMoney(metrics.partnersAllTime.abuAssem.netDuesRemaining, sym)}
              tone={metrics.partnersAllTime.abuAssem.netDuesRemaining > 0 ? 'accent' : 'neutral'}
            />
          </div>
        </>
      )}

      {/* Charts Row 1 */}
      {isAdmin ? (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  المبيعات والأرباح اليومية
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  من {startKey} إلى {endKey}
                </p>
              </div>
            </div>
            {metrics.dailySeries.length === 0 ? (
              <EmptyChartHint label="لا توجد مبيعات في الفترة المحددة" onAction={() => onNavigate('pos')} actionLabel="تسجيل بيع" />
            ) : (
              <div className="h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={metrics.dailySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        borderColor: gridColor,
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="sales" name="المبيعات" stroke="#0F766E" fill="#0F766E" fillOpacity={0.14} strokeWidth={2} />
                    <Area type="monotone" dataKey="profit" name="الربح" stroke="#16A34A" fill="#16A34A" fillOpacity={0.12} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
              توزيع الأرباح
            </h3>
            {metrics.distributionPie.length === 0 ? (
              <EmptyChartHint label="سيظهر التوزيع بعد تسجيل أول عملية بيع" />
            ) : (
              <div className="h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={metrics.distributionPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="48%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {metrics.distributionPie.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: unknown) => formatMoney(Number(v), sym)}
                      contentStyle={{
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        borderColor: gridColor,
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-4">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {isPartner ? `المبيعات وأرباح ${partnerLabel(pk)} اليومية` : 'المبيعات اليومية'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                من {startKey} إلى {endKey}
              </p>
            </div>
            {metrics.dailySeries.length === 0 ? (
              <EmptyChartHint label="لا توجد مبيعات في الفترة المحددة" onAction={() => onNavigate('pos')} actionLabel="تسجيل بيع" />
            ) : (
              <div className="h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={metrics.dailySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        borderColor: gridColor,
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="sales" name="المبيعات" stroke="#0F766E" fill="#0F766E" fillOpacity={0.14} strokeWidth={2} />
                    {isPartner && (
                      <Area type="monotone" dataKey="ownProfit" name={`ربح ${partnerLabel(pk)}`} stroke="#16A34A" fill="#16A34A" fillOpacity={0.12} strokeWidth={2} />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              الأكثر مبيعاً (قطع)
            </h3>
            {metrics.bestSellers.length === 0 ? (
              <EmptyChartHint label="لم تُسجّل مبيعات منتجات بعد" />
            ) : (
              <div className="space-y-3">
                {metrics.bestSellers.map((p, idx) => {
                  const maxQty = metrics.bestSellers[0]?.qty || 1;
                  const pct = Math.max(8, Math.round((p.qty / maxQty) * 100));
                  return (
                    <div key={p.name + idx} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[65%]">{p.name}</span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {p.qty} · {formatMoney(p.revenue, sym)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-teal-600 dark:bg-teal-400 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Charts Row 2 (Admin only) */}
      {isAdmin && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              الأرباح الشهرية
            </h3>
            {metrics.monthlySeries.length === 0 ? (
              <EmptyChartHint label="لا توجد بيانات شهرية بعد" />
            ) : (
              <div className="h-56" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.monthlySeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis dataKey="month" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: gridColor, fontSize: 12 }} />
                    <Bar dataKey="profit" name="الربح" fill="#0F766E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
              الأكثر مبيعاً (قطع)
            </h3>
            {metrics.bestSellers.length === 0 ? (
              <EmptyChartHint label="لم تُسجّل مبيعات منتجات بعد" />
            ) : (
              <div className="space-y-3">
                {metrics.bestSellers.map((p, idx) => {
                  const maxQty = metrics.bestSellers[0]?.qty || 1;
                  const pct = Math.max(8, Math.round((p.qty / maxQty) * 100));
                  return (
                    <div key={p.name + idx} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[65%]">{p.name}</span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {p.qty} · {formatMoney(p.revenue, sym)}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-teal-600 dark:bg-teal-400 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tables Row: Recent Sales & Low Stock */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className={`${isEmployee ? 'lg:col-span-12' : 'lg:col-span-7'} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden`}>
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {isEmployee ? 'آخر عمليات البيع' : 'آخر عمليات البيع'}
            </h3>
            <button
              onClick={() => onNavigate('sales')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              عرض الكل
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 text-start font-semibold">الفاتورة</th>
                  <th className="py-2.5 px-4 text-start font-semibold">البائع</th>
                  <th className="py-2.5 px-4 text-start font-semibold">التاريخ</th>
                  <th className="py-2.5 px-4 text-end font-semibold">الإجمالي</th>
                  {!isEmployee && (
                    <th className="py-2.5 px-4 text-end font-semibold">
                      {isAdmin ? 'الربح' : `ربح ${partnerLabel(pk)}`}
                    </th>
                  )}
                  <th className="py-2.5 px-4 text-start font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sales.slice(0, 6).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-800 dark:text-slate-200 tabular-nums">{s.invoiceNumber}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300">{s.sellerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400">{formatDateAr(s.createdAt || s.dateKey)}</td>
                    <td className="py-2.5 px-4 text-end font-mono text-xs font-semibold tabular-nums">{formatMoney(s.netTotal, sym)}</td>
                    {!isEmployee && (
                      <td className="py-2.5 px-4 text-end font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatMoney(
                          isAdmin
                            ? s.grossProfit
                            : pk === 'bashar'
                              ? s.basharShare
                              : s.abuAssemTotalShare,
                          sym
                        )}
                      </td>
                    )}
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400">{paymentStatusLabel(s.paymentStatus)}</td>
                  </tr>
                ))}
                {sales.length === 0 && (
                  <tr>
                    <td colSpan={isEmployee ? 5 : 6} className="py-8 text-center text-xs text-slate-500">
                      لا توجد فواتير مسجلة بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {!isEmployee && (
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                المنتجات منخفضة المخزون
              </h3>
              <button
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                إدارة المخزون
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {metrics.lowStock.slice(0, 6).map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductImage src={p.imageUrl} alt={p.name} className="h-10 w-10 rounded-lg" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {p.sku} · مالك: {partnerLabel(p.ownerPartnerKey)}
                      </p>
                    </div>
                  </div>
                  <div className="text-end shrink-0">
                    <p className={`font-mono text-xs font-bold tabular-nums ${p.currentStock === 0 ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {p.currentStock === 0 ? 'نفد (0)' : `متبقي ${p.currentStock}`}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">الحد الأدنى {p.minStock}</p>
                  </div>
                </div>
              ))}
              {metrics.lowStock.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  جميع المنتجات فوق الحد الأدنى للمخزون.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'neutral' | 'positive' | 'accent';
}) {
  const valClass =
    tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'accent'
        ? 'text-teal-700 dark:text-teal-400'
        : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{label}</p>
      <p className={`mt-1.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums ${valClass}`}>
        {value}
      </p>
      {sub && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">{sub}</p>}
    </div>
  );
}

function EmptyChartHint({
  label,
  onAction,
  actionLabel,
}: {
  label: string;
  onAction?: () => void;
  actionLabel?: string;
}) {
  return (
    <div className="h-56 flex flex-col items-center justify-center text-center gap-3">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      {onAction && actionLabel && (
        <button
          onClick={onAction}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          <ShoppingCart className="h-3.5 w-3.5" />
          {actionLabel}
        </button>
      )}
    </div>
  );
}
