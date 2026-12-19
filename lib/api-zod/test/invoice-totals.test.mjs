import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateInvoiceTotals, validateInvoiceLines } from '../src/invoice-totals.ts';
const line = (quantity, unitPrice, name = 'Electrical works', total = 999) => ({ name, quantity, unit: 'each', unitPrice, total });
test('normalises all prices and ignores untrusted client totals', () => {
  const result = validateInvoiceLines([line(2, 12.34), line(1.5, 0.05)], 20);
  assert.deepEqual(result.lineItems.map(x => x.total), [24.68, 0.08]);
  assert.deepEqual([result.subtotal, result.vatAmount, result.total], [24.76, 4.95, 29.71]);
});
test('rounds VAT once on the penny subtotal', () => {
  const result = validateInvoiceLines([line(1, 0.03), line(1, 0.03)], 20);
  assert.equal(result.subtotal, 0.06); assert.equal(result.vatAmount, 0.01); assert.equal(result.total, 0.07);
});
test('standard 0% and noninteger rates calculate in pence', () => {
  assert.equal(validateInvoiceLines([line(2, 50)], 0).total, 100);
  assert.equal(validateInvoiceLines([line(2, 50)], 5.25).total, 105.25);
});
test('refuses a priced line without a description', () => assert.throws(() => validateInvoiceLines([line(1, 50, ' ')], 20), /Describe/));
test('refuses empty or unpaid-zero invoices', () => {
  assert.throws(() => validateInvoiceLines([], 20)); assert.throws(() => validateInvoiceLines([line(1, 0)], 20));
});
test('rejects invalid quantities, prices, VAT and overflowing amounts', () => {
  for (const qty of [0, 0.00001, -1, NaN, Infinity]) assert.throws(() => validateInvoiceLines([line(qty, 1)], 20));
  for (const price of [-1, NaN, Infinity]) assert.throws(() => validateInvoiceLines([line(1, price)], 20));
  for (const rate of [-1, 101, NaN, Infinity]) assert.throws(() => validateInvoiceLines([line(1, 1)], rate));
  assert.throws(() => validateInvoiceLines([line(1000000, 10000000)], 20), /supported value/);
});
test('does not change original inputs and allows an empty preview', () => {
  const item = line(1.23456, 2.01, '  Cable  ');
  const result = calculateInvoiceTotals([item], 20);
  assert.equal(result.lineItems[0].quantity, 1.2346);
  assert.equal(result.lineItems[0].name, 'Cable'); assert.equal(item.name, '  Cable  ');
  assert.equal(calculateInvoiceTotals([], 20).total, 0);
});
