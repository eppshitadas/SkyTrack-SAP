// ════════════════════════════════════════════════
// SkyTrack P2P — CDS Data Model
// File: db/schema.cds
// ════════════════════════════════════════════════
namespace skytrack.p2p;
using { cuid, managed } from '@sap/cds/common';

// ── Vendor Master ────────────────────────────────
entity Vendors : cuid, managed {
  code         : String(20) not null;
  name         : String(200) not null;
  gstin        : String(15);
  pan          : String(10);
  email        : String(100);
  phone        : String(20);
  city         : String(100);
  state        : String(100);
  country      : String(3) default 'IND';
  bankAccount  : String(30);
  ifsc         : String(11);
  paymentTerms : String(20) default 'NET30';
  category     : String(50);
  rating       : Decimal(3,2);
  status       : String(20) default 'Active';
}

// ── Cost Centers ─────────────────────────────────
entity CostCenters : cuid, managed {
  code        : String(20) not null;
  description : String(200) not null;
  department  : String(100);
  manager     : String(100);
  budget      : Decimal(15,2);
  fiscalYear  : String(4);
}

// ── Purchase Requisition ─────────────────────────
entity PurchaseRequisitions : cuid, managed {
  prNumber      : String(20);
  title         : String(500) not null;
  requester     : String(200) not null;
  requesterEmail: String(100);
  department    : String(100);
  costCenter    : Association to CostCenters;
  priority      : String(20) default 'Normal';
  status        : String(30) default 'Draft';
  totalAmount   : Decimal(15,2) default 0;
  currency      : String(3) default 'INR';
  requiredDate  : Date;
  justification : String(2000);
  approver      : String(200);
  approvedAt    : Timestamp;
  rejectionReason : String(500);
  items         : Composition of many PRItems on items.pr = $self;
  approvalLog   : Composition of many ApprovalLog on approvalLog.pr = $self;
}

entity PRItems : cuid, managed {
  pr            : Association to PurchaseRequisitions not null;
  lineNo        : Integer;
  description   : String(500) not null;
  quantity      : Decimal(13,3) not null;
  uom           : String(10) default 'EA';
  unitPrice     : Decimal(15,2) default 0;
  totalAmount   : Decimal(15,2) default 0;
  deliveryDate  : Date;
}

entity ApprovalLog : cuid {
  pr        : Association to PurchaseRequisitions;
  action    : String(50);
  actor     : String(200);
  comments  : String(1000);
  timestamp : Timestamp default $now;
  oldStatus : String(30);
  newStatus : String(30);
}

// ── Purchase Order ───────────────────────────────
entity PurchaseOrders : cuid, managed {
  poNumber     : String(20);
  pr           : Association to PurchaseRequisitions;
  vendor       : Association to Vendors not null;
  buyer        : String(200);
  status       : String(30) default 'Draft';
  subtotal     : Decimal(15,2) default 0;
  taxAmount    : Decimal(15,2) default 0;
  grandTotal   : Decimal(15,2) default 0;
  currency     : String(3) default 'INR';
  paymentTerms : String(20) default 'NET30';
  deliveryDate : Date;
  sentAt       : Timestamp;
  notes        : String(2000);
  items        : Composition of many POItems on items.po = $self;
}

entity POItems : cuid, managed {
  po          : Association to PurchaseOrders not null;
  lineNo      : Integer;
  description : String(500) not null;
  quantity    : Decimal(13,3) not null;
  uom         : String(10) default 'EA';
  unitPrice   : Decimal(15,2) not null;
  gstRate     : Decimal(5,2) default 18;
  lineTotal   : Decimal(15,2) default 0;
  deliveredQty: Decimal(13,3) default 0;
}

// ── Goods Receipt ────────────────────────────────
entity GoodsReceipts : cuid, managed {
  grNumber   : String(20);
  po         : Association to PurchaseOrders not null;
  receivedBy : String(200);
  receivedAt : Timestamp default $now;
  status     : String(20) default 'Draft';
  notes      : String(1000);
  items      : Composition of many GRItems on items.gr = $self;
}

entity GRItems : cuid, managed {
  gr           : Association to GoodsReceipts not null;
  poItem       : Association to POItems;
  description  : String(500);
  receivedQty  : Decimal(13,3) not null;
  acceptedQty  : Decimal(13,3);
  rejectedQty  : Decimal(13,3) default 0;
  uom          : String(10);
  condition    : String(30) default 'Good';
}

// ── AP Invoice ───────────────────────────────────
entity Invoices : cuid, managed {
  invoiceNumber  : String(50) not null;
  internalRef    : String(20);
  po             : Association to PurchaseOrders;
  gr             : Association to GoodsReceipts;
  vendor         : Association to Vendors not null;
  invoiceDate    : Date not null;
  dueDate        : Date;
  status         : String(30) default 'Received';
  subtotal       : Decimal(15,2) default 0;
  cgst           : Decimal(15,2) default 0;
  sgst           : Decimal(15,2) default 0;
  igst           : Decimal(15,2) default 0;
  tds            : Decimal(15,2) default 0;
  totalAmount    : Decimal(15,2) default 0;
  paidAmount     : Decimal(15,2) default 0;
  currency       : String(3) default 'INR';
  matchStatus    : String(30) default 'Pending';
  matchedAt      : Timestamp;
  approvedBy     : String(200);
  approvedAt     : Timestamp;
  rejectionReason: String(500);
  notes          : String(1000);
  items          : Composition of many InvoiceItems on items.invoice = $self;
}

entity InvoiceItems : cuid, managed {
  invoice     : Association to Invoices not null;
  description : String(500) not null;
  quantity    : Decimal(13,3) not null;
  uom         : String(10) default 'EA';
  unitPrice   : Decimal(15,2);
  lineTotal   : Decimal(15,2);
  gstRate     : Decimal(5,2);
  gstAmount   : Decimal(15,2);
}

// ── Payments ─────────────────────────────────────
entity Payments : cuid, managed {
  paymentRef    : String(20);
  invoice       : Association to Invoices not null;
  vendor        : Association to Vendors;
  amount        : Decimal(15,2) not null;
  currency      : String(3) default 'INR';
  paymentDate   : Date;
  paymentMethod : String(20);
  bankRef       : String(100);
  status        : String(20) default 'Initiated';
  tdsDeducted   : Decimal(15,2) default 0;
  netPaid       : Decimal(15,2);
  initiatedBy   : String(200);
  processedAt   : Timestamp;
  notes         : String(500);
}
