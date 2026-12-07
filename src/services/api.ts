/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AuthenticatedUser,
  Client,
  FundTransaction,
  LedgerEntry,
  MarketInstrument,
  MetricSummary,
  OperationsQueueItem,
  Order,
  Position,
  ReportItem,
  SettingsState,
  TenantBranding,
  TurnoverTrendPoint,
  AccountActivityBar,
  AuditLog,
  AnalyticsData,
} from '../types';

const RAW_API_BASE = (
  typeof import.meta !== 'undefined' && ((import.meta as any).env?.VITE_API_URL || (import.meta as any).env?.VITE_API_BASE_URL)
    ? ((import.meta as any).env.VITE_API_URL || (import.meta as any).env.VITE_API_BASE_URL)
    : ''
).replace(/\/+$/, '');

// Safeguard: Never target localhost or obsolete onrender domains in production bundle
const isProd = typeof import.meta !== 'undefined' && Boolean((import.meta as any).env?.PROD);
export const API_BASE = (isProd && (
  RAW_API_BASE.includes('localhost') ||
  RAW_API_BASE.includes('127.0.0.1') ||
  RAW_API_BASE.includes('user-panel-dashbord.onrender.com') ||
  RAW_API_BASE.includes('trading-platform-3-1v13') ||
  RAW_API_BASE.includes('admin-dashbord-2')
))
  ? ''
  : RAW_API_BASE;

export const API_BASE_URL = API_BASE;

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path.replace(/\/api\/api\//g, '/api/');
  const cleanBase = API_BASE.replace(/\/+$/, '').replace(/\/api$/, '');
  let cleanPath = path.startsWith('/') ? path : `/${path}`;
  cleanPath = cleanPath.replace(/^\/api\/api\//, '/api/');
  return `${cleanBase}${cleanPath}`.replace(/\/api\/api\//g, '/api/');
}

export const buildApiUrl = resolveApiUrl;

let currentAuthToken = '';

export function setAuthToken(token: string) {
  currentAuthToken = token;
  if (typeof window !== 'undefined' && window.localStorage) {
    if (token) {
      localStorage.setItem('nextrade_auth_token', token);
      localStorage.setItem('token', token);
    } else {
      localStorage.removeItem('nextrade_auth_token');
      localStorage.removeItem('token');
      localStorage.removeItem('nextrade_auth_user');
      localStorage.removeItem('admin_token');
      localStorage.removeItem('broker_token');
    }
  }
}

export function getAuthToken(): string {
  if (currentAuthToken) return currentAuthToken;
  if (typeof window !== 'undefined' && window.localStorage) {
    return (
      localStorage.getItem('nextrade_auth_token') ||
      localStorage.getItem('token') ||
      localStorage.getItem('admin_token') ||
      localStorage.getItem('broker_token') ||
      localStorage.getItem('authToken') ||
      localStorage.getItem('access_token') ||
      ''
    );
  }
  return '';
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `IDEMP-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});
  const { timeoutMs, ...restInit } = init;

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  // Set default content type if body is present
  if (restInit.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const url = typeof input === 'string' ? resolveApiUrl(input) : input;
  const controller = (!restInit.signal && timeoutMs) ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  const fetchInit: RequestInit = {
    ...restInit,
    headers,
    ...(controller ? { signal: controller.signal } : {}),
  };

  try {
    const res = await fetch(url, fetchInit);
    return res;
  } catch (err) {
    // If external host is unreachable and not aborted, fallback to relative local route
    if (!controller?.signal.aborted && typeof input === 'string' && !input.startsWith('http')) {
      return fetch(input, fetchInit);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeClients(data: any): Client[] {
  let list: any[] = [];
  if (Array.isArray(data)) {
    list = data;
  } else if (Array.isArray(data?.clients)) {
    list = data.clients;
  } else if (Array.isArray(data?.data)) {
    list = data.data;
  } else if (Array.isArray(data?.items)) {
    list = data.items;
  }

  return list.map((item: any) => {
    const id = String(item.id || item._id || item.clientId || item.userId || item.clientCode || `CLI-${Math.random().toString(36).slice(2, 7).toUpperCase()}`);
    let email = String(item.email || '').trim();
    email = email.replace(/^(usr[-_])?(tnt[-_][a-z0-9]+|vertex[-_]default|default)[-_:]/i, '');
    if (email.includes('@tradingplatform.com')) {
      const username = email.split('@')[0].replace(/^(usr[-_])?(tnt[-_][a-z0-9]+|vertex[-_]default|default)[-_:]/i, '');
      email = `${username || id.toLowerCase()}@client.com`;
    }
    if (!email) {
      email = `${id.toLowerCase()}@client.com`;
    }

    let phone = String(item.phone || item.mobile || '').trim();
    if (!phone || phone === '9999999999' || phone === '+91 98000 00000' || phone === '9800000000' || phone.includes('00000')) {
      phone = '+91 9876543210';
    } else if (!phone.startsWith('+91') && /^\d{10}$/.test(phone)) {
      phone = `+91 ${phone}`;
    }

    return {
      id,
      userId: item.userId || item.user_id || id,
      clientCode: item.clientCode || item.client_code || id,
      name: String(item.name || item.fullName || item.username || 'Unnamed Client'),
      email,
      phone,
      pan: String(item.pan || 'N/A'),
      status: (item.status === 'Active' || item.status === 'Inactive' || item.status === 'Suspended')
        ? item.status
        : (item.isActive === false ? 'Inactive' : 'Active'),
      isDemo: item.isDemo !== undefined ? Boolean(item.isDemo) : Boolean(item.accountType === 'demo' || item.type === 'demo'),
      ledgerBalance: Number(item.ledgerBalance ?? item.balance ?? 0),
      openPnL: Number(item.openPnL ?? item.openPnl ?? item.pnl ?? 0),
      openPnl: Number(item.openPnL ?? item.openPnl ?? item.pnl ?? 0),
      peakLedger: Number(item.peakLedger ?? item.ledgerBalance ?? item.balance ?? 0),
      marginUsed: Number(item.marginUsed ?? item.margin ?? 0),
      income: Number(item.income ?? 0),
      marginAvailable: Number(item.marginAvailable ?? item.availableMargin ?? (item.ledgerBalance ?? item.balance ?? 0)),
      availableMargin: Number(item.marginAvailable ?? item.availableMargin ?? (item.ledgerBalance ?? item.balance ?? 0)),
      brokerId: String(item.brokerId || item.broker_id || ''),
      brokerName: String(item.brokerName || item.broker_name || ''),
      subBrokerId: String(item.subBrokerId || item.sub_broker_id || ''),
      subBrokerName: String(item.subBrokerName || item.sub_broker_name || ''),
      masterId: String(item.masterId || item.master_id || ''),
      masterName: String(item.masterName || item.master_name || ''),
      tenantId: String(item.tenantId || item.tenant_id || 'TNT-001'),
      kycStatus: (item.kycStatus === 'Verified' || item.kycStatus === 'Pending' || item.kycStatus === 'Rejected')
        ? item.kycStatus
        : 'Verified',
      kycDocuments: Array.isArray(item.kycDocuments) ? item.kycDocuments : ['PAN_Card.pdf'],
      createdDate: String(item.createdDate || item.createdAt || new Date().toISOString().slice(0, 10)),
      lastActive: String(item.lastActive || item.updatedAt || 'Just now'),
      riskLimit: Number(item.riskLimit ?? 500000),
      isLive: item.isLive !== undefined ? Boolean(item.isLive) : true,
    } as Client;
  });
}

export const api = {
  // Auth & Roles
  async login(identifier: string, password: string): Promise<{ success: boolean; user: AuthenticatedUser; token: string; tenant?: TenantBranding }> {
    const res = await fetch(resolveApiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Login failed. Please check your credentials.');
    }
    if (data.token) {
      setAuthToken(data.token);
    }
    return data;
  },

  async register(formData: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    role?: string;
    organization?: string;
    pan?: string;
  }): Promise<{ success: boolean; user: AuthenticatedUser; token?: string; redirectToTradingPlatform?: boolean; tradingPlatformUrl?: string; message?: string; tenant?: TenantBranding }> {
    const res = await fetch(resolveApiUrl('/api/auth/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Registration failed. Please try again.');
    }
    if (data.token && !data.redirectToTradingPlatform) {
      setAuthToken(data.token);
    }
    return data;
  },

  async logout(): Promise<void> {
    try {
      await authenticatedFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setAuthToken('');
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    const res = await authenticatedFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Failed to update password.');
    }
    return data;
  },

  async getMe(): Promise<{ user: AuthenticatedUser; tenant: TenantBranding; token: string }> {
    const res = await authenticatedFetch('/api/auth/me');
    if (!res.ok && res.status === 401) {
      throw new Error('Unauthorized');
    }
    const data = await res.json();
    if (data.token) {
      setAuthToken(data.token);
    }
    return { user: data.user, tenant: data.tenant, token: data.token };
  },

  async switchRole(role: string): Promise<{ user: AuthenticatedUser; token: string }> {
    const token = getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(resolveApiUrl('/api/auth/switch-role'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (data.token) {
      setAuthToken(data.token);
    }
    return { user: data.user, token: data.token };
  },

  // Authoritative Unified Bootstrap Live Feed
  async getBootstrap(tenantId?: string): Promise<{
    user: AuthenticatedUser;
    metrics: MetricSummary;
    clients: Client[];
    orders: Order[];
    positions: Position[];
    funds: FundTransaction[];
    fundTransactions?: FundTransaction[];
    ledger: LedgerEntry[];
    ledgerEntries?: LedgerEntry[];
    instruments: MarketInstrument[];
    tenant: TenantBranding;
    settings: SettingsState;
    timestamp: string;
  }> {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    const res = await authenticatedFetch(`/api/bootstrap${q}`);
    const data = await res.json();
    const rawFunds = data.funds || data.fundTransactions || [];
    const rawLedger = data.ledger || data.ledgerEntries || [];
    return {
      user: data.user,
      metrics: data.metrics,
      clients: normalizeClients(data.clients || []),
      orders: data.orders || [],
      positions: data.positions || [],
      funds: rawFunds,
      fundTransactions: rawFunds,
      ledger: rawLedger,
      ledgerEntries: rawLedger,
      instruments: data.instruments || [],
      tenant: data.tenant,
      settings: data.settings,
      timestamp: data.timestamp,
    };
  },

  async switchTenant(tenantId: string): Promise<{ success: boolean; tenantId: string }> {
    const res = await authenticatedFetch('/api/tenant/switch', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
    return res.json();
  },

  // Dashboard Summary & Live Metrics
  async getDashboardMetrics(): Promise<{
    metrics: MetricSummary;
    turnoverTrend: TurnoverTrendPoint[];
    accountActivity: AccountActivityBar[];
    operationsQueue: OperationsQueueItem[];
  }> {
    const res = await authenticatedFetch('/api/dashboard/metrics');
    const data = await res.json();
    return {
      metrics: data.metrics,
      turnoverTrend: data.turnoverTrend,
      accountActivity: data.accountActivity,
      operationsQueue: data.operationsQueue,
    };
  },

  async getDashboardSummary(): Promise<{
    metrics: MetricSummary;
    turnoverTrend: TurnoverTrendPoint[];
    accountActivity: AccountActivityBar[];
    operationsQueue: OperationsQueueItem[];
  }> {
    return this.getDashboardMetrics();
  },

  // Market Watch
  async getMarketWatch(): Promise<MarketInstrument[]> {
    const res = await authenticatedFetch('/api/market-watch');
    const data = await res.json();
    return data.instruments;
  },

  // Clients
  async getClients(params?: { q?: string; status?: string; hideDemo?: boolean; accountType?: string; signal?: AbortSignal }): Promise<Client[]> {
    const query = new URLSearchParams();
    if (params?.q) query.set('q', params.q);
    if (params?.status && params.status !== 'All statuses') query.set('status', params.status);
    if (params?.hideDemo) query.set('hideDemo', 'true');
    if (params?.accountType) query.set('accountType', params.accountType);

    const queryString = query.toString() ? `?${query.toString()}` : '';
    let res = await authenticatedFetch(`/api/clients${queryString}`, { signal: params?.signal, timeoutMs: 6000 });
    if (!res.ok) {
      res = await authenticatedFetch(`/api/admin/clients${queryString}`, { signal: params?.signal, timeoutMs: 6000 });
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch clients: ${res.statusText}`);
    }
    const data = await res.json();
    return normalizeClients(data);
  },

  async fetchClients(params?: { q?: string; status?: string; hideDemo?: boolean; accountType?: string; signal?: AbortSignal }): Promise<Client[]> {
    return this.getClients(params);
  },

  async getClientById(id: string): Promise<{ client: Client; orders: Order[]; positions: Position[]; ledger?: LedgerEntry[] }> {
    const res = await authenticatedFetch(`/api/clients/${id}`);
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Client query failed');
    return data;
  },

  async createClient(clientData: Partial<Client> & { initialMargin?: number; password?: string }): Promise<Client> {
    const res = await authenticatedFetch('/api/clients', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify(clientData),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to create client');
    return data.client;
  },

  // Brokers & Hierarchy Nodes
  async getHierarchyDownline(signal?: AbortSignal): Promise<{ brokers: any[]; subBrokers: any[]; clients: Client[] }> {
    const res = await authenticatedFetch('/api/hierarchy/downline', { signal, timeoutMs: 6000 });
    if (!res.ok) {
      throw new Error(`Failed to fetch hierarchy downline: ${res.statusText}`);
    }
    const data = await res.json();
    return {
      brokers: Array.isArray(data?.brokers) ? data.brokers : [],
      subBrokers: Array.isArray(data?.subBrokers) ? data.subBrokers : [],
      clients: normalizeClients(data),
    };
  },

  async getBrokers(): Promise<any[]> {
    const res = await authenticatedFetch('/api/brokers');
    const data = await res.json();
    return Array.isArray(data?.brokers) ? data.brokers : [];
  },

  async createBroker(payload: any): Promise<any> {
    const res = await authenticatedFetch('/api/brokers', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to create broker');
    return data.broker;
  },

  async getSubBrokers(): Promise<any[]> {
    const res = await authenticatedFetch('/api/sub-brokers');
    const data = await res.json();
    return Array.isArray(data?.subBrokers) ? data.subBrokers : [];
  },

  async createSubBroker(payload: any): Promise<any> {
    const res = await authenticatedFetch('/api/sub-brokers', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to create sub-broker');
    return data.subBroker;
  },

  // Orders
  async getOrders(params?: { status?: string; q?: string; timeRange?: string }): Promise<Order[]> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.q) query.set('q', params.q);
    if (params?.timeRange) query.set('timeRange', params.timeRange);

    const res = await authenticatedFetch(`/api/orders?${query.toString()}`);
    const data = await res.json();
    return Array.isArray(data?.orders) ? data.orders : (Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []));
  },

  async placeOrder(orderData: {
    clientId?: string;
    instrument: string;
    side: 'BUY' | 'SELL';
    type: 'LIMIT' | 'MARKET' | 'SL-M';
    quantity: number;
    orderPrice?: number | string;
    product?: 'MIS' | 'NRML' | 'CNC';
  }): Promise<Order> {
    const res = await authenticatedFetch('/api/orders', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify(orderData),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Order failed');
    return data.order;
  },

  async cancelOrder(id: string): Promise<Order> {
    const res = await authenticatedFetch(`/api/orders/${id}/cancel`, {
      method: 'PATCH',
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to cancel order');
    return data.order;
  },

  // Positions
  async getPositions(): Promise<{ positions: Position[]; summary: any }> {
    const res = await authenticatedFetch('/api/positions');
    const data = await res.json();
    return { positions: Array.isArray(data?.positions) ? data.positions : (Array.isArray(data?.data) ? data.data : []), summary: data?.summary || {} };
  },

  async squareOffPosition(id: string): Promise<{ pnl: number }> {
    const res = await authenticatedFetch(`/api/positions/${id}/square-off`, {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to square off position');
    return data;
  },

  // Funds
  async getFunds(type?: string, timeRange?: string): Promise<FundTransaction[]> {
    const query = new URLSearchParams();
    if (type) query.set('type', type);
    if (timeRange) query.set('timeRange', timeRange);
    const res = await authenticatedFetch(`/api/funds?${query.toString()}`);
    const data = await res.json();
    return Array.isArray(data?.transactions) ? data.transactions : (Array.isArray(data?.funds) ? data.funds : (Array.isArray(data?.data) ? data.data : []));
  },

  async approveFund(id: string): Promise<FundTransaction> {
    const res = await authenticatedFetch(`/api/funds/${id}/approve`, {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Approval failed');
    return data.transaction;
  },

  async rejectFund(id: string, reason: string): Promise<FundTransaction> {
    const res = await authenticatedFetch(`/api/funds/${id}/reject`, {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Rejection failed');
    return data.transaction;
  },

  async depositFund(depositData: {
    amount: number;
    method?: string;
    referenceId?: string;
    clientId?: string;
    proofDocument?: string;
  }): Promise<FundTransaction> {
    const res = await authenticatedFetch('/api/funds/deposit', {
      method: 'POST',
      headers: {
        'X-Idempotency-Key': generateIdempotencyKey(),
      },
      body: JSON.stringify(depositData),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Deposit request failed');
    return data.transaction;
  },

  // Ledger
  async getLedger(timeRange?: string): Promise<{ summary: any; entries: LedgerEntry[] }> {
    const q = timeRange ? `?timeRange=${encodeURIComponent(timeRange)}` : '';
    const res = await authenticatedFetch(`/api/ledger${q}`);
    const data = await res.json();
    return { summary: data?.summary || {}, entries: Array.isArray(data?.entries) ? data.entries : (Array.isArray(data?.ledger) ? data.ledger : (Array.isArray(data?.data) ? data.data : [])) };
  },

  // Analytics
  async getAnalytics(timeRange?: string): Promise<AnalyticsData> {
    const q = timeRange ? `?timeRange=${encodeURIComponent(timeRange)}` : '';
    const res = await authenticatedFetch(`/api/analytics${q}`);
    const data = await res.json();
    return data?.data || data || {};
  },

  // Action / Audit Logs
  async getAuditLogs(): Promise<AuditLog[]> {
    const res = await authenticatedFetch('/api/audit-logs');
    const data = await res.json();
    return data.logs || data.auditLogs || data.actionLogs || [];
  },

  // Reports
  async getReports(): Promise<ReportItem[]> {
    const res = await authenticatedFetch('/api/reports');
    const data = await res.json();
    return data.reports;
  },

  async getReportPreview(id: string, period?: string): Promise<{ report: ReportItem; data: any[] }> {
    const q = period ? `?period=${encodeURIComponent(period)}` : '';
    const res = await authenticatedFetch(`/api/reports/preview/${id}${q}`);
    const data = await res.json();
    return { report: data.report, data: data.data };
  },

  // Instruments
  async getInstruments(): Promise<MarketInstrument[]> {
    const res = await authenticatedFetch('/api/instruments');
    const data = await res.json();
    return data.instruments;
  },

  async toggleInstrument(symbol: string): Promise<MarketInstrument> {
    const res = await authenticatedFetch(`/api/instruments/${symbol}/toggle`, {
      method: 'PATCH',
    });
    const data = await res.json();
    return data.instrument;
  },

  // Settings
  async getSettings(): Promise<SettingsState> {
    const res = await authenticatedFetch('/api/settings');
    const data = await res.json();
    return data.settings;
  },

  async updateSettings(settings: Partial<SettingsState>): Promise<SettingsState> {
    const res = await authenticatedFetch('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(settings),
    });
    const data = await res.json();
    return data.settings;
  },

  // White-label Branding
  async getWhiteLabelConfig(): Promise<{ branding: TenantBranding; config: TenantBranding; tradingPlatformUrl?: string }> {
    const res = await fetch(resolveApiUrl('/api/whitelabel/config'));
    const data = await res.json();
    const branding = data.config || data.branding;
    return { branding, config: branding, tradingPlatformUrl: data.tradingPlatformUrl };
  },

  async getBranding(): Promise<TenantBranding> {
    const res = await fetch(resolveApiUrl('/api/whitelabel/config'));
    const data = await res.json();
    return data.branding || data.config;
  },

  async updateBranding(branding: Partial<TenantBranding>): Promise<TenantBranding> {
    const res = await authenticatedFetch('/api/whitelabel/publish', {
      method: 'POST',
      body: JSON.stringify(branding),
    });
    const data = await res.json();
    return data.branding;
  },

  // Support Tickets (Persistent server-dispatched workflow)
  async getTickets(): Promise<any[]> {
    const res = await authenticatedFetch('/api/tickets');
    const data = await res.json();
    return data.tickets || [];
  },

  async submitTicket(ticketData: {
    category: string;
    subject: string;
    message: string;
    priority?: string;
  }): Promise<{ success: boolean; id: string; message: string; ticket?: any }> {
    const res = await authenticatedFetch('/api/tickets', {
      method: 'POST',
      body: JSON.stringify(ticketData),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to submit support ticket');
    return data;
  },

  async replyTicket(id: string, message: string): Promise<any> {
    const res = await authenticatedFetch(`/api/tickets/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'Failed to reply to support ticket');
    return data;
  },
};
