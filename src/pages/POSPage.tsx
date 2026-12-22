import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Loader2,
  Printer,
  ShoppingBag,
  ScanBarcode,
  LayoutGrid,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import { CartItem, PartnerKey, PaymentMethod, Product, ProductBatch } from '../types/store';
import { calculateProfitSplit, getRatesForOwner, round2 } from '../lib/profitEngine';
import { formatMoney, partnerLabel, paymentMethodLabel } from '../lib/formatters';
import { executeSaleTransaction } from '../services/firestoreService';
import { ProductImage } from '../components/ProductImage';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ScannedProductModal } from '../components/ScannedProductModal';
import { playScanBeep, useBarcodeScanner } from '../hooks/useBarcodeScanner';

export function POSPage({ autoOpenScannerKey = 0 }: { autoOpenScannerKey?: number }) {
  const { profile } = useAuth();
  const { products, batches, categories, settings, refreshAll, notify } = useStoreData();

  const sym = settings.currencySymbol || '$';
  const isAdmin = profile?.role === 'admin';
  const isPartner = profile?.role === 'partner';
  const isEmployee = profile?.role === 'employee';
  const pk = profile?.partnerKey || 'bashar';
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [sellerPartnerKey, setSellerPartnerKey] = useState<PartnerKey>(profile?.partnerKey || 'abu_assem');
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paidMode, setPaidMode] = useState<'full' | 'partial' | 'unpaid'>('full');
  const [partialPaid, setPartialPaid] = useState('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedProduct, setScannedProduct] = useState<Product | null>(null);
  const [showCatalog, setShowCatalog] = useState(false);

  useEffect(() => {
    if (autoOpenScannerKey > 0) {
      setScannerOpen(true);
    }
  }, [autoOpenScannerKey]);
  const [receipt, setReceipt] = useState<{
    invoiceNumber: string;
    total: number;
    paid: number;
    seller: string;
    items: CartItem[];
    basharShare: number;
    abuAssemTotalShare: number;
  } | null>(null);

  const availableBatchesByProduct = useMemo(() => {
    const map = new Map<string, ProductBatch[]>();
    for (const b of batches) {
      if (b.remainingQty > 0) {
        const list = map.get(b.productId) || [];
        list.push(b);
        map.set(b.productId, list);
      }
    }
    return map;
  }, [batches]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter]);

  const openScannedProduct = useCallback(
    (product: Product, withBeep: boolean): boolean => {
      const prodBatches = availableBatchesByProduct.get(product.id) || [];
      if (prodBatches.length === 0 || product.currentStock <= 0) {
        if (withBeep) playScanBeep('error');
        notify('error', 'غير متوفر بالمخزون', `المنتج "${product.name}" نفد من المخزون أو لا يملك دفعة نشطة.`);
        return false;
      }
      if (withBeep) playScanBeep('success');
      setScannedProduct(product);
      return true;
    },
    [availableBatchesByProduct, notify]
  );

  const existingQtyInCart = useCallback(
    (productId: string, batchId: string) =>
      cart
        .filter((c) => c.productId === productId && c.batchId === batchId)
        .reduce((sum, c) => sum + c.quantity, 0),
    [cart]
  );

  const handleConfirmScanned = useCallback(
    ({
      product,
      batch,
      quantity,
      unitSellPrice,
      discountAmount,
    }: {
      product: Product;
      batch: ProductBatch;
      quantity: number;
      unitSellPrice: number;
      discountAmount: number;
    }) => {
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.productId === product.id && c.batchId === batch.id);
        if (idx >= 0) {
          const next = [...prev];
          const existing = next[idx];
          const combinedQty = Math.min(batch.remainingQty, existing.quantity + quantity);
          const combinedSub = round2(unitSellPrice * combinedQty);
          const combinedDiscount = Math.min(round2(existing.discountAmount + discountAmount), combinedSub);
          next[idx] = {
            ...existing,
            quantity: combinedQty,
            unitSellPrice,
            discountAmount: combinedDiscount,
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            imageUrl: product.imageUrl,
            ownerPartnerKey: product.ownerPartnerKey,
            batchId: batch.id,
            batchCode: batch.batchCode,
            unitCost: batch.unitCost,
            maxQty: batch.remainingQty,
            quantity,
            unitSellPrice,
            discountAmount,
          },
        ];
      });
      setScannedProduct(null);
      notify('success', 'تمت الإضافة إلى الفاتورة', `${product.name} × ${quantity}`);
    },
    [notify]
  );

  const handleBarcodeScan = useCallback(
    (rawCode: string, withBeep: boolean) => {
      const code = rawCode.trim().toLowerCase();
      if (!code) return;
      const match = products.find(
        (p) =>
          p.active &&
          ((p.barcode || '').trim().toLowerCase() === code || p.sku.trim().toLowerCase() === code)
      );
      if (!match) {
        if (withBeep) playScanBeep('error');
        notify('error', 'لم يتم العثور على المنتج', `لا يوجد منتج نشط يحمل الباركود أو الرمز: ${rawCode}`);
        return;
      }
      openScannedProduct(match, withBeep);
    },
    [products, openScannedProduct, notify]
  );

  useBarcodeScanner({
    enabled: !scannerOpen && !receipt && !scannedProduct,
    onScan: (code) => handleBarcodeScan(code, true),
  });

  const updateCartItem = (index: number, patch: Partial<CartItem>) => {
    setCart((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const merged = { ...item, ...patch };
        if (patch.batchId && patch.batchId !== item.batchId) {
          const bList = availableBatchesByProduct.get(item.productId) || [];
          const found = bList.find((b) => b.id === patch.batchId);
          if (found) {
            merged.batchCode = found.batchCode;
            merged.unitCost = found.unitCost;
            merged.maxQty = found.remainingQty;
            merged.quantity = Math.min(merged.quantity, found.remainingQty);
          }
        }
        merged.quantity = Math.max(1, Math.min(Math.floor(merged.quantity), merged.maxQty));
        const lineSub = round2(merged.unitSellPrice * merged.quantity);
        merged.discountAmount = Math.min(Math.max(0, round2(merged.discountAmount)), lineSub);
        return merged;
      })
    );
  };

  const removeCartItem = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    let netTotal = 0;
    let totalCost = 0;
    let grossProfit = 0;
    let basharShare = 0;
    let abuAssemProd = 0;
    let storeShare = 0;

    for (const item of cart) {
      const lineSub = round2(item.unitSellPrice * item.quantity);
      const lineRates = getRatesForOwner(item.ownerPartnerKey, settings);
      const calc = calculateProfitSplit(
        item.unitSellPrice,
        item.unitCost,
        item.quantity,
        item.discountAmount,
        lineRates
      );
      subtotal = round2(subtotal + lineSub);
      discountTotal = round2(discountTotal + Math.min(item.discountAmount, lineSub));
      netTotal = round2(netTotal + calc.lineTotal);
      totalCost = round2(totalCost + calc.lineCost);
      grossProfit = round2(grossProfit + calc.lineProfit);
      basharShare = round2(basharShare + calc.basharShare);
      abuAssemProd = round2(abuAssemProd + calc.abuAssemProductShare);
      storeShare = round2(storeShare + calc.storeShare);
    }

    const paidAmount =
      paidMode === 'full' ? netTotal : paidMode === 'unpaid' ? 0 : Math.min(netTotal, Math.max(0, round2(Number(partialPaid) || 0)));

    return {
      subtotal,
      discountTotal,
      netTotal,
      totalCost,
      grossProfit,
      basharShare,
      abuAssemProd,
      storeShare,
      abuAssemTotalShare: round2(abuAssemProd + storeShare),
      paidAmount,
      remainingAmount: round2(netTotal - paidAmount),
    };
  }, [cart, settings, paidMode, partialPaid]);

  const handleCheckout = async () => {
    if (!profile || cart.length === 0) return;
    setSubmitting(true);
    try {
      const sellerName = isEmployee
        ? (profile.displayName || 'موظف')
        : isPartner
          ? partnerLabel(pk)
          : sellerPartnerKey === 'bashar'
            ? 'بشار'
            : 'رغيد';
      const result = await executeSaleTransaction({
        actor: profile,
        cart,
        sellerPartnerKey: isPartner ? pk : sellerPartnerKey,
        sellerName,
        customerName,
        paymentMethod,
        paidAmount: totals.paidAmount,
        notes,
        settings,
      });
      setReceipt({
        invoiceNumber: result.invoiceNumber,
        total: totals.netTotal,
        paid: totals.paidAmount,
        seller: sellerName,
        items: [...cart],
        basharShare: totals.basharShare,
        abuAssemTotalShare: totals.abuAssemTotalShare,
      });
      setCart([]);
      setCustomerName('');
      setNotes('');
      setPaidMode('full');
      setPartialPaid('0');
      await refreshAll();
      notify(
        'success',
        `تم إصدار الفاتورة ${result.invoiceNumber}`,
        isEmployee ? 'تم حفظ الفاتورة وتحديث المخزون بنجاح.' : 'تم تحديث المخزون وحصص الأرباح وإرسال الإشعارات تلقائياً.'
      );
    } catch (err) {
      notify('error', 'فشل إتمام عملية البيع', err instanceof Error ? err.message : 'تحقق من المخزون المتاح.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-5 items-start">
      {/* Scan-first & optional manual catalog side */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const q = search.trim();
                if (!q) return;
                e.preventDefault();
                const lower = q.toLowerCase();
                const exact = products.find(
                  (p) =>
                    p.active &&
                    ((p.barcode || '').trim().toLowerCase() === lower || p.sku.trim().toLowerCase() === lower)
                );
                if (exact) {
                  openScannedProduct(exact, true);
                  setSearch('');
                } else if (filteredProducts.length === 1) {
                  openScannedProduct(filteredProducts[0], true);
                  setSearch('');
                } else if (filteredProducts.length === 0) {
                  playScanBeep('error');
                  notify('error', 'لم يتم العثور على المنتج', `لا يوجد منتج مطابق للباركود أو البحث: ${q}`);
                }
              }}
              placeholder="امسح الباركود أو اكتب الاسم / SKU..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              title="مسح الباركود بكاميرا الموبايل أو اللابتوب"
            >
              <ScanBarcode className="h-4 w-4" />
              مسح باركود
            </button>
            <button
              type="button"
              onClick={() => setShowCatalog((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                showCatalog
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title="إظهار أو إخفاء قائمة المنتجات للاختيار اليدوي"
            >
              <LayoutGrid className="h-4 w-4" />
              {showCatalog ? 'إخفاء القائمة' : 'تصفح يدوي'}
            </button>
          </div>
        </div>

        {/* Scan-first hero panel when not searching and manual catalog is collapsed */}
        {!showCatalog && !search.trim() ? (
          <div className="rounded-2xl border border-dashed border-teal-500/40 bg-white dark:bg-slate-900 px-6 py-14 sm:py-20 text-center space-y-4">
            <div className="mx-auto h-16 w-16 rounded-2xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center">
              <ScanBarcode className="h-8 w-8" />
            </div>
            <div className="max-w-md mx-auto space-y-1.5">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                امسح باركود المنتج للبدء
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                بمجرد مسح الباركود بقارئ اللابتوب أو كاميرا الموبايل ستظهر معلومات المنتج مباشرة لتحديد عدد القطع وتعديل سعر القطعة أو السعر الكلي عند طلب الخصم.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-5 py-2.5 text-sm font-bold text-white transition-colors cursor-pointer"
              >
                <ScanBarcode className="h-4 w-4" />
                فتح كاميرا المسح
              </button>
              <button
                type="button"
                onClick={() => setShowCatalog(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <LayoutGrid className="h-4 w-4" />
                عرض المنتجات يدوياً
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {showCatalog && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  اختر منتجاً يدوياً ({filteredProducts.length})
                </span>
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                >
                  <option value="all">كل التصنيفات</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((p) => {
                const outOfStock = p.currentStock <= 0 || !(availableBatchesByProduct.get(p.id)?.length);
                return (
                  <button
                    key={p.id}
                    onClick={() => openScannedProduct(p, false)}
                    disabled={outOfStock}
                    className="text-start rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 hover:border-teal-500/70 dark:hover:border-teal-500/70 disabled:opacity-50 transition-colors cursor-pointer flex flex-col"
                  >
                    <ProductImage src={p.imageUrl} alt={p.name} className="w-full aspect-[4/3] rounded-lg" />
                    <p className="mt-2.5 text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-2 min-h-[2rem]">
                      {p.name}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {p.sku} · {partnerLabel(p.ownerPartnerKey)}
                    </p>
                    <div className="mt-auto pt-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                        {formatMoney(p.defaultSellPrice, sym)}
                      </span>
                      <span className={`font-mono text-[11px] tabular-nums ${p.currentStock <= p.minStock ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                        متاح {p.currentStock}
                      </span>
                    </div>
                  </button>
                );
              })}
              {filteredProducts.length === 0 && (
                <div className="col-span-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
                  لا توجد منتجات مطابقة للبحث.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Cart & Checkout side */}
      <div className="lg:col-span-5 xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 lg:sticky lg:top-20">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              الفاتورة الحالية
            </h2>
          </div>
          {cart.length > 0 && (
            <button
              onClick={() => setCart([])}
              className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              تفريغ السلة
            </button>
          )}
        </div>

        {/* Cart items */}
        <div className="space-y-3 max-h-[320px] overflow-y-auto pe-1">
          {cart.map((item, idx) => {
            const pBatches = availableBatchesByProduct.get(item.productId) || [];
            return (
              <div
                key={`${item.productId}_${item.batchId}_${idx}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{item.productName}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      مالك: {partnerLabel(item.ownerPartnerKey)}
                      {(isAdmin || (isPartner && item.ownerPartnerKey === pk)) && (
                        <> · تكلفة الدفعة {formatMoney(item.unitCost, sym)}</>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => removeCartItem(idx)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="حذف الصنف"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {pBatches.length > 1 && (
                  <select
                    value={item.batchId}
                    onChange={(e) => updateCartItem(idx, { batchId: e.target.value })}
                    className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-mono"
                  >
                    {pBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        دفعة {b.batchCode}
                        {(isAdmin || (isPartner && item.ownerPartnerKey === pk))
                          ? ` — تكلفة ${formatMoney(b.unitCost, sym)}`
                          : ''}
                        {` — متاح ${b.remainingQty}`}
                      </option>
                    ))}
                  </select>
                )}

                <div className="grid grid-cols-3 gap-2 items-end">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-1">الكمية (أقصى {item.maxQty})</label>
                    <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden">
                      <button
                        type="button"
                        onClick={() => updateCartItem(idx, { quantity: item.quantity - 1 })}
                        className="px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max={item.maxQty}
                        value={item.quantity}
                        onChange={(e) => updateCartItem(idx, { quantity: Number(e.target.value) || 1 })}
                        className="w-full min-w-0 text-center bg-transparent font-mono text-xs tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => updateCartItem(idx, { quantity: item.quantity + 1 })}
                        className="px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-1">سعر القطعة</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isEmployee}
                      value={item.unitSellPrice}
                      onChange={(e) =>
                        updateCartItem(idx, {
                          unitSellPrice: Math.max(0, round2(Number(e.target.value) || 0)),
                          discountAmount: 0,
                        })
                      }
                      className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono tabular-nums disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-1">السعر الكلي</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isEmployee}
                      value={round2(Math.max(0, item.unitSellPrice * item.quantity - item.discountAmount))}
                      onChange={(e) => {
                        const targetTotal = Math.max(0, round2(Number(e.target.value) || 0));
                        const baseSub = round2(item.unitSellPrice * item.quantity);
                        if (targetTotal <= baseSub) {
                          updateCartItem(idx, { discountAmount: round2(baseSub - targetTotal) });
                        } else {
                          updateCartItem(idx, {
                            unitSellPrice: round2(targetTotal / item.quantity),
                            discountAmount: 0,
                          });
                        }
                      }}
                      className="w-full rounded-md border border-teal-600/50 dark:border-teal-500/50 bg-teal-50/40 dark:bg-teal-950/30 px-2 py-1 text-xs font-mono font-semibold text-teal-800 dark:text-teal-300 tabular-nums disabled:opacity-60"
                    />
                  </div>
                </div>
                {item.discountAmount > 0 && (
                  <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                    خصم مطبّق: {formatMoney(item.discountAmount, sym)}
                  </p>
                )}
              </div>
            );
          })}
          {cart.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              امسح باركود منتج لتظهر معلوماته وتضيفه إلى الفاتورة.
            </div>
          )}
        </div>

        {/* Seller & Payment metadata */}
        <div className={`grid ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'} gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800`}>
          {isAdmin && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                البائع (منفّذ البيع)
              </label>
              <select
                value={sellerPartnerKey}
                onChange={(e) => setSellerPartnerKey(e.target.value as PartnerKey)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
              >
                <option value="abu_assem">رغيد</option>
                <option value="bashar">بشار</option>
              </select>
            </div>
          )}
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              طريقة الدفع
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
            >
              <option value="cash">{paymentMethodLabel('cash')}</option>
              <option value="card">{paymentMethodLabel('card')}</option>
              <option value="other">{paymentMethodLabel('other')}</option>
            </select>
          </div>
        </div>

        <input
          type="text"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="اسم العميل (اختياري)"
          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
        />

        {/* Paid status */}
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {([
              { id: 'full', label: 'مدفوعة كاملة' },
              { id: 'partial', label: 'جزئية' },
              { id: 'unpaid', label: 'آجلة' },
            ] as const).map((m) => (
              <button
                key={m.id}
                onClick={() => setPaidMode(m.id)}
                className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                  paidMode === m.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {paidMode === 'partial' && (
            <input
              type="number"
              step="0.01"
              min="0"
              max={totals.netTotal}
              value={partialPaid}
              onChange={(e) => setPartialPaid(e.target.value)}
              placeholder="المبلغ المدفوع الآن"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono tabular-nums"
            />
          )}
        </div>

        {/* Profit distribution live breakdown */}
        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-1.5 text-xs">
          <div className="flex justify-between text-slate-600 dark:text-slate-400">
            <span>المجموع قبل الخصم</span>
            <span className="font-mono tabular-nums">{formatMoney(totals.subtotal, sym)}</span>
          </div>
          {totals.discountTotal > 0 && (
            <div className="flex justify-between text-amber-700 dark:text-amber-400">
              <span>إجمالي الخصم</span>
              <span className="font-mono tabular-nums">-{formatMoney(totals.discountTotal, sym)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-200 dark:border-slate-700">
            <span>الصافي المطلوب</span>
            <span className="font-mono tabular-nums">{formatMoney(totals.netTotal, sym)}</span>
          </div>
          {(isAdmin || isPartner || totals.remainingAmount > 0) && (
            <div className="pt-2 mt-2 border-t border-slate-200 dark:border-slate-700 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              {isAdmin && (
                <>
                  <div className="flex justify-between">
                    <span>تكلفة البضاعة (COGS)</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.totalCost, sym)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                    <span>صافي الربح</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.grossProfit, sym)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>حصة بشار</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.basharShare, sym)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>حصة رغيد</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.abuAssemProd, sym)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>حصة المحل</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.storeShare, sym)}</span>
                  </div>
                </>
              )}
              {isPartner && (
                <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>حصتك المتوقعة من الأرباح</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(pk === 'bashar' ? totals.basharShare : totals.abuAssemTotalShare, sym)}
                  </span>
                </div>
              )}
              {totals.remainingAmount > 0 && (
                <div className="flex justify-between text-red-600 dark:text-red-400 font-semibold">
                  <span>المبلغ المتبقي</span>
                  <span className="font-mono tabular-nums">{formatMoney(totals.remainingAmount, sym)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          onClick={() => void handleCheckout()}
          disabled={cart.length === 0 || submitting}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 py-3 text-sm font-bold text-white transition-colors cursor-pointer"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          تأكيد عملية البيع وإصدار الفاتورة
        </button>
      </div>

      {/* Receipt Confirmation Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="text-center">
              <div className="mx-auto mb-2 h-11 w-11 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                تمت عملية البيع بنجاح
              </h3>
              <p className="font-mono text-xs text-slate-500 mt-0.5 tabular-nums">{receipt.invoiceNumber}</p>
            </div>
            <div className="border-y border-slate-200 dark:border-slate-800 py-3 space-y-1.5 text-xs">
              {receipt.items.map((it, i) => (
                <div key={i} className="flex justify-between">
                  <span>{it.productName} × {it.quantity}</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(it.unitSellPrice * it.quantity - it.discountAmount, sym)}
                  </span>
                </div>
              ))}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between font-bold text-sm">
                <span>الإجمالي</span>
                <span className="font-mono tabular-nums">{formatMoney(receipt.total, sym)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>البائع: {receipt.seller}</span>
                <span>المدفوع: {formatMoney(receipt.paid, sym)}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                طباعة
              </button>
              <button
                onClick={() => setReceipt(null)}
                className="flex-1 rounded-lg bg-teal-700 hover:bg-teal-800 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                بيع جديد
              </button>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={(code) => handleBarcodeScan(code, false)}
        title="مسح باركود المنتج"
        subtitle="وجّه كاميرا الموبايل نحو الباركود لعرض تفاصيل المنتج وتحديد الكمية والسعر."
      />

      <ScannedProductModal
        product={scannedProduct}
        batches={scannedProduct ? availableBatchesByProduct.get(scannedProduct.id) || [] : []}
        existingQtyInCart={existingQtyInCart}
        settings={settings}
        currencySymbol={sym}
        isAdmin={isAdmin}
        isPartner={isPartner}
        isEmployee={isEmployee}
        partnerKey={pk}
        onClose={() => setScannedProduct(null)}
        onConfirm={handleConfirmScanned}
      />
    </div>
  );
}
