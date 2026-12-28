import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, RefreshCw, Download, History, ShieldAlert } from 'lucide-react';
import {
  DEPTS,
  type ActivityCategory,
  type ActivityLogEntry,
  type AdminSessionUser,
} from '../types';

interface ActivityLogPanelProps {
  adminToken: string;
  currentUser: AdminSessionUser;
  todayIso: string;
  onUnauthorized: () => void;
}

const CATEGORY_TABS: Array<{ id: 'all' | ActivityCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'record', label: 'Records' },
  { id: 'access', label: 'Access' },
  { id: 'auth', label: 'Sign-Ins' },
  { id: 'email', label: 'Emails' },
  { id: 'student', label: 'Students' },
  { id: 'sync', label: 'Sync' },
  { id: 'settings', label: 'Settings' },
];

const CATEGORY_BADGES: Record<ActivityCategory, string> = {
  record: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  access: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  auth: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
  email: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  student: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  sync: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  settings: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
};

function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ActivityLogPanel({
  adminToken,
  currentUser,
  todayIso,
  onUnauthorized,
}: ActivityLogPanelProps) {
  const isAllScope = currentUser.isSuperAdmin || currentUser.department === 'ALL';
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | ActivityCategory>('all');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/activity-logs', {
        headers: { Authorization: `Bearer ${adminToken}` },
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        logs?: ActivityLogEntry[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Unable to load activity log.');
        return;
      }
      setLogs(data.logs || []);
    } catch {
      setError('Network error loading activity log.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onUnauthorized]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (
        isAllScope &&
        deptFilter !== 'ALL' &&
        entry.dept !== deptFilter &&
        entry.actorDept !== deptFilter
      ) {
        return false;
      }
      if (q) {
        const hay =
          `${entry.actorEmail} ${entry.actorName} ${entry.action} ${entry.target} ${entry.details} ${entry.dept || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, query, category, deptFilter, isAllScope]);

  const todayEventsCount = useMemo(() => {
    if (!todayIso) return 0;
    const [y, m, d] = todayIso.split('-');
    const prefix = `${d}/${m}/${y}`;
    return logs.filter((l) => l.timestamp.startsWith(prefix)).length;
  }, [logs, todayIso]);

  const uniqueActorsCount = useMemo(() => {
    return new Set(logs.map((l) => l.actorEmail.toLowerCase())).size;
  }, [logs]);

  const deniedCount = useMemo(
    () => logs.filter((l) => l.action === 'Access Denied').length,
    [logs],
  );

  function handleExportCsv() {
    const headers = ['Timestamp (Dhaka)', 'User Email', 'Role', 'Dept Scope', 'Category', 'Action', 'Target', 'Dept', 'Details'];
    const lines = [
      headers.map(csvEscape).join(','),
      ...filteredLogs.map((l) =>
        [
          l.timestamp,
          l.actorEmail,
          l.actorRole,
          l.actorDept,
          l.category,
          l.action,
          l.target,
          l.dept || '',
          l.details,
        ]
          .map((v) => csvEscape(String(v ?? '')))
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `FSIT_Activity_Log_${todayIso || 'export'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Compact KPI summary strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Total Events Logged
          </p>
          <p className="mt-1 text-2xl font-bold font-mono-tabular text-indigo-700 dark:text-sky-400">
            {logs.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Today&apos;s Activities
          </p>
          <p className="mt-1 text-2xl font-bold font-mono-tabular text-teal-700 dark:text-teal-400">
            {todayEventsCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Active Accounts
          </p>
          <p className="mt-1 text-2xl font-bold font-mono-tabular text-violet-700 dark:text-violet-400">
            {uniqueActorsCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Blocked Sign-Ins
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold font-mono-tabular text-rose-700 dark:text-rose-400">
            {deniedCount}
            {deniedCount > 0 && <ShieldAlert className="h-4.5 w-4.5" />}
          </p>
        </div>
      </div>

      {/* Main Log Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="flex items-center gap-2 pr-1">
              <History className="h-4 w-4 text-indigo-600 dark:text-sky-400" />
              <span className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
                Audit Trail
              </span>
            </div>
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search user, Student ID, action, changes"
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            {isAllScope && (
              <select
                aria-label="Filter activity log by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="ALL">All Departments</option>
                {DEPTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchLogs()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Log
            </button>
          </div>
        </div>

        {/* Category filter bar */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50/70 px-4 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                category === tab.id
                  ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="px-4 py-2.5 whitespace-nowrap">Time (Dhaka)</th>
                <th className="px-3 py-2.5 whitespace-nowrap">User &amp; Role</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Category</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Action</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Target</th>
                <th className="px-4 py-2.5">Details / Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && logs.length === 0 ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={6} className="px-4 py-3">
                      <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No activity events match the current filter.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((entry) => (
                  <tr
                    key={entry.id}
                    className={
                      entry.action === 'Access Denied'
                        ? 'bg-rose-50/70 dark:bg-rose-950/25'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="px-4 py-2.5 font-mono-tabular text-slate-600 whitespace-nowrap dark:text-slate-300">
                      {entry.timestamp}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {entry.actorEmail}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {entry.actorRole === 'super_admin'
                          ? 'Super Admin'
                          : entry.actorRole === 'admin'
                            ? `Admin · ${entry.actorDept}`
                            : entry.actorRole === 'viewer'
                              ? `Viewer · ${entry.actorDept}`
                              : entry.actorRole === 'student'
                                ? 'Student Form'
                                : 'System'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                          CATEGORY_BADGES[entry.category] || CATEGORY_BADGES.record
                        }`}
                      >
                        {entry.category}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap dark:text-slate-100">
                      {entry.action}
                    </td>
                    <td className="px-3 py-2.5 font-mono-tabular font-medium text-indigo-700 whitespace-nowrap dark:text-sky-400">
                      {entry.target}
                      {entry.dept && (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {entry.dept}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 max-w-md break-words">
                      {entry.details}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
