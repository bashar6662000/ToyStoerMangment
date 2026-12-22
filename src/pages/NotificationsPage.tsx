import { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import { markNotificationRead } from '../services/firestoreService';
import { formatDateTimeAr, partnerLabel } from '../lib/formatters';

const TYPE_LABEL: Record<string, string> = {
  sale: 'عملية بيع',
  low_stock: 'مخزون منخفض',
  out_of_stock: 'نفاد منتج',
  batch_added: 'دفعة جديدة',
  return: 'مرتجع',
  price_change: 'تعديل سعر',
  settlement: 'تسوية مالية',
  dues: 'مستحقات جديدة',
};

export function NotificationsPage() {
  const { profile } = useAuth();
  const { notifications, unreadCount, refreshAll } = useStoreData();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const uid = profile?.uid || '';
  const visible = notifications.filter((n) => (filter === 'unread' ? !n.readBy?.includes(uid) : true));

  const markAllRead = async () => {
    if (!uid) return;
    const unread = notifications.filter((n) => !n.readBy?.includes(uid));
    await Promise.all(unread.map((n) => markNotificationRead(n.id, uid)));
    await refreshAll();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
          <button
            onClick={() => setFilter('all')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              filter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'
            }`}
          >
            الكل ({notifications.length})
          </button>
          <button
            onClick={() => setFilter('unread')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              filter === 'unread' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'
            }`}
          >
            غير مقروءة ({unreadCount})
          </button>
        </div>

        {unreadCount > 0 && (
          <button
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            تحديد الكل كمقروء
          </button>
        )}
      </div>

      <div className="space-y-3">
        {visible.map((n) => {
          const isRead = n.readBy?.includes(uid);
          return (
            <div
              key={n.id}
              onClick={async () => {
                if (!isRead && uid) {
                  await markNotificationRead(n.id, uid);
                  await refreshAll();
                }
              }}
              className={`rounded-xl border p-4 transition-colors cursor-pointer ${
                isRead
                  ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  : 'border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {TYPE_LABEL[n.type] || n.type} · موجه إلى: {partnerLabel(n.targetPartnerKey)}
                </span>
                <span>{formatDateTimeAr(n.createdAt)}</span>
              </div>
              <h3 className="mt-1.5 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {n.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                {n.body}
              </p>
              {!isRead && (
                <p className="mt-2 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                  اضغط لتحديد كمقروء
                </p>
              )}
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-14 text-center text-sm text-slate-500">
            لا توجد إشعارات {filter === 'unread' ? 'غير مقروءة' : ''} حالياً.
          </div>
        )}
      </div>
    </div>
  );
}
