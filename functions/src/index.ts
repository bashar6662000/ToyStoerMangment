import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from 'firebase-admin';

admin.initializeApp();

const db = admin.firestore();
const bucket = admin.storage().bucket();

interface ReportSummary {
  totalSales: number;
  invoiceCount: number;
  unitsSold: number;
  totalCost: number;
  grossProfit: number;
  expensesTotal: number;
  returnsTotal: number;
  netProfit: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

async function buildDailyReportSnapshot(dateKey: string, generatedBy: string, generatedByName: string, isAutoScheduled: boolean) {
  const start = new Date(`${dateKey}T00:00:00.000Z`);
  const end = new Date(`${dateKey}T23:59:59.999Z`);
  const startTs = admin.firestore.Timestamp.fromDate(start);
  const endTs = admin.firestore.Timestamp.fromDate(end);

  const settingsSnap = await db.doc('settings/store').get();
  const settings = settingsSnap.exists ? settingsSnap.data() : { storeName: 'Toy Store Manager', currency: 'USD', currencySymbol: '$' };

  const [salesSnap, itemsSnap, returnsSnap, expensesSnap, settlementsSnap] = await Promise.all([
    db.collection('sales').where('createdAt', '>=', startTs).where('createdAt', '<=', endTs).get(),
    db.collection('saleItems').where('createdAt', '>=', startTs).where('createdAt', '<=', endTs).get(),
    db.collection('returns').where('createdAt', '>=', startTs).where('createdAt', '<=', endTs).get(),
    db.collection('expenses').where('expenseDate', '==', dateKey).get(),
    db.collection('settlements').where('settlementDate', '==', dateKey).get(),
  ]);

  let totalSales = 0;
  let unitsSold = 0;
  let totalCost = 0;
  let grossProfit = 0;

  let basharSoldTotal = 0;
  let basharUnits = 0;
  let basharCost = 0;
  let basharProfitShare = 0;
  let basharProductsProfit = 0;

  let abuAssemSoldTotal = 0;
  let basharSoldForReport = 0;
  let abuAssemProductShare = 0;
  let storeShare = 0;

  const itemsSnapshot: Record<string, unknown>[] = [];

  for (const docSnap of itemsSnap.docs) {
    const item = docSnap.data();
    const activeQty = Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));
    if (activeQty === 0) continue;
    const ratio = Number(item.quantity) > 0 ? activeQty / Number(item.quantity) : 0;

    const lineTotal = round2(Number(item.lineTotal || 0) * ratio);
    const lineCost = round2(Number(item.lineCost || 0) * ratio);
    const lineProfit = round2(Number(item.lineProfit || 0) * ratio);
    const bShare = round2(Number(item.basharShare || 0) * ratio);
    const aaProd = round2(Number(item.abuAssemProductShare || 0) * ratio);
    const stShare = round2(Number(item.storeShare || 0) * ratio);

    totalSales = round2(totalSales + lineTotal);
    unitsSold += activeQty;
    totalCost = round2(totalCost + lineCost);
    grossProfit = round2(grossProfit + lineProfit);

    if (item.sellerPartnerKey === 'bashar') {
      basharSoldTotal = round2(basharSoldTotal + lineTotal);
      basharUnits += activeQty;
      basharCost = round2(basharCost + lineCost);
      basharSoldForReport = round2(basharSoldForReport + lineTotal);
    } else {
      abuAssemSoldTotal = round2(abuAssemSoldTotal + lineTotal);
    }

    if (item.ownerPartnerKey === 'bashar') {
      basharProductsProfit = round2(basharProductsProfit + lineProfit);
    }

    basharProfitShare = round2(basharProfitShare + bShare);
    abuAssemProductShare = round2(abuAssemProductShare + aaProd);
    storeShare = round2(storeShare + stShare);

    itemsSnapshot.push({
      productName: String(item.productName || ''),
      sku: String(item.sku || ''),
      quantity: activeQty,
      unitSellPrice: Number(item.unitSellPrice || 0),
      unitCost: Number(item.unitCost || 0),
      lineTotal,
      lineProfit,
      ownerPartnerKey: String(item.ownerPartnerKey || ''),
      sellerPartnerKey: String(item.sellerPartnerKey || ''),
    });
  }

  let expensesTotal = 0;
  for (const docSnap of expensesSnap.docs) {
    expensesTotal = round2(expensesTotal + Number(docSnap.data().amount || 0));
  }

  let returnsTotal = 0;
  for (const docSnap of returnsSnap.docs) {
    returnsTotal = round2(returnsTotal + Number(docSnap.data().refundAmount || 0));
  }

  let basharReceived = 0;
  let abuAssemReceived = 0;
  for (const docSnap of settlementsSnap.docs) {
    const s = docSnap.data();
    if (s.status !== 'approved') continue;
    if (s.partnerKey === 'bashar' && s.direction === 'out_to_partner') {
      basharReceived = round2(basharReceived + Number(s.amount || 0));
    }
    if (s.partnerKey === 'abu_assem' && s.direction === 'out_to_partner') {
      abuAssemReceived = round2(abuAssemReceived + Number(s.amount || 0));
    }
  }

  const summary: ReportSummary = {
    totalSales,
    invoiceCount: salesSnap.size,
    unitsSold,
    totalCost,
    grossProfit,
    expensesTotal,
    returnsTotal,
    netProfit: round2(grossProfit - expensesTotal),
  };

  const reportId = `daily_${dateKey}`;
  const jsonPayload = {
    reportId,
    reportType: 'daily',
    periodKey: dateKey,
    startDate: dateKey,
    endDate: dateKey,
    currency: settings?.currency || 'USD',
    currencySymbol: settings?.currencySymbol || '$',
    storeName: settings?.storeName || 'Toy Store Manager',
    summary,
    basharSummary: {
      salesTotal: basharSoldTotal,
      unitsSold: basharUnits,
      costTotal: basharCost,
      profitGenerated: basharProductsProfit,
      profitShare: basharProfitShare,
      receivedAmount: basharReceived,
      remainingDues: round2(basharProfitShare - basharReceived),
    },
    abuAssemSummary: {
      personalSalesTotal: abuAssemSoldTotal,
      basharSalesTotal: basharSoldForReport,
      productProfitShare: abuAssemProductShare,
      storeProfitShare: storeShare,
      totalProfitShare: round2(abuAssemProductShare + storeShare),
      receivedAmount: abuAssemReceived,
      remainingDues: round2(abuAssemProductShare + storeShare - abuAssemReceived),
    },
    itemsSnapshot: itemsSnapshot.slice(0, 100),
    storagePath: `reports/daily/${reportId}.json`,
    generatedBy,
    generatedByName,
    isAutoScheduled,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  // Archive immutable copy to Firebase Storage
  const file = bucket.file(jsonPayload.storagePath);
  await file.save(JSON.stringify(jsonPayload, null, 2), {
    contentType: 'application/json; charset=utf-8',
    resumable: false,
  });

  // Save immutable report record in Firestore
  await db.collection('dailyReports').doc(reportId).set(jsonPayload, { merge: false });
  return reportId;
}

/**
 * Automated Daily Report at 22:00 (10:00 PM) via Cloud Scheduler.
 * Adjust `timeZone` to match the store's local timezone before deploying.
 */
export const scheduledDailyReport = onSchedule(
  {
    schedule: '0 22 * * *',
    timeZone: 'Asia/Riyadh',
    retryCount: 2,
  },
  async () => {
    const now = new Date();
    const dateKey = now.toISOString().slice(0, 10);
    await buildDailyReportSnapshot(dateKey, 'system_scheduler', 'الجدولة التلقائية (10:00 م)', true);
  }
);

/**
 * Callable endpoint allowing Abu Assem (admin) to trigger a report generation on demand.
 */
export const generateManualDailyReport = onCall(async (request) => {
  if (!request.auth || !request.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول بحساب موثق.');
  }
  const adminSnap = await db.doc(`admins/${request.auth.uid}`).get();
  if (!adminSnap.exists && request.auth.token.email?.toLowerCase() !== 'bashar66629@gmail.com') {
    throw new HttpsError('permission-denied', 'صلاحية الإدارة مطلوبة.');
  }
  const dateKey = typeof request.data?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(request.data.dateKey)
    ? request.data.dateKey
    : new Date().toISOString().slice(0, 10);
  const reportId = await buildDailyReportSnapshot(
    dateKey,
    request.auth.uid,
    String(request.auth.token.name || request.auth.token.email || 'مدير النظام'),
    false
  );
  return { ok: true, reportId };
});
