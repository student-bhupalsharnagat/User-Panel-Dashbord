/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  UserPlus,
  Search,
  Filter,
  Download,
  FileText,
  Eye,
  ChevronDown,
  ToggleLeft,
  ToggleRight,
  TrendingUp,
  Activity,
  ArrowUpRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { Client } from '../../types';
import { matchesDateFilter } from '../../utils/dateUtils';
import { formatINR, formatIndianPhone } from '../../utils/cleanNumber';

export const ClientsView: React.FC = () => {
  const {
    openClientDetail,
    setIsAddClientOpen,
    refreshTrigger,
    showToast,
    isLiveMode,
    isCompactMode,
    currentUser,
    liveClientsMtm,
    downlineClients: ctxClients,
    downlineBrokers: ctxBrokers,
    downlineSubBrokers: ctxSubBrokers,
    isLoadingClients: ctxLoadingClients,
  } = useApp();

  const [clients, setClients] = useState<Client[]>(() => ctxClients || []);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [hideDemo, setHideDemo] = useState(false);
  const [accountTypeTab, setAccountTypeTab] = useState<'All' | 'Real' | 'Demo'>('All');
  const [activeDirectoryTab, setActiveDirectoryTab] = useState<'clients' | 'brokers' | 'subBrokers'>('clients');
  const [downlineBrokers, setDownlineBrokers] = useState<any[]>(() => ctxBrokers || []);
  const [downlineSubBrokers, setDownlineSubBrokers] = useState<any[]>(() => ctxSubBrokers || []);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState<boolean>(() => ctxClients.length === 0 && ctxLoadingClients);
  const hasLoadedOnceRef = useRef<boolean>(ctxClients.length > 0);
  const inFlightRef = useRef<boolean>(false);

  const userRoleLower = String(currentUser?.role || '').toLowerCase();
  const isMasterOrSuper = userRoleLower === 'master' || userRoleLower === 'master_admin' || userRoleLower === 'super_admin';
  const isBrokerRole = userRoleLower === 'broker_admin' || userRoleLower === 'broker';
  const showBrokersTab = isMasterOrSuper;
  const showSubBrokersTab = isMasterOrSuper || isBrokerRole;

  // Keep synced with AppContext downline state when unfiltered
  useEffect(() => {
    if (!searchQuery && statusFilter === 'All statuses' && !hideDemo && accountTypeTab === 'All' && ctxClients.length > 0) {
      setClients(ctxClients);
      hasLoadedOnceRef.current = true;
      setLoading(false);
    }
    if (ctxBrokers.length > 0) setDownlineBrokers(ctxBrokers);
    if (ctxSubBrokers.length > 0) setDownlineSubBrokers(ctxSubBrokers);
  }, [ctxClients, ctxBrokers, ctxSubBrokers, searchQuery, statusFilter, hideDemo, accountTypeTab]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, statusFilter, hideDemo, accountTypeTab, activeDirectoryTab]);

  useEffect(() => {
    let isMounted = true;
    let activeController: AbortController | null = null;
    let activeTimer: ReturnType<typeof setTimeout> | null = null;

    const fetchClients = () => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (!hasLoadedOnceRef.current && clients.length === 0) {
        setLoading(true);
      }

      const controller = new AbortController();
      activeController = controller;
      const timer = setTimeout(() => controller.abort(), 6000);
      activeTimer = timer;

      const clientsPromise = api.getClients({
        q: searchQuery,
        status: statusFilter,
        hideDemo: hideDemo || accountTypeTab === 'Real',
        signal: controller.signal,
      });
      const downlinePromise = (isMasterOrSuper || isBrokerRole)
        ? api.getHierarchyDownline(controller.signal).catch(() => null)
        : Promise.resolve(null);

      Promise.allSettled([clientsPromise, downlinePromise])
        .then(([clientsRes, downlineRes]) => {
          if (!isMounted) return;
          if (clientsRes.status === 'fulfilled' && Array.isArray(clientsRes.value)) {
            setClients(clientsRes.value);
          } else if (downlineRes.status === 'fulfilled' && downlineRes.value && Array.isArray(downlineRes.value.clients) && !searchQuery) {
            setClients(downlineRes.value.clients);
          }
          if (downlineRes.status === 'fulfilled' && downlineRes.value) {
            if (Array.isArray(downlineRes.value.brokers)) setDownlineBrokers(downlineRes.value.brokers);
            if (Array.isArray(downlineRes.value.subBrokers)) setDownlineSubBrokers(downlineRes.value.subBrokers);
          }
        })
        .catch((err) => console.error('Failed to load clients:', err))
        .finally(() => {
          clearTimeout(timer);
          inFlightRef.current = false;
          hasLoadedOnceRef.current = true;
          if (isMounted) setLoading(false);
        });
    };

    fetchClients();
    const interval = setInterval(fetchClients, 3000);
    return () => {
      isMounted = false;
      clearInterval(interval);
      if (activeTimer) clearTimeout(activeTimer);
      activeController?.abort();
      inFlightRef.current = false;
    };
  }, [searchQuery, statusFilter, hideDemo, accountTypeTab, refreshTrigger, isMasterOrSuper, isBrokerRole]);

  // Recalculate client live P&L and available margin when live MTM deltas arrive
  useEffect(() => {
    if (!liveClientsMtm || Object.keys(liveClientsMtm).length === 0) return;
    setClients((prev) => {
      let changed = false;
      const next = prev.map((c) => {
        const idKey = String(c.id);
        const codeKey = (c as any).clientCode ? String((c as any).clientCode) : '';
        const mtm = liveClientsMtm[idKey] || (codeKey ? liveClientsMtm[codeKey] : null);
        if (mtm) {
          if (
            mtm.openPnL !== c.openPnL ||
            mtm.marginAvailable !== c.marginAvailable ||
            mtm.marginUsed !== c.marginUsed
          ) {
            changed = true;
            return {
              ...c,
              openPnL: mtm.openPnL,
              marginAvailable: mtm.marginAvailable,
              marginUsed: mtm.marginUsed,
            };
          }
        }
        return c;
      });
      return changed ? next : prev;
    });
  }, [liveClientsMtm]);

  const filteredClients = clients.filter((c) => {
    if (accountTypeTab === 'Real' && c.isDemo) return false;
    if (accountTypeTab === 'Demo' && !c.isDemo) return false;
    if (accountTypeTab === 'All' && hideDemo && c.isDemo) return false;
    return true;
  });

  const totalClients = clients.length;
  const activeCount = clients.filter(c => c.status === 'Active').length;
  const inactiveCount = clients.filter(c => c.status !== 'Active').length;
  const inactivePercent = totalClients > 0 ? ((inactiveCount / totalClients) * 100).toFixed(1) : '0';
  const newTodayCount = clients.filter(c => matchesDateFilter(c.createdDate, 'Today')).length;
  const paginatedClients = filteredClients.slice((page - 1) * pageSize, page * pageSize);

  const filteredPartners = (activeDirectoryTab === 'brokers' ? downlineBrokers : downlineSubBrokers).filter((p) => {
    if (statusFilter !== 'All statuses' && String(p.status || '').toLowerCase() !== statusFilter.toLowerCase()) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.id || '').toLowerCase().includes(q) ||
      String(p.email || '').toLowerCase().includes(q) ||
      String(p.phone || '').toLowerCase().includes(q)
    );
  });

  const cellPad = isCompactMode ? 'px-2.5 py-1.5' : 'px-3 py-3';
  const headPad = isCompactMode ? 'px-2.5 py-2' : 'px-3 py-3';

  const handleExportCSV = () => {
    if (clients.length === 0) return;
    const headers = [
      'User ID',
      'Name',
      'Phone',
      'Email',
      'PAN',
      'Status',
      'Demo',
      'Ledger Bal',
      'Open PnL',
      'M2M Ledger',
      'Margin Used',
      'Holding',
      'Req Holding',
      'Margin Avail',
    ];
    const rows = clients.map((c) => {
      const openPnL = c.openPnL ?? 0;
      const m2mLedger = (c.ledgerBalance || 0) + openPnL;
      const holding = (c as any).holding ?? (c as any).holdings ?? 0;
      const reqHolding = (c as any).reqHolding ?? (c as any).requiredHolding ?? 0;
      const marginAvail = c.marginAvailable !== undefined ? c.marginAvailable : (m2mLedger - (c.marginUsed || 0));
      return [
        c.id,
        `"${c.name}"`,
        `"${formatIndianPhone(c.phone)}"`,
        c.email,
        c.pan,
        c.status,
        c.isDemo ? 'Yes' : 'No',
        c.ledgerBalance,
        openPnL,
        m2mLedger,
        c.marginUsed || 0,
        holding,
        reqHolding,
        marginAvail,
      ];
    });
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `NextTrade_Clients_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Exported Client Directory to CSV', 'success');
  };

  const handleExportPDF = () => {
    showToast('Opening PDF print preview for Client Directory...', 'info');
    window.print();
  };

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 space-y-4 sm:space-y-6 max-w-[1600px] mx-auto text-slate-100">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-white">Clients</h2>
            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
              isLiveMode
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : 'bg-indigo-500/15 text-indigo-400 border border-indigo-500/30'
            }`}>
              {isLiveMode ? 'Live engine' : 'Sandbox mode'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Manage client accounts, balances, margins, and access hierarchies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-[#131b2e] border border-[#1e2a42] hover:bg-slate-800 text-xs font-medium text-slate-200 hover:text-white transition-colors flex items-center gap-2 cursor-pointer shadow-sm"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={handleExportPDF}
            className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg bg-[#131b2e] border border-[#1e2a42] hover:bg-slate-800 text-xs font-medium text-slate-200 hover:text-white transition-colors flex items-center gap-2 cursor-pointer shadow-sm"
          >
            <FileText className="w-3.5 h-3.5 text-slate-400" />
            <span>Export PDF</span>
          </button>
          {['broker_admin', 'sub_broker', 'master', 'master_admin', 'super_admin'].includes((currentUser?.role || '').toLowerCase()) && (
            <button
              onClick={() => setIsAddClientOpen(true)}
              className="px-3.5 py-1.5 sm:py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition-colors flex items-center gap-2 cursor-pointer shadow-md shadow-indigo-900/30"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>+ New client</span>
            </button>
          )}
        </div>
      </div>

      {/* Role-aware Downline Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center bg-[#131b2e] border border-[#1e2a42] rounded-lg p-1 text-xs gap-1">
          <button
            type="button"
            onClick={() => setActiveDirectoryTab('clients')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-2 ${
              activeDirectoryTab === 'clients'
                ? 'bg-indigo-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <span>Clients</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
              activeDirectoryTab === 'clients' ? 'bg-indigo-500/50 text-white' : 'bg-slate-800 text-slate-300'
            }`}>
              {totalClients}
            </span>
          </button>

          {showBrokersTab && (
            <button
              type="button"
              onClick={() => setActiveDirectoryTab('brokers')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                activeDirectoryTab === 'brokers'
                  ? 'bg-indigo-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <span>Brokers</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeDirectoryTab === 'brokers' ? 'bg-indigo-500/50 text-white' : 'bg-slate-800 text-slate-300'
              }`}>
                {downlineBrokers.length}
              </span>
            </button>
          )}

          {showSubBrokersTab && (
            <button
              type="button"
              onClick={() => setActiveDirectoryTab('subBrokers')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                activeDirectoryTab === 'subBrokers'
                  ? 'bg-indigo-600 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <span>Sub-Brokers</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeDirectoryTab === 'subBrokers' ? 'bg-indigo-500/50 text-white' : 'bg-slate-800 text-slate-300'
              }`}>
                {downlineSubBrokers.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {activeDirectoryTab !== 'clients' ? (
        <div className="p-5 rounded-xl bg-[#111827] border border-[#1e293b] space-y-4 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-white">
                {activeDirectoryTab === 'brokers' ? 'Assigned Brokers' : 'Assigned Sub-Brokers'}
              </h3>
              <p className="text-[11px] text-slate-400">
                {filteredPartners.length} matching {activeDirectoryTab === 'brokers' ? 'broker' : 'sub-broker'} records
              </p>
            </div>
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, ID, email, or phone..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#131b2e] border border-[#1e2a42] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full min-w-[820px] text-xs text-left">
              <thead className="bg-[#141d30] text-slate-400 uppercase font-bold text-[10px] tracking-wider border-b border-slate-800">
                <tr>
                  <th className={headPad}>Name</th>
                  <th className={headPad}>ID</th>
                  <th className={headPad}>Email</th>
                  <th className={headPad}>Phone</th>
                  <th className={`${headPad} text-right`}>Commission %</th>
                  <th className={`${headPad} text-center`}>Status</th>
                  <th className={`${headPad} text-right`}>Client Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 bg-slate-900/60 font-mono">
                {filteredPartners.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-400 font-sans">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Users className="w-8 h-8 text-slate-600 stroke-[1.5]" />
                        <span className="text-xs font-medium text-slate-300">
                          No {activeDirectoryTab === 'brokers' ? 'brokers' : 'sub-brokers'} assigned
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : filteredPartners.map((partner) => (
                  <tr key={partner.id} className="hover:bg-slate-800/60 transition-colors">
                    <td className={`${cellPad} font-sans font-semibold text-slate-200`}>
                      <div className="flex flex-col min-w-0">
                        <span className="truncate">{partner.name}</span>
                        {activeDirectoryTab === 'brokers' && (partner.masterName || partner.masterId) && (
                          <span className="text-[10px] font-normal text-slate-400 truncate">
                            Master: {partner.masterName || partner.masterId}
                          </span>
                        )}
                        {activeDirectoryTab === 'subBrokers' && (partner.masterName || partner.masterId || partner.brokerName || partner.brokerId) && (
                          <span className="text-[10px] font-normal text-slate-400 truncate">
                            {[
                              (partner.masterName || partner.masterId) ? `Master: ${partner.masterName || partner.masterId}` : null,
                              (partner.brokerName || partner.brokerId) ? `Broker: ${partner.brokerName || partner.brokerId}` : null,
                            ].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={`${cellPad} font-bold text-white`}>{partner.id}</td>
                    <td className={`${cellPad} font-sans text-slate-300`}>{partner.email || '—'}</td>
                    <td className={`${cellPad} text-slate-300`}>{partner.phone ? formatIndianPhone(partner.phone) : '—'}</td>
                    <td className={`${cellPad} text-right text-indigo-400 font-semibold`}>
                      {Number(partner.commissionShare || 0).toFixed(1)}%
                    </td>
                    <td className={`${cellPad} text-center font-sans`}>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        String(partner.status || '').toUpperCase() === 'ACTIVE'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}>
                        {String(partner.status || 'ACTIVE').toUpperCase()}
                      </span>
                    </td>
                    <td className={`${cellPad} text-right font-bold text-white`}>
                      {Number(partner.clientsCount || 0).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>

      {/* KPI Cards Row (4 cards from Page 4 Design) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[#111827] border border-[#1e293b]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">Active clients</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono text-white tracking-tight">{activeCount.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-emerald-400 font-medium mt-1">
            {totalClients > 0 ? ((activeCount / totalClients) * 100).toFixed(1) : 0}% of book
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-[#1e293b]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">Inactive clients</span>
            <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono text-white tracking-tight">{inactiveCount.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-slate-400 mt-1">{inactivePercent}% of book</div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-[#1e293b]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">Total clients</span>
            <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono text-white tracking-tight">{totalClients.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-emerald-400 font-medium mt-1">Verified on book</div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-[#1e293b]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-400">New today</span>
            <div className="w-7 h-7 rounded-lg bg-cyan-500/10 text-cyan-400 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono text-white tracking-tight">{newTodayCount.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-cyan-400 font-medium mt-1">Registered today</div>
        </div>
      </div>

      {/* Client Directory Card */}
      <div className="p-5 rounded-xl bg-[#111827] border border-[#1e293b] space-y-4 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-white">Client directory</h3>
            <p className="text-[11px] text-slate-400">
              {filteredClients.length} matching client records · Updated moments ago
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-[11px] text-emerald-400 font-mono">Live connection</span>
          </div>
        </div>

        {/* Search & Filters Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Client ID, username, name, or mobile..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#131b2e] border border-[#1e2a42] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Filter Toggle ('All', 'Real', 'Demo') */}
            <div className="flex items-center bg-[#131b2e] border border-[#1e2a42] rounded-lg p-0.5 text-xs">
              {(['All', 'Real', 'Demo'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setAccountTypeTab(tab);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    accountTypeTab === tab
                      ? 'bg-indigo-600 text-white font-semibold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Hide Demo ID Toggle */}
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideDemo}
                onChange={(e) => setHideDemo(e.target.checked)}
                className="sr-only"
              />
              <span className="text-[11px] text-slate-400">Hide Demo ID</span>
              {hideDemo ? (
                <ToggleRight className="w-5 h-5 text-indigo-400" />
              ) : (
                <ToggleLeft className="w-5 h-5 text-slate-500" />
              )}
            </label>

            {/* Status Filter Dropdown */}
            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-[#131b2e] border border-[#1e2a42] text-xs text-slate-300 rounded-lg px-3 py-1.5 pr-8 appearance-none focus:outline-none cursor-pointer"
              >
                <option value="All statuses">All statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Suspended">Suspended</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Clients Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[1000px] text-xs text-left">
            <thead className="bg-[#141d30] text-slate-400 uppercase font-bold text-[10px] tracking-wider border-b border-slate-800">
              <tr>
                <th className={`${headPad} text-center`}>View</th>
                <th className={headPad}>User ID</th>
                <th className={headPad}>Name</th>
                <th className={`${headPad} text-center`}>Status</th>
                <th className={`${headPad} text-right`}>Ledger Bal</th>
                <th className={`${headPad} text-right`}>Open PnL</th>
                <th className={`${headPad} text-right`}>M2M Ledger</th>
                <th className={`${headPad} text-right`}>Margin Used</th>
                <th className={`${headPad} text-right`}>Holding</th>
                <th className={`${headPad} text-right`}>Req Holding</th>
                <th className={`${headPad} text-right`}>Margin Avail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-900/60 font-mono">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-slate-400 font-sans">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                      <span className="text-xs text-slate-400">Loading client directory...</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedClients.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-slate-400 font-sans">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Users className="w-8 h-8 text-slate-600 stroke-[1.5]" />
                      <span className="text-xs font-medium text-slate-300">No clients found</span>
                      <span className="text-[11px] text-slate-500">Try adjusting your search query or filters</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedClients.map((client) => {
                const openPnL = client.openPnL ?? 0;
                const isPositivePnL = openPnL >= 0;
                const m2mLedger = (client.ledgerBalance || 0) + openPnL;
                const marginUsed = client.marginUsed || 0;
                const holding = (client as any).holding ?? (client as any).holdings ?? 0;
                const reqHolding = (client as any).reqHolding ?? (client as any).requiredHolding ?? 0;
                const marginAvail = client.marginAvailable !== undefined
                  ? client.marginAvailable
                  : (m2mLedger - marginUsed);
                const isMarginShort = marginAvail < 0;

                return (
                  <tr
                    key={client.id}
                    className="hover:bg-slate-800/60 transition-colors group cursor-pointer"
                    onClick={() => openClientDetail(client, 'overview')}
                  >
                    <td className={`${cellPad} text-center`} onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => openClientDetail(client, 'overview')}
                          className="p-1 rounded-md bg-slate-800 hover:bg-indigo-600 text-slate-400 hover:text-white transition-colors cursor-pointer"
                          title="Inspect Client Profile"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openClientDetail(client, 'positions')}
                          className="w-5 h-5 rounded bg-indigo-500/15 border border-indigo-500/30 hover:bg-indigo-600 hover:text-white text-indigo-400 font-bold text-[10px] flex items-center justify-center transition-colors cursor-pointer"
                          title="Open Positions Tab"
                        >
                          P
                        </button>
                        <button
                          onClick={() => openClientDetail(client, 'ledger')}
                          className="w-5 h-5 rounded bg-amber-500/15 border border-amber-500/30 hover:bg-amber-600 hover:text-white text-amber-400 font-bold text-[10px] flex items-center justify-center transition-colors cursor-pointer"
                          title="Open Ledger Tab"
                        >
                          L
                        </button>
                      </div>
                    </td>

                    <td className={`${cellPad} font-sans`}>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-white text-xs font-mono">{client.id}</span>
                        <span className="text-[9px] px-1 py-0.2 rounded font-bold uppercase tracking-wider bg-slate-800 border border-slate-700 text-slate-300">
                          CLIENT
                        </span>
                        {client.isDemo && (
                          <span className="text-[9px] px-1 py-0.2 rounded font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            Demo
                          </span>
                        )}
                      </div>
                    </td>

                    <td className={`${cellPad} font-sans`}>
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold text-slate-200 text-xs truncate">{client.name}</span>
                        <span className="font-mono text-[11px] text-slate-400 truncate">{formatIndianPhone(client.phone)}</span>
                        {(isMasterOrSuper || isBrokerRole) && ((client as any).brokerName || (client as any).subBrokerName) && (
                          <span className="text-[10px] text-slate-500 truncate">
                            {(client as any).brokerName ? `Broker: ${(client as any).brokerName}` : ''}
                            {(client as any).brokerName && (client as any).subBrokerName && (client as any).subBrokerName !== 'Unassigned' ? ' · ' : ''}
                            {(client as any).subBrokerName && (client as any).subBrokerName !== 'Unassigned' ? `Sub: ${(client as any).subBrokerName}` : ''}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className={`${cellPad} text-center font-sans`}>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        client.status === 'Active'
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}>
                        {client.status}
                      </span>
                    </td>

                    <td className={`${cellPad} text-right font-bold text-white text-xs`}>
                      ₹{formatINR(client.ledgerBalance)}
                    </td>

                    <td className={`${cellPad} text-right font-medium text-xs ${isPositivePnL ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {isPositivePnL ? '+' : ''}₹{formatINR(openPnL)}
                    </td>

                    <td className={`${cellPad} text-right font-bold text-slate-100 text-xs`}>
                      ₹{formatINR(m2mLedger)}
                    </td>

                    <td className={`${cellPad} text-right text-slate-300 text-xs`}>
                      ₹{formatINR(marginUsed)}
                    </td>

                    <td className={`${cellPad} text-right text-slate-400 text-xs`}>
                      ₹{formatINR(holding)}
                    </td>

                    <td className={`${cellPad} text-right text-slate-400 text-xs`}>
                      ₹{formatINR(reqHolding)}
                    </td>

                    <td className={`${cellPad} text-right font-bold text-xs`}>
                      {isMarginShort ? (
                        <span className="text-rose-400 font-bold bg-rose-500/15 border border-rose-500/40 px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap">
                          Short -₹{formatINR(Math.abs(marginAvail))}
                        </span>
                      ) : (
                        <span className="text-emerald-400 font-bold">
                          ₹{formatINR(marginAvail)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer & Pagination */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400 pt-2">
          <div className="text-[11px]">
            Showing {filteredClients.length === 0 ? 0 : (page - 1) * pageSize + 1} to {Math.min(page * pageSize, filteredClients.length)} of {filteredClients.length} clients
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-[#131b2e] border border-[#1e2a42] rounded px-2 py-1 text-xs text-slate-200"
              >
                <option value={5}>5 rows</option>
                <option value={10}>10 rows</option>
                <option value={20}>20 rows</option>
              </select>
            </div>

            <div className="flex items-center gap-1 font-mono">
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="w-7 h-7 rounded border border-slate-800 bg-[#131b2e] flex items-center justify-center text-slate-400 disabled:opacity-40"
              >
                &lt;
              </button>
              <span className="w-7 h-7 rounded bg-indigo-600 text-white font-bold flex items-center justify-center text-xs">
                {page}
              </span>
              <button
                disabled={page * pageSize >= filteredClients.length}
                onClick={() => setPage(p => p + 1)}
                className="w-7 h-7 rounded border border-slate-800 bg-[#131b2e] flex items-center justify-center text-slate-400 disabled:opacity-40"
              >
                &gt;
              </button>
            </div>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
};
