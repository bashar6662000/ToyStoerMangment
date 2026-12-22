import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, ShoppingBag, Tag, X } from 'lucide-react';
import { PartnerKey, Product, ProductBatch, StoreSettings } from '../types/store';
import { calculateProfitSplit, getRatesForOwner, round2 } from '../lib/profitEngine';
import { formatMoney, partnerLabel } from '../lib/formatters';
import { ProductImage } from './ProductImage';

interface ScannedProductModalProps {
  product: Product | null;
  batches: ProductBatch[];
  existingQtyInCart: (productId: string, batchId: string) => number;
  settings: StoreSettings;
  currencySymbol: string;
  isAdmin: boolean;
  isPartner: boolean;
  isEmployee: boolean;
  partnerKey: PartnerKey;
  onClose: () => void;
  onConfirm: (payload: {
    product: Product;
    batch: ProductBatch;
    quantity: number;
    unitSellPrice: number;
    discountAmount: number;
  }) => void;
}

export function ScannedProductModal({
  product,
  batches,
  existingQtyInCart,
  settings,
  currencySymbol,
  isAdmin,
  isPartner,
  isEmployee,
  partnerKey,
  onClose,
  onConfirm,
}: ScannedProductModalProps) {
  const qtyInputRef = useRef<HTMLInputElement>(null);

  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [unitPriceText, setUnitPriceText] = useState('');
  const [totalPriceText, setTotalPriceText] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) || batches[0] || null,
    [batches, selectedBatchId]
  );

  const alreadyInCart = product && activeBatch ? existingQtyInCart(product.id, activeBatch.id) : 0;
  const maxAddable = activeBatch ? Math.max(0, activeBatch.remainingQty - alreadyInCart) : 0;
  const canViewCost = product ? isAdmin || (isPartner && product.ownerPartnerKey === partnerKey) : false;
  const canEditPrice = !isEmployee;

  // Reset fields whenever a new scanned product opens
  useEffect(() => {
    if (!product) return;
    const firstBatch = batches[0];
    setSelectedBatchId(firstBatch?.id || '');
    const defaultPrice = round2(product.defaultSellPrice);
    setQtyText('1');
    setUnitPriceText(String(defaultPrice));
    setTotalPriceText(String(defaultPrice));
    setDiscountAmount(0);
    setErrorMsg(null);
    window.setTimeout(() => {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }, 40);
  }, [product, batches]);

  // Close on Escape
  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, onClose]);

  const parsedQty = Math.max(1, Math.floor(Number(qtyText) || 0));
  const parsedUnitPrice = Math.max(0, round2(Number(unitPriceText) || 0));
  const parsedTotal = Math.max(0, round2(Number(totalPriceText) || 0));

  const syncFromQty = (nextQtyRaw: string) => {
    setQtyText(nextQtyRaw);
    setErrorMsg(null);
    const n = Math.floor(Number(nextQtyRaw));
    if (!Number.isFinite(n) || n <= 0) return;
    const clamped = maxAddable > 0 ? Math.min(n, maxAddable) : n;
    const nextSub = round2(parsedUnitPrice * clamped);
    const clampedDiscount = Math.min(discountAmount, nextSub);
    setDiscountAmount(clampedDiscount);
    setTotalPriceText(String(round2(nextSub - clampedDiscount)));
  };

  const stepQty = (delta: number) => {
    const next = Math.max(1, Math.min(maxAddable || 1, parsedQty + delta));
    syncFromQty(String(next));
  };

  const handleUnitPriceChange = (val: string) => {
    setUnitPriceText(val);
    setErrorMsg(null);
    const nextUnit = Number(val);
    if (!Number.isFinite(nextUnit) || nextUnit < 0) return;
    setDiscountAmount(0);
    setTotalPriceText(String(round2(nextUnit * parsedQty)));
  };

  const handleTotalPriceChange = (val: string) => {
    setTotalPriceText(val);
    setErrorMsg(null);
    if (!product) return;
    const nextTotal = Number(val);
    if (!Number.isFinite(nextTotal) || nextTotal < 0) return;
    const baseSub = round2(Math.max(product.defaultSellPrice, parsedUnitPrice) * parsedQty);
    if (nextTotal <= baseSub) {
      const baseUnit = round2(Math.max(product.defaultSellPrice, parsedUnitPrice));
      setUnitPriceText(String(baseUnit));
      setDiscountAmount(round2(baseSub - nextTotal));
    } else {
      // Price increased above default subtotal — reflect directly in unit price with zero discount
      setUnitPriceText(String(round2(nextTotal / parsedQty)));
      setDiscountAmount(0);
    }
  };

  const previewCalc = useMemo(() => {
    if (!product || !activeBatch || !canViewCost) return null;
    const lineRates = getRatesForOwner(product.ownerPartnerKey, settings);
    return calculateProfitSplit(
      parsedUnitPrice,
      activeBatch.unitCost,
      parsedQty,
      discountAmount,
      lineRates
    );
  }, [product, activeBatch, canViewCost, settings, parsedUnitPrice, parsedQty, discountAmount]);

  if (!product || !activeBatch) return null;

  const baseSubtotal = round2(product.defaultSellPrice * parsedQty);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.floor(Number(qtyText) || 0);
    if (qty < 1) {
      setErrorMsg('يرجى إدخال كمية صحيحة (قطعة واحدة على الأقل).');
      return;
    }
    if (qty > maxAddable) {
      setErrorMsg(
        maxAddable === 0
          ? 'تمت إضافة كامل الكمية المتاحة من هذه الدفعة مسبقاً.'
          : `الكمية المتاحة للإضافة من هذه الدفعة: ${maxAddable} قطعة فقط.`
      );
      return;
    }

    const finalUnit = canEditPrice ? Math.max(0, round2(Number(unitPriceText) || 0)) : round2(product.defaultSellPrice);
    const finalSub = round2(finalUnit * qty);
    const finalDiscount = canEditPrice ? Math.min(Math.max(0, round2(discountAmount)), finalSub) : 0;

    onConfirm({
      product,
      batch: activeBatch,
      quantity: qty,
      unitSellPrice: finalUnit,
      discountAmount: finalDiscount,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="تفاصيل المنتج الممسوح"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl my-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <ProductImage src={product.imageUrl} alt={product.name} className="h-14 w-14 rounded-lg shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                تم مسح المنتج
              </p>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                {product.name}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate mt-0.5">
                {product.barcode ? `${product.barcode} · ` : ''}{product.sku} · {partnerLabel(product.ownerPartnerKey)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Quick meta strip */}
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
            <div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">السعر الأساسي</p>
              <p className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                {formatMoney(product.defaultSellPrice, currencySymbol)}
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">المتاح بالمخزون</p>
              <p className={`font-mono text-sm font-bold tabular-nums mt-0.5 ${maxAddable <= 0 ? 'text-red-600' : maxAddable <= product.minStock ? 'text-amber-600' : 'text-teal-700 dark:text-teal-400'}`}>
                {maxAddable} قطعة
              </p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">المالك</p>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1">
                {partnerLabel(product.ownerPartnerKey)}
              </p>
            </div>
          </div>

          {alreadyInCart > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/60 rounded-lg px-3 py-1.5">
              يوجد {alreadyInCart} قطعة من هذه الدفعة في الفاتورة حالياً — ستُضاف الكمية الجديدة إليها.
            </p>
          )}

          {batches.length > 1 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                الدفعة (المخزون)
              </label>
              <select
                value={activeBatch.id}
                onChange={(e) => {
                  setSelectedBatchId(e.target.value);
                  setErrorMsg(null);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    دفعة {b.batchCode}
                    {canViewCost ? ` — تكلفة ${formatMoney(b.unitCost, currencySymbol)}` : ''}
                    {` — متاح ${b.remainingQty}`}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Quantity selector */}
          <div>
            <label htmlFor="scanned-qty" className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
              كم قطعة يريد الزبون؟
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepQty(-1)}
                disabled={parsedQty <= 1}
                className="h-11 w-11 shrink-0 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="إنقاص الكمية"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                ref={qtyInputRef}
                id="scanned-qty"
                type="number"
                inputMode="numeric"
                min="1"
                max={Math.max(1, maxAddable)}
                value={qtyText}
                onChange={(e) => syncFromQty(e.target.value)}
                className="flex-1 h-11 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
              <button
                type="button"
                onClick={() => stepQty(1)}
                disabled={maxAddable > 0 && parsedQty >= maxAddable}
                className="h-11 w-11 shrink-0 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="زيادة الكمية"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Unit Price & Total Price (Two-way sync for easy discounts) */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="scanned-unit-price" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                سعر القطعة ({currencySymbol})
              </label>
              <input
                id="scanned-unit-price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                disabled={!canEditPrice}
                value={unitPriceText}
                onChange={(e) => handleUnitPriceChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/40 disabled:opacity-60"
              />
            </div>

            <div>
              <label htmlFor="scanned-total-price" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                السعر الكلي ({currencySymbol})
              </label>
              <input
                id="scanned-total-price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                disabled={!canEditPrice}
                value={totalPriceText}
                onChange={(e) => handleTotalPriceChange(e.target.value)}
                className="w-full rounded-lg border border-teal-600/60 dark:border-teal-500/60 bg-teal-50/40 dark:bg-teal-950/30 px-3 py-2.5 font-mono text-sm font-bold text-teal-800 dark:text-teal-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/40 disabled:opacity-60"
              />
            </div>
          </div>

          {!canEditPrice && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يُطبّق السعر الرسمي للمنتج تلقائياً — تعديل السعر أو الخصم متاح للشركاء والمدير فقط.
            </p>
          )}

          {/* Discount / Reset feedback */}
          {canEditPrice && (discountAmount > 0 || parsedTotal !== baseSubtotal) && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                <Tag className="h-3.5 w-3.5" />
                {discountAmount > 0
                  ? `خصم مطبّق: ${formatMoney(discountAmount, currencySymbol)}`
                  : `السعر معدّل (بدلاً من ${formatMoney(baseSubtotal, currencySymbol)})`}
              </span>
              <button
                type="button"
                onClick={() => {
                  const def = round2(product.defaultSellPrice);
                  setUnitPriceText(String(def));
                  setDiscountAmount(0);
                  setTotalPriceText(String(round2(def * parsedQty)));
                }}
                className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                إعادة السعر الأصلي
              </button>
            </div>
          )}

          {/* Role-scoped cost/profit preview (never shown to employees) */}
          {canViewCost && previewCalc && (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
              <span>تكلفة الدفعة: <strong className="font-mono tabular-nums">{formatMoney(activeBatch.unitCost, currencySymbol)}</strong> / قطعة</span>
              {isAdmin && (
                <span className={previewCalc.lineProfit < 0 ? 'text-red-600 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                  الربح: <span className="font-mono tabular-nums">{formatMoney(previewCalc.lineProfit, currencySymbol)}</span>
                </span>
              )}
              {isPartner && !isAdmin && (
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  حصتك: <span className="font-mono tabular-nums">
                    {formatMoney(
                      partnerKey === 'bashar'
                        ? previewCalc.basharShare
                        : round2(previewCalc.abuAssemProductShare + previewCalc.storeShare),
                      currencySymbol
                    )}
                  </span>
                </span>
              )}
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </p>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="submit"
              disabled={maxAddable <= 0}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 py-3 text-sm font-bold text-white transition-colors cursor-pointer"
            >
              <ShoppingBag className="h-4 w-4" />
              إضافة إلى الفاتورة
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
