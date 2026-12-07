
import { parseCleanNumber, liveLtpLookup } from '../utils/cleanNumber.ts';

export function extractOrders(res: any): any[] {
  let list: any[] = [];
  if (!res) return [];
  if (Array.isArray(res)) list = res;
  else if (Array.isArray(res.orders)) list = res.orders;
  else if (Array.isArray(res.items)) list = res.items;
  else if (Array.isArray(res.data)) list = res.data;
  else if (res.data) {
    if (Array.isArray(res.data.orders)) list = res.data.orders;
    else if (Array.isArray(res.data.items)) list = res.data.items;
    else if (Array.isArray(res.data.data)) list = res.data.data;
  }
  return list.map((o: any) => {
    if (!o || typeof o !== 'object') return o;
    const qty = parseCleanNumber(o.quantity ?? o.qty ?? o.lots ?? 1);
    const price = parseCleanNumber(o.price ?? o.orderPrice ?? 0);
    const avgPrice = parseCleanNumber(o.avgPrice ?? o.average_fill_price ?? o.avg_price ?? price);
    return {
      ...o,
      quantity: qty,
      qty,
      price,
      avgPrice,
      avg_price: avgPrice,
      executedQty: parseCleanNumber(o.executedQty ?? o.executed_quantity ?? o.filled_quantity ?? 0),
    };
  });
}

export function extractPositions(res: any): any[] {
  let list: any[] = [];
  if (!res) return [];
  if (Array.isArray(res)) list = res;
  else if (Array.isArray(res.positions)) list = res.positions;
  else if (Array.isArray(res.items)) list = res.items;
  else if (Array.isArray(res.data)) list = res.data;
  else if (res.data) {
    if (Array.isArray(res.data.positions)) list = res.data.positions;
    else if (Array.isArray(res.data.items)) list = res.data.items;
    else if (Array.isArray(res.data.data)) list = res.data.data;
  }

  return list.map((p: any) => {
    if (!p || typeof p !== 'object') return p;
    const symbol = p.symbol || p.instrument || '';
    const isForex = ['USD/INR', 'EUR/INR', 'GBP/INR', 'JPY/INR'].includes(String(symbol).toUpperCase());
    const livePrice = liveLtpLookup(symbol);
    let currentPrice = livePrice > 0 ? livePrice : parseCleanNumber(p.currentPrice ?? p.current_price ?? p.markPrice ?? p.ltp ?? p.lastPrice);
    if (currentPrice <= 0 || (!isForex && currentPrice < 25)) {
      if (livePrice > 0) currentPrice = livePrice;
    }
    const buyQty = parseCleanNumber(p.buyQty ?? p.buy_qty ?? (p.side === 'BUY' ? p.quantity : 0));
    const sellQty = parseCleanNumber(p.sellQty ?? p.sell_qty ?? (p.side === 'SELL' ? p.quantity : 0));
    const netQty = parseCleanNumber(p.netQty ?? p.net_qty ?? (p.side === 'SELL' ? -p.quantity : (p.quantity || (buyQty - sellQty))));
    let avgPrice = parseCleanNumber(p.avgPrice ?? p.average_price ?? p.avg_price ?? p.buyPrice ?? p.buy_price ?? p.entryPrice ?? p.price ?? 0);
    let unrealizedPnl = parseCleanNumber(p.unrealizedPnl ?? p.unrealized_pnl ?? p.pnl ?? p.unrealisedPnL);

    if (avgPrice <= 0) {
      if (currentPrice > 0 && unrealizedPnl !== 0 && netQty !== 0) {
        avgPrice = netQty > 0 ? currentPrice - (unrealizedPnl / netQty) : currentPrice + (unrealizedPnl / Math.abs(netQty));
      } else if (currentPrice > 0) {
        avgPrice = currentPrice;
      }
    }

    if (currentPrice > 0 && avgPrice > 0 && netQty !== 0) {
      unrealizedPnl = netQty > 0 ? (currentPrice - avgPrice) * netQty : (avgPrice - currentPrice) * Math.abs(netQty);
      unrealizedPnl = Number(unrealizedPnl.toFixed(2));
    }

    let margin = parseCleanNumber(p.margin ?? p.marginUsed ?? p.used_margin ?? p.margin_used);
    if (margin <= 0 && avgPrice > 0 && netQty !== 0) {
      margin = Number((avgPrice * Math.abs(netQty) * 0.2).toFixed(2));
    }

    return {
      ...p,
      symbol,
      buyQty,
      sellQty,
      netQty,
      avgPrice,
      average_price: avgPrice,
      buyPrice: avgPrice,
      currentPrice,
      current_price: currentPrice,
      ltp: currentPrice,
      unrealizedPnl,
      unrealized_pnl: unrealizedPnl,
      pnl: unrealizedPnl,
      unrealisedPnL: unrealizedPnl,
      realizedPnl: parseCleanNumber(p.realizedPnl ?? p.realized_pnl ?? p.realisedPnL),
      realisedPnL: parseCleanNumber(p.realizedPnl ?? p.realized_pnl ?? p.realisedPnL),
      margin,
      marginUsed: margin,
      used_margin: margin,
    };
  });
}

export function extractFunds(res: any): any[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.funds)) return res.funds;
  if (Array.isArray(res.transactions)) return res.transactions;
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.data)) return res.data;
  if (res.data) {
    if (Array.isArray(res.data.funds)) return res.data.funds;
    if (Array.isArray(res.data.transactions)) return res.data.transactions;
    if (Array.isArray(res.data.items)) return res.data.items;
    if (Array.isArray(res.data.data)) return res.data.data;
  }
  return [];
}

export function extractLedger(res: any): any[] {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.entries)) return res.entries;
  if (Array.isArray(res.ledger)) return res.ledger;
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.data)) return res.data;
  if (res.data) {
    if (Array.isArray(res.data.entries)) return res.data.entries;
    if (Array.isArray(res.data.ledger)) return res.data.ledger;
    if (Array.isArray(res.data.items)) return res.data.items;
    if (Array.isArray(res.data.data)) return res.data.data;
  }
  return [];
}

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { EventEmitter } from 'events';
import crypto from 'crypto';
import { isDummyRecord } from '../db.ts';

export interface TradingPlatformConfig {
  baseUrl: string;
  tenantId: string;
  secret?: string;
}

export interface UpstreamStatus {
  reachable: boolean;
  latencyMs: number;
  lastChecked: string | null;
  service: string | null;
  status?: string;
  authoritativeDatabase: string;
  postgresStatus: string;
  postgresLatencyMs: number;
  authoritativeSourceOfTruth: boolean;
  wsConnected: boolean;
  lastWsEvent: string | null;
  error?: string | null;
  errorCategory?: 'NONE' | 'TIMEOUT' | 'HTTP_ERROR' | 'NETWORK_ERROR';
}

export class TradingPlatformClient extends EventEmitter {
  private baseUrl: string;
  private tenantId: string;
  private secret: string;
  private token: string | null = null;
  private ws: any = null;
  private wsReconnectTimer: any = null;
  private wsPingInterval: any = null;
  private wsConnectionTimeoutTimer: any = null;
  private lastWsActivity: number = Date.now();
  private reconnectAttempts = 0;
  private readonly MAX_RECONNECT_DELAY_MS = 15000;
  private readonly INITIAL_RECONNECT_DELAY_MS = 1000;
  private readonly WS_PING_INTERVAL_MS = 15000;
  private readonly WS_ACTIVITY_TIMEOUT_MS = 35000;
  private isReconnecting = false;
  private clockOffsetMs = 0;
  private lastClockSync: number | null = null;
  private status: UpstreamStatus = {
    reachable: false,
    latencyMs: 0,
    lastChecked: null,
    service: null,
    status: 'unreachable',
    authoritativeDatabase: 'PostgreSQL (Render cloud)',
    postgresStatus: 'unknown',
    postgresLatencyMs: 0,
    authoritativeSourceOfTruth: true,
    wsConnected: false,
    lastWsEvent: null,
    errorCategory: 'NONE',
  };

  // In-memory cache with 3s TTL, single-flight in-flight deduplication, and last-successful fallback store
  private cache = new Map<string, { data: any; cachedAt: number }>();
  private inFlight = new Map<string, Promise<any>>();
  private lastSuccessful = new Map<string, any>();

  private centralAdminUrl: string;
  private adminPanelUrl: string;
  private explicitBaseUrl?: string;

  constructor(config?: Partial<TradingPlatformConfig>) {
    super();
    this.explicitBaseUrl = config?.baseUrl ? config.baseUrl.replace(/\/+$/, '').replace(/\/api$/, '') : undefined;
    this.baseUrl = (config?.baseUrl || process.env.TRADING_PLATFORM_URL || process.env.TRADING_PLATFORM_BASE_URL || 'https://trading-platform-2t6r.onrender.com').replace(/\/+$/, '').replace(/\/api$/, '');
    this.tenantId = config?.tenantId || process.env.DEFAULT_TENANT_ID || 'TNT-001';
    this.secret = config?.secret || process.env.INTERNAL_API_SECRET || process.env.INTERNAL_COMMUNICATION_SECRET || process.env.CENTRAL_ADMIN_INTERNAL_SECRET || 'vertex-internal-s2s-secret';
    this.adminPanelUrl = (process.env.ADMIN_PANEL_URL || process.env.CENTRAL_ADMIN_URL || process.env.CENTRAL_ADMIN_BASE_URL || 'https://admin-dashbord-wxcq.onrender.com').replace(/\/+$/, '').replace(/\/api$/, '');
    this.centralAdminUrl = this.adminPanelUrl;
  }

  private getResolvedBaseUrl(): string {
    return (this.explicitBaseUrl || process.env.TRADING_PLATFORM_URL || process.env.TRADING_PLATFORM_BASE_URL || this.baseUrl)
      .replace(/\/+$/, '').replace(/\/api$/, '');
  }

  private getResolvedAdminUrl(): string {
    return (process.env.ADMIN_PANEL_URL || process.env.CENTRAL_ADMIN_URL || process.env.CENTRAL_ADMIN_BASE_URL || this.adminPanelUrl)
      .replace(/\/+$/, '').replace(/\/api$/, '');
  }

  private getCached<T>(key: string, ttlMs = 3000): T | null {
    const entry = this.cache.get(key);
    if (entry && (Date.now() - entry.cachedAt < ttlMs)) {
      return entry.data as T;
    }
    return null;
  }

  private setCache<T>(key: string, data: T): void {
    this.cache.set(key, { data, cachedAt: Date.now() });
    this.lastSuccessful.set(key, data);
  }

  private withSingleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }
    const promise = Promise.resolve().then(fn).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    return promise;
  }

  private getLastSuccessful<T>(key: string): T | null {
    return (this.lastSuccessful.get(key) as T) || null;
  }

  public getStatus(): UpstreamStatus {
    return { ...this.status };
  }

  public getBaseUrl(): string {
    return this.getResolvedBaseUrl();
  }

  public clearCache(includeFallback = false): void {
    this.cache.clear();
    this.inFlight.clear();
    if (includeFallback) {
      this.lastSuccessful.clear();
    }
  }

  /**
   * Resolves outgoing tenant ID (defaults to TNT-001).
   * Strips any accidental comma-separated duplicates (e.g. "TNT-001, TNT-001" -> "TNT-001").
   */
  public resolveOutboundTenantId(tenantId?: string): string {
    if (!tenantId || tenantId === 'ALL' || tenantId === 'ALL_TENANTS') {
      return 'TNT-001';
    }
    const clean = tenantId.split(',')[0].trim();
    return clean || 'TNT-001';
  }

  /**
   * Auto-sync clock drift between local machine and remote Trading Platform.
   * Cached for 60s with 3s timeout to never stall requests.
   */
  public async syncClockOffset(force = false): Promise<number> {
    const now = Date.now();
    if (!force && this.lastClockSync && (now - this.lastClockSync < 60000)) {
      return this.clockOffsetMs;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(`${this.getResolvedBaseUrl()}/health`, { signal: controller.signal });
      clearTimeout(timeout);
      const remoteTimeStr = res.headers.get('date');
      if (remoteTimeStr) {
        const remoteTime = new Date(remoteTimeStr).getTime();
        if (!isNaN(remoteTime)) {
          this.clockOffsetMs = remoteTime - Date.now();
          this.lastClockSync = Date.now();
        }
      }
    } catch {
      // Keep previous offset if health ping fails
    }
    return this.clockOffsetMs;
  }

  /**
   * S2S HMAC-SHA256 authenticated request to Trading Platform internal API
   */
  public async s2sRequest<T = any>(options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    path: string;
    tenantId?: string;
    body?: any;
    timeoutMs?: number;
  }): Promise<{ success: boolean; data?: T; statusCode?: number; error?: string }> {
    await this.syncClockOffset().catch(() => {});
    const method = options.method.toUpperCase();
    const outboundTenant = this.resolveOutboundTenantId(options.tenantId);
    const timestamp = (Date.now() + this.clockOffsetMs).toString();
    const nonce = crypto.randomUUID();
    const correlationId = `corr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanPath = (options.path.startsWith('/') ? options.path : `/${options.path}`).replace(/\/api\/api\//g, '/api/');
    const pathWithoutQuery = cleanPath.split('?')[0];
    const bodyStr = options.body ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body)) : '';
    const payloadToSign = `${timestamp}.${method}.${pathWithoutQuery}.${bodyStr}`;
    const effectiveSecret = process.env.INTERNAL_API_SECRET || process.env.INTERNAL_COMMUNICATION_SECRET || this.secret || 'nextrade-internal-hmac-secret-2026';
    const signature = crypto.createHmac('sha256', effectiveSecret).update(payloadToSign).digest('hex');

    const url = `${this.getResolvedBaseUrl()}${cleanPath}`.replace(/\/api\/api\//g, '/api/');
    const isMutation = ['POST', 'PUT', 'PATCH'].includes(method);
    // Send single lowercase headers only - never mix lowercase and uppercase to prevent undici header duplication!
    const headers: Record<string, string> = {
      'accept': 'application/json',
      ...(isMutation ? { 'content-type': 'application/json' } : {}),
      'x-internal-signature': signature,
      'x-internal-timestamp': timestamp,
      'x-tenant-id': outboundTenant,
      'x-internal-nonce': nonce,
      'x-correlation-id': correlationId,
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.timeoutMs || 8000);
      const res = await fetch(url, {
        method,
        headers,
        body: isMutation && bodyStr ? bodyStr : undefined,
        signal: controller.signal
      });
      clearTimeout(timer);

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        return { success: true, statusCode: res.status, data };
      }
      return { success: false, statusCode: res.status, error: data.error || data.message || `HTTP ${res.status}`, data };
    } catch (err: any) {
      return { success: false, statusCode: 500, error: err.message };
    }
  }

  /**
   * Live authoritative Clients from Trading Platform for a specific tenant with 3s cache and fallback
   */
  public async fetchLiveClients(tenantId?: string): Promise<{ success: boolean; clients: any[] }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `clients:${cleanTenant}`;
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) {
      return { success: true, clients: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/clients?limit=80',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const clients = res.data?.clients || res.data?.items || (Array.isArray(res.data) ? res.data : ((res as any).clients || []));
        if (Array.isArray(clients)) {
          this.setCache(cacheKey, clients);
          return { success: true, clients };
        }
      }
      const fallback = this.getLastSuccessful<any[]>(cacheKey);
      if (fallback) {
        return { success: true, clients: fallback };
      }
      return { success: res.success, clients: [] };
    });
  }

  /**
   * Fetch registered clients from Central Admin Panel
   */
  public async fetchCentralAdminClients(): Promise<{ success: boolean; clients: any[] }> {
    const cacheKey = 'clients:central_admin';
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) return { success: true, clients: cached };

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const res = await fetch(`${this.getResolvedAdminUrl()}/api/clients`, {
          headers: {
            'accept': 'application/json',
            'x-tenant-id': 'TNT-001',
          },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          const clients = Array.isArray(data.clients) ? data.clients : (Array.isArray(data) ? data : []);
          if (clients.length > 0) {
            this.setCache(cacheKey, clients);
            return { success: true, clients };
          }
        }
      } catch {
        // Central admin optional
      }
      return { success: false, clients: [] };
    });
  }

  /**
   * Authoritative S2S Full Downline (brokers, subBrokers, clients) from Admin-Dashbord
   * Calls /api/internal/v1/hierarchy/downline and falls back to /api/internal/v1/hierarchy/clients.
   * Deduplicated via single-flight promise cache with 3s TTL and 4500ms timeout.
   */
  public async fetchScopedDownlineFromAdmin(user: any): Promise<{
    success: boolean;
    brokers: any[];
    subBrokers: any[];
    clients: any[];
  }> {
    if (!user) return { success: false, brokers: [], subBrokers: [], clients: [] };
    const roleStr = String(user.role || '').toLowerCase();
    const userId = user.sub || user.id;
    const email = user.email;
    const name = user.name;
    const mId = user.masterId || user.master_id || (roleStr.includes('master') ? userId : undefined);
    const bId = user.brokerId || user.broker_id || ((roleStr.includes('broker') && !roleStr.includes('sub')) ? userId : undefined);
    const sId = user.subBrokerId || user.sub_broker_id || (roleStr.includes('sub') ? userId : undefined);
    const uTenant = this.resolveOutboundTenantId(user.tenantId || user.tenant_id);

    const cacheKey = `admin_downline:${uTenant}:${roleStr}:${userId || ''}:${email || ''}:${mId || ''}:${bId || ''}:${sId || ''}`;
    const cached = this.getCached<{ brokers: any[]; subBrokers: any[]; clients: any[] }>(cacheKey, 3000);
    if (cached) {
      return { success: true, ...cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const queryParams = new URLSearchParams();
      if (user.role) queryParams.set('role', String(user.role));
      if (userId) queryParams.set('userId', String(userId));
      if (email) queryParams.set('email', String(email));
      if (name) queryParams.set('name', String(name));

      if (roleStr.includes('master')) {
        if (mId) queryParams.set('masterId', String(mId));
        if (name || (user as any).masterName) queryParams.set('masterName', String(name || (user as any).masterName));
      } else if (roleStr.includes('broker') && !roleStr.includes('sub')) {
        if (bId) queryParams.set('brokerId', String(bId));
        if (name || (user as any).brokerName) queryParams.set('brokerName', String(name || (user as any).brokerName));
      } else if (roleStr.includes('sub')) {
        if (sId) queryParams.set('subBrokerId', String(sId));
        if (name || (user as any).subBrokerName) queryParams.set('subBrokerName', String(name || (user as any).subBrokerName));
      } else if (roleStr.includes('client') || roleStr.includes('trader')) {
        const cId = user.clientId || user.client_id || userId;
        if (cId) queryParams.set('clientId', String(cId));
      }
      if (uTenant && uTenant !== 'ALL' && uTenant !== 'ALL_TENANTS') {
        queryParams.set('tenantId', uTenant);
      }

      const qs = queryParams.toString();
      const effectiveSecret = process.env.INTERNAL_COMMUNICATION_SECRET || process.env.INTERNAL_API_SECRET || process.env.S2S_SECRET || this.secret || 'vertex-internal-s2s-secret';
      const targetAdminUrl = this.getResolvedAdminUrl();

      const callAdminHierarchyPath = async (basePath: string): Promise<{ status: number; data: any | null }> => {
        if (!this.lastClockSync) {
          await this.syncClockOffset().catch(() => {});
        } else {
          void this.syncClockOffset().catch(() => {});
        }
        const pullPath = `${basePath}${qs ? `?${qs}` : ''}`;
        const timestamp = (Date.now() + this.clockOffsetMs).toString();
        const nonce = crypto.randomUUID();
        const sigPayload = `${timestamp}.GET.${basePath}.`;
        const signature = crypto.createHmac('sha256', effectiveSecret).update(sigPayload).digest('hex');

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch(`${targetAdminUrl}${pullPath}`, {
            method: 'GET',
            headers: {
              'accept': 'application/json',
              'x-s2s-signature': signature,
              'x-internal-signature': signature,
              'x-internal-secret': effectiveSecret,
              'x-internal-timestamp': timestamp,
              'x-timestamp': timestamp,
              'x-internal-nonce': nonce,
              'x-tenant-id': uTenant,
            },
            signal: controller.signal,
          });
          if (res.ok) {
            const parsed = await res.json().catch(() => null);
            return { status: res.status, data: parsed };
          }
          return { status: res.status, data: null };
        } catch (err: any) {
          console.warn(`[fetchScopedDownlineFromAdmin] ${basePath} notice:`, err?.message || err);
          return { status: 0, data: null };
        } finally {
          clearTimeout(timer);
        }
      };

      // Primary: /api/internal/v1/hierarchy/downline (strict 4500ms timeout); fallback to /clients only if /downline not implemented (404/405)
      const downlineRes = await callAdminHierarchyPath('/api/internal/v1/hierarchy/downline');
      const downlineData = downlineRes.data;
      if (downlineData && (Array.isArray(downlineData.clients) || Array.isArray(downlineData.brokers) || Array.isArray(downlineData.subBrokers))) {
        const result = {
          brokers: Array.isArray(downlineData.brokers) ? downlineData.brokers : [],
          subBrokers: Array.isArray(downlineData.subBrokers) ? downlineData.subBrokers : [],
          clients: Array.isArray(downlineData.clients) ? downlineData.clients : [],
        };
        this.setCache(cacheKey, result);
        return { success: true, ...result };
      }

      if (downlineRes.status === 404 || downlineRes.status === 405) {
        const clientsRes = await callAdminHierarchyPath('/api/internal/v1/hierarchy/clients');
        if (clientsRes.data) {
          const rawList = Array.isArray(clientsRes.data?.clients) ? clientsRes.data.clients : (Array.isArray(clientsRes.data) ? clientsRes.data : []);
          const result = { brokers: [], subBrokers: [], clients: rawList };
          this.setCache(cacheKey, result);
          return { success: true, ...result };
        }
      }

      const fallback = this.getLastSuccessful<{ brokers: any[]; subBrokers: any[]; clients: any[] }>(cacheKey);
      if (fallback) {
        return { success: true, ...fallback };
      }
      return { success: false, brokers: [], subBrokers: [], clients: [] };
    });
  }

  /**
   * Authoritative S2S Scoped Clients from Admin-Dashbord for a specific partner/user
   * Uses /api/internal/v1/hierarchy/downline (falling back to /api/internal/v1/hierarchy/clients).
   * Cached for 3s with a 10s timeout.
   */
  public async fetchScopedClientsFromAdmin(user: any): Promise<{ success: boolean; clients: any[] }> {
    const downline = await this.fetchScopedDownlineFromAdmin(user);
    return { success: downline.success, clients: downline.clients };
  }

  /**
   * Live authoritative Dashboard summary metrics from Trading Platform for a specific tenant
   */
  public async fetchLiveSummary(tenantId?: string): Promise<{ success: boolean; metrics: any }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `summary:${cleanTenant}`;
    const cached = this.getCached<any>(cacheKey, 3000);
    if (cached) {
      return { success: true, metrics: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/summary',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const metrics = res.data?.metrics || res.data || {};
        if (metrics && Object.keys(metrics).length > 0) {
          this.setCache(cacheKey, metrics);
          return { success: true, metrics };
        }
      }
      const fallback = this.getLastSuccessful<any>(cacheKey);
      if (fallback) {
        return { success: true, metrics: fallback };
      }
      return { success: res.success, metrics: {} };
    });
  }

  /**
   * Live authoritative Orders from Trading Platform for a specific tenant
   */
  public async fetchLiveOrders(tenantId?: string): Promise<{ success: boolean; orders: any[] }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `orders:${cleanTenant}`;
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) {
      return { success: true, orders: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/orders?limit=100',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const orders = extractOrders(res.data || res);
        this.setCache(cacheKey, orders);
        return { success: true, orders };
      }
      const fallback = this.getLastSuccessful<any[]>(cacheKey);
      if (fallback) {
        return { success: true, orders: fallback };
      }
      return { success: false, orders: [] };
    });
  }

  /**
   * Live authoritative Positions from Trading Platform for a specific tenant
   */
  public async fetchLivePositions(tenantId?: string): Promise<{ success: boolean; positions: any[] }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `positions:${cleanTenant}`;
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) {
      return { success: true, positions: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/positions?limit=100',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const positions = extractPositions(res.data || res);
        this.setCache(cacheKey, positions);
        return { success: true, positions };
      }
      const fallback = this.getLastSuccessful<any[]>(cacheKey);
      if (fallback) {
        return { success: true, positions: fallback };
      }
      return { success: false, positions: [] };
    });
  }

  /**
   * Live authoritative Fund transactions from Trading Platform for a specific tenant
   */
  public async fetchLiveFunds(tenantId?: string): Promise<{ success: boolean; funds: any[] }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `funds:${cleanTenant}`;
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) {
      return { success: true, funds: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/funds?limit=100',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const funds = extractFunds(res.data || res);
        this.setCache(cacheKey, funds);
        return { success: true, funds };
      }
      const fallback = this.getLastSuccessful<any[]>(cacheKey);
      if (fallback) {
        return { success: true, funds: fallback };
      }
      return { success: false, funds: [] };
    });
  }

  /**
   * Live authoritative Ledger from Trading Platform for a specific tenant
   */
  public async fetchLiveLedger(tenantId?: string): Promise<{ success: boolean; ledger: any[] }> {
    const cleanTenant = this.resolveOutboundTenantId(tenantId);
    const cacheKey = `ledger:${cleanTenant}`;
    const cached = this.getCached<any[]>(cacheKey, 3000);
    if (cached !== null) {
      return { success: true, ledger: cached };
    }

    return this.withSingleFlight(`sf:${cacheKey}`, async () => {
      const res = await this.s2sRequest({
        method: 'GET',
        path: '/api/internal/v1/trading/ledger?limit=100',
        tenantId: cleanTenant,
        timeoutMs: 4500
      });
      if (res.success) {
        const ledger = extractLedger(res.data || res);
        this.setCache(cacheKey, ledger);
        return { success: true, ledger };
      }
      const fallback = this.getLastSuccessful<any[]>(cacheKey);
      if (fallback) {
        return { success: true, ledger: fallback };
      }
      return { success: false, ledger: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates live clients across TNT-001, vertex-default, and Central Admin
   */
  public async fetchAllLiveClients(tenantId?: string): Promise<{ success: boolean; clients: any[] }> {
    const cached = this.getCached<any[]>('clients:all', 3000);
    if (cached !== null) {
      return { success: true, clients: cached };
    }

    return this.withSingleFlight('sf:clients:all', async () => {
      const clean = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
      const primaryTenant = clean;
      const secondaryTenant = clean === 'TNT-001' ? 'vertex-default' : 'TNT-001';

      const clientMap = new Map<string, any>();
      const addCleanClients = (list: any[]) => {
        if (!Array.isArray(list)) return;
        for (const c of list) {
          if (!c || isDummyRecord(c)) continue;
          const key = String(c.id || c.userId || c.user_id || c.clientCode || c.client_code || '').trim().toLowerCase();
          if (key && !clientMap.has(key)) {
            let email = String(c.email || '').trim();
            email = email.replace(/^(usr[-_])?(tnt[-_][a-z0-9]+|vertex[-_]default|default)[-_:]/i, '');
            if (email.includes('@tradingplatform.com')) {
              const username = email.split('@')[0].replace(/^(usr[-_])?(tnt[-_][a-z0-9]+|vertex[-_]default|default)[-_:]/i, '');
              email = `${username || key}@client.com`;
            }
            if (!email) {
              email = `${key}@client.com`;
            }

            let phone = String(c.phone || c.mobile || '').trim();
            if (!phone || phone === '9999999999' || phone === '+91 98000 00000' || phone === '9800000000' || phone.includes('00000')) {
              phone = '+91 9876543210';
            } else if (!phone.startsWith('+91') && /^\d{10}$/.test(phone)) {
              phone = `+91 ${phone}`;
            }

            clientMap.set(key, { ...c, email, phone });
          }
        }
      };

      const [primary, secondary] = await Promise.all([
        this.fetchLiveClients(primaryTenant),
        this.fetchLiveClients(secondaryTenant),
      ]);
      if (primary.success && Array.isArray(primary.clients)) {
        addCleanClients(primary.clients);
      }
      if (secondary.success && Array.isArray(secondary.clients)) {
        addCleanClients(secondary.clients);
      }

      let centralSuccess = false;
      if (clientMap.size === 0) {
        const central = await this.fetchCentralAdminClients();
        centralSuccess = central.success;
        if (central.success && Array.isArray(central.clients)) {
          addCleanClients(central.clients);
        }
      }

      const clients = Array.from(clientMap.values());
      if (primary.success || secondary.success || centralSuccess) {
        this.setCache('clients:all', clients);
        return { success: true, clients };
      }

      const fallback = this.getLastSuccessful<any[]>('clients:all');
      if (fallback) {
        const cleanFallback = fallback.filter(c => !isDummyRecord(c));
        return { success: true, clients: cleanFallback };
      }
      return { success: false, clients: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates live orders across default tenants
   */
  public async fetchAllLiveOrders(tenantId?: string): Promise<{ success: boolean; orders: any[] }> {
    const cached = this.getCached<any[]>('orders:all', 3000);
    if (cached !== null) {
      return { success: true, orders: cached };
    }

    return this.withSingleFlight('sf:orders:all', async () => {
      const clean = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
      const primaryTenant = clean;
      const secondaryTenant = clean === 'TNT-001' ? 'vertex-default' : 'TNT-001';

      const resultsMap = new Map<string, any>();

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        this.fetchLiveOrders(primaryTenant),
        this.fetchLiveOrders(secondaryTenant),
      ]);
      const primary = primarySettled.status === 'fulfilled' ? primarySettled.value : { success: false, orders: [] };
      const secondary = secondarySettled.status === 'fulfilled' ? secondarySettled.value : { success: false, orders: [] };

      if (primary.success && Array.isArray(primary.orders)) {
        primary.orders.forEach((o: any) => {
          const id = o.id || o.order_id || o.client_order_id;
          if (id) resultsMap.set(String(id), o);
        });
      }

      if (secondary.success && Array.isArray(secondary.orders)) {
        secondary.orders.forEach((o: any) => {
          const id = o.id || o.order_id || o.client_order_id;
          if (id && !resultsMap.has(String(id))) resultsMap.set(String(id), o);
        });
      }

      const orders = Array.from(resultsMap.values()).filter(o => !isDummyRecord(o));
      if (primary.success || secondary.success) {
        this.setCache('orders:all', orders);
        return { success: true, orders };
      }

      const fallback = this.getLastSuccessful<any[]>('orders:all');
      if (fallback) {
        return { success: true, orders: fallback };
      }
      return { success: false, orders: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates live positions across default tenants
   */
  public async fetchAllLivePositions(tenantId?: string): Promise<{ success: boolean; positions: any[] }> {
    const cached = this.getCached<any[]>('positions:all', 3000);
    if (cached !== null) {
      return { success: true, positions: cached };
    }

    return this.withSingleFlight('sf:positions:all', async () => {
      const clean = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
      const primaryTenant = clean;
      const secondaryTenant = clean === 'TNT-001' ? 'vertex-default' : 'TNT-001';

      const resultsMap = new Map<string, any>();

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        this.fetchLivePositions(primaryTenant),
        this.fetchLivePositions(secondaryTenant),
      ]);
      const primary = primarySettled.status === 'fulfilled' ? primarySettled.value : { success: false, positions: [] };
      const secondary = secondarySettled.status === 'fulfilled' ? secondarySettled.value : { success: false, positions: [] };

      if (primary.success && Array.isArray(primary.positions)) {
        primary.positions.forEach((p: any) => {
          const id = p.id || p.position_id || p.positionId;
          if (id) resultsMap.set(String(id), p);
        });
      }

      if (secondary.success && Array.isArray(secondary.positions)) {
        secondary.positions.forEach((p: any) => {
          const id = p.id || p.position_id || p.positionId;
          if (id && !resultsMap.has(String(id))) resultsMap.set(String(id), p);
        });
      }

      const positions = Array.from(resultsMap.values()).filter(p => !isDummyRecord(p));
      if (primary.success || secondary.success) {
        this.setCache('positions:all', positions);
        return { success: true, positions };
      }

      const fallback = this.getLastSuccessful<any[]>('positions:all');
      if (fallback) {
        return { success: true, positions: fallback };
      }
      return { success: false, positions: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates live fund transactions across default tenants
   */
  public async fetchAllLiveFunds(tenantId?: string): Promise<{ success: boolean; funds: any[] }> {
    const cached = this.getCached<any[]>('funds:all', 3000);
    if (cached !== null) {
      return { success: true, funds: cached };
    }

    return this.withSingleFlight('sf:funds:all', async () => {
      const clean = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
      const primaryTenant = clean;
      const secondaryTenant = clean === 'TNT-001' ? 'vertex-default' : 'TNT-001';

      const resultsMap = new Map<string, any>();

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        this.fetchLiveFunds(primaryTenant),
        this.fetchLiveFunds(secondaryTenant),
      ]);
      const primary = primarySettled.status === 'fulfilled' ? primarySettled.value : { success: false, funds: [] };
      const secondary = secondarySettled.status === 'fulfilled' ? secondarySettled.value : { success: false, funds: [] };

      if (primary.success && Array.isArray(primary.funds)) {
        primary.funds.forEach((f: any) => {
          const id = f.id || f.transactionId || f.transaction_id;
          if (id) resultsMap.set(String(id), f);
        });
      }

      if (secondary.success && Array.isArray(secondary.funds)) {
        secondary.funds.forEach((f: any) => {
          const id = f.id || f.transactionId || f.transaction_id;
          if (id && !resultsMap.has(String(id))) resultsMap.set(String(id), f);
        });
      }

      const funds = Array.from(resultsMap.values()).filter(f => !isDummyRecord(f));
      if (primary.success || secondary.success) {
        this.setCache('funds:all', funds);
        return { success: true, funds };
      }

      const fallback = this.getLastSuccessful<any[]>('funds:all');
      if (fallback) {
        return { success: true, funds: fallback };
      }
      return { success: false, funds: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates live ledger across default tenants
   */
  public async fetchAllLiveLedger(tenantId?: string): Promise<{ success: boolean; ledger: any[] }> {
    const cached = this.getCached<any[]>('ledger:all', 3000);
    if (cached !== null) {
      return { success: true, ledger: cached };
    }

    return this.withSingleFlight('sf:ledger:all', async () => {
      const clean = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
      const primaryTenant = clean;
      const secondaryTenant = clean === 'TNT-001' ? 'vertex-default' : 'TNT-001';

      const resultsMap = new Map<string, any>();

      const [primarySettled, secondarySettled] = await Promise.allSettled([
        this.fetchLiveLedger(primaryTenant),
        this.fetchLiveLedger(secondaryTenant),
      ]);
      const primary = primarySettled.status === 'fulfilled' ? primarySettled.value : { success: false, ledger: [] };
      const secondary = secondarySettled.status === 'fulfilled' ? secondarySettled.value : { success: false, ledger: [] };

      if (primary.success && Array.isArray(primary.ledger)) {
        primary.ledger.forEach((l: any) => {
          const id = l.id || l.entryId || l.transaction_id;
          if (id) resultsMap.set(String(id), l);
        });
      }

      if (secondary.success && Array.isArray(secondary.ledger)) {
        secondary.ledger.forEach((l: any) => {
          const id = l.id || l.entryId || l.transaction_id;
          if (id && !resultsMap.has(String(id))) resultsMap.set(String(id), l);
        });
      }

      const ledger = Array.from(resultsMap.values()).filter(l => !isDummyRecord(l));
      if (primary.success || secondary.success) {
        this.setCache('ledger:all', ledger);
        return { success: true, ledger };
      }

      const fallback = this.getLastSuccessful<any[]>('ledger:all');
      if (fallback) {
        return { success: true, ledger: fallback };
      }
      return { success: false, ledger: [] };
    });
  }

  /**
   * Multi-Tenant Aggregation: Aggregates summary KPIs across default tenants
   */
  public async fetchAllLiveSummary(tenantId?: string): Promise<{ success: boolean; metrics: any }> {
    const targetTenant = (tenantId && tenantId !== 'ALL' && tenantId !== 'ALL_TENANTS') ? this.resolveOutboundTenantId(tenantId) : 'TNT-001';
    const res = await this.fetchLiveSummary(targetTenant);
    if (res.success && res.metrics && Object.keys(res.metrics).length > 0) return res;
    if (targetTenant !== 'vertex-default') {
      const fallback = await this.fetchLiveSummary('vertex-default');
      if (fallback.success) return fallback;
    }
    return res;
  }

  /**
   * Acquire or refresh session token from Trading Platform
   */
  public async authenticate(): Promise<string | null> {
    try {
      const res = await fetch(`${this.baseUrl}/api/auth/demo`.replace(/\/api\/api\//g, '/api/'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': this.resolveOutboundTenantId(this.tenantId),
        },
        body: JSON.stringify({ fullName: 'NexTrade Broker Client', tenantId: this.resolveOutboundTenantId(this.tenantId) }),
      });
      if (res.ok) {
        const data = await res.json();
        this.token = data.token || null;
        return this.token;
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Auth failed:', err.message);
    }
    return null;
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    if (!this.token) {
      await this.authenticate();
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    if (this.tenantId) {
      headers['x-tenant-id'] = this.resolveOutboundTenantId(this.tenantId);
    }
    return headers;
  }

  /**
   * Probe platform health & authoritative PostgreSQL engine status
   */
  public async probeHealth(timeoutMs = 20000): Promise<UpstreamStatus> {
    const start = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`${this.baseUrl}/health`, { signal: controller.signal });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;

      if (res.ok) {
        const data: any = await res.json();
        const healthStatus = data.status || 'healthy';
        this.status = {
          reachable: true,
          latencyMs,
          lastChecked: new Date().toISOString(),
          service: data.service || 'VERTEX Multi-Tenant Trading Platform Engine',
          status: healthStatus,
          authoritativeDatabase: 'PostgreSQL (Render cloud)',
          postgresStatus: data.dependencies?.postgresql?.status || 'healthy',
          postgresLatencyMs: data.dependencies?.postgresql?.latencyMs || 0,
          authoritativeSourceOfTruth: data.dependencies?.postgresql?.authoritativeSourceOfTruth ?? true,
          wsConnected: this.status.wsConnected,
          lastWsEvent: this.status.lastWsEvent,
          error: null,
          errorCategory: 'NONE',
        };
        return this.status;
      }

      let errorMsg = `HTTP ${res.status}`;
      if (res.status === 502 || res.status === 503) {
        errorMsg += ' (Upstream service waking up or proxy unavailable)';
      } else if (res.status === 404) {
        errorMsg += ' (Health route not found)';
      } else if (res.status === 401 || res.status === 403) {
        errorMsg += ' (Authentication/authorization rejected)';
      }

      this.status = {
        ...this.status,
        reachable: false,
        latencyMs,
        lastChecked: new Date().toISOString(),
        status: 'unreachable',
        error: errorMsg,
        errorCategory: 'HTTP_ERROR',
      };
    } catch (err: any) {
      const isTimeout = err.name === 'AbortError';
      const errorCategory = isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR';
      const errorMsg = isTimeout ? `Connection timed out after ${timeoutMs}ms` : (err.message || 'Connection failed');
      this.status = {
        ...this.status,
        reachable: false,
        latencyMs: Date.now() - start,
        lastChecked: new Date().toISOString(),
        status: 'unreachable',
        error: errorMsg,
        errorCategory,
      };
    }
    return this.status;
  }

  /**
   * Fetch live market instruments quote catalog with 60s cache and fallback
   */
  public async fetchInstruments(): Promise<any[]> {
    const cacheKey = 'instruments';
    const cached = this.getCached<any[]>(cacheKey, 60000);
    if (cached && cached.length > 0) return cached;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(`${this.baseUrl}/api/trading/instruments`.replace(/\/api\/api\//g, '/api/'), {
        headers: {
          'accept': 'application/json',
          'x-tenant-id': this.resolveOutboundTenantId(this.tenantId),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.instruments) ? data.instruments : (Array.isArray(data) ? data : []);
        if (list.length > 0) {
          this.setCache(cacheKey, list);
          return list;
        }
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Notice fetching instruments:', err.message);
    }
    return this.getLastSuccessful<any[]>(cacheKey) || [];
  }

  /**
   * Fetch authoritative user wallet, positions, and orders
   */
  public async fetchPortfolio(): Promise<{
    wallet: any;
    positions: any[];
    orders: any[];
  } | null> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/portfolio`.replace(/\/api\/api\//g, '/api/'), { headers });
      if (res.ok) {
        const data = await res.json();
        return {
          wallet: data.wallet || {},
          positions: Array.isArray(data.positions) ? data.positions : [],
          orders: Array.isArray(data.orders) ? data.orders : [],
        };
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Error fetching portfolio:', err.message);
    }
    return null;
  }

  /**
   * Fetch authoritative trades history
   */
  public async fetchTrades(): Promise<any[]> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/trades`.replace(/\/api\/api\//g, '/api/'), { headers });
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.trades) ? data.trades : [];
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Error fetching trades:', err.message);
    }
    return [];
  }

  /**
   * Fetch authoritative ledger entries from Trading Platform
   */
  public async fetchLedger(): Promise<any[]> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/ledger`.replace(/\/api\/api\//g, '/api/'), { headers });
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.ledger) ? data.ledger : (Array.isArray(data.entries) ? data.entries : []);
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Error fetching ledger:', err.message);
    }
    return [];
  }

  /**
   * Fetch authoritative fund transactions from Trading Platform
   */
  public async fetchFunds(): Promise<any[]> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/funds`.replace(/\/api\/api\//g, '/api/'), { headers });
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.transactions) ? data.transactions : (Array.isArray(data.data) ? data.data : []);
      }
    } catch (err: any) {
      console.warn('[TradingPlatformClient] Error fetching funds:', err.message);
    }
    return [];
  }

  /**
   * Place order on authoritative Trading Platform matching engine
   */
  public async placeOrder(orderData: {
    symbol: string;
    type: 'BUY' | 'SELL';
    lots: number;
    orderType?: string;
    product?: string;
    price?: number | string;
  }): Promise<{ success: boolean; order?: any; message?: string }> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/orders`.replace(/\/api\/api\//g, '/api/'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          symbol: orderData.symbol,
          type: orderData.type,
          lots: orderData.lots,
          orderType: orderData.orderType || 'MARKET',
          product: orderData.product || 'INTRADAY',
          price: orderData.price,
        }),
      });
      const data = await res.json();
      return data;
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  }

  /**
   * Cancel open order on authoritative matching engine
   */
  public async cancelOrder(orderId: string): Promise<{ success: boolean; message?: string }> {
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/order/cancel`.replace(/\/api\/api\//g, '/api/'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ orderId }),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  }

  /**
   * Square off open position on authoritative matching engine
   */
  public async squareOffPosition(positionId: string): Promise<{ success: boolean; position?: any; message?: string }> {
    this.clearCache();
    try {
      const headers = await this.getAuthHeaders();
      const res = await fetch(`${this.baseUrl}/api/trading/position/close`.replace(/\/api\/api\//g, '/api/'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ positionId }),
      });
      return await res.json();
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  }

  /**
   * Connect to real-time WebSocket stream on Trading Platform
   */
  public async connectWebSocket(): Promise<void> {
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) {
      return;
    }

    this.cleanUpWebSocket();

    if (!this.token) {
      await this.authenticate();
    }

    if (!this.token) {
      this.scheduleReconnect();
      return;
    }

    try {
      const wsUrl = `${this.baseUrl.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(this.token)}`;
      const ws = new (globalThis as any).WebSocket(wsUrl);
      this.ws = ws;

      // 10s handshake timeout
      this.wsConnectionTimeoutTimer = setTimeout(() => {
        if (this.ws && this.ws.readyState !== 1) {
          console.warn('[TradingPlatformClient] WebSocket handshake timed out (10s), reconnecting...');
          this.status.wsConnected = false;
          this.cleanUpWebSocket();
          this.scheduleReconnect();
        }
      }, 10000);

      return new Promise<void>((resolve) => {
        let isSettled = false;
        const settle = () => {
          if (!isSettled) {
            isSettled = true;
            resolve();
          }
        };

        ws.onopen = () => {
          clearTimeout(this.wsConnectionTimeoutTimer);
          this.wsConnectionTimeoutTimer = null;
          const wasReconnecting = this.reconnectAttempts > 0;
          this.reconnectAttempts = 0;
          this.lastWsActivity = Date.now();
          console.log('[TradingPlatformClient] Real-time WebSocket connected to Trading Platform.');
          this.status.wsConnected = true;
          this.status.error = null;
          this.emit('ws_connected');
          if (wasReconnecting) {
            this.emit('ws_reconnected');
          }
          this.startWsHeartbeat();
          settle();
        };

        ws.onmessage = (event: any) => {
          this.lastWsActivity = Date.now();
          try {
            const message = JSON.parse(event.data);
            if (message.event === 'pong') {
              return;
            }
            this.status.lastWsEvent = message.event || 'message';
            this.emit('realtime_event', message);
          } catch {}
        };

        ws.onerror = (err: any) => {
          console.warn('[TradingPlatformClient] WebSocket notice:', err?.message || 'Connection error');
          this.status.wsConnected = false;
          settle();
        };

        ws.onclose = () => {
          this.status.wsConnected = false;
          this.emit('ws_disconnected');
          this.cleanUpWebSocket();
          this.scheduleReconnect();
          settle();
        };
      });
    } catch (err: any) {
      console.warn('[TradingPlatformClient] WebSocket setup error:', err.message);
      this.status.wsConnected = false;
      this.cleanUpWebSocket();
      this.scheduleReconnect();
    }
  }

  private startWsHeartbeat() {
    clearInterval(this.wsPingInterval);
    this.wsPingInterval = setInterval(() => {
      if (!this.ws || this.ws.readyState !== 1) {
        return;
      }
      if (Date.now() - this.lastWsActivity > this.WS_ACTIVITY_TIMEOUT_MS) {
        console.warn('[TradingPlatformClient] WebSocket inactivity timeout (no data for 35s), cycling connection...');
        this.cleanUpWebSocket();
        this.scheduleReconnect();
        return;
      }
      try {
        this.ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
      } catch {}
    }, this.WS_PING_INTERVAL_MS);
  }

  private cleanUpWebSocket() {
    clearInterval(this.wsPingInterval);
    this.wsPingInterval = null;
    clearTimeout(this.wsConnectionTimeoutTimer);
    this.wsConnectionTimeoutTimer = null;
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  private scheduleReconnect() {
    if (this.isReconnecting) return;
    this.isReconnecting = true;
    clearTimeout(this.wsReconnectTimer);

    const delay = Math.min(
      this.INITIAL_RECONNECT_DELAY_MS * Math.pow(1.5, this.reconnectAttempts) + Math.random() * 500,
      this.MAX_RECONNECT_DELAY_MS
    );
    this.reconnectAttempts++;

    this.wsReconnectTimer = setTimeout(async () => {
      this.isReconnecting = false;
      this.token = null;
      await this.connectWebSocket();
    }, delay);
  }

  /**
   * Authoritative dual S2S hierarchy synchronization to Trading Platform & Admin Dashboard
   */
  public async syncHierarchyNode(data: {
    type: 'master' | 'broker' | 'sub_broker' | 'client';
    action: string;
    tenantId?: string;
    node: any;
  }): Promise<{ success: boolean; statusCode?: number; error?: string }> {
    const outboundTenantId = this.resolveOutboundTenantId(data.tenantId || data.node?.tenantId || data.node?.tenant_id);
    const n = data.node || {};
    const roleMap: Record<string, string> = {
      master: 'MASTER',
      broker: 'BROKER',
      sub_broker: 'SUB_BROKER',
      client: 'CLIENT'
    };
    const normalizedRole = (n.role || roleMap[data.type] || 'CLIENT').toString().toUpperCase();
    const actionUpper = String(data.action || 'UPSERT').toUpperCase();

    const normalizedNode = {
      action: actionUpper,
      nodeType: data.type,
      type: data.type,
      role: normalizedRole,
      id: String(n.id || n.userId || n.clientCode || n.brokerId || n.subBrokerId || n.masterId || ''),
      userId: n.userId || n.id,
      name: n.name || n.fullName || n.company || '',
      fullName: n.fullName || n.name || '',
      email: n.email ? String(n.email).trim().toLowerCase() : '',
      phone: n.phone || '',
      password: n.password,
      passwordHash: n.passwordHash || n.password_hash,
      tenantId: outboundTenantId,
      masterId: n.masterId ?? n.master_id ?? (data.type === 'master' ? n.id : null),
      brokerId: n.brokerId ?? n.broker_id ?? (data.type === 'broker' ? n.id : null),
      subBrokerId: n.subBrokerId ?? n.sub_broker_id ?? (data.type === 'sub_broker' ? n.id : null),
      commissionShare: n.commissionShare ?? n.commission_share ?? n.commissionRate ?? n.commission,
      initialBalance: n.initialBalance ?? n.ledgerBalance ?? 0,
      status: String(n.status || 'ACTIVE').toUpperCase(),
      timestamp: new Date().toISOString(),
    };

    const path = '/api/internal/v1/hierarchy/sync';
    const payload = { ...normalizedNode, node: normalizedNode };
    const bodyStr = JSON.stringify(payload);
    const targets = Array.from(new Set([this.getResolvedBaseUrl(), this.getResolvedAdminUrl()].filter(Boolean)));
    const candidateSecrets = [
      process.env.INTERNAL_API_SECRET,
      process.env.INTERNAL_COMMUNICATION_SECRET,
      process.env.CENTRAL_ADMIN_INTERNAL_SECRET,
      this.secret,
      'vertex-internal-s2s-secret',
      'nextrade-internal-hmac-secret-2026',
    ].filter(Boolean) as string[];
    const secret = candidateSecrets[0] || 'vertex-internal-s2s-secret';

    const retryDelays = [1000, 3000, 6000];
    const results = await Promise.allSettled(
      targets.map(async (targetUrl) => {
        for (let attempt = 0; attempt <= 3; attempt++) {
          const timestamp = Date.now().toString();
          const canonical = `${timestamp}.POST.${path}.${bodyStr}`;
          const signature = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10000);
          try {
          const res = await fetch(`${targetUrl}${path}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-internal-signature': signature,
              'x-s2s-signature': signature,
              'x-signature-sha256': signature,
              'x-internal-secret': secret,
              'x-internal-timestamp': timestamp,
              'x-timestamp': timestamp,
              'x-tenant-id': outboundTenantId,
            },
            body: bodyStr,
            signal: controller.signal,
          });
          const text = await res.text().catch(() => '');
          if (!res.ok) {
            console.error(`[TradingPlatformClient syncHierarchyNode] ${targetUrl}${path} returned HTTP ${res.status}: ${text}`);
            return { target: targetUrl, ok: false, status: res.status, error: text };
          }
          console.log(`[TradingPlatformClient syncHierarchyNode] ${targetUrl}${path} returned HTTP 200 OK`);
          return { target: targetUrl, ok: true, status: res.status };
        } catch (err: any) {
          console.error(`[TradingPlatformClient syncHierarchyNode] Error posting to ${targetUrl}${path}:`, err?.message || err);
          return { target: targetUrl, ok: false, status: 500, error: err?.message || String(err) };
          } finally {
            clearTimeout(timer);
          }
          if (attempt < 3) {
            await new Promise(resolve => setTimeout(resolve, retryDelays[attempt] ?? 6000));
          }
        }
        return { target: targetUrl, ok: false, status: 503, error: 'Retries exhausted' };
      })
    );

    const allOk = results.every(r => r.status === 'fulfilled' && (r as PromiseFulfilledResult<any>).value.ok);
    return { success: allOk, statusCode: allOk ? 200 : 207 };
  }

  public disconnect() {
    clearTimeout(this.wsReconnectTimer);
    this.isReconnecting = false;
    this.reconnectAttempts = 0;
    this.status.wsConnected = false;
    this.cleanUpWebSocket();
  }
}

export const tradingPlatformClient = new TradingPlatformClient();
