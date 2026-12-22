import { useMemo, useState } from 'react';
import { Search, Download } from 'lucide-react';
import { useStoreData } from '../context/StoreDataContext';
import { formatDateTimeAr, formatMoney, partnerLabel } from '../lib/formatters';
import { exportArrayToCsv } from '../services/pdfService';

const TYPE_AR: Record<string, string> = {
  sale: 'بيع',
  return: 'مرتجع',
  expense: 'مصروف',
  settlement: 'تسوية',
  adjustment: 'تعديل',
  cancellation: 'إلغاء',
};

export function LedgerPage() {
  const { ledger, settings } = useStoreData();
  const sym = settings.currencySymbol || '$';

  const [search, setSearch] = useState('');
  const [partnerFilter, setPartnerFilter] = useState<'all' | 'bashar' | 'abu_assem' | 'store'>('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((e) => {
      if (partnerFilter !== 'all' && e.partnerKey !== partnerFilter) return false;
      if (typeFilter !== 'all' && e.entryType !== typeFilter) return false;
      if (!q) return true;
      return (
        e.description.toLowerCase().includes(q) ||
        (e.referenceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [ledger, search, partnerFilter, typeFilter]);

  const totals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const e of filtered) {
      debit += e.debit;
      credit += e.credit;
    }
    return { debit, credit, net: credit - debit };
  }, [filtered]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي الدائن (+)</p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatMoney(totals.credit, sym)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي المدين (-)</p>
          <p className="mt-1 font-mono text-xl font-semibold text-red-600 dark:text-red-400 tabular-nums">{formatMoney(totals.debit, sym)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">صافي الأثر</p>
          <p className="mt-1 font-mono text-xl font-semibold text-teal-700 dark:text-teal-400 tabular-nums">{formatMoney(totals.net, sym)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في البيان أو رقم المرجع..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
            />
          </div>
          <select value={partnerFilter} onChange={(e) => setPartnerFilter(e.target.value as 'all' | 'bashar' | 'abu_assem' | 'store')} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
            <option value="all">كل الحسابات</option>
            <option value="bashar">بشار</option>
            <option value="abu_assem">رغيد</option>
            <option value="store">المحل</option>
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs">
            <option value="all">كل الأنواع</option>
            <option value="sale">بيع</option>
            <option value="return">مرتجع</option>
            <option value="expense">مصروف</option>
            <option value="settlement">تسوية</option>
          </select>
        </div>
        <button
          onClick={() =>
            exportArrayToCsv(
              ['التاريخ', 'النوع', 'الحساب', 'المرجع', 'البيان', 'مدين', 'دائن', 'صافي الأثر'],
              filtered.map((e) => [e.dateKey, TYPE_AR[e.entryType] || e.entryType, partnerLabel(e.partnerKey), e.referenceNumber || e.referenceId, e.description, e.debit, e.credit, e.netEffect]),
              'financial_ledger'
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          تصدير CSV
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">التاريخ</th>
                <th className="py-3 px-4 text-start font-semibold">النوع</th>
                <th className="py-3 px-4 text-start font-semibold">الحساب</th>
                <th className="py-3 px-4 text-start font-semibold">البيان</th>
                <th className="py-3 px-4 text-end font-semibold">مدين (-)</th>
                <th className="py-3 px-4 text-end font-semibold">دائن (+)</th>
                <th className="py-3 px-4 text-end font-semibold">صافي الأثر</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{formatDateTimeAr(e.createdAt || e.dateKey)}</td>
                  <td className="py-3 px-4 text-xs">{TYPE_AR[e.entryType] || e.entryType}</td>
                  <td className="py-3 px-4 text-xs font-medium">{partnerLabel(e.partnerKey)}</td>
                  <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 max-w-md">{e.description}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs text-red-600 dark:text-red-400 tabular-nums">{e.debit > 0 ? formatMoney(e.debit, sym) : '—'}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">{e.credit > 0 ? formatMoney(e.credit, sym) : '—'}</td>
                  <td className={`py-3 px-4 text-end font-mono text-xs font-semibold tabular-nums ${e.netEffect >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {formatMoney(e.netEffect, sym)}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                    لا توجد حركات مالية مطابقة.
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
