// ════════════════════════════════════════════════
// SkyTrack P2P — CAP Service (OData V4)
// File: srv/p2p-service.cds
// ════════════════════════════════════════════════
using { skytrack.p2p as db } from '../db/schema';

@path: '/api/p2p'
@requires: 'authenticated-user'
service P2PService {

  // ── Master Data (read-only) ──────────────────
  @readonly entity Vendors       as projection on db.Vendors;
  @readonly entity CostCenters   as projection on db.CostCenters;

  // ── Purchase Requisitions ────────────────────
  @(restrict:[
    { grant:['READ','WRITE'], to:'Requester' },
    { grant:['READ'],         to:'Approver'  },
    { grant:['READ','WRITE'], to:'Admin'     }
  ])
  entity PurchaseRequisitions as projection on db.PurchaseRequisitions
    actions {
      @(restrict:[{to:'Requester'}])
      action submit(comments: String)  returns PurchaseRequisitions;

      @(restrict:[{to:'Approver'}])
      action approve(comments: String) returns PurchaseRequisitions;

      @(restrict:[{to:'Approver'}])
      action reject(reason: String)    returns PurchaseRequisitions;
    };

  entity PRItems     as projection on db.PRItems;
  entity ApprovalLog as projection on db.ApprovalLog;

  // ── Purchase Orders ──────────────────────────
  @(restrict:[
    { grant:['READ','WRITE'], to:'Buyer' },
    { grant:['READ'],         to:'Requester' },
    { grant:['READ','WRITE'], to:'Admin' }
  ])
  entity PurchaseOrders as projection on db.PurchaseOrders
    actions {
      @(restrict:[{to:'Buyer'}])
      action send()                    returns PurchaseOrders;

      @(restrict:[{to:'Buyer'}])
      action createFromPR(prId: UUID)  returns PurchaseOrders;
    };

  entity POItems as projection on db.POItems;

  // ── Goods Receipts ───────────────────────────
  @(restrict:[
    { grant:['READ','WRITE'], to:'Buyer' },
    { grant:['READ','WRITE'], to:'Admin' }
  ])
  entity GoodsReceipts as projection on db.GoodsReceipts
    actions {
      @(restrict:[{to:'Buyer'}])
      action post() returns GoodsReceipts;
    };

  entity GRItems as projection on db.GRItems;

  // ── Invoices ─────────────────────────────────
  @(restrict:[
    { grant:['READ','WRITE'], to:'FinanceController' },
    { grant:['READ'],         to:'Buyer' },
    { grant:['READ','WRITE'], to:'Admin' }
  ])
  entity Invoices as projection on db.Invoices
    actions {
      @(restrict:[{to:'FinanceController'}])
      action runThreeWayMatch()           returns Invoices;

      @(restrict:[{to:'FinanceController'}])
      action approve()                    returns Invoices;

      @(restrict:[{to:'FinanceController'}])
      action reject(reason: String)       returns Invoices;
    };

  entity InvoiceItems as projection on db.InvoiceItems;

  // ── Payments ─────────────────────────────────
  @(restrict:[
    { grant:['READ','WRITE'], to:'FinanceController' },
    { grant:['READ','WRITE'], to:'Admin' }
  ])
  entity Payments as projection on db.Payments
    actions {
      @(restrict:[{to:'FinanceController'}])
      action process() returns Payments;
    };

  // ── Analytics Functions ──────────────────────
  function getDashboardKPIs() returns {
    totalPRs: Integer; pendingApprovals: Integer;
    openPOs: Integer; pendingInvoices: Integer;
    spendMTD: Decimal; spendYTD: Decimal;
    matchRate: Decimal; overduePayments: Integer;
  };

  function getSpendByVendor() returns array of {
    vendorName: String; totalSpend: Decimal; poCount: Integer;
  };
}
