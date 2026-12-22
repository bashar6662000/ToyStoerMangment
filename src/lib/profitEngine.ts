import { PartnerKey, ProfitRates, ProfitRuleSnapshot, SaleItem, Expense, Settlement, SalesReturn } from '../types/store';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface CalculatedProfit {
  lineTotal: number;
  lineCost: number;
  lineProfit: number;
  basharShare: number;
  abuAssemProductShare: number;
  storeShare: number;
  abuAssemTotalShare: number;
}

export const DEFAULT_BASHAR_OWNER_RATES: ProfitRates = {
  basharPercent: 33.33,
  abuAssemProductPercent: 33.33,
  storePercent: 33.34,
};

export const DEFAULT_RAGHED_OWNER_RATES: ProfitRates = {
  basharPercent: 0,
  abuAssemProductPercent: 50,
  storePercent: 50,
};

/**
 * Selects the applicable profit-sharing rates strictly based on the product owner.
 * - Bashar's toy: 1/3 Bashar, 1/3 Raghed, 1/3 Store (by default).
 * - Raghed's toy: 0% Bashar, 50% Raghed, 50% Store (by default).
 */
export function getRatesForOwner(
  ownerPartnerKey: PartnerKey,
  settings: { profitRates: ProfitRates; raghedOwnerRates?: ProfitRates }
): ProfitRates {
  if (ownerPartnerKey === 'abu_assem') {
    return settings.raghedOwnerRates || DEFAULT_RAGHED_OWNER_RATES;
  }
  return settings.profitRates || DEFAULT_BASHAR_OWNER_RATES;
}

/**
 * Pure profit-sharing calculation engine.
 * Separates COGS (unitCost * quantity) from revenue (unitSellPrice * quantity - discountAmount)
 * and splits net profit strictly using the active owner-based or snapshotted ProfitRates.
 * Uses exact division by 3 when rates represent equal thirds (33.33 / 33.33 / 33.34).
 */
export function calculateProfitSplit(
  unitSellPrice: number,
  unitCost: number,
  quantity: number,
  discountAmount: number,
  rates: ProfitRates | ProfitRuleSnapshot
): CalculatedProfit {
  const safeQty = Math.max(0, quantity);
  const subtotal = round2(unitSellPrice * safeQty);
  const safeDiscount = Math.min(Math.max(0, round2(discountAmount)), subtotal);
  const lineTotal = round2(subtotal - safeDiscount);
  const lineCost = round2(Math.max(0, unitCost) * safeQty);
  const lineProfit = round2(lineTotal - lineCost);

  const isExactThirds =
    Math.abs(rates.basharPercent - 33.33) < 0.02 &&
    Math.abs(rates.abuAssemProductPercent - 33.33) < 0.02 &&
    Math.abs(rates.storePercent - 33.34) < 0.02;

  const basharShare = isExactThirds
    ? round2(lineProfit / 3)
    : round2(lineProfit * (rates.basharPercent / 100));
  const abuAssemProductShare = isExactThirds
    ? round2(lineProfit / 3)
    : round2(lineProfit * (rates.abuAssemProductPercent / 100));
  // Absorb any 0.01 rounding residual into storeShare so sum === lineProfit strictly
  const storeShare = round2(lineProfit - basharShare - abuAssemProductShare);
  const abuAssemTotalShare = round2(abuAssemProductShare + storeShare);

  return {
    lineTotal,
    lineCost,
    lineProfit,
    basharShare,
    abuAssemProductShare,
    storeShare,
    abuAssemTotalShare,
  };
}

/**
 * Calculate proportional reversal for a returned quantity using the ORIGINAL saleItem snapshot.
 * Never recalculates historical returns using current product price or current profit rates.
 */
export function calculateReturnReversal(item: SaleItem, returnQty: number) {
  if (item.quantity <= 0 || returnQty <= 0) {
    return {
      refundAmount: 0,
      costReversed: 0,
      profitReversed: 0,
      basharShareReversed: 0,
      abuAssemProductShareReversed: 0,
      storeShareReversed: 0,
    };
  }
  const ratio = Math.min(returnQty, item.quantity - item.returnedQuantity) / item.quantity;
  const refundAmount = round2(item.lineTotal * ratio);
  const costReversed = round2(item.lineCost * ratio);
  const profitReversed = round2(item.lineProfit * ratio);
  const basharShareReversed = round2(item.basharShare * ratio);
  const abuAssemProductShareReversed = round2(item.abuAssemProductShare * ratio);
  const storeShareReversed = round2(profitReversed - basharShareReversed - abuAssemProductShareReversed);

  return {
    refundAmount,
    costReversed,
    profitReversed,
    basharShareReversed,
    abuAssemProductShareReversed,
    storeShareReversed,
  };
}

export interface PartnerAccountSummary {
  partnerKey: PartnerKey;
  soldByPartnerTotal: number; // Sales executed by this partner (any product owner)
  soldByPartnerUnits: number;
  ownedProductsSalesTotal: number; // Sales of products owned by this partner (any seller)
  ownedProductsUnits: number;
  ownedProductsProfit: number;
  productProfitShare: number;
  storeProfitShare: number;
  totalProfitShare: number;
  borneExpenses: number;
  paidInToStore: number; // Payments received from partner
  paidOutToPartner: number; // Payouts / profit withdrawals / refunds received
  netDuesRemaining: number;
}

/**
 * Reconcile partner financial accounts accurately from immutable active saleItems, returns, expenses, and settlements.
 * Never confuses sellerPartnerKey with ownerPartnerKey.
 */
export function computePartnerSummaries(
  saleItems: SaleItem[],
  returns: SalesReturn[],
  expenses: Expense[],
  settlements: Settlement[]
): { bashar: PartnerAccountSummary; abuAssem: PartnerAccountSummary; storeExpenses: number } {
  const init = (partnerKey: PartnerKey): PartnerAccountSummary => ({
    partnerKey,
    soldByPartnerTotal: 0,
    soldByPartnerUnits: 0,
    ownedProductsSalesTotal: 0,
    ownedProductsUnits: 0,
    ownedProductsProfit: 0,
    productProfitShare: 0,
    storeProfitShare: 0,
    totalProfitShare: 0,
    borneExpenses: 0,
    paidInToStore: 0,
    paidOutToPartner: 0,
    netDuesRemaining: 0,
  });

  const bashar = init('bashar');
  const abuAssem = init('abu_assem');
  let storeExpenses = 0;

  for (const item of saleItems) {
    const activeQty = Math.max(0, item.quantity - item.returnedQuantity);
    if (activeQty <= 0) continue;
    const ratio = item.quantity > 0 ? activeQty / item.quantity : 0;

    const lineTotal = round2(item.lineTotal * ratio);
    const lineProfit = round2(item.lineProfit * ratio);
    const bShare = round2(item.basharShare * ratio);
    const aaProd = round2(item.abuAssemProductShare * ratio);
    const stShare = round2(item.storeShare * ratio);

    // By seller
    const sellerTarget = item.sellerPartnerKey === 'bashar' ? bashar : abuAssem;
    sellerTarget.soldByPartnerTotal = round2(sellerTarget.soldByPartnerTotal + lineTotal);
    sellerTarget.soldByPartnerUnits += activeQty;

    // By product owner
    const ownerTarget = item.ownerPartnerKey === 'bashar' ? bashar : abuAssem;
    ownerTarget.ownedProductsSalesTotal = round2(ownerTarget.ownedProductsSalesTotal + lineTotal);
    ownerTarget.ownedProductsUnits += activeQty;
    ownerTarget.ownedProductsProfit = round2(ownerTarget.ownedProductsProfit + lineProfit);

    // By profit share beneficiary
    bashar.productProfitShare = round2(bashar.productProfitShare + bShare);
    abuAssem.productProfitShare = round2(abuAssem.productProfitShare + aaProd);
    abuAssem.storeProfitShare = round2(abuAssem.storeProfitShare + stShare);
  }

  // Note: returns are already reflected via item.returnedQuantity ratio above,
  // ensuring ZERO double-reversal of returns!
  void returns;

  for (const exp of expenses) {
    if (exp.borneBy === 'bashar') {
      bashar.borneExpenses = round2(bashar.borneExpenses + exp.amount);
    } else if (exp.borneBy === 'abu_assem') {
      abuAssem.borneExpenses = round2(abuAssem.borneExpenses + exp.amount);
    } else if (exp.borneBy === 'shared') {
      const half = round2(exp.amount / 2);
      bashar.borneExpenses = round2(bashar.borneExpenses + half);
      abuAssem.borneExpenses = round2(abuAssem.borneExpenses + round2(exp.amount - half));
    } else {
      storeExpenses = round2(storeExpenses + exp.amount);
    }
  }

  for (const s of settlements) {
    if (s.status !== 'approved') continue;
    const target = s.partnerKey === 'bashar' ? bashar : abuAssem;
    if (s.direction === 'in_to_store') {
      target.paidInToStore = round2(target.paidInToStore + s.amount);
    } else {
      target.paidOutToPartner = round2(target.paidOutToPartner + s.amount);
    }
  }

  bashar.totalProfitShare = bashar.productProfitShare;
  abuAssem.totalProfitShare = round2(abuAssem.productProfitShare + abuAssem.storeProfitShare);

  // Store-level expenses reduce store share first (Abu Assem's store side)
  bashar.netDuesRemaining = round2(
    bashar.totalProfitShare - bashar.borneExpenses + bashar.paidInToStore - bashar.paidOutToPartner
  );
  abuAssem.netDuesRemaining = round2(
    abuAssem.totalProfitShare - abuAssem.borneExpenses - storeExpenses + abuAssem.paidInToStore - abuAssem.paidOutToPartner
  );

  return { bashar, abuAssem, storeExpenses };
}
