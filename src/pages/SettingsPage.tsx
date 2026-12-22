import { useState } from 'react';
import { Save, Loader2, Plus, Trash2, Download, UserPlus, KeyRound, Eye, EyeOff, Power } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import {
  createCategory,
  createUserAccount,
  deleteCategory,
  deleteUserAccount,
  saveStoreSettings,
  updateUserRole,
} from '../services/firestoreService';
import { FIREBASE_CONFIG_META } from '../lib/firebase';
import { PartnerKey, UserRole } from '../types/store';
import { formatDateTimeAr, partnerLabel } from '../lib/formatters';

export function SettingsPage() {
  const { profile, changeOwnPassword } = useAuth();
  const {
    settings,
    categories,
    users,
    products,
    batches,
    sales,
    saleItems,
    expenses,
    settlements,
    refreshAll,
    notify,
  } = useStoreData();
  const isAdmin = profile?.role === 'admin';

  const [storeName, setStoreName] = useState(settings.storeName);
  const [currency, setCurrency] = useState(settings.currency);
  const [currencySymbol, setCurrencySymbol] = useState(settings.currencySymbol);
  const [defaultMinStock, setDefaultMinStock] = useState(String(settings.defaultMinStock));
  const [reportScheduleTime, setReportScheduleTime] = useState(settings.reportScheduleTime || '22:00');
  const [invoicePrefix, setInvoicePrefix] = useState(settings.invoicePrefix || 'INV');
  const [invoiceFooter, setInvoiceFooter] = useState(settings.invoiceFooter || '');

  const [basharPct, setBasharPct] = useState(String(settings.profitRates.basharPercent));
  const [abuAssemPct, setAbuAssemPct] = useState(String(settings.profitRates.abuAssemProductPercent));
  const [storePct, setStorePct] = useState(String(settings.profitRates.storePercent));
  const raghedRates = settings.raghedOwnerRates || { basharPercent: 0, abuAssemProductPercent: 50, storePercent: 50 };
  const [raghedOwnerBasharPct, setRaghedOwnerBasharPct] = useState(String(raghedRates.basharPercent));
  const [raghedOwnerRaghedPct, setRaghedOwnerRaghedPct] = useState(String(raghedRates.abuAssemProductPercent));
  const [raghedOwnerStorePct, setRaghedOwnerStorePct] = useState(String(raghedRates.storePercent));
  const [rateReason, setRateReason] = useState('');

  const [newCatName, setNewCatName] = useState('');
  const [saving, setSaving] = useState(false);

  // New user account form state (Admin only)
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserPartner, setNewUserPartner] = useState<PartnerKey>('bashar');
  const [newUserRole, setNewUserRole] = useState<UserRole>('employee');
  const [showNewUserPass, setShowNewUserPass] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);

  // Inline password reset & delete confirmation state
  const [resetTargetUid, setResetTargetUid] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetSaving, setResetSaving] = useState(false);
  const [deleteConfirmUid, setDeleteConfirmUid] = useState<string | null>(null);

  const totalPct = (Number(basharPct) || 0) + (Number(abuAssemPct) || 0) + (Number(storePct) || 0);
  const totalRaghedPct =
    (Number(raghedOwnerBasharPct) || 0) +
    (Number(raghedOwnerRaghedPct) || 0) +
    (Number(raghedOwnerStorePct) || 0);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    if (Math.abs(totalPct - 100) > 0.05) {
      notify('error', 'خطأ في مجموع نسب منتجات بشار', 'يجب أن يساوي مجموع نسب الأرباح 100% بالضبط.');
      return;
    }
    if (Math.abs(totalRaghedPct - 100) > 0.05) {
      notify('error', 'خطأ في مجموع نسب منتجات رغيد', 'يجب أن يساوي مجموع نسب الأرباح 100% بالضبط.');
      return;
    }
    setSaving(true);
    try {
      await saveStoreSettings(
        profile,
        {
          storeName,
          currency,
          currencySymbol,
          defaultMinStock: Number(defaultMinStock) || 0,
          reportScheduleTime,
          invoicePrefix,
          invoiceFooter,
          profitRates: {
            basharPercent: Number(basharPct) || 0,
            abuAssemProductPercent: Number(abuAssemPct) || 0,
            storePercent: Number(storePct) || 0,
          },
          raghedOwnerRates: {
            basharPercent: Number(raghedOwnerBasharPct) || 0,
            abuAssemProductPercent: Number(raghedOwnerRaghedPct) || 0,
            storePercent: Number(raghedOwnerStorePct) || 0,
          },
        },
        settings,
        rateReason || undefined
      );
      setRateReason('');
      await refreshAll();
      notify('success', 'تم حفظ الإعدادات', 'لن تؤثر نسب الأرباح الجديدة على المبيعات السابقة.');
    } catch (err) {
      notify('error', 'فشل حفظ الإعدادات', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async () => {
    if (!profile || !newCatName.trim()) return;
    try {
      await createCategory(profile, newCatName.trim());
      setNewCatName('');
      await refreshAll();
      notify('success', 'تمت إضافة التصنيف');
    } catch (err) {
      notify('error', 'فشل الإضافة', err instanceof Error ? err.message : '');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin) return;
    const trimmedUser = newUsername.trim();
    if (!/^[a-zA-Z0-9_.\-]{3,32}$/.test(trimmedUser)) {
      notify('error', 'اسم مستخدم غير صالح', 'استخدم 3 إلى 32 حرفاً إنجليزياً أو رقماً بدون مسافات.');
      return;
    }
    if (newUserPassword.length < 6) {
      notify('error', 'كلمة المرور قصيرة', 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
      return;
    }
    setCreatingUser(true);
    try {
      await createUserAccount(profile, {
        username: trimmedUser,
        password: newUserPassword,
        displayName: newDisplayName.trim() || trimmedUser,
        phone: newUserPhone.trim() || undefined,
        role: newUserRole,
        partnerKey: newUserPartner,
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewUserPassword('');
      setNewUserPhone('');
      setNewUserPartner('bashar');
      setNewUserRole('employee');
      await refreshAll();
      notify('success', 'تم إنشاء الحساب بنجاح', `يمكن للمستخدم @${trimmedUser} تسجيل الدخول الآن.`);
    } catch (err) {
      notify('error', 'فشل إنشاء الحساب', err instanceof Error ? err.message : '');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleResetPassword = async (uid: string, displayName: string) => {
    if (!profile || !isAdmin || uid !== profile.uid) return;
    if (resetPasswordValue.length < 6) {
      notify('error', 'كلمة المرور قصيرة', 'يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    setResetSaving(true);
    try {
      await changeOwnPassword(resetPasswordValue);
      setResetTargetUid(null);
      setResetPasswordValue('');
      notify('success', 'تم تحديث كلمة المرور', `تم تعيين كلمة مرور جديدة للحساب ${displayName}.`);
    } catch (err) {
      notify('error', 'فشل التحديث', err instanceof Error ? err.message : '');
    } finally {
      setResetSaving(false);
    }
  };

  const handleDeleteUser = async (uid: string, displayName: string) => {
    if (!profile || !isAdmin) return;
    try {
      await deleteUserAccount(profile, uid);
      setDeleteConfirmUid(null);
      await refreshAll();
      notify('success', 'تم حذف الحساب', `تم حذف حساب ${displayName}.`);
    } catch (err) {
      notify('error', 'فشل حذف الحساب', err instanceof Error ? err.message : '');
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings,
      categories,
      products,
      batches,
      sales,
      saleItems,
      expenses,
      settlements,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `toy_store_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', 'تم تصدير النسخة الاحتياطية');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Main Settings & Profit Rates */}
      <form
        onSubmit={(e) => void handleSaveSettings(e)}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="font-display text-base font-bold">إعدادات المحل ونسب توزيع الأرباح</h2>
          {!isAdmin && (
            <p className="text-xs text-amber-600 mt-1">
              للاطلاع فقط — تعديل الإعدادات ونسب الأرباح محصور بمدير النظام.
            </p>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">اسم المحل</label>
            <input
              disabled={!isAdmin}
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 disabled:opacity-60"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">رمز العملة (ISO)</label>
              <input
                disabled={!isAdmin}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">الرمز الظاهر</label>
              <input
                disabled={!isAdmin}
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">الحد الأدنى الافتراضي للمخزون</label>
            <input
              type="number"
              min="0"
              disabled={!isAdmin}
              value={defaultMinStock}
              onChange={(e) => setDefaultMinStock(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">توقيت التقرير اليومي التلقائي</label>
            <input
              type="time"
              disabled={!isAdmin}
              value={reportScheduleTime}
              onChange={(e) => setReportScheduleTime(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">بادئة رقم الفاتورة</label>
            <input
              disabled={!isAdmin}
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">تذييل الفاتورة</label>
            <input
              disabled={!isAdmin}
              value={invoiceFooter}
              onChange={(e) => setInvoiceFooter(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 disabled:opacity-60"
            />
          </div>
        </div>

        {/* Profit rates */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-5">
          <h3 className="font-display text-sm font-bold">نسب توزيع صافي الربح حسب مالك اللعبة</h3>

          {/* Rule 1: Bashar-owned toys */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                1. إذا كانت اللعبة لبشار (الافتراضي: ثلث لبشار · ثلث لرغيد · ثلث للمحل)
              </span>
              <span className={`font-mono font-semibold tabular-nums ${Math.abs(totalPct - 100) < 0.05 ? 'text-emerald-600' : 'text-red-600'}`}>
                المجموع: {totalPct.toFixed(2).replace(/\.00$/, '')}%
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">بشار (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={basharPct}
                  onChange={(e) => setBasharPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">رغيد (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={abuAssemPct}
                  onChange={(e) => setAbuAssemPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">حصة المحل (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={storePct}
                  onChange={(e) => setStorePct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {/* Rule 2: Raghed-owned toys */}
          <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                2. إذا كانت اللعبة لرغيد (الافتراضي: نصف لرغيد · نصف للمحل)
              </span>
              <span className={`font-mono font-semibold tabular-nums ${Math.abs(totalRaghedPct - 100) < 0.05 ? 'text-emerald-600' : 'text-red-600'}`}>
                المجموع: {totalRaghedPct.toFixed(2).replace(/\.00$/, '')}%
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">بشار (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={raghedOwnerBasharPct}
                  onChange={(e) => setRaghedOwnerBasharPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">رغيد (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={raghedOwnerRaghedPct}
                  onChange={(e) => setRaghedOwnerRaghedPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">حصة المحل (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  disabled={!isAdmin}
                  value={raghedOwnerStorePct}
                  onChange={(e) => setRaghedOwnerStorePct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono disabled:opacity-60"
                />
              </div>
            </div>
          </div>

          {isAdmin && (
            <input
              placeholder="سبب تعديل النسب (يُحفظ في السجل التاريخي)"
              value={rateReason}
              onChange={(e) => setRateReason(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
          )}
        </div>

        {isAdmin && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              حفظ الإعدادات
            </button>
          </div>
        )}

        {/* Historical Profit Rates */}
        {settings.profitRuleHistory && settings.profitRuleHistory.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-400">سجل النسب السابقة</h4>
            <div className="space-y-1 text-[11px] text-slate-500">
              {settings.profitRuleHistory.slice(0, 6).map((h) => (
                <div key={h.ruleId} className="flex justify-between font-mono">
                  <span>
                    {h.rates.basharPercent}% / {h.rates.abuAssemProductPercent}% / {h.rates.storePercent}% · {h.changedByName}
                  </span>
                  <span>{formatDateTimeAr(h.changedAtIso)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Categories Management */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h3 className="font-display text-sm font-bold">إدارة التصنيفات</h3>
        <div className="flex gap-2">
          <input
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="اسم تصنيف جديد..."
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
          />
          <button
            onClick={() => void handleAddCategory()}
            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            إضافة
          </button>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {categories.map((c) => (
            <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
              <span className="font-medium">{c.name}</span>
              {isAdmin && (
                <button
                  onClick={async () => {
                    if (!profile) return;
                    await deleteCategory(profile, c.id, c.name);
                    await refreshAll();
                  }}
                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Users & Roles (Admin) */}
      {isAdmin && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="font-display text-sm font-bold">المستخدمون والصلاحيات</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              إضافة حسابات جديدة، تعديل الأدوار، إعادة تعيين كلمات المرور، أو إيقاف الحسابات.
            </p>
          </div>

          {/* Add New User Form */}
          <form
            onSubmit={(e) => void handleCreateUser(e)}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3"
          >
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              إضافة حساب جديد
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">اسم المستخدم (إنجليزي)</label>
                <input
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="مثال: bashar"
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الاسم الكامل</label>
                <input
                  required
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="مثال: بشار"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">كلمة المرور (6 أحرف على الأقل)</label>
                <div className="relative">
                  <input
                    required
                    type={showNewUserPass ? 'text' : 'password'}
                    value={newUserPassword}
                    onChange={(e) => setNewUserPassword(e.target.value)}
                    placeholder="••••••"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-3 pe-9 py-2 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewUserPass((v) => !v)}
                    className="absolute end-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label={showNewUserPass ? 'إخفاء' : 'إظهار'}
                  >
                    {showNewUserPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">رقم الهاتف (اختياري)</label>
                <input
                  value={newUserPhone}
                  onChange={(e) => setNewUserPhone(e.target.value)}
                  placeholder="+963 ..."
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">نوع الحساب والصلاحية</label>
                <select
                  value={newUserRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setNewUserRole(nextRole);
                    if (nextRole === 'partner') setNewUserPartner('bashar');
                    if (nextRole === 'admin') setNewUserPartner('abu_assem');
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                >
                  <option value="employee">موظف عادي (مبيعات فقط بدون أرباح)</option>
                  <option value="partner">شريك / بشار (مبيعات اليوم وأرباحه فقط)</option>
                  <option value="admin">مدير / رغيد (يشاهد كل شيء)</option>
                </select>
              </div>
              {newUserRole !== 'employee' && (
                <div>
                  <label className="block font-semibold mb-1">الشريك المرتبط</label>
                  <select
                    value={newUserPartner}
                    onChange={(e) => setNewUserPartner(e.target.value as PartnerKey)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                  >
                    <option value="bashar">بشار</option>
                    <option value="abu_assem">رغيد</option>
                  </select>
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingUser}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {creatingUser ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                إنشاء الحساب
              </button>
            </div>
          </form>

          {/* Existing Users Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 text-start">الحساب</th>
                  <th className="py-2 text-start">الشريك</th>
                  <th className="py-2 text-start">الدور</th>
                  <th className="py-2 text-start">الحالة</th>
                  <th className="py-2 text-end">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => {
                  const isSelf = u.uid === profile?.uid;
                  const locked = Boolean(u.isPrimaryAdmin);
                  return (
                    <tr key={u.uid} className="align-top">
                      <td className="py-2.5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {u.displayName}
                          {locked && (
                            <span className="ms-2 text-[11px] font-medium text-teal-700 dark:text-teal-400">
                              مدير أساسي
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500" dir="ltr">
                          @{u.username || u.email}
                        </p>
                        {resetTargetUid === u.uid && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <input
                              type="password"
                              value={resetPasswordValue}
                              onChange={(e) => setResetPasswordValue(e.target.value)}
                              placeholder="كلمة مرور جديدة (6+)"
                              dir="ltr"
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono w-40"
                            />
                            <button
                              type="button"
                              disabled={resetSaving}
                              onClick={() => void handleResetPassword(u.uid, u.displayName)}
                              className="rounded bg-teal-700 hover:bg-teal-800 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTargetUid(null);
                                setResetPasswordValue('');
                              }}
                              className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5">
                        {u.role === 'employee' ? (
                          <span className="text-slate-400">موظف مبيعات</span>
                        ) : (
                          <select
                            value={u.partnerKey}
                            onChange={async (e) => {
                              if (!profile) return;
                              await updateUserRole(profile, u.uid, {
                                displayName: u.displayName,
                                phone: u.phone,
                                role: u.role,
                                partnerKey: e.target.value as PartnerKey,
                                active: u.active,
                              });
                              await refreshAll();
                              notify('success', `تم تحديث ربط الشريك (${partnerLabel(e.target.value as PartnerKey)})`);
                            }}
                            className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                          >
                            <option value="bashar">بشار</option>
                            <option value="abu_assem">رغيد</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2.5">
                        <select
                          disabled={locked}
                          value={u.role}
                          onChange={async (e) => {
                            if (!profile) return;
                            await updateUserRole(profile, u.uid, {
                              displayName: u.displayName,
                              phone: u.phone,
                              role: e.target.value as UserRole,
                              partnerKey: u.partnerKey,
                              active: u.active,
                            });
                            await refreshAll();
                            notify('success', 'تم تحديث صلاحية المستخدم');
                          }}
                          className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 disabled:opacity-60"
                        >
                          <option value="admin">مدير / رغيد (كل شيء)</option>
                          <option value="partner">شريك / بشار (أرباحه ومبيعات اليوم)</option>
                          <option value="employee">موظف عادي (مبيعات فقط)</option>
                        </select>
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          disabled={locked || isSelf}
                          onClick={async () => {
                            if (!profile) return;
                            await updateUserRole(profile, u.uid, { active: !u.active });
                            await refreshAll();
                            notify('success', u.active ? 'تم إيقاف الحساب' : 'تم تفعيل الحساب');
                          }}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed ${
                            u.active
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          {u.active ? 'نشط' : 'موقوف'}
                        </button>
                      </td>
                      <td className="py-2.5">
                        <div className="flex items-center justify-end gap-2">
                          {isSelf && (
                            <button
                              type="button"
                              onClick={() => {
                                setResetTargetUid(resetTargetUid === u.uid ? null : u.uid);
                                setResetPasswordValue('');
                              }}
                              title="تغيير كلمة المرور"
                              className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <KeyRound className="h-3 w-3" />
                              كلمة المرور
                            </button>
                          )}
                          {deleteConfirmUid === u.uid ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u.uid, u.displayName)}
                                className="rounded bg-red-600 hover:bg-red-700 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmUid(null)}
                                className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={locked || isSelf}
                              onClick={() => setDeleteConfirmUid(u.uid)}
                              title="حذف الحساب"
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Backup & Cloud Functions Guide */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold">النسخ الاحتياطي وتفعيل الخدمات السحابية</h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono">
              Project: {FIREBASE_CONFIG_META.projectId} · DB: {FIREBASE_CONFIG_META.databaseId}
            </p>
          </div>
          <button
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            تصدير نسخة احتياطية JSON
          </button>
        </div>

        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
          <p className="font-bold text-slate-900 dark:text-slate-100">
            خطوات تفعيل الجدولة التلقائية الساعة 10:00 مساءً وFirebase Storage:
          </p>
          <p>1. قم بتفعيل Storage في Firebase Console، ثم انشر القواعد والدوال عبر Firebase CLI:</p>
          <pre className="mt-1 rounded bg-slate-900 text-slate-100 p-2.5 font-mono text-[11px] overflow-x-auto" dir="ltr">
            firebase deploy --only firestore:rules,firestore:indexes,storage,functions
          </pre>
          <p>2. الدالة المجدولة `scheduledDailyReport` في `functions/src/index.ts` تعمل يومياً الساعة 22:00 تلقائياً وتُنشئ سجلاً ثابتاً في `dailyReports`.</p>
        </div>
      </div>
    </div>
  );
}
