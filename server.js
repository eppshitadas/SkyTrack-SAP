// ════════════════════════════════════════════════
// SkyTrack P2P — Server Bootstrap
// File: srv/server.js
// ════════════════════════════════════════════════
'use strict';
const cds  = require('@sap/cds');
const log  = cds.log('server');
const prod = process.env.NODE_ENV === 'production';

cds.on('bootstrap', app => {

  // ── CORS (dev only) ──────────────────────────
  if (!prod) {
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin',  '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-CSRF-Token');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      next();
    });
  }

  // ── XSUAA auth (production) ──────────────────
  if (prod) {
    const xssec   = require('@sap/xssec');
    const xsenv   = require('@sap/xsenv');
    const passport = require('passport');
    const { uaa } = xsenv.getServices({ uaa: { tag: 'xsuaa' } });
    passport.use('JWT', new xssec.JWTStrategy(uaa));
    app.use(passport.initialize());
    app.use(passport.authenticate('JWT', { session: false }));
  }

  // ── Health check ─────────────────────────────
  app.get('/health', (_req, res) =>
    res.json({ status: 'UP', service: 'skytrack-p2p-srv', ts: new Date() }));

  // ── Seed demo data (dev only) ────────────────
  if (!prod) {
    app.post('/api/demo/seed', async (_req, res) => {
      try   { await seedDemo(); res.json({ ok: true }); }
      catch (e) { res.status(500).json({ ok: false, error: e.message }); }
    });
  }
});

// ── Seed function ────────────────────────────────
async function seedDemo() {
  const db = await cds.connect.to('db');
  const { Vendors, CostCenters } = cds.entities('skytrack.p2p');

  await db.run(INSERT.into(Vendors).entries([
    { code:'V001', name:'IndiGo Aviation Services',   gstin:'07AABCI1234F1ZK', pan:'AABCI1234F', email:'ops@indigo.in',         city:'New Delhi', state:'Delhi',         category:'Aviation',  paymentTerms:'NET30', rating:4.5, status:'Active' },
    { code:'V002', name:'Air India Cargo Ltd',         gstin:'07AAACL5678G1ZM', pan:'AAACL5678G', email:'cargo@airindia.in',     city:'New Delhi', state:'Delhi',         category:'Aviation',  paymentTerms:'NET45', rating:4.2, status:'Active' },
    { code:'V003', name:'SAP India Pvt Ltd',            gstin:'29AAECS9988H1ZT', pan:'AAECS9988H', email:'india@sap.com',          city:'Bengaluru', state:'Karnataka',    category:'IT',        paymentTerms:'NET30', rating:4.8, status:'Active' },
    { code:'V004', name:'Mumbai Airport Authority',    gstin:'27AAAMB2345K1ZP', pan:'AAAMB2345K', email:'procurement@csia.in',   city:'Mumbai',    state:'Maharashtra',  category:'Facilities',paymentTerms:'NET60', rating:3.9, status:'Active' },
    { code:'V005', name:'Tata Consultancy Services',   gstin:'27AAACT1234L1ZX', pan:'AAACT1234L', email:'procurement@tcs.com',   city:'Mumbai',    state:'Maharashtra',  category:'IT',        paymentTerms:'NET30', rating:4.7, status:'Active' },
  ]));

  await db.run(INSERT.into(CostCenters).entries([
    { code:'CC100', description:'IT Department',       department:'IT',                 manager:'Ravi Kumar',   budget:5000000,  fiscalYear:'2025' },
    { code:'CC200', description:'Operations',          department:'Operations',         manager:'Priya Sharma', budget:10000000, fiscalYear:'2025' },
    { code:'CC300', description:'Finance',             department:'Finance',            manager:'Amit Singh',   budget:3000000,  fiscalYear:'2025' },
    { code:'CC500', description:'Customer Experience', department:'Customer Experience',manager:'Arjun Sharma', budget:4000000,  fiscalYear:'2025' },
  ]));

  log.info('Demo data seeded');
}

module.exports = cds.server;
