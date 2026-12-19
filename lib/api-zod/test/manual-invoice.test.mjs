import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateManualInvoice } from '../src/manual-invoice.ts';

const line = (name, quantity, unitPrice) => ({name, quantity, unitPrice, unit:'each'});

test('rounds each saved line before subtotal and VAT', () => {
  const invoice = calculateManualInvoice([line('Fitting', 1.5, 25.55), line('Labour', 2, 50)], 20);
  assert.deepEqual(invoice.lineItems.map(x => x.total), [38.33, 100]);
  assert.equal(invoice.subtotal, 138.33);
  assert.equal(invoice.vatAmount, 27.67);
  assert.equal(invoice.total, 166);
});
test('zero VAT is retained', () => {
  assert.equal(calculateManualInvoice([line('Work', 1, 100)], 0).total, 100);
});
test('priced blank line cannot disappear from the invoice', () => {
  assert.throws(() => calculateManualInvoice([line(' ', 1, 100)], 20), /description/);
});
test('rejects invalid quantities, prices, VAT and totals', () => {
  for (const invalid of [line('Work', 0, 10), line('Work', -1, 10), line('Work', 1, -1), line('Work', Infinity, 10)])
    assert.throws(() => calculateManualInvoice([invalid], 20));
  assert.throws(() => calculateManualInvoice([line('Work', 1, 10)], 101));
  assert.throws(() => calculateManualInvoice([line('Work', 1, 0)], 20));
  assert.throws(() => calculateManualInvoice([], 20));
});
test('preserves zero-priced described lines and trims description', () => {
  const result = calculateManualInvoice([line(' Work ', 1, 10), line('Included', 1, 0)], 20);
  assert.equal(result.lineItems[0].name, 'Work');
  assert.equal(result.lineItems[1].total, 0);
});
