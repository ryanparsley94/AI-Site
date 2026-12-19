/** Shared manual invoice calculation: round each line to pence before VAT. */
export type ManualInvoiceLine = { name: string; quantity: number; unit: string; unitPrice: number };

export function calculateManualInvoice(lines: readonly ManualInvoiceLine[], vatPercent: number) {
  if (!Number.isFinite(vatPercent) || vatPercent < 0 || vatPercent > 100) {
    throw new Error("Enter a VAT rate between 0 and 100.");
  }
  if (!lines.length) throw new Error("Add at least one invoice line.");
  let subtotalPence = 0;
  const lineItems = lines.map(line => {
    if (!line.name.trim()) throw new Error("Enter a description for every invoice line.");
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1_000_000 ||
        !Number.isFinite(line.unitPrice) || line.unitPrice < 0 || line.unitPrice > 10_000_000) {
      throw new Error("Enter a positive quantity and a valid non-negative unit price.");
    }
    const quantityUnits = Math.round(line.quantity * 10_000);
    const quantity = quantityUnits / 10_000;
    const unitPricePence = Math.round((line.unitPrice + Number.EPSILON) * 100);
    if (quantity <= 0) throw new Error("Invoice quantity is too small.");
    const rawLinePence = quantityUnits * unitPricePence;
    if (!Number.isSafeInteger(rawLinePence)) throw new Error("Invoice line exceeds the supported value.");
    const totalPence = Math.round(rawLinePence / 10_000);
    subtotalPence += totalPence;
    return { ...line, name: line.name.trim(), quantity, unitPrice: unitPricePence / 100, total: totalPence / 100 };
  });
  const rate = Math.round(vatPercent * 100) / 100;
  const vatPence = Math.round(subtotalPence * rate / 100);
  if (!Number.isSafeInteger(subtotalPence) || subtotalPence <= 0 ||
      subtotalPence + vatPence > 999_999_999_999) {
    throw new Error("Invoice total must be positive and within the supported value.");
  }
  return {
    lineItems, subtotal: subtotalPence / 100, vatPercent: rate,
    vatAmount: vatPence / 100, total: (subtotalPence + vatPence) / 100,
  };
}
