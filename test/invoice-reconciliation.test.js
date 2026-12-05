'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

// Mirrors the order-line shape created by routes/orders.js. In particular,
// that route stores HSN but does not store gstRate on each line.
function makeStoredOrder(items, coupon) {
  const totals = pricing.computeTotals(items, coupon || '');
  return {
    id: 1001,
    date: '05/12/2026',
    customer: 'In-memory characterization customer',
    paymentMode: 'cash',
    status: 'completed',
    items: items.map(function (item) {
      return {
        id: item.id,
        sku: item.sku,
        name: item.name,
        hsn: item.hsn,
        price: item.price,
        qty: item.qty
      };
    }),
    coupon: coupon || '',
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  };
}

test('18% HSN order without a coupon reconciles when gstRate is absent', function () {
  const order = makeStoredOrder([
    { id: 1, sku: 'TEA-1', name: 'Tea', hsn: '0902', price: 200, qty: 3 }
  ]);

  const invoiceFigures = invoice.computeInvoiceFigures(order);
  const reconciliation = reports.getGstReconciliation({ orders: [order] });

  assert.equal(order.tax, 108);
  assert.equal(order.total, 708);
  assert.equal(invoiceFigures.tax, 108);
  assert.equal(invoiceFigures.total, 708);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.rows[0].matched, true);
});

test('invoice uses the HSN 1006 slab and applies SAVE10 before GST', function () {
  const order = makeStoredOrder([
    { id: 1, sku: 'RICE-1', name: 'Rice', hsn: '1006', price: 200, qty: 3 }
  ], 'SAVE10');

  const invoiceFigures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { discount: order.discount, tax: order.tax, total: order.total },
    { discount: 60, tax: 27, total: 567 }
  );
  assert.deepEqual(
    {
      rowGstPercent: invoiceFigures.rows[0].gstPercent,
      discount: invoiceFigures.discount,
      tax: invoiceFigures.tax,
      cgst: invoiceFigures.cgst,
      sgst: invoiceFigures.sgst,
      total: invoiceFigures.total
    },
    {
      rowGstPercent: 5,
      discount: 60,
      tax: 27,
      cgst: 13.5,
      sgst: 13.5,
      total: 567
    }
  );
});

test('invoice enforces the SAVE10 cap and taxes the discounted taxable amount', function () {
  const order = makeStoredOrder([
    { id: 1, sku: 'RICE-1', name: 'Rice', hsn: '1006', price: 1000, qty: 2 }
  ], 'SAVE10');

  const invoiceFigures = invoice.computeInvoiceFigures(order);

  assert.equal(order.discount, 150);
  assert.equal(order.tax, 92.5);
  assert.equal(order.total, 1942.5);
  assert.equal(invoiceFigures.discount, 150);
  assert.equal(invoiceFigures.tax, 92.5);
  assert.equal(invoiceFigures.total, 1942.5);
});

test('GST reconciliation reports no delta when invoice uses billed pricing figures', function () {
  const order = makeStoredOrder([
    { id: 1, sku: 'RICE-1', name: 'Rice', hsn: '1006', price: 200, qty: 3 }
  ], 'SAVE10');

  const reconciliation = reports.getGstReconciliation({ orders: [order] });

  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.totalDelta, 0);
  assert.deepEqual(
    {
      ledgerTax: reconciliation.rows[0].ledgerTax,
      invoiceTax: reconciliation.rows[0].invoiceTax,
      ledgerTotal: reconciliation.rows[0].ledgerTotal,
      invoiceTotal: reconciliation.rows[0].invoiceTotal,
      delta: reconciliation.rows[0].delta,
      matched: reconciliation.rows[0].matched
    },
    {
      ledgerTax: 27,
      invoiceTax: 27,
      ledgerTotal: 567,
      invoiceTotal: 567,
      delta: 0,
      matched: true
    }
  );
});

test('invoice tax and total match the billed HSN 1006 order', function () {
  const order = makeStoredOrder([
    { id: 1, sku: 'RICE-1', name: 'Rice', hsn: '1006', price: 640, qty: 2 }
  ], 'SAVE10');

  const invoiceFigures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    {
      discount: invoiceFigures.discount,
      gstPercent: invoiceFigures.rows[0].gstPercent,
      lineTax: invoiceFigures.rows[0].lineTax,
      tax: invoiceFigures.tax,
      cgst: invoiceFigures.cgst,
      sgst: invoiceFigures.sgst,
      total: invoiceFigures.total
    },
    {
      discount: order.discount,
      gstPercent: 5,
      lineTax: 57.6,
      tax: order.tax,
      cgst: 28.8,
      sgst: 28.8,
      total: order.total
    }
  );
});
