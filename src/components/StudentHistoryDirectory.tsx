import { useMemo, useState } from 'react';
import {
  Search,
  GraduationCap,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronRight,
} from 'lucide-react';
import { DEPTS, type DeptCode, type PermissionRecord } from '../types';
import { buildStudentSummaries, formatBdtFull } from '../lib/analytics';

interface StudentHistoryDirectoryProps {
  records: PermissionRecord[];
  todayIso: string;
  onOpenStudent: (studentId: string) => void;
}

type SortKey = 'outstanding' | 'applications' | 'totalDue' | 'id';

export function StudentHistoryDirectory({
  records,
  todayIso,
  onOpenStudent,
}: StudentHistoryDirectoryProps) {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<'All' | DeptCode>('All');
  const [sortBy, setSortBy] = useState<SortKey>('outstanding');

  const allSummaries = useMemo(
    () => buildStudentSummaries(records, todayIso),
    [records, todayIso],
  );

  const visible = useMemo(() => {
    const q = search.trim().toUpperCase();
    const list = allSummaries.filter((s) => {
      if (deptFilter !== 'All' && s.dept !== deptFilter) return false;
      if (!q) return true;
      return (
        s.studentId.includes(q) ||
        s.email.toUpperCase().includes(q) ||
        s.phone.includes(q) ||
        s.guardian.includes(q) ||
        s.dept.includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'applications') return b.totalApplications - a.totalApplications || b.latestDue - a.latestDue;
      if (sortBy === 'totalDue') return b.latestDue - a.latestDue;
      if (sortBy === 'id') return a.studentId.localeCompare(b.studentId);
      return b.latestOutstanding - a.latestOutstanding || b.latestDue - a.latestDue;
    });
  }, [allSummaries, search, deptFilter, sortBy]);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#1f4e79] via-indigo-700 to-teal-700 p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-blue-100">
              Student Ledger · Linked by Unique Student ID
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">
              Find a Student &amp; Due History
            </h2>
            <p className="mt-1 text-xs text-blue-100/95 sm:text-sm">
              Search any Student ID, email, phone, or guardian number to inspect complete semester-wise
              commitments, payments, deadlines, and follow-up history.
            </p>
          </div>
          <div className="rounded-xl bg-white/12 px-4 py-2.5 text-right ring-1 ring-white/20 backdrop-blur-xs">
            <p className="text-[11px] text-blue-100">Unique Students</p>
            <p className="text-2xl font-bold font-mono-tabular">{allSummaries.length}</p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (visible.length > 0) onOpenStudent(visible[0].studentId);
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Student ID (e.g. 142-26-607), email, phone, or department"
              className="w-full rounded-xl border border-white/25 bg-white/95 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-300 focus:outline-2 focus:outline-teal-300/40"
            />
          </div>
          <button
            type="submit"
            disabled={visible.length === 0}
            className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-indigo-800 shadow-xs transition-colors hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap"
          >
            Open Profile
          </button>
        </form>
      </div>

      {/* Filter & Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Showing <strong className="font-mono-tabular text-slate-900 dark:text-white">{visible.length}</strong> of{' '}
            <span className="font-mono-tabular">{allSummaries.length}</span> students
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter students by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value as 'All' | DeptCode)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="All">All Departments</option>
            {DEPTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort students"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="outstanding">Sort: Latest Unpaid Due</option>
            <option value="totalDue">Sort: Highest Latest Due</option>
            <option value="applications">Sort: Most Applications</option>
            <option value="id">Sort: Student ID (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Student Cards Grid */}
      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            No matching student profiles found.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {visible.map((s) => (
            <button
              key={s.studentId}
              type="button"
              onClick={() => onOpenStudent(s.studentId)}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/15 to-indigo-500/15 text-indigo-700 dark:from-blue-500/25 dark:to-indigo-500/25 dark:text-indigo-300">
                      <GraduationCap className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-mono-tabular text-base font-bold text-slate-900 group-hover:text-indigo-700 dark:text-white dark:group-hover:text-indigo-300">
                        {s.studentId}
                      </p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {s.dept} · {s.email || 'No email'}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div>
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Prev. Due
                    </p>
                    <p className="mt-0.5 font-mono-tabular text-xs font-bold text-slate-700 dark:text-slate-300">
                      {s.previousDue !== null ? formatBdtFull(s.previousDue) : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Latest Due
                    </p>
                    <p className="mt-0.5 font-mono-tabular text-xs font-bold text-indigo-700 dark:text-sky-300">
                      {formatBdtFull(s.latestDue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Change
                    </p>
                    <p
                      className={`mt-0.5 font-mono-tabular text-xs font-bold ${
                        s.trendDirection === 'decreased'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.trendDirection === 'increased'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {s.trendDirection === 'decreased'
                        ? `-${formatBdtFull(Math.abs(s.trendDelta))}`
                        : s.trendDirection === 'increased'
                          ? `+${formatBdtFull(Math.abs(s.trendDelta))}`
                          : s.trendDirection === 'unchanged'
                            ? '0'
                            : 'Base'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {s.totalApplications} application{s.totalApplications === 1 ? '' : 's'} ·{' '}
                  {s.semestersCount} semester{s.semestersCount === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {s.trendDirection === 'decreased' ? (
                    <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                      <TrendingDown className="h-3 w-3" /> Decreased
                      {s.trendPercent !== null ? ` ${Math.abs(s.trendPercent)}%` : ''}
                    </span>
                  ) : s.trendDirection === 'increased' ? (
                    <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                      <TrendingUp className="h-3 w-3" /> Increased
                      {s.trendPercent !== null ? ` ${Math.abs(s.trendPercent)}%` : ''}
                    </span>
                  ) : s.trendDirection === 'unchanged' ? (
                    <span className="inline-flex items-center gap-0.5 text-slate-500">
                      <Minus className="h-3 w-3" /> Unchanged
                    </span>
                  ) : (
                    <span className="text-indigo-600 dark:text-indigo-400">
                      {s.latestPay === 'Paid' ? 'Paid' : 'First semester'}
                    </span>
                  )}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
