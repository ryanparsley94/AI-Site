/** Canonical GBP invoice arithmetic: normalise quantities to 4dp and money to pence. */
export type InvoiceLine = { name: string; quantity: number; unit: string; unitPrice: number; total?: number };

export function calculateInvoiceTotals(items: readonly InvoiceLine[], rate: number) {
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new Error("VAT must be between 0 and 100%.");
  const vatPercent = Math.round(rate * 100) / 100;
  let subtotalPence = 0;
  const lineItems = items.map(item => {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || item.quantity > 1_000_000) throw new Error("Enter a positive, valid quantity on every invoice line.");
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > 10_000_000) throw new Error("Enter a valid non-negative unit price on every invoice line.");
    const qtyUnits = Math.round(item.quantity * 10000);
    if (qtyUnits === 0) throw new Error("Invoice quantities must be at least 0.0001.");
    const unitPence = Math.round((item.unitPrice + Number.EPSILON) * 100);
    const linePence = Number((BigInt(unitPence) * BigInt(qtyUnits) + 5000n) / 10000n);
    subtotalPence += linePence;
    if (subtotalPence > 999999999999) throw new Error("Invoice exceeds the supported value.");
    return { name: item.name.trim(), unit: item.unit.trim(), quantity: qtyUnits / 10000, unitPrice: unitPence / 100, total: linePence / 100 };
  });
  const vatPence = Number((BigInt(subtotalPence) * BigInt(Math.round(vatPercent * 100)) + 5000n) / 10000n);
  const totalPence = subtotalPence + vatPence;
  if (totalPence > 999999999999) throw new Error("Invoice exceeds the supported value.");
  return { lineItems, subtotal: subtotalPence / 100, vatPercent, vatAmount: vatPence / 100, total: totalPence / 100 };
}

export function validateInvoiceLines(items: readonly InvoiceLine[], rate: number) {
  const result = calculateInvoiceTotals(items, rate);
  if (!result.lineItems.length || result.lineItems.some(item => !item.name || !item.unit)) throw new Error("Describe every invoice line and enter a unit.");
  if (result.subtotal <= 0) throw new Error("Add at least one line item with a value.");
  return result;
}
