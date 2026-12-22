import { useMemo, useRef, useState } from 'react';
import { FileDown, Printer, Plus, Loader2, Eye, X, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStoreData } from '../context/StoreDataContext';
import { DailyReport, ReportType } from '../types/store';
import { generateAndArchiveReport } from '../services/firestoreService';
import { exportElementToArabicPdf } from '../services/pdfService';
import {
  GENERATED_ASSETS,
  formatDateTimeAr,
  formatMoney,
  parseDateRangeStart,
  partnerLabel,
  todayDateKey,
} from '../lib/formatters';

const REPORT_TYPE_AR: Record<ReportType, string> = {
  daily: 'تقرير يومي',
  weekly: 'تقرير أسبوعي',
  monthly: 'تقرير شهري',
  yearly: 'تقرير سنوي',
  custom: 'تقرير مخصص',
};

export function ReportsPage() {
  const { profile } = useAuth();
  const { reports, sales, saleItems, returns, expenses, settlements, settings, refreshAll, notify } = useStoreData();
  const printRef = useRef<HTMLDivElement | null>(null);

  const [reportType, setReportType] = useState<ReportType>('daily');
  const [startDate, setStartDate] = useState(todayDateKey());
  const [endDate, setEndDate] = useState(todayDateKey());
  const [searchDate, setSearchDate] = useState('');
  const [generating, setGenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [selectedReport, setSelectedReport] = useState<DailyReport | null>(null);

  const filteredReports = useMemo(() => {
    const q = searchDate.trim();
    if (!q) return reports;
    return reports.filter((r) => r.periodKey.includes(q) || r.startDate.includes(q) || r.endDate.includes(q));
  }, [reports, searchDate]);

  const handleTypeChange = (type: ReportType) => {
    setReportType(type);
    const today = todayDateKey();
    setEndDate(today);
    if (type === 'daily') setStartDate(today);
    else if (type === 'weekly') setStartDate(parseDateRangeStart('week'));
    else if (type === 'monthly') setStartDate(parseDateRangeStart('month'));
    else if (type === 'yearly') setStartDate(parseDateRangeStart('year'));
  };

  const handleGenerate = async () => {
    if (!profile) return;
    setGenerating(true);
    try {
      const created = await generateAndArchiveReport({
        actor: profile,
        reportType,
        startDate,
        endDate,
        settings,
        sales,
        saleItems,
        returns,
        expenses,
        settlements,
      });
      await refreshAll();
      setSelectedReport(created);
      notify('success', 'تم إنشاء وحفظ التقرير', 'تم حفظ نسخة تاريخية ثابتة لا تتأثر بتعديلات الأسعار أو النسب لاحقاً.');
    } catch (err) {
      notify('error', 'فشل إنشاء التقرير', err instanceof Error ? err.message : 'يرجى المحاولة مرة أخرى.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPdf = async (report: DailyReport) => {
    if (!printRef.current) return;
    setExportingPdf(true);
    try {
      await exportElementToArabicPdf(
        printRef.current,
        `${report.storeName.replace(/\s+/g, '_')}_${report.reportType}_${report.periodKey}.pdf`
      );
      notify('success', 'تم تنزيل ملف PDF العربي', 'تم حفظ التقرير بنجاح.');
    } catch (err) {
      console.error('PDF export error:', err);
      notify('error', 'تعذّر تصدير PDF مباشرة', 'يمكنك استخدام زر «طباعة / حفظ كـ PDF» للحصول على نسخة فورية.');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Generate Report Panel */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              إنشاء تقرير مالي وحفظه في الأرشيف
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              يُحفظ كل تقرير كلقطة تاريخية ثابتة. الجدولة التلقائية الساعة {settings.reportScheduleTime || '22:00'} مفعّلة في ملف Cloud Functions (`functions/src/index.ts`).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">نوع التقرير</label>
            <select
              value={reportType}
              onChange={(e) => handleTypeChange(e.target.value as ReportType)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            >
              <option value="daily">يومي</option>
              <option value="weekly">أسبوعي</option>
              <option value="monthly">شهري</option>
              <option value="yearly">سنوي</option>
              <option value="custom">فترة مخصصة</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">من تاريخ</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">إلى تاريخ</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
            />
          </div>
          <button
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            إنشاء التقرير الآن
          </button>
        </div>
      </div>

      {/* Archive List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-sm font-bold">أرشيف التقارير المحفوظة ({filteredReports.length})</h3>
          <div className="relative w-64 max-w-full">
            <Search className="h-3.5 w-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchDate}
              onChange={(e) => setSearchDate(e.target.value)}
              placeholder="بحث بالتاريخ (2026-12)..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 ps-8 pe-3 py-1.5 text-xs font-mono"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 text-start font-semibold">النوع</th>
                <th className="py-3 px-4 text-start font-semibold">الفترة</th>
                <th className="py-3 px-4 text-end font-semibold">المبيعات</th>
                <th className="py-3 px-4 text-end font-semibold">صافي الربح</th>
                <th className="py-3 px-4 text-end font-semibold">حصة بشار</th>
                <th className="py-3 px-4 text-end font-semibold">حصة رغيد</th>
                <th className="py-3 px-4 text-start font-semibold">تاريخ الإنشاء</th>
                <th className="py-3 px-4 text-end font-semibold">معاينة / PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredReports.map((r) => {
                const sym = r.currencySymbol || settings.currencySymbol || '$';
                return (
                  <tr key={r.id}>
                    <td className="py-3 px-4 text-xs font-semibold">
                      {REPORT_TYPE_AR[r.reportType] || r.reportType}
                      {r.isAutoScheduled && <span className="ms-1 text-[10px] text-teal-600">· تلقائي</span>}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums">
                      {r.startDate === r.endDate ? r.startDate : `${r.startDate} → ${r.endDate}`}
                    </td>
                    <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">{formatMoney(r.summary.totalSales, sym)}</td>
                    <td className="py-3 px-4 text-end font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatMoney(r.summary.netProfit, sym)}</td>
                    <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">{formatMoney(r.basharSummary.profitShare, sym)}</td>
                    <td className="py-3 px-4 text-end font-mono text-xs tabular-nums">{formatMoney(r.abuAssemSummary.totalProfitShare, sym)}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{formatDateTimeAr(r.createdAt)}</td>
                    <td className="py-3 px-4 text-end">
                      <button
                        onClick={() => setSelectedReport(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        معاينة وPDF
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredReports.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                    لا توجد تقارير محفوظة بعد. أنشئ أول تقرير يومي من الأعلى.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview & PDF Export Modal */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden my-auto">
            {/* Modal Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                معاينة التقرير — {selectedReport.periodKey}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  طباعة
                </button>
                <button
                  onClick={() => void handleDownloadPdf(selectedReport)}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {exportingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
                  تنزيل PDF عربي
                </button>
                <button onClick={() => setSelectedReport(null)} className="p-1.5 text-slate-500 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Pure Hex Arabic RTL Printable Canvas (avoids oklch crash in canvas export!) */}
            <div className="p-6 overflow-y-auto max-h-[80vh]" style={{ backgroundColor: '#f1f5f9' }}>
              <div
                id="printable-report-area"
                ref={printRef}
                dir="rtl"
                style={{
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  padding: '32px',
                  fontFamily: 'Tajawal, Cairo, sans-serif',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                }}
              >
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #0f766e', paddingBottom: '16px', marginBottom: '24px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <img
                      src={settings.logoUrl || GENERATED_ASSETS.logoMark}
                      alt={selectedReport.storeName}
                      style={{ height: '52px', width: 'auto', maxWidth: '150px', objectFit: 'contain' }}
                    />
                    <div>
                      <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>{selectedReport.storeName}</div>
                      <div style={{ fontSize: '12px', color: '#475569' }}>
                        {REPORT_TYPE_AR[selectedReport.reportType]} · العملة: {selectedReport.currency}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'left', fontSize: '12px', color: '#475569' }}>
                    <div>الفترة: {selectedReport.startDate === selectedReport.endDate ? selectedReport.startDate : `${selectedReport.startDate} إلى ${selectedReport.endDate}`}</div>
                    <div>أُصدر بواسطة: {selectedReport.generatedByName}</div>
                  </div>
                </div>

                {/* Store Summary */}
                <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: '#0f766e' }}>1. ملخص المحل</h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '22px' }}>
                  {[
                    ['إجمالي المبيعات', formatMoney(selectedReport.summary.totalSales, selectedReport.currencySymbol || '$')],
                    ['عدد الفواتير / القطع', `${selectedReport.summary.invoiceCount} / ${selectedReport.summary.unitsSold}`],
                    ['تكلفة البضاعة', formatMoney(selectedReport.summary.totalCost, selectedReport.currencySymbol || '$')],
                    ['إجمالي الأرباح', formatMoney(selectedReport.summary.grossProfit, selectedReport.currencySymbol || '$')],
                    ['المصروفات', formatMoney(selectedReport.summary.expensesTotal, selectedReport.currencySymbol || '$')],
                    ['المرتجعات', formatMoney(selectedReport.summary.returnsTotal, selectedReport.currencySymbol || '$')],
                    ['صافي الربح', formatMoney(selectedReport.summary.netProfit, selectedReport.currencySymbol || '$')],
                    ['العملة', selectedReport.currency],
                  ].map(([k, v]) => (
                    <div key={k} style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px' }}>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{k}</div>
                      <div style={{ fontSize: '14px', fontWeight: 700, marginTop: '4px', color: '#0f172a' }}>{v}</div>
                    </div>
                  ))}
                </div>

                {/* Partner Reports Side by Side */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '22px' }}>
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '14px' }}>
                    <h4 style={{ fontSize: '13px', fontWeight: 700, color: '#0f766e', marginBottom: '10px' }}>2. تقرير بشار</h4>
                    <div style={{ fontSize: '12px', lineHeight: '2' }}>
                      <Row label="المبيعات التي نفذها" val={formatMoney(selectedReport.basharSummary.salesTotal, selectedReport.currencySymbol || '$')} />
                      <Row label="عدد القطع المباعة" val={String(selectedReport.basharSummary.unitsSold)} />
                      <Row label="تكلفة المنتجات" val={formatMoney(selectedReport.basharSummary.costTotal, selectedReport.currencySymbol || '$')} />
                      <Row label="حصته من الأرباح" val={formatMoney(selectedReport.basharSummary.profitShare, selectedReport.currencySymbol || '$')} bold />
                      <Row label="المبالغ المستلمة" val={formatMoney(selectedReport.basharSummary.receivedAmount, selectedReport.currencySymbol || '$')} />
                      <Row label="المستحقات المتبقية" val={formatMoney(selectedReport.basharSummary.remainingDues, selectedReport.currencySymbol || '$')} bold />
                    </div>
                  </div>
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '6px', padding: '14px' }}>
                    <h4 style={{ fontSize: '13px', fontWeight: 700, color: '#1d4ed8', marginBottom: '10px' }}>3. تقرير رغيد والمحل</h4>
                    <div style={{ fontSize: '12px', lineHeight: '2' }}>
                      <Row label="مبيعاته الشخصية" val={formatMoney(selectedReport.abuAssemSummary.personalSalesTotal, selectedReport.currencySymbol || '$')} />
                      <Row label="مبيعات بشار" val={formatMoney(selectedReport.abuAssemSummary.basharSalesTotal, selectedReport.currencySymbol || '$')} />
                      <Row label="حصته من البضاعة" val={formatMoney(selectedReport.abuAssemSummary.productProfitShare, selectedReport.currencySymbol || '$')} />
                      <Row label="حصة المحل" val={formatMoney(selectedReport.abuAssemSummary.storeProfitShare, selectedReport.currencySymbol || '$')} />
                      <Row label="إجمالي الحصة" val={formatMoney(selectedReport.abuAssemSummary.totalProfitShare, selectedReport.currencySymbol || '$')} bold />
                      <Row label="المتبقي له" val={formatMoney(selectedReport.abuAssemSummary.remainingDues, selectedReport.currencySymbol || '$')} bold />
                    </div>
                  </div>
                </div>

                {/* Items Snapshot Table */}
                {selectedReport.itemsSnapshot && selectedReport.itemsSnapshot.length > 0 && (
                  <>
                    <h4 style={{ fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: '#0f172a' }}>4. تفاصيل البنود المباعة</h4>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                          <th style={{ padding: '8px', textAlign: 'right' }}>المنتج</th>
                          <th style={{ padding: '8px', textAlign: 'right' }}>المالك</th>
                          <th style={{ padding: '8px', textAlign: 'right' }}>البائع</th>
                          <th style={{ padding: '8px', textAlign: 'center' }}>الكمية</th>
                          <th style={{ padding: '8px', textAlign: 'left' }}>الإجمالي</th>
                          <th style={{ padding: '8px', textAlign: 'left' }}>الربح</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedReport.itemsSnapshot.map((it, i) => (
                          <tr key={i} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: '7px 8px' }}>{it.productName}</td>
                            <td style={{ padding: '7px 8px' }}>{partnerLabel(it.ownerPartnerKey)}</td>
                            <td style={{ padding: '7px 8px' }}>{partnerLabel(it.sellerPartnerKey)}</td>
                            <td style={{ padding: '7px 8px', textAlign: 'center' }}>{it.quantity}</td>
                            <td style={{ padding: '7px 8px', textAlign: 'left' }}>{formatMoney(it.lineTotal, selectedReport.currencySymbol || '$')}</td>
                            <td style={{ padding: '7px 8px', textAlign: 'left', color: '#15803d', fontWeight: 600 }}>{formatMoney(it.lineProfit, selectedReport.currencySymbol || '$')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                <div style={{ marginTop: '24px', paddingTop: '12px', borderTop: '1px solid #e2e8f0', fontSize: '11px', color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                  <span>نسخة تاريخية محفوظة في قاعدة البيانات</span>
                  <span>{selectedReport.storeName}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, val, bold = false }: { label: string; val: string; bold?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: bold ? 700 : 400 }}>
      <span style={{ color: bold ? '#0f172a' : '#475569' }}>{label}</span>
      <span>{val}</span>
    </div>
  );
}
