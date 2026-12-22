import { useState } from 'react';
import { Plus, Loader2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import {
  ExpenseBorneBy,
  ExpenseCategory,
  PartnerKey,
  SettlementDirection,
  SettlementType,
} from '../types/store';
import { createExpense, createSettlement } from '../services/firestoreService';
import {
  borneByLabel,
  expenseCategoryLabel,
  formatDateAr,
  formatMoney,
  partnerLabel,
  settlementTypeLabel,
  todayDateKey,
} from '../lib/formatters';

export function ExpensesSettlementsPage() {
  const { profile } = useAuth();
  const { expenses, settlements, settings, refreshAll, notify } = useStoreData();
  const sym = settings.currencySymbol || '$';
  const isAdmin = profile?.role === 'admin';

  const [tab, setTab] = useState<'expenses' | 'settlements'>('expenses');
  const [expModal, setExpModal] = useState(false);
  const [stlModal, setStlModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [expForm, setExpForm] = useState({
    title: '',
    category: 'operations' as ExpenseCategory,
    amount: '',
    borneBy: 'store' as ExpenseBorneBy,
    expenseDate: todayDateKey(),
    notes: '',
  });

  const [stlForm, setStlForm] = useState({
    type: 'payout_dues' as SettlementType,
    partnerKey: 'bashar' as PartnerKey,
    direction: 'out_to_partner' as SettlementDirection,
    amount: '',
    method: 'cash' as 'cash' | 'card' | 'bank' | 'other',
    referenceNo: '',
    settlementDate: todayDateKey(),
    notes: '',
  });

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      await createExpense(profile, {
        title: expForm.title,
        category: expForm.category,
        amount: Number(expForm.amount) || 0,
        borneBy: expForm.borneBy,
        expenseDate: expForm.expenseDate,
        notes: expForm.notes,
        currency: settings.currency,
      });
      setExpModal(false);
      setExpForm({ ...expForm, title: '', amount: '', notes: '' });
      await refreshAll();
      notify('success', 'تم تسجيل المصروف', 'تم تحديث دفتر الحسابات تلقائياً.');
    } catch (err) {
      notify('error', 'فشل تسجيل المصروف', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      await createSettlement(profile, {
        type: stlForm.type,
        partnerKey: stlForm.partnerKey,
        direction: stlForm.direction,
        amount: Number(stlForm.amount) || 0,
        method: stlForm.method,
        referenceNo: stlForm.referenceNo,
        notes: stlForm.notes,
        status: 'approved',
        settlementDate: stlForm.settlementDate,
        currency: settings.currency,
      });
      setStlModal(false);
      setStlForm({ ...stlForm, amount: '', referenceNo: '', notes: '' });
      await refreshAll();
      notify('success', 'تم تسجيل التسوية المالية', 'تم تحديث الرصيد المالي وإرسال إشعار للشريك.');
    } catch (err) {
      notify('error', 'فشل تسجيل التسوية', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setSaving(false);
    }
  };

  const totalExpenses = expenses.reduce((s, x) => s + x.amount, 0);
  const totalPayouts = settlements
    .filter((s) => s.status === 'approved' && s.direction === 'out_to_partner')
    .reduce((sum, s) => sum + s.amount, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
          <button
            onClick={() => setTab('expenses')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'expenses' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'
            }`}
          >
            المصاريف ({expenses.length})
          </button>
          <button
            onClick={() => setTab('settlements')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'settlements' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' : 'text-slate-500'
            }`}
          >
            التسويات والدفعات ({settlements.length})
          </button>
        </div>

        {isAdmin && (
          <div className="flex gap-2">
            {tab === 'expenses' ? (
              <button
                onClick={() => setExpModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                تسجيل مصروف
              </button>
            ) : (
              <button
                onClick={() => setStlModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                تسجيل تسوية / دفعة
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي المصروفات المسجلة</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-600 dark:text-red-400 tabular-nums">
            {formatMoney(totalExpenses, sym)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">إجمالي المبالغ المصروفة للشركاء</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
            {formatMoney(totalPayouts, sym)}
          </p>
        </div>
      </div>

      {tab === 'expenses' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">التاريخ</th>
                  <th className="py-3 px-4 text-start font-semibold">المصروف</th>
                  <th className="py-3 px-4 text-start font-semibold">التصنيف</th>
                  <th className="py-3 px-4 text-start font-semibold">الجهة المتحملة</th>
                  <th className="py-3 px-4 text-end font-semibold">القيمة</th>
                  <th className="py-3 px-4 text-start font-semibold">بواسطة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateAr(ex.expenseDate)}</td>
                    <td className="py-3 px-4 text-xs font-semibold">{ex.title}</td>
                    <td className="py-3 px-4 text-xs">{expenseCategoryLabel(ex.category)}</td>
                    <td className="py-3 px-4 text-xs">{borneByLabel(ex.borneBy)}</td>
                    <td className="py-3 px-4 text-end font-mono text-xs font-semibold text-red-600 dark:text-red-400 tabular-nums">{formatMoney(ex.amount, sym)}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{ex.recordedByName}</td>
                  </tr>
                ))}
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-slate-500">لا توجد مصاريف مسجلة بعد.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">التاريخ</th>
                  <th className="py-3 px-4 text-start font-semibold">النوع</th>
                  <th className="py-3 px-4 text-start font-semibold">الشريك</th>
                  <th className="py-3 px-4 text-start font-semibold">الاتجاه</th>
                  <th className="py-3 px-4 text-end font-semibold">المبلغ</th>
                  <th className="py-3 px-4 text-start font-semibold">ملاحظات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateAr(s.settlementDate)}</td>
                    <td className="py-3 px-4 text-xs font-semibold">{settlementTypeLabel(s.type)}</td>
                    <td className="py-3 px-4 text-xs">{partnerLabel(s.partnerKey)}</td>
                    <td className="py-3 px-4 text-xs">{s.direction === 'out_to_partner' ? 'صرف للشريك' : 'استلام للمحل'}</td>
                    <td className="py-3 px-4 text-end font-mono text-xs font-semibold tabular-nums">{formatMoney(s.amount, sym)}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{s.notes || s.referenceNo || '—'}</td>
                  </tr>
                ))}
                {settlements.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-slate-500">لا توجد تسويات مسجلة بعد.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Expense Modal */}
      {expModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={(e) => void handleCreateExpense(e)} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-sm font-bold">تسجيل مصروف جديد</h3>
              <button type="button" onClick={() => setExpModal(false)} className="cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <input required placeholder="اسم المصروف (مثال: إيجار، شحن بضاعة)" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2" />
              <div className="grid grid-cols-2 gap-2">
                <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value as ExpenseCategory })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2">
                  <option value="operations">مصاريف تشغيل</option>
                  <option value="shipping">شحن ونقل</option>
                  <option value="maintenance">صيانة</option>
                  <option value="other">أخرى</option>
                </select>
                <input type="number" step="0.01" min="0.01" required placeholder={`القيمة (${sym})`} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={expForm.borneBy} onChange={(e) => setExpForm({ ...expForm, borneBy: e.target.value as ExpenseBorneBy })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2">
                  <option value="store">يتحمله المحل</option>
                  <option value="bashar">يتحمله بشار</option>
                  <option value="abu_assem">يتحمله رغيد</option>
                  <option value="shared">مناصفة بين الشريكين</option>
                </select>
                <input type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono" />
              </div>
              <textarea rows={2} placeholder="ملاحظات (اختياري)" value={expForm.notes} onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExpModal(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer">إلغاء</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                حفظ المصروف
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Settlement Modal */}
      {stlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={(e) => void handleCreateSettlement(e)} className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-sm font-bold">تسجيل تسوية / دفعة مالية</h3>
              <button type="button" onClick={() => setStlModal(false)} className="cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <select
                value={stlForm.type}
                onChange={(e) => {
                  const type = e.target.value as SettlementType;
                  const dir: SettlementDirection =
                    type === 'payment_from_bashar' || type === 'payment_from_abu_assem'
                      ? 'in_to_store'
                      : 'out_to_partner';
                  const pk: PartnerKey =
                    type === 'payment_from_bashar'
                      ? 'bashar'
                      : type === 'payment_from_abu_assem'
                        ? 'abu_assem'
                        : stlForm.partnerKey;
                  setStlForm({ ...stlForm, type, direction: dir, partnerKey: pk });
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
              >
                <option value="payout_dues">تسديد مستحقات</option>
                <option value="profit_withdrawal">سحب أرباح</option>
                <option value="payment_from_bashar">دفعة مستلمة من بشار</option>
                <option value="payment_from_abu_assem">دفعة مستلمة من رغيد</option>
                <option value="refund">إرجاع أموال</option>
                <option value="adjustment">تسوية حساب</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select value={stlForm.partnerKey} onChange={(e) => setStlForm({ ...stlForm, partnerKey: e.target.value as PartnerKey })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2">
                  <option value="bashar">بشار</option>
                  <option value="abu_assem">رغيد</option>
                </select>
                <select value={stlForm.direction} onChange={(e) => setStlForm({ ...stlForm, direction: e.target.value as SettlementDirection })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2">
                  <option value="out_to_partner">صرف للشريك</option>
                  <option value="in_to_store">دفعة للمحل</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" min="0.01" required placeholder={`المبلغ (${sym})`} value={stlForm.amount} onChange={(e) => setStlForm({ ...stlForm, amount: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono" />
                <input type="date" value={stlForm.settlementDate} onChange={(e) => setStlForm({ ...stlForm, settlementDate: e.target.value })} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono" />
              </div>
              <input placeholder="رقم مرجع / إيصال (اختياري)" value={stlForm.referenceNo} onChange={(e) => setStlForm({ ...stlForm, referenceNo: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono" />
              <textarea rows={2} placeholder="ملاحظات (اختياري)" value={stlForm.notes} onChange={(e) => setStlForm({ ...stlForm, notes: e.target.value })} className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStlModal(false)} className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer">إلغاء</button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                اعتماد التسوية
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
