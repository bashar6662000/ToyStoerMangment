import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Layers,
  Pencil,
  X,
  Loader2,
  Upload,
  Camera,
  ScanBarcode,
  FileSpreadsheet,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import { PartnerKey, Product } from '../types/store';
import {
  addNewProductBatch,
  createProductWithInitialBatch,
  deleteProductWithBatches,
  updateProductDetails,
  uploadProductImage,
} from '../services/firestoreService';
import {
  GENERATED_ASSETS,
  formatDateTimeAr,
  formatMoney,
  partnerLabel,
} from '../lib/formatters';
import { ProductImage } from '../components/ProductImage';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { CameraPhotoModal } from '../components/CameraPhotoModal';
import { playScanBeep, useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { exportProductsToExcel } from '../lib/exportExcel';

const DEFAULT_PRODUCT_IMAGE = GENERATED_ASSETS.defaultProduct;

export function InventoryPage() {
  const { profile } = useAuth();
  const { products, batches, categories, settings, refreshAll, notify } = useStoreData();
  const sym = settings.currencySymbol || '$';
  const isAdmin = profile?.role === 'admin';

  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState<'all' | PartnerKey>('all');
  const [catFilter, setCatFilter] = useState('all');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [batchModalProduct, setBatchModalProduct] = useState<Product | null>(null);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [deleteTargetProduct, setDeleteTargetProduct] = useState<Product | null>(null);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [scannerMode, setScannerMode] = useState<'search' | 'form' | null>(null);
  const [cameraPhotoOpen, setCameraPhotoOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Product form state
  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    categoryId: '',
    imageUrl: '',
    description: '',
    buyPrice: '10',
    sellPrice: '20',
    initialQty: '10',
    minStock: String(settings.defaultMinStock || 3),
    ownerPartnerKey: (profile?.partnerKey || 'bashar') as PartnerKey,
    notes: '',
    active: true,
  });

  // Batch form state
  const [batchForm, setBatchForm] = useState({
    unitCost: '10',
    qty: '10',
    batchCode: '',
    supplierNote: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (ownerFilter !== 'all' && p.ownerPartnerKey !== ownerFilter) return false;
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, ownerFilter, catFilter]);

  const findProductByBarcode = useCallback(
    (rawBarcode: string, excludeId?: string) => {
      const normalized = rawBarcode.trim().toLowerCase();
      if (!normalized) return null;
      return (
        products.find(
          (p) => p.id !== excludeId && (p.barcode || '').trim().toLowerCase() === normalized
        ) || null
      );
    },
    [products]
  );

  const duplicateBarcodeProduct = useMemo(
    () => findProductByBarcode(form.barcode, editingProduct?.id),
    [findProductByBarcode, form.barcode, editingProduct?.id]
  );

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm({
      name: '',
      sku: `TOY-${Math.floor(100 + Math.random() * 900)}`,
      barcode: '',
      categoryId: categories[0]?.id || 'general',
      imageUrl: DEFAULT_PRODUCT_IMAGE,
      description: '',
      buyPrice: '10',
      sellPrice: '20',
      initialQty: '5',
      minStock: String(settings.defaultMinStock || 3),
      ownerPartnerKey: profile?.partnerKey === 'bashar' ? 'bashar' : 'abu_assem',
      notes: '',
      active: true,
    });
    setProductModalOpen(true);
  };

  const openEditModal = (p: Product) => {
    setEditingProduct(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      categoryId: p.categoryId,
      imageUrl: p.imageUrl || DEFAULT_PRODUCT_IMAGE,
      description: p.description || '',
      buyPrice: String(p.defaultBuyPrice),
      sellPrice: String(p.defaultSellPrice),
      initialQty: String(p.currentStock),
      minStock: String(p.minStock),
      ownerPartnerKey: p.ownerPartnerKey,
      notes: p.notes || '',
      active: p.active,
    });
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!form.name.trim() || !form.sku.trim()) {
      notify('error', 'حقول مطلوبة', 'يرجى إدخال اسم المنتج ورقم SKU.');
      return;
    }
    if (duplicateBarcodeProduct) {
      notify(
        'error',
        'باركود مكرر',
        `الباركود (${form.barcode.trim()}) مسجّل مسبقاً للمنتج «${duplicateBarcodeProduct.name}». يمكنك إضافة دفعة جديدة له أو تعديله.`
      );
      return;
    }
    setSaving(true);
    try {
      const catName = categories.find((c) => c.id === form.categoryId)?.name || 'عام';
      if (editingProduct) {
        await updateProductDetails(profile, editingProduct, {
          name: form.name,
          imageUrl: form.imageUrl,
          sku: form.sku,
          barcode: form.barcode,
          categoryId: form.categoryId || 'general',
          categoryName: catName,
          description: form.description,
          defaultBuyPrice: Number(form.buyPrice) || 0,
          defaultSellPrice: Number(form.sellPrice) || 0,
          minStock: Number(form.minStock) || 0,
          ownerPartnerKey: form.ownerPartnerKey,
          notes: form.notes,
          active: form.active,
        });
        notify('success', 'تم تحديث المنتج', `تم حفظ تعديلات "${form.name}".`);
      } else {
        await createProductWithInitialBatch(profile, {
          name: form.name,
          imageUrl: form.imageUrl,
          sku: form.sku,
          barcode: form.barcode,
          categoryId: form.categoryId || 'general',
          categoryName: catName,
          description: form.description,
          buyPrice: Number(form.buyPrice) || 0,
          sellPrice: Number(form.sellPrice) || 0,
          initialQty: Number(form.initialQty) || 0,
          minStock: Number(form.minStock) || 0,
          ownerPartnerKey: form.ownerPartnerKey,
          notes: form.notes,
        });
        notify('success', 'تمت إضافة المنتج', `تم إنشاء "${form.name}" مع دفعته الافتتاحية.`);
      }
      setProductModalOpen(false);
      await refreshAll();
    } catch (err) {
      notify('error', 'فشل حفظ المنتج', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (file: File) => {
    setUploadingImg(true);
    try {
      const url = await uploadProductImage(editingProduct?.id || 'draft', file);
      setForm((prev) => ({ ...prev, imageUrl: url }));
      notify('success', 'تم رفع الصورة', 'تم تجهيز الصورة وحفظها مع المنتج بنجاح.');
    } catch (err) {
      notify(
        'error',
        'تعذّر رفع الصورة',
        err instanceof Error ? err.message : 'يرجى اختيار صورة صالحة بصيغة JPG أو PNG.'
      );
    } finally {
      setUploadingImg(false);
    }
  };

  const handleAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !batchModalProduct) return;
    setSaving(true);
    try {
      await addNewProductBatch(profile, batchModalProduct, {
        unitCost: Number(batchForm.unitCost) || 0,
        qty: Number(batchForm.qty) || 0,
        batchCode: batchForm.batchCode,
        supplierNote: batchForm.supplierNote,
      });
      setBatchModalProduct(null);
      await refreshAll();
      notify('success', 'تمت إضافة الدفعة الجديدة', `تم تحديث مخزون "${batchModalProduct.name}".`);
    } catch (err) {
      notify('error', 'فشل إضافة الدفعة', err instanceof Error ? err.message : 'يرجى التحقق من القيم.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!profile || !deleteTargetProduct) return;
    setDeleting(true);
    try {
      await deleteProductWithBatches(profile, deleteTargetProduct);
      const deletedName = deleteTargetProduct.name;
      setDeleteTargetProduct(null);
      if (editingProduct?.id === deleteTargetProduct.id) {
        setProductModalOpen(false);
        setEditingProduct(null);
      }
      await refreshAll();
      notify('success', 'تم حذف المنتج', `تم حذف "${deletedName}" ودفعاته بنجاح.`);
    } catch (err) {
      notify('error', 'فشل حذف المنتج', err instanceof Error ? err.message : 'تحقق من الصلاحيات.');
    } finally {
      setDeleting(false);
    }
  };

  const isEmployee = profile?.role === 'employee';
  const canEditProduct = (_p: Product) => !isEmployee;
  const canViewCost = (p: Product) => isAdmin || (!isEmployee && p.ownerPartnerKey === profile?.partnerKey);

  const handleInventorySearchScan = useCallback(
    (rawCode: string, withBeep: boolean) => {
      const code = rawCode.trim();
      if (!code) return;
      setSearch(code);
      const lower = code.toLowerCase();
      const match = products.find(
        (p) => (p.barcode || '').trim().toLowerCase() === lower || p.sku.trim().toLowerCase() === lower
      );
      if (match) {
        if (withBeep) playScanBeep('success');
        notify('success', 'تم العثور على المنتج', `${match.name} (متاح: ${match.currentStock})`);
      } else {
        if (withBeep) playScanBeep('error');
        notify('info', 'لا يوجد منتج بهذا الباركود', `تم البحث عن: ${code}`);
      }
    },
    [products, notify]
  );

  useBarcodeScanner({
    enabled: !productModalOpen && !batchModalProduct && !historyProduct && !scannerMode,
    onScan: (code) => handleInventorySearchScan(code, true),
  });

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-md">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    e.preventDefault();
                    handleInventorySearchScan(search, true);
                  }
                }}
                placeholder="بحث بالاسم أو SKU أو امسح الباركود..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-9 pe-3 py-2 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setScannerMode('search')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
              title="بحث عن منتج بمسح الباركود بالكاميرا"
            >
              <ScanBarcode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              مسح
            </button>
          </div>
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value as 'all' | PartnerKey)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="all">كل الملاك</option>
            <option value="bashar">منتجات بشار</option>
            <option value="abu_assem">منتجات رغيد</option>
          </select>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="all">كل التصنيفات</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (filtered.length === 0) {
                notify('info', 'لا توجد بيانات للتصدير', 'لا توجد منتجات مطابقة للفلاتر الحالية.');
                return;
              }
              void exportProductsToExcel({
                products: filtered,
                batches,
                storeName: settings.storeName || 'Candy Zone',
                currencySymbol: sym,
                canViewCost,
              })
                .then(() => {
                  notify('success', 'تم تصدير ملف Excel', `تم تنزيل ${filtered.length} منتج مع سجل الدفعات.`);
                })
                .catch(() => {
                  notify('error', 'فشل التصدير', 'حدث خطأ أثناء إنشاء ملف Excel.');
                });
            }}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
            title="تصدير المنتجات المعروضة ودفعاتها إلى ملف Excel (.xlsx)"
          >
            <FileSpreadsheet className="h-4 w-4" />
            تصدير Excel
          </button>

          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            إضافة منتج جديد
          </button>
        </div>
      </div>

      {/* Products Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">المنتج</th>
                <th className="py-3 px-4 text-start font-semibold">SKU / الباركود</th>
                <th className="py-3 px-4 text-start font-semibold">المالك</th>
                <th className="py-3 px-4 text-end font-semibold">الشراء الافتراضي</th>
                <th className="py-3 px-4 text-end font-semibold">سعر البيع</th>
                <th className="py-3 px-4 text-end font-semibold">المخزون</th>
                <th className="py-3 px-4 text-end font-semibold">الدفعات</th>
                <th className="py-3 px-4 text-end font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((p) => {
                const pBatches = batches.filter((b) => b.productId === p.id);
                const activeLots = pBatches.filter((b) => b.remainingQty > 0).length;
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <ProductImage src={p.imageUrl} alt={p.name} className="h-10 w-10 rounded-lg" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                            {p.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {p.categoryName || 'عام'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                      <div>{p.sku}</div>
                      {p.barcode && <div className="text-[10px] text-slate-400">{p.barcode}</div>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                      {partnerLabel(p.ownerPartnerKey)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">
                      {canViewCost(p) ? formatMoney(p.defaultBuyPrice, sym) : '—'}
                    </td>
                    <td className="py-3 px-4 text-end font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                      {formatMoney(p.defaultSellPrice, sym)}
                    </td>
                    <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">
                      <span className={p.currentStock === 0 ? 'text-red-600 font-bold' : p.currentStock <= p.minStock ? 'text-amber-600 font-bold' : 'text-slate-900 dark:text-slate-100 font-semibold'}>
                        {p.currentStock}
                      </span>
                      <span className="text-[10px] text-slate-400 ms-1">(حد {p.minStock})</span>
                    </td>
                    <td className="py-3 px-4 text-end">
                      <button
                        onClick={() => setHistoryProduct(p)}
                        className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline tabular-nums cursor-pointer"
                      >
                        {activeLots} نشطة / {pBatches.length}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {canEditProduct(p) && (
                          <>
                            <button
                              onClick={() => {
                                setBatchModalProduct(p);
                                setBatchForm({
                                  unitCost: String(p.defaultBuyPrice),
                                  qty: '5',
                                  batchCode: '',
                                  supplierNote: '',
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              title="إضافة دفعة جديدة"
                            >
                              <Layers className="h-3 w-3" />
                              دفعة
                            </button>
                            <button
                              onClick={() => openEditModal(p)}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              title="تعديل المنتج"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteTargetProduct(p)}
                              className="p-1.5 rounded-md border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              title="حذف المنتج"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                    لا توجد منتجات مطابقة. اضغط «إضافة منتج جديد» للبدء.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Product Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-base font-bold">
                {editingProduct ? `تعديل منتج: ${editingProduct.name}` : 'إضافة منتج جديد'}
              </h3>
              <button type="button" onClick={() => setProductModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">اسم المنتج *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">رقم SKU *</label>
                <input
                  required
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الباركود (Barcode)</label>
                <div className="flex gap-1.5">
                  <input
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    onKeyDown={(e) => {
                      // Prevent USB/Bluetooth barcode scanners sending Enter from submitting the product form
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const scanned = e.currentTarget.value.trim();
                        if (scanned) {
                          const existing = findProductByBarcode(scanned, editingProduct?.id);
                          if (existing) {
                            playScanBeep('error');
                            notify('error', 'باركود موجود مسبقاً', `مسجّل للمنتج «${existing.name}».`);
                          } else {
                            playScanBeep('success');
                            notify('success', 'تم قراءة الباركود', scanned);
                          }
                        }
                      }
                    }}
                    placeholder="امسح بالكاميرا أو بقارئ الباركود"
                    className={`flex-1 min-w-0 rounded-lg border bg-white dark:bg-slate-900 px-3 py-2 font-mono ${
                      duplicateBarcodeProduct
                        ? 'border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setScannerMode('form')}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-950/70 px-2.5 py-2 text-[11px] font-semibold text-teal-800 dark:text-teal-300 cursor-pointer whitespace-nowrap"
                    title="مسح الباركود بكاميرا الموبايل أو اللابتوب"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    كاميرا
                  </button>
                </div>
                {duplicateBarcodeProduct && (
                  <div className="mt-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-2.5 space-y-2 text-[11px] text-amber-900 dark:text-amber-200">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <div>
                        <p className="font-bold">هذا الباركود مسجّل مسبقاً ولا يمكن تكراره!</p>
                        <p className="text-amber-800 dark:text-amber-300">
                          المنتج الموجود: <span className="font-semibold">«{duplicateBarcodeProduct.name}»</span> ({duplicateBarcodeProduct.sku}) · المخزون: {duplicateBarcodeProduct.currentStock} · المالك: {partnerLabel(duplicateBarcodeProduct.ownerPartnerKey)}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const target = duplicateBarcodeProduct;
                          setProductModalOpen(false);
                          setEditingProduct(null);
                          setBatchModalProduct(target);
                          setBatchForm({
                            unitCost: String(target.defaultBuyPrice),
                            qty: '5',
                            batchCode: '',
                            supplierNote: '',
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-amber-600 hover:bg-amber-700 px-2.5 py-1.5 font-semibold text-white cursor-pointer"
                      >
                        <Layers className="h-3 w-3" />
                        إضافة دفعة للموجود
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(duplicateBarcodeProduct)}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 px-2.5 py-1.5 font-semibold text-amber-900 dark:text-amber-200 cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                        تعديل المنتج الموجود
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className="block font-semibold mb-1">التصنيف</label>
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                >
                  <option value="general">عام</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">مالك المنتج</label>
                <select
                  value={form.ownerPartnerKey}
                  disabled={isEmployee}
                  onChange={(e) => setForm({ ...form, ownerPartnerKey: e.target.value as PartnerKey })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 disabled:opacity-60"
                >
                  <option value="bashar">بشار</option>
                  <option value="abu_assem">رغيد</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">سعر الشراء الافتراضي ({sym})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.buyPrice}
                  onChange={(e) => setForm({ ...form, buyPrice: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">سعر البيع الافتراضي ({sym})</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.sellPrice}
                  onChange={(e) => setForm({ ...form, sellPrice: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                />
              </div>
              {!editingProduct && (
                <div>
                  <label className="block font-semibold mb-1">الكمية الافتتاحية (دفعة أولى)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.initialQty}
                    onChange={(e) => setForm({ ...form, initialQty: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">الحد الأدنى للمخزون</label>
                <input
                  type="number"
                  min="0"
                  value={form.minStock}
                  onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 space-y-2">
                <label className="block font-semibold">صورة المنتج</label>
                <div className="flex flex-wrap items-center gap-2">
                  <ProductImage src={form.imageUrl} alt="معاينة" className="h-14 w-14 rounded-lg" />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.currentTarget.value = '';
                      if (f) void handleImageUpload(f);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={() => setCameraPhotoOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    تصوير المنتج
                  </button>
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
                  >
                    {uploadingImg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    رفع صورة
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, imageUrl: DEFAULT_PRODUCT_IMAGE })}
                    className={`px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                      form.imageUrl === DEFAULT_PRODUCT_IMAGE
                        ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    الصورة الافتراضية
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">الوصف / ملاحظات</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(duplicateBarcodeProduct)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white cursor-pointer disabled:cursor-not-allowed"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                حفظ المنتج
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Batch Modal */}
      {batchModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleAddBatch(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-sm font-bold">
                إضافة دفعة جديدة: {batchModalProduct.name}
              </h3>
              <button type="button" onClick={() => setBatchModalProduct(null)} className="text-slate-400 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يُحفظ سعر شراء هذه الدفعة مستقلاً عن الدفعات السابقة لضمان حساب دقيق لتكلفة البضاعة والأرباح.
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">تكلفة القطعة في هذه الدفعة ({sym}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={batchForm.unitCost}
                  onChange={(e) => setBatchForm({ ...batchForm, unitCost: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">الكمية الواردة *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={batchForm.qty}
                  onChange={(e) => setBatchForm({ ...batchForm, qty: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">رقم الدفعة (اختياري)</label>
                <input
                  value={batchForm.batchCode}
                  onChange={(e) => setBatchForm({ ...batchForm, batchCode: e.target.value })}
                  placeholder="يُولّد تلقائياً إذا تُرك فارغاً"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">ملاحظة المورّد</label>
                <input
                  value={batchForm.supplierNote}
                  onChange={(e) => setBatchForm({ ...batchForm, supplierNote: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBatchModalProduct(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                اعتماد الدفعة
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch History Drawer */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-sm font-bold">سجل دفعات المخزون — {historyProduct.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  المخزون الإجمالي الحالي: {historyProduct.currentStock} قطعة · مالك: {partnerLabel(historyProduct.ownerPartnerKey)}
                </p>
              </div>
              <button onClick={() => setHistoryProduct(null)} className="text-slate-400 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <tr>
                    <th className="py-2 px-3 text-start">رقم الدفعة</th>
                    <th className="py-2 px-3 text-end">تكلفة القطعة</th>
                    <th className="py-2 px-3 text-end">الكمية الأولية</th>
                    <th className="py-2 px-3 text-end">المتبقي</th>
                    <th className="py-2 px-3 text-start">تاريخ الدخول</th>
                    <th className="py-2 px-3 text-start">ملاحظة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {batches
                    .filter((b) => b.productId === historyProduct.id)
                    .map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 px-3 font-mono font-medium">{b.batchCode}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums">
                          {canViewCost(historyProduct) ? formatMoney(b.unitCost, sym) : '—'}
                        </td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums">{b.initialQty}</td>
                        <td className="py-2 px-3 text-end font-mono font-bold tabular-nums">{b.remainingQty}</td>
                        <td className="py-2 px-3 text-slate-500">{formatDateTimeAr(b.receivedAt)}</td>
                        <td className="py-2 px-3 text-slate-500">{b.supplierNote || '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerMode !== null}
        onClose={() => setScannerMode(null)}
        onScan={(code) => {
          if (scannerMode === 'form') {
            setForm((prev) => ({ ...prev, barcode: code }));
            const existing = findProductByBarcode(code, editingProduct?.id);
            if (existing) {
              notify(
                'error',
                'باركود موجود مسبقاً',
                `الباركود مسجّل للمنتج «${existing.name}». يمكنك إضافة دفعة جديدة له أو تعديله.`
              );
            } else {
              notify('success', 'تم إضافة الباركود', code);
            }
          } else {
            handleInventorySearchScan(code, false);
          }
        }}
        title={scannerMode === 'form' ? 'مسح باركود للمنتج' : 'البحث عن منتج بالباركود'}
        subtitle={
          scannerMode === 'form'
            ? 'وجّه كاميرا الموبايل نحو باركود اللعبة لحفظه مباشرة في حقل الباركود.'
            : 'وجّه كاميرا الموبايل نحو الباركود لعرض المنتج وتفاصيله.'
        }
      />
      <CameraPhotoModal
        open={cameraPhotoOpen}
        onClose={() => setCameraPhotoOpen(false)}
        onCapture={(dataUrl) => {
          setForm((prev) => ({ ...prev, imageUrl: dataUrl }));
          notify('success', 'تم التقاط صورة المنتج', 'تم تجهيز الصورة لحفظها مع المنتج.');
        }}
        onFallbackFile={(file) => {
          void handleImageUpload(file);
        }}
      />

      {/* Delete Product Confirmation Modal */}
      {deleteTargetProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-full bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  تأكيد حذف المنتج
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  هل أنت متأكد من حذف <span className="font-bold text-slate-900 dark:text-slate-100">«{deleteTargetProduct.name}»</span> ({deleteTargetProduct.sku})؟
                  سيتم حذف دفعات المخزون الخاصة به أيضاً، بينما تبقى فواتير المبيعات السابقة محفوظة.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTargetProduct(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteProduct()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                حذف نهائياً
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
