import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useStoreData } from '../context/StoreDataContext';
import { formatDateTimeAr } from '../lib/formatters';

export function AuditLogsPage() {
  const { auditLogs } = useStoreData();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q)
    );
  }, [auditLogs, search]);

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث في سجل العمليات والمستخدمين..."
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">التاريخ والوقت</th>
                <th className="py-3 px-4 text-start font-semibold">المستخدم</th>
                <th className="py-3 px-4 text-start font-semibold">العملية</th>
                <th className="py-3 px-4 text-start font-semibold">الوصف</th>
                <th className="py-3 px-4 text-start font-semibold">السبب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((l) => (
                <tr key={l.id}>
                  <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">{formatDateTimeAr(l.createdAt)}</td>
                  <td className="py-3 px-4 text-xs font-semibold">{l.actorName}</td>
                  <td className="py-3 px-4 font-mono text-[11px] text-teal-700 dark:text-teal-400">{l.action}</td>
                  <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 max-w-md">{l.summary}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{l.reason || '—'}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500">
                    لا توجد سجلات مطابقة.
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
