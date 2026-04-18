// ════════════════════════════════════════════════
// SkyTrack P2P — CAP Service Implementation
// File: srv/p2p-service.js
// ════════════════════════════════════════════════
'use strict';
const cds = require('@sap/cds');
const log = cds.log('p2p');

module.exports = cds.service.impl(async function (srv) {

  const {
    PurchaseRequisitions, PRItems, ApprovalLog,
    PurchaseOrders, POItems,
    GoodsReceipts, GRItems,
    Invoices, InvoiceItems,
    Payments, Vendors
  } = srv.entities;

  // ────────────────────────────────────────────
  // HELPERS
  // ────────────────────────────────────────────

  /** Generate document number: PR-2025-00001 */
  async function nextDocNum(prefix, entity, field) {
    const db   = await cds.connect.to('db');
    const year = new Date().getFullYear();
    const row  = await db.run(
      SELECT.one.from(entity)
        .columns(`max(${field}) as max`)
        .where(`${field} like '${prefix}-${year}-%'`)
    );
    const seq = row?.max ? parseInt(row.max.split('-').pop(), 10) + 1 : 1;
    return `${prefix}-${year}-${String(seq).padStart(5, '0')}`;
  }

  /** Recalculate PR total from its items */
  async function recalcPR(prId) {
    const db    = await cds.connect.to('db');
    const items = await db.run(SELECT.from(PRItems).where({ pr_ID: prId }));
    const total = items.reduce((s, i) => s + (i.totalAmount || 0), 0);
    await db.run(UPDATE(PurchaseRequisitions).set({ totalAmount: total }).where({ ID: prId }));
  }

  /** Recalculate PO subtotal + GST + grand total */
  async function recalcPO(poId) {
    const db    = await cds.connect.to('db');
    const items = await db.run(SELECT.from(POItems).where({ po_ID: poId }));
    let sub = 0, tax = 0;
    for (const item of items) {
      const net  = item.quantity * item.unitPrice;
      const gst  = net * ((item.gstRate || 18) / 100);
      const line = net + gst;
      sub += net; tax += gst;
      await db.run(UPDATE(POItems).set({ lineTotal: line }).where({ ID: item.ID }));
    }
    await db.run(UPDATE(PurchaseOrders)
      .set({ subtotal: sub, taxAmount: tax, grandTotal: sub + tax })
      .where({ ID: poId }));
  }

  /** Append approval log entry */
  async function logAction(prId, action, actor, comments, oldStatus, newStatus) {
    const db = await cds.connect.to('db');
    await db.run(INSERT.into(ApprovalLog).entries({
      pr_ID: prId, action, actor, comments: comments || '',
      oldStatus, newStatus, timestamp: new Date()
    }));
  }

  // ────────────────────────────────────────────
  // PURCHASE REQUISITION HOOKS
  // ────────────────────────────────────────────

  srv.before('CREATE', PurchaseRequisitions, async req => {
    req.data.prNumber  = await nextDocNum('PR', PurchaseRequisitions, 'prNumber');
    req.data.status    = req.data.status || 'Draft';
    req.data.requester = req.data.requester || req.user?.id || 'SYSTEM';
    log.info('Creating PR:', req.data.prNumber);
  });

  srv.after('CREATE', PRItems, async result => {
    if (!result?.pr_ID) return;
    const db = await cds.connect.to('db');
    const total = (result.quantity || 0) * (result.unitPrice || 0);
    await db.run(UPDATE(PRItems).set({ totalAmount: total }).where({ ID: result.ID }));
    await recalcPR(result.pr_ID);
  });

  srv.after('UPDATE', PRItems, async result => {
    if (result?.pr_ID) await recalcPR(result.pr_ID);
  });

  // Action: submit
  srv.on('submit', PurchaseRequisitions, async req => {
    const db = await cds.connect.to('db');
    const pr = await db.run(SELECT.one.from(PurchaseRequisitions).where({ ID: req.params[0].ID }));
    if (!pr) return req.error(404, 'PR not found');
    if (!['Draft', 'Recalled'].includes(pr.status))
      return req.error(400, `Cannot submit PR in status: ${pr.status}`);
    await db.run(UPDATE(PurchaseRequisitions).set({ status: 'Submitted' }).where({ ID: pr.ID }));
    await logAction(pr.ID, 'Submitted', req.user?.id, req.data.comments, pr.status, 'Submitted');
    log.info('PR submitted:', pr.prNumber);
    return { ...pr, status: 'Submitted' };
  });

  // Action: approve
  srv.on('approve', PurchaseRequisitions, async req => {
    const db = await cds.connect.to('db');
    const pr = await db.run(SELECT.one.from(PurchaseRequisitions).where({ ID: req.params[0].ID }));
    if (!pr) return req.error(404, 'PR not found');
    if (!['Submitted', 'UnderReview'].includes(pr.status))
      return req.error(400, `PR must be Submitted to approve. Current: ${pr.status}`);
    await db.run(UPDATE(PurchaseRequisitions)
      .set({ status: 'Approved', approver: req.user?.id, approvedAt: new Date() })
      .where({ ID: pr.ID }));
    await logAction(pr.ID, 'Approved', req.user?.id, req.data.comments, pr.status, 'Approved');
    return { ...pr, status: 'Approved' };
  });

  // Action: reject
  srv.on('reject', PurchaseRequisitions, async req => {
    const db = await cds.connect.to('db');
    const pr = await db.run(SELECT.one.from(PurchaseRequisitions).where({ ID: req.params[0].ID }));
    if (!pr) return req.error(404, 'PR not found');
    await db.run(UPDATE(PurchaseRequisitions)
      .set({ status: 'Rejected', rejectionReason: req.data.reason || 'No reason given' })
      .where({ ID: pr.ID }));
    await logAction(pr.ID, 'Rejected', req.user?.id, req.data.reason, pr.status, 'Rejected');
    return { ...pr, status: 'Rejected' };
  });

  // ────────────────────────────────────────────
  // PURCHASE ORDER HOOKS
  // ────────────────────────────────────────────

  srv.before('CREATE', PurchaseOrders, async req => {
    req.data.poNumber    = await nextDocNum('PO', PurchaseOrders, 'poNumber');
    req.data.status      = req.data.status || 'Draft';
    req.data.buyer       = req.user?.id || 'BUYER';
    req.data.paymentTerms = req.data.paymentTerms || 'NET30';
  });

  srv.after('CREATE', POItems, async result => {
    if (result?.po_ID) await recalcPO(result.po_ID);
  });

  srv.after('UPDATE', POItems, async result => {
    if (result?.po_ID) await recalcPO(result.po_ID);
  });

  // Action: send to vendor
  srv.on('send', PurchaseOrders, async req => {
    const db = await cds.connect.to('db');
    const po = await db.run(SELECT.one.from(PurchaseOrders).where({ ID: req.params[0].ID }));
    if (!po) return req.error(404, 'PO not found');
    if (po.status !== 'Draft') return req.error(400, `PO already sent (${po.status})`);
    await db.run(UPDATE(PurchaseOrders)
      .set({ status: 'Sent', sentAt: new Date() })
      .where({ ID: po.ID }));
    return { ...po, status: 'Sent' };
  });

  // Action: create PO from approved PR
  srv.on('createFromPR', PurchaseOrders, async req => {
    const db  = await cds.connect.to('db');
    const pr  = await db.run(SELECT.one.from(PurchaseRequisitions).where({ ID: req.data.prId }));
    if (!pr)              return req.error(404, 'PR not found');
    if (pr.status !== 'Approved') return req.error(400, 'PR must be Approved to create PO');

    const poNumber = await nextDocNum('PO', PurchaseOrders, 'poNumber');
    const po       = await db.run(INSERT.into(PurchaseOrders).entries({
      poNumber, pr_ID: pr.ID, buyer: req.user?.id || 'BUYER',
      status: 'Draft', currency: 'INR', paymentTerms: 'NET30'
    }));

    // Copy PR items → PO items
    const prItems = await db.run(SELECT.from(PRItems).where({ pr_ID: pr.ID }));
    let seq = 1;
    for (const item of prItems) {
      await db.run(INSERT.into(POItems).entries({
        po_ID: po.ID, lineNo: seq++,
        description: item.description,
        quantity: item.quantity, uom: item.uom || 'EA',
        unitPrice: item.unitPrice || 0, gstRate: 18,
        deliveryDate: item.deliveryDate
      }));
    }

    await recalcPO(po.ID);
    await db.run(UPDATE(PurchaseRequisitions).set({ status: 'POCreated' }).where({ ID: pr.ID }));
    log.info('PO created from PR:', pr.prNumber, '->', poNumber);
    return po;
  });

  // ────────────────────────────────────────────
  // GOODS RECEIPT HOOKS
  // ────────────────────────────────────────────

  srv.before('CREATE', GoodsReceipts, async req => {
    req.data.grNumber    = await nextDocNum('GR', GoodsReceipts, 'grNumber');
    req.data.receivedBy  = req.user?.id || 'STORE';
    req.data.receivedAt  = new Date();
    req.data.status      = 'Draft';
  });

  // Action: post GR
  srv.on('post', GoodsReceipts, async req => {
    const db      = await cds.connect.to('db');
    const gr      = await db.run(SELECT.one.from(GoodsReceipts).where({ ID: req.params[0].ID }));
    if (!gr)   return req.error(404, 'GR not found');

    const grItems = await db.run(SELECT.from(GRItems).where({ gr_ID: gr.ID }));

    for (const gi of grItems) {
      if (gi.poItem_ID) {
        const pi = await db.run(SELECT.one.from(POItems).where({ ID: gi.poItem_ID }));
        if (pi) {
          await db.run(UPDATE(POItems)
            .set({ deliveredQty: (pi.deliveredQty || 0) + gi.receivedQty })
            .where({ ID: pi.ID }));
        }
      }
    }

    await db.run(UPDATE(GoodsReceipts).set({ status: 'Posted' }).where({ ID: gr.ID }));

    // Update PO status
    const allPOItems = await db.run(SELECT.from(POItems).where({ po_ID: gr.po_ID }));
    const fullyDelivered = allPOItems.every(i => (i.deliveredQty || 0) >= i.quantity);
    await db.run(UPDATE(PurchaseOrders)
      .set({ status: fullyDelivered ? 'Delivered' : 'PartialDelivery' })
      .where({ ID: gr.po_ID }));

    return { ...gr, status: 'Posted' };
  });

  // ────────────────────────────────────────────
  // INVOICE — 3-WAY MATCH
  // ────────────────────────────────────────────

  srv.before('CREATE', Invoices, async req => {
    req.data.internalRef = await nextDocNum('INV', Invoices, 'internalRef');
    req.data.status      = 'Received';
    req.data.matchStatus = 'Pending';
  });

  // Action: run 3-way match
  srv.on('runThreeWayMatch', Invoices, async req => {
    const db      = await cds.connect.to('db');
    const inv     = await db.run(SELECT.one.from(Invoices).where({ ID: req.params[0].ID }));
    if (!inv) return req.error(404, 'Invoice not found');

    const po      = inv.po_ID ? await db.run(SELECT.one.from(PurchaseOrders).where({ ID: inv.po_ID })) : null;
    const gr      = inv.gr_ID ? await db.run(SELECT.one.from(GoodsReceipts).where({ ID: inv.gr_ID })) : null;
    const issues  = [];

    if (!po) issues.push('No linked Purchase Order');
    else {
      const priceDiff = Math.abs((inv.totalAmount - po.grandTotal) / (po.grandTotal || 1));
      if (priceDiff > 0.02) issues.push(`Price variance ${(priceDiff * 100).toFixed(1)}% exceeds 2% tolerance`);
    }

    if (!gr)                   issues.push('No Goods Receipt posted');
    else if (gr.status !== 'Posted') issues.push(`GR status is ${gr.status}, not Posted`);

    const matched    = issues.length === 0;
    const matchStatus = matched ? 'Matched' : 'Discrepancy';
    const newStatus   = matched ? 'ThreeWayMatched' : 'UnderReview';

    await db.run(UPDATE(Invoices)
      .set({ matchStatus, status: newStatus,
             matchedAt: new Date(),
             notes: matched ? '3-Way match passed.' : `Issues: ${issues.join('; ')}` })
      .where({ ID: inv.ID }));

    return { ...inv, matchStatus, status: newStatus };
  });

  // Action: approve invoice for payment
  srv.on('approve', Invoices, async req => {
    const db  = await cds.connect.to('db');
    const inv = await db.run(SELECT.one.from(Invoices).where({ ID: req.params[0].ID }));
    if (!inv) return req.error(404, 'Invoice not found');
    if (inv.matchStatus !== 'Matched') return req.error(400, 'Invoice must be 3-way matched first');
    await db.run(UPDATE(Invoices)
      .set({ status: 'Approved', approvedBy: req.user?.id, approvedAt: new Date() })
      .where({ ID: inv.ID }));
    return { ...inv, status: 'Approved' };
  });

  srv.on('reject', Invoices, async req => {
    const db  = await cds.connect.to('db');
    const inv = await db.run(SELECT.one.from(Invoices).where({ ID: req.params[0].ID }));
    if (!inv) return req.error(404, 'Invoice not found');
    await db.run(UPDATE(Invoices)
      .set({ status: 'Rejected', rejectionReason: req.data.reason })
      .where({ ID: inv.ID }));
    return { ...inv, status: 'Rejected' };
  });

  // ────────────────────────────────────────────
  // PAYMENTS
  // ────────────────────────────────────────────

  srv.before('CREATE', Payments, async req => {
    req.data.paymentRef  = await nextDocNum('PAY', Payments, 'paymentRef');
    req.data.status      = 'Initiated';
    req.data.initiatedBy = req.user?.id || 'FINANCE';
    req.data.netPaid     = (req.data.amount || 0) - (req.data.tdsDeducted || 0);
  });

  // Action: process payment (calls bank API / simulated)
  srv.on('process', Payments, async req => {
    const db  = await cds.connect.to('db');
    const pay = await db.run(SELECT.one.from(Payments).where({ ID: req.params[0].ID }));
    if (!pay) return req.error(404, 'Payment not found');

    // Simulate UTR generation (replace with real bank API call)
    const utr = `UTR${Date.now()}${Math.floor(Math.random() * 9999)}`;

    await db.run(UPDATE(Payments)
      .set({ status: 'Completed', bankRef: utr, processedAt: new Date() })
      .where({ ID: pay.ID }));

    // Update invoice paid amount
    if (pay.invoice_ID) {
      const inv    = await db.run(SELECT.one.from(Invoices).where({ ID: pay.invoice_ID }));
      if (inv) {
        const newPaid = (inv.paidAmount || 0) + pay.amount;
        const isPaid  = newPaid >= inv.totalAmount;
        await db.run(UPDATE(Invoices)
          .set({ paidAmount: newPaid, status: isPaid ? 'Paid' : 'ScheduledForPayment' })
          .where({ ID: inv.ID }));
        // Close PO if fully paid
        if (isPaid && inv.po_ID) {
          await db.run(UPDATE(PurchaseOrders).set({ status: 'Closed' }).where({ ID: inv.po_ID }));
        }
      }
    }

    log.info('Payment processed:', pay.paymentRef, '| UTR:', utr);
    return { ...pay, status: 'Completed', bankRef: utr };
  });

  // ────────────────────────────────────────────
  // ANALYTICS FUNCTIONS
  // ────────────────────────────────────────────

  srv.on('getDashboardKPIs', async () => {
    const db   = await cds.connect.to('db');
    const now  = new Date();
    const som  = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const soy  = new Date(now.getFullYear(), 0, 1).toISOString();

    const [prCount]       = await db.run(SELECT.one.from(PurchaseRequisitions).columns('count(1) as c'));
    const [pendingAppr]   = await db.run(SELECT.one.from(PurchaseRequisitions).columns('count(1) as c').where({ status: { in: ['Submitted', 'UnderReview'] } }));
    const [openPOs]       = await db.run(SELECT.one.from(PurchaseOrders).columns('count(1) as c').where({ status: { in: ['Draft', 'Sent', 'Acknowledged', 'PartialDelivery'] } }));
    const [pendingInvs]   = await db.run(SELECT.one.from(Invoices).columns('count(1) as c').where({ status: { in: ['Received', 'UnderReview', 'ThreeWayMatched', 'Approved'] } }));
    const [spendMTD]      = await db.run(SELECT.one.from(PurchaseOrders).columns('sum(grandTotal) as s').where(`status != 'Cancelled' and createdAt >= '${som}'`));
    const [spendYTD]      = await db.run(SELECT.one.from(PurchaseOrders).columns('sum(grandTotal) as s').where(`status != 'Cancelled' and createdAt >= '${soy}'`));
    const [overdue]       = await db.run(SELECT.one.from(Invoices).columns('count(1) as c').where(`status = 'Approved' and dueDate < '${now.toISOString()}'`));
    const [totalInvs]     = await db.run(SELECT.one.from(Invoices).columns('count(1) as c'));
    const [matchedInvs]   = await db.run(SELECT.one.from(Invoices).columns('count(1) as c').where({ matchStatus: 'Matched' }));

    const matchRate = totalInvs?.c > 0 ? Math.round((matchedInvs?.c / totalInvs?.c) * 100) : 0;

    return {
      totalPRs:         prCount?.c || 0,
      pendingApprovals: pendingAppr?.c || 0,
      openPOs:          openPOs?.c || 0,
      pendingInvoices:  pendingInvs?.c || 0,
      spendMTD:         spendMTD?.s || 0,
      spendYTD:         spendYTD?.s || 0,
      matchRate,
      overduePayments:  overdue?.c || 0
    };
  });

  srv.on('getSpendByVendor', async () => {
    const db = await cds.connect.to('db');
    return db.run(
      SELECT.from(PurchaseOrders)
        .join(Vendors).on('PurchaseOrders.vendor_ID = Vendors.ID')
        .columns('Vendors.name as vendorName', 'sum(PurchaseOrders.grandTotal) as totalSpend', 'count(1) as poCount')
        .where(`PurchaseOrders.status != 'Cancelled'`)
        .groupBy('Vendors.name')
        .orderBy('totalSpend desc')
        .limit(10)
    );
  });

  // Error handler
  srv.on('error', (err, req) => {
    log.error(`[${req.event}]`, err.message);
  });

});
