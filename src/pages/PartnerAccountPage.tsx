import { useMemo } from 'react';
import { useStoreData } from '../context/StoreDataContext';
import { computePartnerSummaries } from '../lib/profitEngine';
import { formatDateAr, formatMoney, partnerLabel, settlementTypeLabel } from '../lib/formatters';
import { PartnerKey } from '../types/store';

export function PartnerAccountPage({ partnerKey }: { partnerKey: PartnerKey }) {
  const { saleItems, returns, expenses, settlements, settings } = useStoreData();
  const sym = settings.currencySymbol || '$';

  const summary = useMemo(() => {
    const result = computePartnerSummaries(saleItems, returns, expenses, settlements);
    return partnerKey === 'bashar'
      ? { data: result.bashar, other: result.abuAssem, storeExpenses: result.storeExpenses }
      : { data: result.abuAssem, other: result.bashar, storeExpenses: result.storeExpenses };
  }, [saleItems, returns, expenses, settlements, partnerKey]);

  const partnerSettlements = useMemo(
    () => settlements.filter((s) => s.partnerKey === partnerKey),
    [settlements, partnerKey]
  );

  const abuAssemOwnedSoldByBashar = useMemo(
    () =>
      saleItems
        .filter((i) => i.ownerPartnerKey === 'abu_assem' && i.sellerPartnerKey === 'bashar')
        .reduce((sum, i) => {
          const active = Math.max(0, i.quantity - i.returnedQuantity);
          const ratio = i.quantity > 0 ? active / i.quantity : 0;
          return sum + i.lineTotal * ratio;
        }, 0),
    [saleItems]
  );

  const d = summary.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            الحساب المالي المستقل — {partnerLabel(partnerKey)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {partnerKey === 'bashar'
              ? 'ثلث أرباح منتجات بشار (⅓ بشار · ⅓ رغيد · ⅓ المحل) مع فصل تام بين البائع ومالك البضاعة.'
              : 'ثلث أرباح منتجات بشار + نصف أرباح منتجات رغيد بالإضافة إلى حصة المحل.'}
          </p>
        </div>
        <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/70 dark:bg-teal-950/30 px-5 py-3 text-end">
          <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">صافي المستحقات المتبقية</p>
          <p className="font-mono text-2xl font-bold text-teal-900 dark:text-teal-200 tabular-nums">
            {formatMoney(d.netDuesRemaining, sym)}
          </p>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label={partnerKey === 'bashar' ? 'إجمالي المبيعات التي باعها' : 'مبيعاته الشخصية'} value={formatMoney(d.soldByPartnerTotal, sym)} sub={`${d.soldByPartnerUnits} قطعة`} />
        {partnerKey === 'bashar' ? (
          <Stat label="إجمالي مبيعات منتجاته" value={formatMoney(d.ownedProductsSalesTotal, sym)} sub={`${d.ownedProductsUnits} قطعة`} />
        ) : (
          <Stat label="إجمالي مبيعات بشار" value={formatMoney(summary.other.soldByPartnerTotal, sym)} sub={`منها منتجات رغيد: ${formatMoney(abuAssemOwnedSoldByBashar, sym)}`} />
        )}
        <Stat label="حصة الأرباح من البضاعة" value={formatMoney(d.productProfitShare, sym)} tone="green" />
        {partnerKey === 'abu_assem' ? (
          <Stat label="حصة المحل من الأرباح" value={formatMoney(d.storeProfitShare, sym)} tone="green" />
        ) : (
          <Stat label="إجمالي أرباح منتجاته" value={formatMoney(d.ownedProductsProfit, sym)} />
        )}
        <Stat label="إجمالي الحصة المستحقة" value={formatMoney(d.totalProfitShare, sym)} tone="teal" />
        <Stat label="المصروفات المحمّلة" value={formatMoney(d.borneExpenses + (partnerKey === 'abu_assem' ? summary.storeExpenses : 0), sym)} tone="red" />
        <Stat label="دفعات أودعها للمحل" value={formatMoney(d.paidInToStore, sym)} />
        <Stat label="المبالغ المستلمة / المسحوبة" value={formatMoney(d.paidOutToPartner, sym)} />
      </div>

      {/* Settlements History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            سجل التسويات المالية والمدفوعات — {partnerLabel(partnerKey)}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
              <tr>
                <th className="py-2.5 px-4 text-start font-semibold">التاريخ</th>
                <th className="py-2.5 px-4 text-start font-semibold">نوع الحركة</th>
                <th className="py-2.5 px-4 text-start font-semibold">الاتجاه</th>
                <th className="py-2.5 px-4 text-end font-semibold">المبلغ</th>
                <th className="py-2.5 px-4 text-start font-semibold">المرجع / ملاحظات</th>
                <th className="py-2.5 px-4 text-start font-semibold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {partnerSettlements.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 px-4 text-xs text-slate-500">{formatDateAr(s.settlementDate)}</td>
                  <td className="py-2.5 px-4 text-xs font-semibold">{settlementTypeLabel(s.type)}</td>
                  <td className="py-2.5 px-4 text-xs">{s.direction === 'out_to_partner' ? 'صرف للشريك' : 'استلام للمحل'}</td>
                  <td className={`py-2.5 px-4 text-end font-mono text-xs font-semibold tabular-nums ${s.direction === 'out_to_partner' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                    {formatMoney(s.amount, sym)}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-500">{s.notes || s.referenceNo || '—'}</td>
                  <td className="py-2.5 px-4 text-xs">{s.status === 'approved' ? 'معتمدة' : s.status === 'pending' ? 'قيد المراجعة' : 'ملغاة'}</td>
                </tr>
              ))}
              {partnerSettlements.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    لا توجد تسويات مالية مسجلة لهذا الشريك حتى الآن.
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

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'green' | 'red' | 'teal';
}) {
  const color =
    tone === 'green'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'red'
        ? 'text-red-600 dark:text-red-400'
        : tone === 'teal'
          ? 'text-teal-700 dark:text-teal-400'
          : 'text-slate-900 dark:text-slate-100';
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] text-slate-400">{sub}</p>}
    </div>
  );
}
