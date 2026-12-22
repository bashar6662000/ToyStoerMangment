import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useStoreData } from '../context/StoreDataContext';
import { formatDateTimeAr, formatMoney, partnerLabel } from '../lib/formatters';

export function ReturnsPage() {
  const { returns, settings } = useStoreData();
  const sym = settings.currencySymbol || '$';
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return returns;
    return returns.filter(
      (r) =>
        (r.productName || '').toLowerCase().includes(q) ||
        (r.invoiceNumber || '').toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q)
    );
  }, [returns, search]);

  const totalRefunded = filtered.reduce((s, r) => s + r.refundAmount, 0);
  const totalProfitReversed = filtered.reduce((s, r) => s + r.profitReversed, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي عمليات الإرجاع</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">{filtered.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي المبالغ المستردة</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-600 dark:text-red-400 tabular-nums">
            {formatMoney(totalRefunded, sym)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي الأرباح المعكوسة</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
            {formatMoney(totalProfitReversed, sym)}
          </p>
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث برقم الفاتورة أو المنتج أو السبب..."
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">الفاتورة</th>
                <th className="py-3 px-4 text-start font-semibold">المنتج</th>
                <th className="py-3 px-4 text-start font-semibold">المالك</th>
                <th className="py-3 px-4 text-end font-semibold">الكمية</th>
                <th className="py-3 px-4 text-start font-semibold">إرجاع للمخزون</th>
                <th className="py-3 px-4 text-end font-semibold">المسترد</th>
                <th className="py-3 px-4 text-end font-semibold">الربح المعكوس</th>
                <th className="py-3 px-4 text-start font-semibold">السبب</th>
                <th className="py-3 px-4 text-start font-semibold">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums">{r.invoiceNumber || r.saleId}</td>
                  <td className="py-3 px-4 text-xs font-semibold">{r.productName || '—'}</td>
                  <td className="py-3 px-4 text-xs">{partnerLabel(r.ownerPartnerKey)}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">{r.quantityReturned}</td>
                  <td className="py-3 px-4 text-xs">{r.restock ? 'نعم' : 'تالف/غير صالح'}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs text-red-600 dark:text-red-400 tabular-nums">{formatMoney(r.refundAmount, sym)}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs text-amber-600 dark:text-amber-400 tabular-nums">{formatMoney(r.profitReversed, sym)}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-[200px] truncate">{r.reason}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{formatDateTimeAr(r.createdAt || r.dateKey)}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-sm text-slate-500">
                    لا توجد مرتجعات مسجلة. لتسجيل مرتجع جديد افتح تفاصيل الفاتورة من صفحة المبيعات.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
