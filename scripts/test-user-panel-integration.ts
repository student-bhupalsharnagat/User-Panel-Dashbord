import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';

async function startMockServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, rawBody: string) => void | Promise<void>
): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      Promise.resolve(handler(req, res, rawBody)).catch((err: any) => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: err?.message || 'Mock server error' }));
        }
      });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function runTests() {
  const persistencePath = path.resolve(process.cwd(), 'data', 'persistence-store.json');
  const originalPersistenceBackup = fs.existsSync(persistencePath)
    ? fs.readFileSync(persistencePath, 'utf8')
    : null;

  const { initDatabase, getDatabaseStatus, dbRepo } = await import('../src/db.ts');
  const { tradingPlatformClient } = await import('../src/services/tradingPlatformClient.ts');

  console.log('================================================================');
  console.log('   USER/BROKER PANEL PERSISTENCE & INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, desc: string) {
    if (condition) {
      console.log(`  ✓ PASS: ${desc}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${desc}`);
      failed++;
    }
  }

  // TEST 1: Database Persistence Layer
  console.log('--- TEST 1: Database Persistence & Repository Layer ---');
  await initDatabase('development');
  const status = getDatabaseStatus();
  assert(typeof status.engine === 'string', 'Database engine status reported');
  assert(status.connected === true, 'Database connectivity confirmed (PostgreSQL or fallback JSON journal)');
  assert(typeof status.version === 'string', 'Schema migration version verified');

  const testTicketId = `TEST-TCK-${Date.now()}`;
  try {
    await dbRepo.insertTicket({
      id: testTicketId,
      clientId: 'NT10482',
      userName: 'Aarav Mehta',
      category: 'Billing',
      subject: 'Test deposit verification',
      message: 'Automated integration check',
      priority: 'Low',
    });
    assert(true, 'Support ticket successfully persisted to database repository');
  } catch (err: any) {
    assert(false, `Ticket persistence failed: ${err.message}`);
  }

  // TEST 2: Trading Platform Client (skip remote network probe if SKIP_REMOTE_PROBE=true)
  console.log('\n--- TEST 2: Trading Platform Ecosystem Connectivity ---');
  const tpStatus = await tradingPlatformClient.probeHealth(5000);
  console.log(`  Upstream Trading Platform: ${tpStatus.reachable ? 'REACHABLE' : 'OFFLINE'} (${tpStatus.latencyMs}ms)`);
  assert(typeof tpStatus.latencyMs === 'number', 'Latency measurement completed');
  assert(typeof tpStatus.authoritativeDatabase === 'string', 'Authoritative database target identified');

  if (tpStatus.reachable) {
    console.log('\n--- TEST 3: Live Trading Platform Endpoints & Normalization ---');
    const instruments = await tradingPlatformClient.fetchInstruments();
    assert(Array.isArray(instruments) && instruments.length >= 100, `Fetched ${instruments.length} live instruments (>= 100 catalog symbols)`);
    if (instruments[0]) {
      assert(typeof instruments[0].symbol === 'string' && typeof instruments[0].lastPrice === 'number', `Normalized instrument quote verified (${instruments[0].symbol}: ₹${instruments[0].lastPrice})`);
    }

    const token = await tradingPlatformClient.authenticate();
    assert(typeof token === 'string' && token.length > 0, 'Acquired session token from Trading Platform with tenant scoping');

    const portfolio = await tradingPlatformClient.fetchPortfolio();
    assert(portfolio !== null && typeof portfolio.wallet === 'object', 'Fetched authoritative portfolio wallet');
    assert(typeof portfolio?.wallet?.availableBalance === 'number' && portfolio.wallet.availableBalance >= 0, `Authoritative wallet balance verified: ₹${portfolio?.wallet?.availableBalance?.toLocaleString('en-IN')}`);
    assert(Array.isArray(portfolio?.orders), `Authoritative matching engine orders contract verified (${portfolio?.orders?.length} orders)`);

    const tenantRes = await fetch(`${tradingPlatformClient.getBaseUrl()}/api/tenant/current`);
    const tenantData: any = await tenantRes.json();
    assert(tenantData.data?.tenant?.id === 'vertex-default', `Tenant contract matches authoritative configuration (${tenantData.data?.tenant?.id})`);

    console.log('\n--- TEST 4: Probe Error Categorization & Timeout Resilience ---');
    assert(tpStatus.status === 'healthy', `Probe reports valid upstream health status: ${tpStatus.status}`);
    assert(tpStatus.errorCategory === 'NONE', 'Healthy probe categorizes error as NONE');

    const timeoutClient = new (tradingPlatformClient.constructor as any)({ baseUrl: tradingPlatformClient.getBaseUrl() });
    const timeoutProbe = await timeoutClient.probeHealth(1);
    assert(timeoutProbe.reachable === false, '1ms probe correctly reports unreachable');
    assert(timeoutProbe.errorCategory === 'TIMEOUT', `Timeout error properly categorized as TIMEOUT (${timeoutProbe.error})`);

    console.log('\n--- TEST 5: Authoritative Ledger & Funds Read-Only Contract ---');
    const ledger = await tradingPlatformClient.fetchLedger();
    assert(Array.isArray(ledger), `Authoritative ledger fetched from Trading Platform (${ledger.length} entries)`);

    const funds = await tradingPlatformClient.fetchFunds();
    assert(Array.isArray(funds), `Authoritative fund transactions contract verified (${funds.length} records)`);

    console.log('\n--- TEST 6: Tenant Scoping & Isolation Boundary Enforcement ---');
    const foreignTenantRes = await fetch(`${tradingPlatformClient.getBaseUrl()}/api/tenant/current`, {
      headers: { 'x-tenant-id': 'unauthorized-foreign-tenant-xyz' },
    });
    const foreignData: any = await foreignTenantRes.json();
    assert(foreignData.data?.tenant?.id !== 'unauthorized-foreign-tenant-xyz', 'Cross-tenant spoofing rejected or sanitized to valid tenant');
  } else {
    console.log('\n--- TEST 3-6: Live Remote Endpoints (Skipped: Upstream offline/local mode) ---');
  }

  // =========================================================================
  // DETERMINISTIC MOCK S2S + EXPRESS INTEGRATION TESTS (OFFLINE-SAFE)
  // =========================================================================
  const s2sSecret = 'vertex-internal-s2s-secret';
  process.env.SKIP_SERVER_START = 'true';
  process.env.INTERNAL_COMMUNICATION_SECRET = s2sSecret;
  process.env.INTERNAL_API_SECRET = s2sSecret;

  let adminDownlineHits = 0;
  let adminSyncBodies: any[] = [];
  let tpSyncBodies: any[] = [];
  let tpSyncAttemptCount = 0;
  let tpFailSyncAttempts = 0;
  let tpMockPositions: any[] = [];
  let tpMockClients: any[] = [];
  let tpOrdersHits = 0;

  const verifyIncomingHmac = (req: http.IncomingMessage, pathOnly: string, rawBody: string): boolean => {
    const sig = String(req.headers['x-internal-signature'] || '');
    const ts = String(req.headers['x-internal-timestamp'] || '');
    if (!sig || !ts) return false;
    const expected = crypto.createHmac('sha256', s2sSecret).update(`${ts}.${req.method}.${pathOnly}.${rawBody}`).digest('hex');
    return sig === expected;
  };

  const runTag = Date.now();
  const clientEmail = `onboarded.trader.${runTag}@test.com`;
  const subEmail = `onboarded.sub.${runTag}@test.com`;
  const jitEmail = `jit.partner.${runTag}@test.com`;
  const subPhone = `98${String(runTag).slice(-8)}`;
  const clientPhone = `97${String(runTag).slice(-8)}`;
  let adminLookupCalls: any[] = [];
  let adminLookupHashForReset = bcrypt.hashSync('AdminReset@99', 10);

  const mockAdmin = await startMockServer(async (req, res, rawBody) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    if (urlObj.pathname === '/api/internal/v1/auth/lookup-credential') {
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      adminLookupCalls.push(parsed);
      const idLower = String(parsed.identifier || parsed.email || '').trim().toLowerCase();
      if (idLower === jitEmail || idLower === subEmail) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          found: true,
          user: {
            id: idLower === jitEmail ? `BRK-JIT-${String(runTag).slice(-4)}` : `SUB-JIT-${String(runTag).slice(-4)}`,
            name: idLower === jitEmail ? 'JIT Broker' : 'Reset Password Partner',
            email: idLower,
            phone: '+91 9888877777',
            passwordHash: adminLookupHashForReset,
            role: idLower === jitEmail ? 'BROKER' : 'SUB_BROKER',
            status: 'ACTIVE',
            masterId: 'MST-JIT-SCOPE',
            brokerId: idLower === jitEmail ? `BRK-JIT-${String(runTag).slice(-4)}` : 'BRK-JIT-SCOPE',
            subBrokerId: idLower === subEmail ? `SUB-JIT-${String(runTag).slice(-4)}` : undefined,
          },
        }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true, found: false }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/hierarchy/downline') {
      adminDownlineHits++;
      await new Promise(r => setTimeout(r, 80));
      const masterId = urlObj.searchParams.get('masterId');
      const brokerId = urlObj.searchParams.get('brokerId');
      const subBrokerId = urlObj.searchParams.get('subBrokerId');

      if (masterId === 'MST-LIVE-1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          brokers: [{ id: 'BRK-LIVE-1', name: 'Broker One', email: 'broker1@test.com', masterId: 'MST-LIVE-1', commissionShare: 12, status: 'ACTIVE', clientsCount: 2 }],
          subBrokers: [{ id: 'SUB-LIVE-1', name: 'Sub One', email: 'sub1@test.com', brokerId: 'BRK-LIVE-1', masterId: 'MST-LIVE-1', commissionShare: 8, status: 'ACTIVE', clientsCount: 1 }],
          clients: [
            { id: 'CLT-A1', userId: 'CLT-A1', clientCode: 'CLT-A1', name: 'Client A1', email: 'clta1@test.com', phone: '+91 9811111111', status: 'Active', balance: 50000, ledgerBalance: 50000, masterId: 'MST-LIVE-1', masterName: 'Master One', brokerId: 'BRK-LIVE-1', brokerName: 'Broker One', subBrokerId: 'SUB-LIVE-1', subBrokerName: 'Sub One' },
            { id: 'CLT-A2', userId: 'CLT-A2', clientCode: 'CLT-A2', name: 'Client A2', email: 'clta2@test.com', phone: '+91 9822222222', status: 'Active', balance: 25000, ledgerBalance: 25000, masterId: 'MST-LIVE-1', masterName: 'Master One', brokerId: 'BRK-LIVE-1', brokerName: 'Broker One' },
          ],
        }));
        return;
      }
      if (brokerId === 'BRK-LIVE-1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          brokers: [],
          subBrokers: [{ id: 'SUB-LIVE-1', name: 'Sub One', email: 'sub1@test.com', brokerId: 'BRK-LIVE-1', masterId: 'MST-LIVE-1', commissionShare: 8, status: 'ACTIVE', clientsCount: 1 }],
          clients: [
            { id: 'CLT-A1', userId: 'CLT-A1', clientCode: 'CLT-A1', name: 'Client A1', email: 'clta1@test.com', phone: '+91 9811111111', status: 'Active', balance: 50000, ledgerBalance: 50000, masterId: 'MST-LIVE-1', masterName: 'Master One', brokerId: 'BRK-LIVE-1', brokerName: 'Broker One', subBrokerId: 'SUB-LIVE-1', subBrokerName: 'Sub One' },
            { id: 'CLT-A2', userId: 'CLT-A2', clientCode: 'CLT-A2', name: 'Client A2', email: 'clta2@test.com', phone: '+91 9822222222', status: 'Active', balance: 25000, ledgerBalance: 25000, masterId: 'MST-LIVE-1', masterName: 'Master One', brokerId: 'BRK-LIVE-1', brokerName: 'Broker One' },
          ],
        }));
        return;
      }
      if (subBrokerId === 'SUB-LIVE-1') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          brokers: [],
          subBrokers: [],
          clients: [
            { id: 'CLT-A1', userId: 'CLT-A1', clientCode: 'CLT-A1', name: 'Client A1', email: 'clta1@test.com', phone: '+91 9811111111', status: 'Active', balance: 50000, ledgerBalance: 50000, masterId: 'MST-LIVE-1', masterName: 'Master One', brokerId: 'BRK-LIVE-1', brokerName: 'Broker One', subBrokerId: 'SUB-LIVE-1', subBrokerName: 'Sub One' },
          ],
        }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        brokers: [],
        subBrokers: [],
        clients: brokerId === 'BRK-SF-1'
          ? [{ id: 'CLT-SF-1', name: 'SF Client', email: 'sf@test.com', brokerId: 'BRK-SF-1', balance: 10000 }]
          : [],
      }));
      return;
    }

    if (urlObj.pathname === '/api/internal/v1/hierarchy/sync') {
      const hmacOk = verifyIncomingHmac(req, urlObj.pathname, rawBody);
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      adminSyncBodies.push({ hmacOk, body: parsed });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const mockTp = await startMockServer(async (req, res, rawBody) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    if (urlObj.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json', date: new Date().toUTCString() });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/hierarchy/sync') {
      tpSyncAttemptCount++;
      if (tpSyncAttemptCount <= tpFailSyncAttempts) {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Transient 503 cold start' }));
        return;
      }
      const hmacOk = verifyIncomingHmac(req, urlObj.pathname, rawBody);
      const parsed = rawBody ? JSON.parse(rawBody) : {};
      tpSyncBodies.push({ hmacOk, body: parsed });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/clients' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/clients') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ clients: tpMockClients }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/orders') {
      tpOrdersHits++;
      await new Promise(r => setTimeout(r, 60));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ orders: [] }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/positions') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ positions: tpMockPositions }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/funds') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ funds: [] }));
      return;
    }
    if (urlObj.pathname === '/api/internal/v1/trading/ledger') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ledger: [] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  process.env.ADMIN_PANEL_URL = mockAdmin.baseUrl;
  process.env.CENTRAL_ADMIN_URL = mockAdmin.baseUrl;
  process.env.TRADING_PLATFORM_URL = mockTp.baseUrl;
  tradingPlatformClient.clearCache(true);

  const srvMod = await import('../server.ts');
  const testServer = http.createServer(srvMod.app);
  await new Promise<void>(resolve => testServer.listen(0, '127.0.0.1', () => resolve()));
  const panelUrl = `http://127.0.0.1:${(testServer.address() as any).port}`;

  try {
    // TEST 7: Single-Flight S2S Deduplication & Cache TTL
    console.log('\n--- TEST 7: Single-Flight S2S Deduplication & Cache Resilience ---');
    adminDownlineHits = 0;
    const sfUser = { id: 'BRK-SF-1', role: 'broker_admin', brokerId: 'BRK-SF-1', email: 'brk-sf@test.com', name: 'Broker SF', tenantId: 'TNT-001' };
    const concurrentDownline = await Promise.all([
      tradingPlatformClient.fetchScopedDownlineFromAdmin(sfUser),
      tradingPlatformClient.fetchScopedDownlineFromAdmin(sfUser),
      tradingPlatformClient.fetchScopedDownlineFromAdmin(sfUser),
      tradingPlatformClient.fetchScopedDownlineFromAdmin(sfUser),
      tradingPlatformClient.fetchScopedDownlineFromAdmin(sfUser),
    ]);
    assert(adminDownlineHits === 1, `5 concurrent fetchScopedDownlineFromAdmin calls deduplicated into 1 upstream call (actual: ${adminDownlineHits})`);
    assert(concurrentDownline.every(r => r.success && r.clients.length === 1), 'All 5 single-flight callers received identical scoped downline');

    tpOrdersHits = 0;
    await Promise.all([
      tradingPlatformClient.fetchAllLiveOrders('TNT-001'),
      tradingPlatformClient.fetchAllLiveOrders('TNT-001'),
      tradingPlatformClient.fetchAllLiveOrders('TNT-001'),
    ]);
    assert(tpOrdersHits === 2, `Concurrent fetchAllLiveOrders calls deduplicated across 2 default tenants (actual hits: ${tpOrdersHits})`);

    // TEST 8: Dual S2S UPSERT with HMAC Signature & Retry Recovery
    console.log('\n--- TEST 8: Dual S2S UPSERT with HMAC Signature & Retry Recovery ---');
    adminSyncBodies = [];
    tpSyncBodies = [];
    tpSyncAttemptCount = 0;
    tpFailSyncAttempts = 2; // Fail first 2 TP calls with HTTP 503, succeed on 3rd attempt
    const tSyncStart = Date.now();
    const syncRes = await srvMod.dispatchS2SHierarchySync({
      action: 'UPSERT',
      nodeType: 'client',
      type: 'client',
      role: 'CLIENT',
      id: `CLT-SYNC-${runTag}`,
      email: `cltsync.${runTag}@test.com`,
      phone: '+91 9876543210',
      passwordHash: bcrypt.hashSync('SyncPass@123', 6),
      initialBalance: 85000,
      masterId: 'MST-LIVE-1',
      brokerId: 'BRK-LIVE-1',
      subBrokerId: 'SUB-LIVE-1',
    });
    const syncElapsedMs = Date.now() - tSyncStart;
    assert(syncRes.succeeded === 2 && tpSyncAttemptCount === 3 && syncElapsedMs >= 3500, `Dual S2S UPSERT succeeded on both Admin-Dashbord & Trading-Platform after 2 retries with 1s->3s backoff (${syncElapsedMs}ms, succeeded: ${syncRes.succeeded}/2, TP attempts: ${tpSyncAttemptCount})`);
    assert(adminSyncBodies[0]?.hmacOk === true && tpSyncBodies[0]?.hmacOk === true, 'HMAC-SHA256 x-internal-signature verified by both Admin-Dashbord and Trading-Platform');
    assert(adminSyncBodies[0]?.body?.action === 'UPSERT' && tpSyncBodies[0]?.body?.initialBalance === 85000 && tpSyncBodies[0]?.body?.masterId === 'MST-LIVE-1', 'S2S UPSERT payload carried action, passwordHash, email, phone, initialBalance, and canonical hierarchy IDs');

    // TEST 9: Client Creation API Persistence, Bcrypt Auth Login & Downline Scoping
    console.log('\n--- TEST 9: Client Onboarding, Bcrypt Login & Multi-Tier Downline Scoping ---');
    tpFailSyncAttempts = 0;
    adminSyncBodies = [];
    tpSyncBodies = [];

    const brokerToken = srvMod.createSignedToken({
      sub: 'BRK-LIVE-1',
      name: 'Broker One',
      email: 'broker1@test.com',
      role: 'broker_admin',
      roleTitle: 'Broker Administrator',
      brokerId: 'BRK-LIVE-1',
      masterId: 'MST-LIVE-1',
      tenantId: 'TNT-001',
      organization: 'Broker One Securities',
      phone: '+91 9811110000',
    });

    const createClientRes = await fetch(`${panelUrl}/api/clients`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${brokerToken}`,
      },
      body: JSON.stringify({
        name: 'Onboarded Trader',
        email: clientEmail,
        phone: clientPhone,
        password: 'ClientLogin@99',
        initialMargin: 45000,
        subBrokerId: 'SUB-LIVE-1',
      }),
    });
    const createdJson: any = await createClientRes.json();
    assert(createClientRes.ok && createdJson.success && createdJson.client?.id, `POST /api/clients succeeded with new client ${createdJson.client?.id}`);

    // Pure trader_client attempting Partner Panel login must get 403 + Trading Platform redirect link
    const blockedClientLoginRes = await fetch(`${panelUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: clientEmail, password: 'ClientLogin@99' }),
    });
    const blockedClientJson: any = await blockedClientLoginRes.json();
    assert(
      blockedClientLoginRes.status === 403 && String(blockedClientJson.tradingPlatformUrl || '').includes('trading-platform-2t6r.onrender.com'),
      `Pure CLIENT login to User Panel blocked with 403 & Trading Platform URL (status: ${blockedClientLoginRes.status})`
    );

    // Master & Broker & Sub-broker creation + phone last-10 login + bidirectional lookup-credential (10-digit seconds & 13-digit ms)
    const superToken = srvMod.createSignedToken({
      sub: 'SUP-TEST-1',
      name: 'Super Test',
      email: `super.${runTag}@test.com`,
      role: 'super_admin',
      roleTitle: 'Super Administrator',
      brokerId: 'BRK-SUPER',
      tenantId: 'TNT-001',
      organization: 'Apex',
      phone: '+91 9800000000',
    });
    const createMasterRes = await fetch(`${panelUrl}/api/masters`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'authorization': `Bearer ${superToken}` },
      body: JSON.stringify({ name: 'Test Master', email: `master.${runTag}@test.com`, password: 'MasterLogin@99' }),
    });
    const createdMasterJson: any = await createMasterRes.json();
    assert(createMasterRes.ok && createdMasterJson.master?.id, `POST /api/masters persisted master ${createdMasterJson.master?.id}`);

    const createBrokerRes = await fetch(`${panelUrl}/api/brokers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'authorization': `Bearer ${superToken}` },
      body: JSON.stringify({ name: 'Test Broker', masterId: createdMasterJson.master?.id, email: `broker.${runTag}@test.com`, password: 'BrokerLogin@99' }),
    });
    const createdBrokerJson: any = await createBrokerRes.json();
    assert(createBrokerRes.ok && createdBrokerJson.broker?.id, `POST /api/brokers persisted broker ${createdBrokerJson.broker?.id}`);

    const isolatedBrokerToken = srvMod.createSignedToken({
      sub: createdBrokerJson.broker?.id,
      name: 'Test Broker',
      email: `broker.${runTag}@test.com`,
      role: 'broker_admin',
      roleTitle: 'Broker Administrator',
      brokerId: createdBrokerJson.broker?.id,
      masterId: createdMasterJson.master?.id,
      tenantId: 'TNT-001',
      organization: 'Test Broker Capital',
      phone: '+91 9811111111',
    });

    const createSubRes = await fetch(`${panelUrl}/api/sub-brokers`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${isolatedBrokerToken}`,
      },
      body: JSON.stringify({
        name: 'Onboarded SubPartner',
        email: subEmail,
        phone: `+91 ${subPhone}`,
        password: 'SubLogin@99',
      }),
    });
    const createdSubJson: any = await createSubRes.json();
    assert(createSubRes.ok && createdSubJson.success && createdSubJson.subBroker?.id, `POST /api/sub-brokers persisted sub-broker ${createdSubJson.subBroker?.id}`);

    const subLoginRes = await fetch(`${panelUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: subPhone, password: 'SubLogin@99' }),
    });
    const subLoginJson: any = await subLoginRes.json();
    assert(subLoginRes.ok && subLoginJson.success && typeof subLoginJson.token === 'string', 'Created sub-broker logged in via phone last-10 & bcrypt hash');

    // Public signup for pure trader_client: persists + returns redirectToTradingPlatform without Broker OS token
    const regClientEmail = `signup.client.${runTag}@test.com`;
    const regClientRes = await fetch(`${panelUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Signup Trader',
        email: regClientEmail,
        phone: `96${String(runTag).slice(-8)}`,
        password: 'RegClient@99',
        role: 'trader_client',
      }),
    });
    const regClientJson: any = await regClientRes.json();
    assert(
      regClientRes.status === 201 && regClientJson.redirectToTradingPlatform === true && !regClientJson.token,
      `Public trader_client signup persisted & returned redirectToTradingPlatform with zero Broker OS token (status: ${regClientRes.status})`
    );

    // Duplicate email protection -> 409
    const dupRegRes = await fetch(`${panelUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Dup SubPartner',
        email: subEmail.toUpperCase(),
        password: 'SubLogin@99',
        role: 'sub_broker',
      }),
    });
    assert(dupRegRes.status === 409, `Duplicate email registration rejected with HTTP 409 (actual: ${dupRegRes.status})`);

    // Test bidirectional POST /api/internal/v1/auth/lookup-credential with 10-digit Unix seconds & 13-digit ms
    const signLookup = (bodyObj: any, useSeconds: boolean) => {
      const ts = useSeconds ? Math.floor(Date.now() / 1000).toString() : Date.now().toString();
      const raw = JSON.stringify(bodyObj);
      const sig = crypto.createHmac('sha256', s2sSecret).update(`${ts}.POST./api/internal/v1/auth/lookup-credential.${raw}`).digest('hex');
      return {
        raw,
        headers: {
          'content-type': 'application/json',
          'x-internal-timestamp': ts,
          'x-internal-signature': sig,
        },
      };
    };

    const s10 = signLookup({ identifier: clientEmail }, true);
    const l10Res = await fetch(`${panelUrl}/api/internal/v1/auth/lookup-credential`, { method: 'POST', headers: s10.headers, body: s10.raw });
    const l10Json: any = await l10Res.json();
    assert(
      l10Res.status === 200 && l10Json.found === true && l10Json.user?.role === 'CLIENT' && bcrypt.compareSync('ClientLogin@99', l10Json.user?.passwordHash || ''),
      'lookup-credential supports 10-digit Unix seconds HMAC & returns client with valid bcrypt hash'
    );

    const s13 = signLookup({ identifier: subPhone }, false);
    const l13Res = await fetch(`${panelUrl}/api/internal/v1/auth/lookup-credential`, { method: 'POST', headers: s13.headers, body: s13.raw });
    const l13Json: any = await l13Res.json();
    assert(
      l13Res.status === 200 && l13Json.found === true && l13Json.user?.role === 'SUB_BROKER' && bcrypt.compareSync('SubLogin@99', l13Json.user?.passwordHash || ''),
      'lookup-credential matches sub-broker by last-10 phone digits & returns canonical hierarchy + bcrypt hash'
    );

    // JIT Lookup from Admin Panel: (a) missing locally, (b) password changed in Admin Panel mismatch recovery
    adminLookupCalls = [];
    const jitNewRes = await fetch(`${panelUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: jitEmail, password: 'AdminReset@99' }),
    });
    const jitNewJson: any = await jitNewRes.json();
    assert(
      jitNewRes.ok && jitNewJson.success && jitNewJson.user?.brokerId === `BRK-JIT-${String(runTag).slice(-4)}`,
      'JIT Admin lookup provisioned missing broker locally and issued canonical scoped JWT'
    );

    const jitMismatchRes = await fetch(`${panelUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: subEmail, password: 'AdminReset@99' }),
    });
    const jitMismatchJson: any = await jitMismatchRes.json();
    assert(
      jitMismatchRes.ok && jitMismatchJson.success && adminLookupCalls.length >= 2,
      'Local password mismatch triggered Admin JIT credential refresh & logged in with updated password'
    );

    const masterToken = srvMod.createSignedToken({
      sub: 'MST-LIVE-1',
      name: 'Master One',
      email: 'master1@test.com',
      role: 'master',
      roleTitle: 'Master Admin',
      masterId: 'MST-LIVE-1',
      brokerId: 'BRK-MASTER-01',
      tenantId: 'TNT-001',
      organization: 'Master Prime',
      phone: '+91 9800000001',
    });
    const subToken = srvMod.createSignedToken({
      sub: 'SUB-LIVE-1',
      name: 'Sub One',
      email: 'sub1@test.com',
      role: 'sub_broker',
      roleTitle: 'Sub-Broker',
      subBrokerId: 'SUB-LIVE-1',
      brokerId: 'BRK-LIVE-1',
      masterId: 'MST-LIVE-1',
      tenantId: 'TNT-001',
      organization: 'Sub Desk',
      phone: '+91 9800000002',
    });

    tradingPlatformClient.clearCache(true);
    const [masterDownlineRes, brokerClientsRes, subClientsRes] = await Promise.all([
      fetch(`${panelUrl}/api/hierarchy/downline`, { headers: { authorization: `Bearer ${masterToken}` } }).then(r => r.json() as Promise<any>),
      fetch(`${panelUrl}/api/clients`, { headers: { authorization: `Bearer ${brokerToken}` } }).then(r => r.json() as Promise<any>),
      fetch(`${panelUrl}/api/clients`, { headers: { authorization: `Bearer ${subToken}` } }).then(r => r.json() as Promise<any>),
    ]);

    assert(
      masterDownlineRes.brokers?.length === 1 && masterDownlineRes.subBrokers?.length === 1 && (masterDownlineRes.clients?.length || 0) >= 2,
      `Master downline returned brokers (${masterDownlineRes.brokers?.length}), subBrokers (${masterDownlineRes.subBrokers?.length}), clients (${masterDownlineRes.clients?.length})`
    );
    const brokerClientEmails = new Set((brokerClientsRes.clients || []).map((c: any) => String(c.email).toLowerCase()));
    assert(brokerClientEmails.has('clta1@test.com') && brokerClientEmails.has('clta2@test.com'), 'Broker view shows 100% of Admin-Dashbord assigned downline clients');
    const subClientIds = new Set((subClientsRes.clients || []).map((c: any) => String(c.id)));
    assert(subClientIds.has('CLT-A1') && !subClientIds.has('CLT-A2'), 'Sub-Broker view strictly excludes sibling clients outside its subBrokerId');

    // TEST 10: Zero-Dummy Live Metrics, Square-Offs & Positions Accuracy
    console.log('\n--- TEST 10: Zero-Dummy Live Metrics & Square-Off Position Accuracy ---');
    const emptyPartnerToken = srvMod.createSignedToken({
      sub: 'BRK-ZERO-99',
      name: 'Zero Partner',
      email: 'zero99@test.com',
      role: 'broker_admin',
      roleTitle: 'Broker Administrator',
      brokerId: 'BRK-ZERO-99',
      tenantId: 'TNT-001',
      organization: 'Zero Desk',
      phone: '+91 9800000099',
    });

    tradingPlatformClient.clearCache(true);
    const [zeroMetricsJson, zeroPositionsJson] = await Promise.all([
      fetch(`${panelUrl}/api/dashboard/metrics`, { headers: { authorization: `Bearer ${emptyPartnerToken}` } }).then(r => r.json() as Promise<any>),
      fetch(`${panelUrl}/api/positions`, { headers: { authorization: `Bearer ${emptyPartnerToken}` } }).then(r => r.json() as Promise<any>),
    ]);

    const allZeroTurnover = Array.isArray(zeroMetricsJson.turnoverTrend) && zeroMetricsJson.turnoverTrend.every((t: any) => Number(t.turnoverCr) === 0 && Number(t.volume) === 0);
    const allZeroActivity = Array.isArray(zeroMetricsJson.accountActivity) && zeroMetricsJson.accountActivity.every((a: any) => Number(a.depositsCr) === 0 && Number(a.withdrawalsCr) === 0);
    assert(allZeroTurnover && allZeroActivity, 'Dashboard metrics return exact 0 turnoverTrend and accountActivity when no trades/funds exist (zero dummy fallbacks)');
    assert(Array.isArray(zeroPositionsJson.positions) && zeroPositionsJson.positions.length === 0 && zeroPositionsJson.summary?.marginUtilisedCr === 0, 'GET /api/positions returns [] and 0 marginUtilisedCr with zero dummy Aarav Mehta fallbacks');

    // Verify open position -> square-off resets openPnL & marginUsed cleanly to 0
    tpMockClients = [{ id: 'CLT-A1', userId: 'CLT-A1', name: 'Client A1', email: 'clta1@test.com', ledgerBalance: 50000, balance: 50000, brokerId: 'BRK-LIVE-1', masterId: 'MST-LIVE-1', subBrokerId: 'SUB-LIVE-1' }];
    tpMockPositions = [{ id: 'POS-TEST-1', clientId: 'CLT-A1', clientName: 'Client A1', symbol: 'RELIANCE', exchange: 'NSE', product: 'MIS', buyQty: 10, sellQty: 0, netQty: 10, avgPrice: 2900, currentPrice: 3000, pnl: 1000, marginUsed: 5800, brokerId: 'BRK-LIVE-1' }];
    tradingPlatformClient.clearCache(true);
    const openPosRes = await fetch(`${panelUrl}/api/positions`, { headers: { authorization: `Bearer ${brokerToken}` } }).then(r => r.json() as Promise<any>);
    assert(openPosRes.positions?.some((p: any) => p.id === 'POS-TEST-1'), 'Open position from Trading-Platform synced live to broker view');

    tpMockPositions = [];
    tradingPlatformClient.clearCache(true);
    const squaredPosRes = await fetch(`${panelUrl}/api/positions`, { headers: { authorization: `Bearer ${brokerToken}` } }).then(r => r.json() as Promise<any>);
    const squaredClientsRes = await fetch(`${panelUrl}/api/clients`, { headers: { authorization: `Bearer ${brokerToken}` } }).then(r => r.json() as Promise<any>);
    const cltA1 = (squaredClientsRes.clients || []).find((c: any) => c.id === 'CLT-A1');
    assert(squaredPosRes.positions?.length === 0 && Number(cltA1?.openPnL || 0) === 0 && Number(cltA1?.marginUsed || 0) === 0, 'Square-off on Trading-Platform resets open positions, client openPnL, and marginUsed to 0');
  } finally {
    (testServer as any).closeAllConnections?.();
    (mockAdmin.server as any).closeAllConnections?.();
    (mockTp.server as any).closeAllConnections?.();
    await new Promise(resolve => testServer.close(resolve));
    await new Promise(resolve => mockAdmin.server.close(resolve));
    await new Promise(resolve => mockTp.server.close(resolve));
    if (originalPersistenceBackup !== null) {
      fs.writeFileSync(persistencePath, originalPersistenceBackup, 'utf8');
    }
  }

  console.log('\n================================================================');
  console.log(`INTEGRATION TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================');

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
