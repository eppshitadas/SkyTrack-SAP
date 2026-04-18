# SkyTrack India — P2P on SAP BTP
### Procure-to-Pay · CAP · HANA Cloud · XSUAA · OData V4

---

## What's Included

| File | Purpose |
|---|---|
| `SkyTrack_India.html` | Complete frontend — flights + P2P, works offline |
| `mta.yaml` | BTP Multi-Target Application descriptor |
| `.config/xs-security.json` | XSUAA roles and scopes |
| `db/schema.cds` | HANA Cloud data model (12 entities) |
| `db/package.json` | HDI deployer dependency |
| `srv/p2p-service.cds` | OData V4 service with role-based access |
| `srv/p2p-service.js` | CAP handlers — all P2P business logic |
| `srv/server.js` | Express bootstrap + XSUAA middleware |
| `srv/package.json` | CAP/Node.js dependencies |
| `app/xs-app.json` | Approuter routing rules |
| `app/package.json` | Approuter dependency |

---

## P2P Flow

```
Requester         Approver           Buyer            Finance
    │                 │                 │                 │
Create PR ──────► Approve PR ──────► Create PO ──────► Match Invoice
    │                 │                 │                 │
Submit PR         Reject PR         Send to Vendor    Approve Invoice
                                        │                 │
                                    Post GR           Initiate Payment
                                                          │
                                                      UTR/NEFT/RTGS
```

---

## XSUAA Roles

| Role Collection | Can Do |
|---|---|
| `P2P_Requester` | Create & submit purchase requisitions |
| `P2P_Approver` | Approve or reject PRs |
| `P2P_Buyer` | Create POs, send to vendor, post GRs |
| `P2P_FinanceController` | 3-way match, approve invoices, process payments |
| `P2P_Admin` | Everything above |

---

## Option A — Open in Browser (No server needed)

1. Open `SkyTrack_India.html` directly in Chrome / Firefox / Edge
2. Click **Sign In** (demo credentials pre-filled)
3. In the left sidebar, scroll to **SAP BTP · P2P** section
4. All 8 P2P pages work fully with demo data

That's it. No npm install, no server, no internet required after page load.

---

## Option B — Deploy to SAP BTP (Production)

### Prerequisites

```bash
# Install tools
npm install -g @sap/cds-dk mbt @sap/mbt

# Login to BTP Cloud Foundry
cf login -a https://api.cf.ap21.hana.ondemand.com
cf target -o YOUR_ORG -s YOUR_SPACE
```

### Step 1 — Install dependencies

```bash
# Backend
cd srv && npm install && cd ..

# Frontend approuter
cd app && npm install && cd ..

# DB deployer
cd db && npm install && cd ..
```

### Step 2 — Build MTA archive

```bash
mbt build -t ./
# Creates: skytrack-p2p_1.0.0.mtar
```

### Step 3 — Deploy to BTP

```bash
cf deploy skytrack-p2p_1.0.0.mtar
# Takes 5–10 minutes
# Creates: HANA HDI container, XSUAA instance, Node.js app, Approuter
```

### Step 4 — Assign roles to users

In SAP BTP Cockpit:
1. Go to **Security → Role Collections**
2. Assign `P2P_Admin` to your user email

### Step 5 — Open the app

```bash
cf apps
# Find approuter URL, e.g.:
# skytrack-p2p-approuter   started   1/1   https://skytrack-p2p-approuter.cfapps.ap21.hana.ondemand.com
```

Open that URL → BTP login page → P2P Dashboard.

---

## Local Development (with sqlite, no HANA needed)

```bash
cd srv
npm install
cds watch
# Server starts at http://localhost:4004
# OData at http://localhost:4004/api/p2p/
```

### Seed demo data

```bash
curl -X POST http://localhost:4004/api/demo/seed
```

### Test OData endpoints

```bash
# List vendors
curl http://localhost:4004/api/p2p/Vendors

# Create a PR
curl -X POST http://localhost:4004/api/p2p/PurchaseRequisitions \
  -H "Content-Type: application/json" \
  -d '{"title":"SAP BTP License","requester":"Arjun Sharma","department":"IT","priority":"High","requiredDate":"2025-07-01","justification":"Annual renewal"}'

# Submit PR for approval
curl -X POST "http://localhost:4004/api/p2p/PurchaseRequisitions(ID)/submit" \
  -H "Content-Type: application/json" \
  -d '{"comments":"Please approve urgently"}'
```

---

## OData V4 Endpoints (once deployed)

```
Base URL: https://<approuter-url>/api/p2p/

GET  /Vendors                              # All vendors
GET  /PurchaseRequisitions?$expand=items   # PRs with line items
POST /PurchaseRequisitions                 # Create PR
POST /PurchaseRequisitions(ID)/submit      # Submit for approval
POST /PurchaseRequisitions(ID)/approve     # Approve
POST /PurchaseRequisitions(ID)/reject      # Reject

GET  /PurchaseOrders?$expand=items         # POs with lines
POST /PurchaseOrders                       # Create PO
POST /PurchaseOrders(ID)/send              # Send to vendor
POST /PurchaseOrders(ID)/createFromPR      # Auto-create from PR

POST /GoodsReceipts                        # Create GR
POST /GoodsReceipts(ID)/post               # Post GR

GET  /Invoices                             # All invoices
POST /Invoices                             # Record invoice
POST /Invoices(ID)/runThreeWayMatch        # Run 3-way match
POST /Invoices(ID)/approve                 # Approve for payment

POST /Payments                             # Create payment
POST /Payments(ID)/process                 # Process (generates UTR)

GET  /getDashboardKPIs()                   # KPI summary
GET  /getSpendByVendor()                   # Spend analytics
```

---

## GST Notes (India)

- **Intra-state** transactions: CGST 9% + SGST 9% = 18% total
- **Inter-state** transactions: IGST 18%
- **TDS** deduction at source configurable per payment
- **GSTIN** format validated: `29AAECS9988H1ZT` (15 chars)
- **IFSC** code stored for NEFT/RTGS payments
- All amounts stored in **INR (Indian Rupee)**

---

## DGCA Compliance

- Full audit trail via `ApprovalLog` entity
- All document numbers auto-generated sequentially
- 3-way match enforced before invoice payment
- Payment UTR numbers stored for reconciliation
- Vendor GSTIN and PAN stored for TDS filing

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `cf deploy` fails | Run `cf services` — check HANA and XSUAA instances created |
| Login loop | Assign role collection in BTP Cockpit |
| OData 403 error | Check XSUAA role assignment for your user |
| HANA deploy error | Check HDI container logs: `cf logs skytrack-p2p-db-deployer` |
| Local `cds watch` error | Run `npm install` in `/srv` first |
