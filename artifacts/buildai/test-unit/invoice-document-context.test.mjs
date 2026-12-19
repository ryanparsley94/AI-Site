import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceDocumentContext } from '../src/lib/invoice-document-context.ts';

test('the saved invoice name, linked billing address and job/site are used together', () => {
  assert.deepEqual(invoiceDocumentContext(
    {clientName: 'Saved fictional name'},
    {name: 'Current fictional name', address: '1 Example Road'},
    {id: 42, title: 'Fictional electrical installation', address: '2 Example Lane'},
  ), {
    customerName: 'Saved fictional name', billingAddress: '1 Example Road',
    siteAddress: '2 Example Lane', jobReference: 'JOB-0042 · Fictional electrical installation',
  });
});
test('accepted quote addresses provide a fallback without a job', () => {
  assert.deepEqual(invoiceDocumentContext({}, null, null, {
    customerName: 'Fictional customer', billingAddress: '3 Billing Road', siteAddress: '4 Site Road',
  }), {customerName: 'Fictional customer', billingAddress: '3 Billing Road', siteAddress: '4 Site Road', jobReference: undefined});
});
test('standalone invoices remain downloadable without linked records', () => {
  assert.deepEqual(invoiceDocumentContext({clientName: 'Standalone customer'}), {
    customerName: 'Standalone customer', billingAddress: undefined, siteAddress: undefined, jobReference: undefined,
  });
});
