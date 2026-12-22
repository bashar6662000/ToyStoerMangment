import { Product, ProductBatch } from '../types/store';
import { formatDateTimeAr, partnerLabel } from './formatters';

interface ExportProductsExcelOptions {
  products: Product[];
  batches: ProductBatch[];
  storeName: string;
  currencySymbol: string;
  canViewCost: (product: Product) => boolean;
}

/**
 * Generates and downloads a real Excel (.xlsx) workbook with RTL Arabic sheets:
 * 1) "المنتجات" — product catalog, pricing, stock, and cost values (role-redacted)
 * 2) "دفعات المخزون" — per-lot history and remaining quantities (role-redacted)
 */
export async function exportProductsToExcel({
  products,
  batches,
  storeName,
  currencySymbol,
  canViewCost,
}: ExportProductsExcelOptions): Promise<string> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  const productById = new Map<string, Product>();
  const batchStatsByProduct = new Map<string, { total: number; active: number; remainingCostValue: number }>();

  for (const p of products) {
    productById.set(p.id, p);
    batchStatsByProduct.set(p.id, { total: 0, active: 0, remainingCostValue: 0 });
  }

  const relevantBatches = batches.filter((b) => productById.has(b.productId));
  for (const b of relevantBatches) {
    const stat = batchStatsByProduct.get(b.productId);
    if (!stat) continue;
    stat.total += 1;
    if (b.remainingQty > 0) {
      stat.active += 1;
      stat.remainingCostValue += b.remainingQty * b.unitCost;
    }
  }

  const sym = currencySymbol || '$';

  // Sheet 1: Products
  const productRows = products.map((p) => {
    const showCost = canViewCost(p);
    const stat = batchStatsByProduct.get(p.id) || { total: 0, active: 0, remainingCostValue: 0 };
    const costValue = showCost
      ? Number((stat.remainingCostValue || p.currentStock * p.defaultBuyPrice).toFixed(2))
      : '';
    const sellValue = Number((p.currentStock * p.defaultSellPrice).toFixed(2));

    return {
      'اسم المنتج': p.name,
      'رقم SKU': p.sku,
      'الباركود': p.barcode || '',
      'التصنيف': p.categoryName || 'عام',
      'المالك': partnerLabel(p.ownerPartnerKey),
      [`سعر الشراء (${sym})`]: showCost ? Number(p.defaultBuyPrice.toFixed(2)) : '',
      [`سعر البيع (${sym})`]: Number(p.defaultSellPrice.toFixed(2)),
      'المخزون الحالي': p.currentStock,
      'الحد الأدنى': p.minStock,
      [`قيمة المخزون بالتكلفة (${sym})`]: costValue,
      [`قيمة المخزون بالبيع (${sym})`]: sellValue,
      'الدفعات النشطة': stat.active,
      'إجمالي الدفعات': stat.total,
      'الحالة': p.active ? 'نشط' : 'موقوف',
      'الوصف / ملاحظات': p.description || p.notes || '',
    };
  });

  const productsSheet = XLSX.utils.json_to_sheet(productRows);
  productsSheet['!views'] = [{ rightToLeft: true }];
  productsSheet['!cols'] = [
    { wch: 28 }, // اسم المنتج
    { wch: 14 }, // SKU
    { wch: 18 }, // الباركود
    { wch: 16 }, // التصنيف
    { wch: 12 }, // المالك
    { wch: 16 }, // سعر الشراء
    { wch: 15 }, // سعر البيع
    { wch: 14 }, // المخزون الحالي
    { wch: 12 }, // الحد الأدنى
    { wch: 22 }, // قيمة بالتكلفة
    { wch: 20 }, // قيمة بالبيع
    { wch: 14 }, // دفعات نشطة
    { wch: 14 }, // إجمالي الدفعات
    { wch: 10 }, // الحالة
    { wch: 30 }, // الوصف
  ];
  XLSX.utils.book_append_sheet(wb, productsSheet, 'المنتجات');

  // Sheet 2: Batches
  const batchRows = relevantBatches.map((b) => {
    const prod = productById.get(b.productId)!;
    const showCost = canViewCost(prod);
    return {
      'اسم المنتج': prod.name,
      'رقم SKU': prod.sku,
      'الباركود': prod.barcode || '',
      'المالك': partnerLabel(prod.ownerPartnerKey),
      'رقم الدفعة': b.batchCode,
      [`تكلفة القطعة (${sym})`]: showCost ? Number(b.unitCost.toFixed(2)) : '',
      'الكمية الأولية': b.initialQty,
      'المتبقي': b.remainingQty,
      [`قيمة المتبقي بالتكلفة (${sym})`]: showCost ? Number((b.remainingQty * b.unitCost).toFixed(2)) : '',
      'تاريخ الدخول': formatDateTimeAr(b.receivedAt),
      'ملاحظة المورّد': b.supplierNote || '',
    };
  });

  if (batchRows.length > 0) {
    const batchesSheet = XLSX.utils.json_to_sheet(batchRows);
    batchesSheet['!views'] = [{ rightToLeft: true }];
    batchesSheet['!cols'] = [
      { wch: 28 },
      { wch: 14 },
      { wch: 18 },
      { wch: 12 },
      { wch: 16 },
      { wch: 17 },
      { wch: 14 },
      { wch: 12 },
      { wch: 22 },
      { wch: 20 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, batchesSheet, 'دفعات المخزون');
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeStore = storeName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-') || 'candy-zone';
  const filename = `${safeStore}-products-${dateStamp}.xlsx`;

  XLSX.writeFile(wb, filename, { bookType: 'xlsx' });
  return filename;
}
