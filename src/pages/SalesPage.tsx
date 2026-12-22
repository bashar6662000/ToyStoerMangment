import { useMemo, useState } from 'react';
import { Search, Eye, X, RotateCcw, Download, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import { PartnerKey, Sale, SaleItem } from '../types/store';
import {
  formatDateTimeAr,
  formatMoney,
  partnerLabel,
  paymentMethodLabel,
  paymentStatusLabel,
  saleStatusLabel,
} from '../lib/formatters';
import { executeReturnTransaction, updateSalePayment } from '../services/firestoreService';
import { exportArrayToCsv } from '../services/pdfService';

export function SalesPage() {
  const { profile } = useAuth();
  const { sales, saleItems, settings, refreshAll, notify } = useStoreData();
  const sym = settings.currencySymbol || '$';
  const isAdmin = profile?.role === 'admin';
  const isPartner = profile?.role === 'partner';
  const isEmployee = profile?.role === 'employee';
  const pk = profile?.partnerKey || 'bashar';

  const [search, setSearch] = useState('');
  const [sellerFilter, setSellerFilter] = useState<'all' | PartnerKey>('all');
  const [payFilter, setPayFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [paidInput, setPaidInput] = useState('');
  const [updatingPay, setUpdatingPay] = useState(false);

  const [returnTarget, setReturnTarget] = useState<SaleItem | null>(null);
  const [returnQty, setReturnQty] = useState('1');
  const [returnRestock, setReturnRestock] = useState(true);
  const [returnReason, setReturnReason] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (sellerFilter !== 'all' && s.sellerPartnerKey !== sellerFilter) return false;
      if (payFilter !== 'all' && s.paymentStatus !== payFilter) return false;
      if (!q) return true;
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.sellerName.toLowerCase().includes(q) ||
        (s.customerName || '').toLowerCase().includes(q)
      );
    });
  }, [sales, search, sellerFilter, payFilter]);

  const saleLines = useMemo(() => {
    if (!selectedSale) return [];
    return saleItems.filter((i) => i.saleId === selectedSale.id);
  }, [selectedSale, saleItems]);

  const handleSavePayment = async () => {
    if (!profile || !selectedSale) return;
    setUpdatingPay(true);
    try {
      await updateSalePayment(profile, selectedSale, Number(paidInput) || 0);
      await refreshAll();
      setSelectedSale(null);
      notify('success', 'تم تحديث حالة الدفع', `تم تحديث سداد الفاتورة ${selectedSale.invoiceNumber}.`);
    } catch (err) {
      notify('error', 'فشل التحديث', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setUpdatingPay(false);
    }
  };

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !returnTarget) return;
    setSubmittingReturn(true);
    try {
      await executeReturnTransaction({
        actor: profile,
        saleItem: returnTarget,
        returnQty: Number(returnQty) || 1,
        restock: returnRestock,
        reason: returnReason,
        currency: settings.currency,
      });
      setReturnTarget(null);
      setSelectedSale(null);
      setReturnReason('');
      await refreshAll();
      notify('success', 'تم تسجيل المرتجع وعكس الأرباح', 'تم تحديث المخزون ودفتر الحسابات بنجاح.');
    } catch (err) {
      notify('error', 'فشل تسجيل المرتجع', err instanceof Error ? err.message : 'تحقق من الكمية المتاحة.');
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleExportCsv = () => {
    if (isEmployee) {
      exportArrayToCsv(
        ['رقم الفاتورة', 'التاريخ', 'البائع', 'الإجمالي', 'طريقة الدفع', 'حالة السداد', 'الحالة'],
        filtered.map((s) => [
          s.invoiceNumber,
          s.dateKey,
          s.sellerName,
          s.netTotal,
          paymentMethodLabel(s.paymentMethod),
          paymentStatusLabel(s.paymentStatus),
          saleStatusLabel(s.status),
        ]),
        'sales_invoices'
      );
      return;
    }
    if (isPartner) {
      exportArrayToCsv(
        ['رقم الفاتورة', 'التاريخ', 'البائع', 'الإجمالي', `ربح ${partnerLabel(pk)}`, 'طريقة الدفع', 'حالة السداد', 'الحالة'],
        filtered.map((s) => [
          s.invoiceNumber,
          s.dateKey,
          s.sellerName,
          s.netTotal,
          pk === 'bashar' ? s.basharShare : s.abuAssemTotalShare,
          paymentMethodLabel(s.paymentMethod),
          paymentStatusLabel(s.paymentStatus),
          saleStatusLabel(s.status),
        ]),
        'sales_invoices'
      );
      return;
    }
    exportArrayToCsv(
      ['رقم الفاتورة', 'التاريخ', 'البائع', 'الإجمالي', 'التكلفة', 'الربح', 'حصة بشار', 'حصة رغيد + المحل', 'طريقة الدفع', 'حالة السداد', 'الحالة'],
      filtered.map((s) => [
        s.invoiceNumber,
        s.dateKey,
        s.sellerName,
        s.netTotal,
        s.totalCost,
        s.grossProfit,
        s.basharShare,
        s.abuAssemTotalShare,
        paymentMethodLabel(s.paymentMethod),
        paymentStatusLabel(s.paymentStatus),
        saleStatusLabel(s.status),
      ]),
      'sales_invoices'
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم الفاتورة أو البائع أو العميل..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
            />
          </div>
          <select
            value={sellerFilter}
            onChange={(e) => setSellerFilter(e.target.value as 'all' | PartnerKey)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="all">كل البائعين</option>
            <option value="bashar">بشار</option>
            <option value="abu_assem">رغيد</option>
          </select>
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value as 'all' | 'paid' | 'partial' | 'unpaid')}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="all">كل حالات السداد</option>
            <option value="paid">مدفوعة بالكامل</option>
            <option value="partial">مدفوعة جزئياً</option>
            <option value="unpaid">غير مدفوعة</option>
          </select>
        </div>
        <button
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          تصدير CSV
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">الفاتورة</th>
                <th className="py-3 px-4 text-start font-semibold">التاريخ</th>
                <th className="py-3 px-4 text-start font-semibold">البائع</th>
                <th className="py-3 px-4 text-end font-semibold">الصافي</th>
                {isAdmin && <th className="py-3 px-4 text-end font-semibold">التكلفة</th>}
                {!isEmployee && (
                  <th className="py-3 px-4 text-end font-semibold">
                    {isAdmin ? 'الربح' : `ربح ${partnerLabel(pk)}`}
                  </th>
                )}
                <th className="py-3 px-4 text-end font-semibold">المتبقي</th>
                <th className="py-3 px-4 text-start font-semibold">الحالة</th>
                <th className="py-3 px-4 text-end font-semibold">عرض</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono text-xs font-semibold tabular-nums">{s.invoiceNumber}</td>
                  <td className="py-3 px-4 text-xs text-slate-500">{formatDateTimeAr(s.createdAt || s.dateKey)}</td>
                  <td className="py-3 px-4 text-xs">{s.sellerName}</td>
                  <td className="py-3 px-4 text-end font-mono text-xs font-semibold tabular-nums">{formatMoney(s.netTotal, sym)}</td>
                  {isAdmin && (
                    <td className="py-3 px-4 text-end font-mono text-xs text-slate-500 tabular-nums">{formatMoney(s.totalCost, sym)}</td>
                  )}
                  {!isEmployee && (
                    <td className="py-3 px-4 text-end font-mono text-xs text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatMoney(
                        isAdmin ? s.grossProfit : pk === 'bashar' ? s.basharShare : s.abuAssemTotalShare,
                        sym
                      )}
                    </td>
                  )}
                  <td className={`py-3 px-4 text-end font-mono text-xs tabular-nums ${s.remainingAmount > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-400'}`}>
                    {formatMoney(s.remainingAmount, sym)}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                    {saleStatusLabel(s.status)} · {paymentStatusLabel(s.paymentStatus)}
                  </td>
                  <td className="py-3 px-4 text-end">
                    <button
                      onClick={() => {
                        setSelectedSale(s);
                        setPaidInput(String(s.paidAmount));
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      تفاصيل
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 9 : isPartner ? 8 : 7} className="py-12 text-center text-sm text-slate-500">
                    لا توجد فواتير مطابقة للبحث.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice Details Modal */}
      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 my-auto">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-bold">
                  تفاصيل الفاتورة <span className="font-mono">{selectedSale.invoiceNumber}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  البائع: {selectedSale.sellerName} · {paymentMethodLabel(selectedSale.paymentMethod)} · {formatDateTimeAr(selectedSale.createdAt || selectedSale.dateKey)}
                </p>
              </div>
              <button onClick={() => setSelectedSale(null)} className="text-slate-400 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="py-2 px-3 text-start">المنتج</th>
                    <th className="py-2 px-3 text-start">المالك</th>
                    <th className="py-2 px-3 text-end">الكمية</th>
                    <th className="py-2 px-3 text-end">مرتجع</th>
                    {!isEmployee && <th className="py-2 px-3 text-end">تكلفة الوحدة</th>}
                    <th className="py-2 px-3 text-end">البيع</th>
                    {!isEmployee && (
                      <th className="py-2 px-3 text-end">
                        {isAdmin ? 'الربح' : `ربح ${partnerLabel(pk)}`}
                      </th>
                    )}
                    {!isEmployee && <th className="py-2 px-3 text-end">إرجاع</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {saleLines.map((item) => {
                    const avail = item.quantity - item.returnedQuantity;
                    const showOwnCost = isAdmin || (isPartner && item.ownerPartnerKey === pk);
                    const canReturnLine = isAdmin || (isPartner && (item.ownerPartnerKey === pk || item.sellerPartnerKey === pk));
                    return (
                      <tr key={item.id}>
                        <td className="py-2 px-3 font-semibold">{item.productName}</td>
                        <td className="py-2 px-3">{partnerLabel(item.ownerPartnerKey)}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums">{item.quantity}</td>
                        <td className="py-2 px-3 text-end font-mono text-amber-600 tabular-nums">{item.returnedQuantity}</td>
                        {!isEmployee && (
                          <td className="py-2 px-3 text-end font-mono tabular-nums">
                            {showOwnCost ? formatMoney(item.unitCost, sym) : '—'}
                          </td>
                        )}
                        <td className="py-2 px-3 text-end font-mono tabular-nums">{formatMoney(item.lineTotal, sym)}</td>
                        {!isEmployee && (
                          <td className="py-2 px-3 text-end font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatMoney(
                              isAdmin ? item.lineProfit : pk === 'bashar' ? item.basharShare : item.abuAssemTotalShare,
                              sym
                            )}
                          </td>
                        )}
                        {!isEmployee && (
                          <td className="py-2 px-3 text-end">
                            {avail > 0 && canReturnLine ? (
                              <button
                                onClick={() => {
                                  setReturnTarget(item);
                                  setReturnQty('1');
                                  setReturnRestock(true);
                                  setReturnReason('');
                                }}
                                className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-semibold cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                إرجاع
                              </button>
                            ) : (
                              <span className="text-slate-400">{avail <= 0 ? 'مُرجع' : '—'}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!isEmployee && (
              <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="space-y-1.5">
                  {isAdmin ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-slate-500">نسب الربح المثبّتة وقت البيع:</span>
                        <span className="font-mono tabular-nums">
                          {selectedSale.profitRuleSnapshot.basharPercent}% / {selectedSale.profitRuleSnapshot.abuAssemProductPercent}% / {selectedSale.profitRuleSnapshot.storePercent}%
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">حصة بشار:</span>
                        <span className="font-mono font-semibold tabular-nums">{formatMoney(selectedSale.basharShare, sym)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">حصة رغيد (بضاعة + محل):</span>
                        <span className="font-mono font-semibold tabular-nums">{formatMoney(selectedSale.abuAssemTotalShare, sym)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between">
                      <span className="text-slate-500">حصة {partnerLabel(pk)} من هذه الفاتورة:</span>
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatMoney(pk === 'bashar' ? selectedSale.basharShare : selectedSale.abuAssemTotalShare, sym)}
                      </span>
                    </div>
                  )}
                </div>

              {isAdmin && selectedSale.remainingAmount > 0 && (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2">
                  <label className="block font-semibold">تحديث المبلغ المدفوع (المتبقي {formatMoney(selectedSale.remainingAmount, sym)})</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={selectedSale.netTotal}
                      value={paidInput}
                      onChange={(e) => setPaidInput(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono"
                    />
                    <button
                      onClick={() => void handleSavePayment()}
                      disabled={updatingPay}
                      className="rounded-lg bg-teal-700 hover:bg-teal-800 px-3.5 py-1.5 text-white font-semibold cursor-pointer"
                    >
                      {updatingPay ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'تحديث'}
                    </button>
                  </div>
                </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Return Modal */}
      {returnTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleReturnSubmit(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-sm font-bold">تسجيل مرتجع: {returnTarget.productName}</h3>
              <button type="button" onClick={() => setReturnTarget(null)} className="text-slate-400 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              يتم عكس الأرباح والحصص باستخدام نسب وتكلفة الفاتورة الأصلية ({returnTarget.invoiceNumber}) دون حذف السجل التاريخي.
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  الكمية المرتجعة (المتاح للإرجاع: {returnTarget.quantity - returnTarget.returnedQuantity})
                </label>
                <input
                  type="number"
                  min="1"
                  max={returnTarget.quantity - returnTarget.returnedQuantity}
                  required
                  value={returnQty}
                  onChange={(e) => setReturnQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={returnRestock}
                  onChange={(e) => setReturnRestock(e.target.checked)}
                />
                <span>المنتج سليم وصالح للبيع — إعادة الكمية إلى المخزون تلقائياً</span>
              </label>
              <div>
                <label className="block font-semibold mb-1">سبب الإرجاع *</label>
                <textarea
                  rows={2}
                  required
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={submittingReturn}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {submittingReturn && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                اعتماد المرتجع
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
