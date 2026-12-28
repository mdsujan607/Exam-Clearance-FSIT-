import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LabelList,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  FileStack,
  Users,
  Wallet,
  AlertTriangle,
  Clock,
  CheckCircle2,
  CalendarClock,
  Search,
  Filter,
  RotateCcw,
  ArrowUpRight,
  TrendingUp,
  Building2,
  ChevronRight,
  Download,
  X,
} from 'lucide-react';
import { DEPT_FULL_NAMES, DEPTS, type DeptCode, type PermissionRecord } from '../types';
import {
  TERM_OPTIONS,
  buildDeptSeries,
  buildSemesterSeries,
  buildStudentSummaries,
  buildYearSeries,
  computeKpis,
  filterRecordsByAnalytics,
  formatBdtCompact,
  formatBdtFull,
  getAvailableSemesters,
  getAvailableYears,
  isRecordOverdue,
  normalizeStudentId,
  type AcademicTerm,
  type DashboardScope,
} from '../lib/analytics';
import { parseDueAmountNumber } from '../lib/emailTemplate';

interface AnalyticsDashboardProps {
  scope: DashboardScope;
  onChangeScope: (next: DashboardScope) => void;
  records: PermissionRecord[];
  todayIso: string;
  isDark: boolean;
  onOpenStudent: (studentId: string) => void;
  onOpenRecords: (
    filterMode?: '' | 'Pending' | 'Approved' | 'Rejected' | 'overdue' | 'Paid',
    term?: 'All' | AcademicTerm,
    year?: 'All' | string,
  ) => void;
  onOpenStudents: () => void;
}

const PIE_COLORS = ['#0d9488', '#f43f5e']; // teal (paid), rose (outstanding)

function getDueBarColor(dir: 'baseline' | 'decreased' | 'increased' | 'unchanged'): string {
  if (dir === 'decreased') return '#10b981'; // emerald — due went down
  if (dir === 'increased') return '#e11d48'; // rose — due went up
  if (dir === 'unchanged') return '#64748b'; // slate — unchanged
  return '#4f46e5'; // indigo — baseline
}

function getDueArrowSuffix(dir: 'baseline' | 'decreased' | 'increased' | 'unchanged'): string {
  if (dir === 'decreased') return ' ↓';
  if (dir === 'increased') return ' ↑';
  return '';
}

function DueChangeLegend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-400">
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs bg-indigo-600" />
        Baseline
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
        ↓ Decreased
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs bg-rose-600" />
        ↑ Increased
      </span>
    </div>
  );
}

export function AnalyticsDashboard({
  scope,
  onChangeScope,
  records,
  todayIso,
  isDark,
  onOpenStudent,
  onOpenRecords,
  onOpenStudents,
}: AnalyticsDashboardProps) {
  const [selectedTerm, setSelectedTerm] = useState<'All' | AcademicTerm>('All');
  const [selectedYear, setSelectedYear] = useState<'All' | string>('All');
  const [selectedSemester, setSelectedSemester] = useState<'All' | string>('All');
  const [selectedDept, setSelectedDept] = useState<'All' | DeptCode>('All');
  const [quickStudentQuery, setQuickStudentQuery] = useState('');
  const [showHighDueModal, setShowHighDueModal] = useState(false);
  const [highDueOperator, setHighDueOperator] = useState<'gt' | 'gte'>('gt');
  const [highDueSearch, setHighDueSearch] = useState('');
  const [highDueDept, setHighDueDept] = useState<'All' | DeptCode>('All');
  const [showDeptSummaryModal, setShowDeptSummaryModal] = useState(false);
  const [focusedDept, setFocusedDept] = useState<DeptCode | null>(null);
  const [deptChartMode, setDeptChartMode] = useState<'semester' | 'total'>('semester');
  const [deptScaleMode, setDeptScaleMode] = useState<'linear' | 'sqrt'>('linear');

  const availableYears = useMemo(() => getAvailableYears(records), [records]);
  const availableSemesters = useMemo(() => getAvailableSemesters(records), [records]);

  const filteredRecords = useMemo(
    () =>
      filterRecordsByAnalytics(records, {
        term: selectedTerm,
        year: selectedYear,
        semesterName: selectedSemester,
        dept: selectedDept,
      }),
    [records, selectedTerm, selectedYear, selectedSemester, selectedDept],
  );

  const kpis = useMemo(() => computeKpis(filteredRecords, todayIso), [filteredRecords, todayIso]);
  const semesterSeries = useMemo(
    () => buildSemesterSeries(filteredRecords, todayIso),
    [filteredRecords, todayIso],
  );
  const yearSeries = useMemo(
    () => buildYearSeries(filteredRecords, todayIso),
    [filteredRecords, todayIso],
  );
  const deptSeries = useMemo(
    () => buildDeptSeries(filteredRecords, todayIso),
    [filteredRecords, todayIso],
  );
  const studentSummaries = useMemo(
    () => buildStudentSummaries(filteredRecords, todayIso),
    [filteredRecords, todayIso],
  );

  const deptSemesterColumns = useMemo(() => {
    return semesterSeries.map((sem, idx) => ({
      key: `sem_${idx}`,
      labelKey: `sem_${idx}_label`,
      dirKey: `sem_${idx}_dir`,
      semester: sem.semester,
      shortLabel: sem.shortLabel,
      compactTag: sem.shortLabel.replace(/\s+(Final|Reg\.|Mid)$/i, ''),
    }));
  }, [semesterSeries]);

  const shouldOfferBalancedScale = useMemo(() => {
    const vals: number[] = [];
    for (const d of deptSeries) {
      if (deptChartMode === 'total') {
        if (d.outstanding > 0) vals.push(d.outstanding);
      } else {
        for (const s of d.semesterBreakdown) {
          if (s.outstanding > 0) vals.push(s.outstanding);
        }
      }
    }
    if (vals.length < 2) return false;
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    return minV > 0 && maxV / minV > 15;
  }, [deptSeries, deptChartMode]);

  const effectiveDeptScale = shouldOfferBalancedScale ? deptScaleMode : 'linear';

  const deptGroupedData = useMemo(() => {
    return deptSeries.map((d) => {
      const semByName = new Map(d.semesterBreakdown.map((s) => [s.semester, s]));
      const row: Record<string, unknown> = {
        dept: d.dept,
        rawDept: d,
      };
      deptSemesterColumns.forEach((col) => {
        const entry = semByName.get(col.semester);
        if (!entry) {
          row[col.key] = null;
          row[col.labelKey] = '';
          row[col.dirKey] = 'baseline';
        } else {
          const plotted =
            effectiveDeptScale === 'sqrt'
              ? Math.sqrt(Math.max(0, entry.outstanding))
              : entry.outstanding;
          row[col.key] = plotted;
          row[col.labelKey] =
            entry.outstanding === 0 && entry.dueChangeDirection === 'decreased'
              ? '৳0 ↓'
              : `${formatBdtCompact(entry.outstanding)}${getDueArrowSuffix(entry.dueChangeDirection)}`;
          row[col.dirKey] = entry.dueChangeDirection;
        }
      });
      return row;
    });
  }, [deptSeries, deptSemesterColumns, effectiveDeptScale]);

  const HIGH_DUE_THRESHOLD = 50000;

  const highDueBaseRecords = useMemo(() => {
    return filteredRecords
      .filter((r) => {
        if (r.pay === 'Paid') return false;
        const amt = Math.max(0, parseDueAmountNumber(r.due));
        return highDueOperator === 'gt'
          ? amt > HIGH_DUE_THRESHOLD
          : amt >= HIGH_DUE_THRESHOLD;
      })
      .sort((a, b) => parseDueAmountNumber(b.due) - parseDueAmountNumber(a.due));
  }, [filteredRecords, highDueOperator]);

  const strictHighDueCount = useMemo(() => {
    return filteredRecords.filter(
      (r) => r.pay !== 'Paid' && Math.max(0, parseDueAmountNumber(r.due)) > HIGH_DUE_THRESHOLD,
    ).length;
  }, [filteredRecords]);

  const modalHighDueRecords = useMemo(() => {
    const q = highDueSearch.trim().toLowerCase();
    return highDueBaseRecords.filter((r) => {
      if (highDueDept !== 'All' && r.dept !== highDueDept) return false;
      if (!q) return true;
      return (
        r.studentId.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.dept.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (r.semesterName || '').toLowerCase().includes(q)
      );
    });
  }, [highDueBaseRecords, highDueDept, highDueSearch]);

  const effectiveFocusedDept = useMemo<DeptCode | null>(() => {
    if (focusedDept && deptSeries.some((d) => d.dept === focusedDept)) return focusedDept;
    return deptSeries[0]?.dept ?? null;
  }, [focusedDept, deptSeries]);

  const focusedDeptRecords = useMemo(() => {
    if (!effectiveFocusedDept) return [];
    return filteredRecords
      .filter((r) => r.dept === effectiveFocusedDept)
      .sort((a, b) => {
        const payOrder = (a.pay === 'Paid' ? 1 : 0) - (b.pay === 'Paid' ? 1 : 0);
        if (payOrder !== 0) return payOrder;
        return parseDueAmountNumber(b.due) - parseDueAmountNumber(a.due);
      });
  }, [filteredRecords, effectiveFocusedDept]);

  function exportHighDueCsv() {
    const headers = [
      'Student ID',
      'Department',
      'Semester',
      'Due Amount (BDT)',
      'Due Date',
      'Approval Status',
      'Payment Status',
      'Overdue',
      'Student Phone',
      'Guardian Phone',
      'Email',
    ];
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = modalHighDueRecords.map((r) => [
      r.studentId,
      r.dept,
      r.semesterName || '',
      Math.max(0, parseDueAmountNumber(r.due)),
      r.dueDate || '',
      r.status,
      r.pay,
      isRecordOverdue(r, todayIso) ? 'Yes' : 'No',
      r.phone,
      r.guardian,
      r.email,
    ]);
    const csv = [headers.map(escape).join(','), ...rows.map((row) => row.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `outstanding-dues-${highDueOperator === 'gt' ? 'above' : 'min'}-50000.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const pieData = useMemo(
    () => [
      { name: 'Collected (Paid)', value: kpis.totalCollected, count: kpis.paidCount },
      { name: 'Outstanding (Due)', value: kpis.outstandingBalance, count: kpis.unpaidCount },
    ],
    [kpis.totalCollected, kpis.outstandingBalance, kpis.paidCount, kpis.unpaidCount],
  );

  const hasFilters =
    selectedTerm !== 'All' ||
    selectedYear !== 'All' ||
    selectedSemester !== 'All' ||
    selectedDept !== 'All';

  const quickSearchMatches = useMemo(() => {
    const q = quickStudentQuery.trim().toUpperCase();
    if (!q) return [];
    return buildStudentSummaries(records, todayIso)
      .filter(
        (s) =>
          s.studentId.includes(q) ||
          s.email.toUpperCase().includes(q) ||
          s.phone.includes(q),
      )
      .slice(0, 6);
  }, [quickStudentQuery, records, todayIso]);

  const topOutstandingStudents = useMemo(() => {
    return studentSummaries.slice(0, 6);
  }, [studentSummaries]);

  const scopeMeta = useMemo(() => {
    if (scope === 'semester') {
      return {
        title: 'Semester-wise Dashboard',
        subtitle:
          'Compare Spring, Summer, and Fall submissions, collection performance, and pending dues.',
        badge: 'Semester View',
      };
    }
    return {
      title: 'Overall Analytics Dashboard',
      subtitle:
        'Combined live financial statistics across all semesters, academic years, and FSIT departments.',
      badge: 'All Semesters & Years',
    };
  }, [scope]);

  const activeFilterSummary = useMemo(() => {
    const parts: string[] = [];
    if (selectedTerm !== 'All') parts.push(selectedTerm);
    if (selectedYear !== 'All') parts.push(selectedYear);
    if (selectedSemester !== 'All') parts.push(selectedSemester);
    if (selectedDept !== 'All') parts.push(selectedDept);
    return parts.length > 0 ? parts.join(' · ') : 'All records';
  }, [selectedTerm, selectedYear, selectedSemester, selectedDept]);

  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '12px',
    fontSize: '12px',
    color: isDark ? '#f8fafc' : '#0f172a',
    boxShadow: '0 12px 28px -8px rgba(15, 23, 42, 0.22)',
  };

  function resetFilters() {
    setSelectedTerm('All');
    setSelectedYear('All');
    setSelectedSemester('All');
    setSelectedDept('All');
  }

  function openFilteredRecords(
    filterMode: '' | 'Pending' | 'Approved' | 'Rejected' | 'overdue' | 'Paid' = '',
  ) {
    onOpenRecords(filterMode, selectedTerm, selectedYear);
  }

  return (
    <div className="space-y-5">
      {/* Vibrant Gradient Banner + Quick Student Finder */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#163a5c] via-indigo-700 to-violet-700 p-5 text-white shadow-sm sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-teal-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-52 w-52 rounded-full bg-sky-300/20 blur-3xl" />

        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-blue-100">
              <span className="font-medium">{scopeMeta.badge}</span>
              <span aria-hidden="true">·</span>
              <span>Filter: {activeFilterSummary}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {kpis.totalApplications} record{kpis.totalApplications === 1 ? '' : 's'}
              </span>
            </div>
            <h2 className="mt-1.5 text-xl font-bold tracking-tight sm:text-2xl">
              {scopeMeta.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-blue-100/95 sm:text-sm">
              {scopeMeta.subtitle}
            </p>

            {/* Quick view switcher */}
            <div className="mt-4 inline-flex flex-wrap items-center gap-1 rounded-xl bg-white/12 p-1 backdrop-blur-xs ring-1 ring-white/20">
              {(
                [
                  ['overall', 'Overall Dashboard'],
                  ['semester', 'Semester-wise'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChangeScope(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                    scope === key
                      ? 'bg-white text-indigo-800 shadow-xs'
                      : 'text-white/90 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Right side: Collection progress + Find a Student */}
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-end xl:w-auto">
            <div className="relative w-full sm:w-72">
              <label
                htmlFor="dash-student-search"
                className="mb-1 block text-[11px] font-medium text-blue-100"
              >
                Find a student due history
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="dash-student-search"
                  type="search"
                  value={quickStudentQuery}
                  onChange={(e) => setQuickStudentQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && quickSearchMatches.length > 0) {
                      onOpenStudent(quickSearchMatches[0].studentId);
                      setQuickStudentQuery('');
                    }
                  }}
                  placeholder="Enter Student ID (e.g. 142-26-607)"
                  className="w-full rounded-xl border border-white/25 bg-white/95 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-300 focus:outline-2 focus:outline-teal-300/40"
                />
              </div>
              {quickSearchMatches.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  {quickSearchMatches.map((s) => (
                    <button
                      key={s.studentId}
                      type="button"
                      onClick={() => {
                        onOpenStudent(s.studentId);
                        setQuickStudentQuery('');
                      }}
                      className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs transition-colors last:border-b-0 hover:bg-indigo-50 dark:border-slate-800 dark:hover:bg-slate-800"
                    >
                      <div>
                        <span className="font-mono-tabular font-bold text-slate-900 dark:text-slate-100">
                          {s.studentId}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">{s.dept}</span>
                      </div>
                      <span className="font-mono-tabular font-semibold text-rose-600 dark:text-rose-400">
                        {formatBdtCompact(s.latestDue)} latest
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white/12 px-4 py-2.5 ring-1 ring-white/20 backdrop-blur-xs sm:min-w-[180px]">
              <div className="flex items-center justify-between gap-3 text-[11px] text-blue-100">
                <span>Collection Rate</span>
                <span className="font-mono-tabular font-bold text-white">{kpis.collectionRate}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-teal-300 to-emerald-300 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, kpis.collectionRate))}%` }}
                />
              </div>
              <p className="mt-1 text-[10px] text-blue-100/85 font-mono-tabular">
                {formatBdtCompact(kpis.totalCollected)} / {formatBdtCompact(kpis.totalDue)} BDT
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Combined Semester + Year + Department Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Filter className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Filters</span>
          </div>

          {/* Term Filter Pills (Interactive Filter Controls) */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['All', ...TERM_OPTIONS] as const).map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setSelectedTerm(term);
                  setSelectedSemester('All');
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  selectedTerm === term
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {term === 'All' ? 'All Terms' : term}
              </button>
            ))}
          </div>

          {/* Year Select */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="filter-year" className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Year
            </label>
            <select
              id="filter-year"
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(e.target.value);
                setSelectedSemester('All');
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="All">All Years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          {/* Specific Semester Select */}
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="filter-semester"
              className="text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Semester
            </label>
            <select
              id="filter-semester"
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className="max-w-[210px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="All">All Semesters</option>
              {availableSemesters.map((sem) => (
                <option key={sem} value={sem}>
                  {sem}
                </option>
              ))}
            </select>
          </div>

          {/* Dept Select */}
          <div className="flex items-center gap-1.5">
            <label htmlFor="filter-dept" className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Dept.
            </label>
            <select
              id="filter-dept"
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value as 'All' | DeptCode)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="All">All Depts</option>
              {DEPTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => openFilteredRecords('')}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            Manage Records
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 7 KPI Cards (Total Collected removed; balanced 3 + 4 layout) */}
      <div className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
          <KpiCard
            label="Total Applications"
            value={kpis.totalApplications.toLocaleString('en-US')}
            sub={`${kpis.approvalRate}% approved overall`}
            icon={<FileStack className="h-5 w-5" />}
            accent="blue"
            onClick={() => openFilteredRecords('')}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFilteredRecords('');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
              >
                <FileStack className="h-3 w-3" />
                View Permission Records
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiCard
            label="Total Due"
            value={`${formatBdtFull(kpis.totalDue)} BDT`}
            sub={`${formatBdtCompact(kpis.totalDue)} across ${deptSeries.length} dept${deptSeries.length === 1 ? '' : 's'}`}
            icon={<Wallet className="h-5 w-5" />}
            accent="violet"
            onClick={() => setShowDeptSummaryModal(true)}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowDeptSummaryModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 transition-colors hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
              >
                <Building2 className="h-3 w-3" />
                Department-wise Summary
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiCard
            label="Outstanding Balance"
            value={`${formatBdtFull(kpis.outstandingBalance)} BDT`}
            sub={`${kpis.unpaidCount} unpaid commitment${kpis.unpaidCount === 1 ? '' : 's'}`}
            icon={<AlertTriangle className="h-5 w-5" />}
            accent="rose"
            onClick={() => {
              setHighDueOperator('gt');
              setShowHighDueModal(true);
            }}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHighDueOperator('gt');
                  setShowHighDueModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
              >
                <AlertTriangle className="h-3 w-3" />
                Due above 50,000/- ({strictHighDueCount})
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Unique Students"
            value={kpis.uniqueStudents.toLocaleString('en-US')}
            sub={`Avg ${kpis.uniqueStudents > 0 ? (kpis.totalApplications / kpis.uniqueStudents).toFixed(1) : '0'} applications/student`}
            icon={<Users className="h-5 w-5" />}
            accent="indigo"
            onClick={onOpenStudents}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenStudents();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
              >
                <Users className="h-3 w-3" />
                View Student History
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiCard
            label="Pending Approvals"
            value={kpis.pendingApprovals.toLocaleString('en-US')}
            sub="Awaiting office review"
            icon={<Clock className="h-5 w-5" />}
            accent="amber"
            onClick={() => openFilteredRecords('Pending')}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFilteredRecords('Pending');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 transition-colors hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60"
              >
                <Clock className="h-3 w-3" />
                Review Pending ({kpis.pendingApprovals})
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiCard
            label="Approved Applications"
            value={kpis.approvedApplications.toLocaleString('en-US')}
            sub={`${kpis.approvalRate}% of filtered total`}
            icon={<CheckCircle2 className="h-5 w-5" />}
            accent="emerald"
            onClick={() => openFilteredRecords('Approved')}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFilteredRecords('Approved');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
              >
                <CheckCircle2 className="h-3 w-3" />
                View Approved ({kpis.approvedApplications})
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          <KpiCard
            label="Overdue Payments"
            value={kpis.overdueCount.toLocaleString('en-US')}
            sub={`${formatBdtFull(kpis.overdueAmount)} BDT past deadline`}
            icon={<CalendarClock className="h-5 w-5" />}
            accent="red"
            onClick={() => openFilteredRecords('overdue')}
            action={
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFilteredRecords('overdue');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/60"
              >
                <CalendarClock className="h-3 w-3" />
                View Overdue ({kpis.overdueCount})
                <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
        </div>
      </div>

      {/* Charts Grid */}
      {filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            No submissions match the selected filters.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Try switching term, academic year, or department filters to view live analytics.
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Reset All Filters
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Semester-wise Due Amount Comparison (Ups & Downs) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Semester-wise Due Amount Comparison (Ups &amp; Downs)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unpaid due amount (BDT) per semester — bars show whether dues rose or dropped vs the previous semester
                  </p>
                </div>
                <DueChangeLegend />
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={semesterSeries.map((s) => ({
                      ...s,
                      barLabel: `${formatBdtCompact(s.outstanding)}${getDueArrowSuffix(s.dueChangeDirection)}`,
                    }))}
                    margin={{ top: 24, right: 16, left: 0, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatBdtCompact(Number(v))}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={54}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload as (typeof semesterSeries)[number];
                        return (
                          <div style={tooltipStyle} className="border p-3 text-xs">
                            <p className="font-bold text-slate-900 dark:text-white">{row.semester}</p>
                            <div className="mt-1.5 space-y-1 font-mono-tabular">
                              <p className="font-bold text-slate-900 dark:text-slate-100">
                                Due (Unpaid): ৳{formatBdtFull(row.outstanding)}
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                Total Committed: ৳{formatBdtFull(row.totalDue)} · Paid: ৳{formatBdtFull(row.collected)}
                              </p>
                              {row.dueChangeDirection === 'decreased' && row.dueDelta !== null && (
                                <p className="font-bold text-emerald-600 dark:text-emerald-400">
                                  ↓ Decreased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                  {row.dueDeltaPct !== null ? ` (${row.dueDeltaPct}%)` : ''} vs prev. semester
                                </p>
                              )}
                              {row.dueChangeDirection === 'increased' && row.dueDelta !== null && (
                                <p className="font-bold text-rose-600 dark:text-rose-400">
                                  ↑ Increased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                  {row.dueDeltaPct !== null ? ` (+${row.dueDeltaPct}%)` : ''} vs prev. semester
                                </p>
                              )}
                              {row.dueChangeDirection === 'unchanged' && (
                                <p className="font-medium text-slate-500 dark:text-slate-400">
                                  No change vs prev. semester
                                </p>
                              )}
                              {row.dueChangeDirection === 'baseline' && (
                                <p className="font-medium text-indigo-600 dark:text-sky-400">
                                  Baseline semester
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="outstanding"
                      name="Outstanding Due"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={56}
                      isAnimationActive={false}
                    >
                      {semesterSeries.map((entry) => (
                        <Cell
                          key={entry.semester}
                          fill={getDueBarColor(entry.dueChangeDirection)}
                        />
                      ))}
                      <LabelList
                        dataKey="barLabel"
                        position="top"
                        style={{ fill: isDark ? '#e2e8f0' : '#0f172a', fontSize: 11, fontWeight: 700 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {semesterSeries.length >= 2 && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {semesterSeries.slice(1).map((row, idx) => {
                    const prev = semesterSeries[idx];
                    const isDown = row.dueChangeDirection === 'decreased';
                    const isUp = row.dueChangeDirection === 'increased';
                    return (
                      <span
                        key={row.semester}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          isDown
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                            : isUp
                              ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200'
                              : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-semibold">{prev.shortLabel} → {row.shortLabel}</span>
                        <span className="font-mono-tabular font-bold">
                          {isDown
                            ? `↓ -${formatBdtCompact(Math.abs(row.dueDelta || 0))}${row.dueDeltaPct !== null ? ` (${row.dueDeltaPct}%)` : ''}`
                            : isUp
                              ? `↑ +${formatBdtCompact(Math.abs(row.dueDelta || 0))}${row.dueDeltaPct !== null ? ` (+${row.dueDeltaPct}%)` : ''}`
                              : '= 0'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Paid vs Outstanding Donut (fixed centering/size for Firefox) */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Paid vs Outstanding Comparison
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Financial recovery share in BDT
                </p>
              </div>
              <div className="relative my-2 h-[220px] w-full">
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={64}
                      outerRadius={90}
                      paddingAngle={kpis.totalCollected > 0 && kpis.outstandingBalance > 0 ? 4 : 0}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {pieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value: unknown, name: unknown) => [
                        `BDT ${formatBdtFull(Number(value) || 0)}`,
                        String(name),
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold text-slate-900 font-mono-tabular dark:text-white">
                    {kpis.collectionRate}%
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Collected
                  </span>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="rounded-lg bg-teal-50/80 px-3 py-2 dark:bg-teal-950/40">
                  <p className="text-[11px] font-medium text-teal-800 dark:text-teal-300">
                    Collected ({kpis.paidCount})
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-teal-700 font-mono-tabular dark:text-teal-200">
                    {formatBdtCompact(kpis.totalCollected)} BDT
                  </p>
                </div>
                <div className="rounded-lg bg-rose-50/80 px-3 py-2 dark:bg-rose-950/40">
                  <p className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                    Outstanding ({kpis.unpaidCount})
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-rose-700 font-mono-tabular dark:text-rose-200">
                    {formatBdtCompact(kpis.outstandingBalance)} BDT
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Department-wise Due Amount Comparison (Ups & Downs) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-12 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Department-wise Due Amount Comparison (Ups &amp; Downs)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {deptChartMode === 'semester'
                      ? 'Semester-wise unpaid due (BDT) bars above each department — color shows rise or drop vs that department’s previous semester'
                      : 'Total unpaid due (BDT) per department — color shows latest vs previous semester trend'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setDeptChartMode('semester')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
                        deptChartMode === 'semester'
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      By Semester
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeptChartMode('total')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
                        deptChartMode === 'total'
                          ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      Dept Total
                    </button>
                  </div>
                  {shouldOfferBalancedScale && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeptScaleMode((prev) => (prev === 'linear' ? 'sqrt' : 'linear'))
                      }
                      title="Toggle square-root height scaling so smaller departments are easier to see alongside large departments"
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        deptScaleMode === 'sqrt'
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-sky-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {deptScaleMode === 'sqrt' ? 'Balanced Scale: On' : 'Balanced Scale'}
                    </button>
                  )}
                  <DueChangeLegend />
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {deptChartMode === 'semester' ? (
                    <BarChart
                      data={deptGroupedData}
                      barCategoryGap="22%"
                      barGap={4}
                      margin={{ top: 28, right: 16, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis
                        dataKey="dept"
                        tick={{ fill: tickColor, fontSize: 12, fontWeight: 700 }}
                        axisLine={{ stroke: gridColor }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => {
                          const raw = effectiveDeptScale === 'sqrt' ? Number(v) * Number(v) : Number(v);
                          return formatBdtCompact(raw);
                        }}
                        tick={{ fill: tickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={56}
                      />
                      <Tooltip
                        cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(99,102,241,0.05)' }}
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0].payload.rawDept as (typeof deptSeries)[number];
                          return (
                            <div style={tooltipStyle} className="min-w-[260px] border p-3 text-xs">
                              <p className="font-bold text-slate-900 dark:text-white">
                                {row.dept} — {DEPT_FULL_NAMES[row.dept]}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                Semester-wise unpaid dues (non-cumulative)
                              </p>
                              <div className="mt-2 space-y-1.5 font-mono-tabular">
                                {row.semesterBreakdown.map((s) => {
                                  const isDown = s.dueChangeDirection === 'decreased';
                                  const isUp = s.dueChangeDirection === 'increased';
                                  return (
                                    <div
                                      key={s.semester}
                                      className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1 last:border-b-0 last:pb-0 dark:border-slate-800"
                                    >
                                      <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">
                                        {s.shortLabel}
                                      </span>
                                      <div className="text-right">
                                        <span className="font-bold text-slate-900 dark:text-white">
                                          ৳{formatBdtFull(s.outstanding)}
                                        </span>
                                        {isDown && s.dueDelta !== null && (
                                          <span className="ml-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                            ↓ -{formatBdtCompact(Math.abs(s.dueDelta))}
                                            {s.dueDeltaPct !== null ? ` (${s.dueDeltaPct}%)` : ''}
                                          </span>
                                        )}
                                        {isUp && s.dueDelta !== null && (
                                          <span className="ml-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400">
                                            ↑ +{formatBdtCompact(Math.abs(s.dueDelta))}
                                            {s.dueDeltaPct !== null ? ` (+${s.dueDeltaPct}%)` : ''}
                                          </span>
                                        )}
                                        {s.dueChangeDirection === 'baseline' && (
                                          <span className="ml-1.5 text-[10px] font-medium text-indigo-600 dark:text-sky-400">
                                            Base
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }}
                      />
                      {deptSemesterColumns.map((col) => (
                        <Bar
                          key={col.key}
                          dataKey={col.key}
                          name={col.shortLabel}
                          radius={[6, 6, 0, 0]}
                          maxBarSize={38}
                          isAnimationActive={false}
                        >
                          {deptGroupedData.map((entry) => {
                            const dir = (entry[col.dirKey] as 'baseline' | 'decreased' | 'increased' | 'unchanged') || 'baseline';
                            return (
                              <Cell
                                key={`${String(entry.dept)}_${col.key}`}
                                fill={getDueBarColor(dir)}
                              />
                            );
                          })}
                          <LabelList
                            dataKey={col.labelKey}
                            position="top"
                            style={{
                              fill: isDark ? '#e2e8f0' : '#0f172a',
                              fontSize: 10,
                              fontWeight: 700,
                            }}
                          />
                        </Bar>
                      ))}
                    </BarChart>
                  ) : (
                    <BarChart
                      data={deptSeries.map((d) => ({
                        ...d,
                        plottedOutstanding:
                          effectiveDeptScale === 'sqrt'
                            ? Math.sqrt(Math.max(0, d.outstanding))
                            : d.outstanding,
                        barLabel: `${formatBdtCompact(d.outstanding)}${getDueArrowSuffix(d.dueChangeDirection)}`,
                      }))}
                      margin={{ top: 24, right: 16, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis
                        dataKey="dept"
                        tick={{ fill: tickColor, fontSize: 12, fontWeight: 700 }}
                        axisLine={{ stroke: gridColor }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => {
                          const raw = effectiveDeptScale === 'sqrt' ? Number(v) * Number(v) : Number(v);
                          return formatBdtCompact(raw);
                        }}
                        tick={{ fill: tickColor, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={56}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const row = payload[0].payload as (typeof deptSeries)[number];
                          return (
                            <div style={tooltipStyle} className="border p-3 text-xs">
                              <p className="font-bold text-slate-900 dark:text-white">
                                {row.dept} — {DEPT_FULL_NAMES[row.dept]}
                              </p>
                              <div className="mt-1.5 space-y-1 font-mono-tabular">
                                <p className="font-bold text-slate-900 dark:text-slate-100">
                                  Due (Unpaid): ৳{formatBdtFull(row.outstanding)} ({row.sharePct}% share)
                                </p>
                                <p className="text-slate-600 dark:text-slate-300">
                                  Total Committed: ৳{formatBdtFull(row.totalDue)} · Paid: ৳{formatBdtFull(row.collected)}
                                </p>
                                {row.dueChangeDirection === 'decreased' && row.dueDelta !== null && (
                                  <p className="font-bold text-emerald-600 dark:text-emerald-400">
                                    ↓ Decreased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                    {row.dueDeltaPct !== null ? ` (${row.dueDeltaPct}%)` : ''} ({row.prevSemesterLabel} → {row.latestSemesterLabel})
                                  </p>
                                )}
                                {row.dueChangeDirection === 'increased' && row.dueDelta !== null && (
                                  <p className="font-bold text-rose-600 dark:text-rose-400">
                                    ↑ Increased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                    {row.dueDeltaPct !== null ? ` (+${row.dueDeltaPct}%)` : ''} ({row.prevSemesterLabel} → {row.latestSemesterLabel})
                                  </p>
                                )}
                                {row.dueChangeDirection === 'unchanged' && (
                                  <p className="font-medium text-slate-500 dark:text-slate-400">
                                    No change ({row.prevSemesterLabel} → {row.latestSemesterLabel})
                                  </p>
                                )}
                                {row.dueChangeDirection === 'baseline' && (
                                  <p className="font-medium text-indigo-600 dark:text-sky-400">
                                    Single semester recorded ({row.latestSemesterLabel})
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Bar
                        dataKey="plottedOutstanding"
                        name="Outstanding Due"
                        radius={[8, 8, 0, 0]}
                        maxBarSize={56}
                        isAnimationActive={false}
                      >
                        {deptSeries.map((entry) => (
                          <Cell
                            key={entry.dept}
                            fill={getDueBarColor(entry.dueChangeDirection)}
                          />
                        ))}
                        <LabelList
                          dataKey="barLabel"
                          position="top"
                          style={{ fill: isDark ? '#e2e8f0' : '#0f172a', fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>

              {/* Per-department semester-wise breakdown cards */}
              <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 dark:border-slate-800">
                {deptSeries.map((d) => {
                  const isDown = d.dueChangeDirection === 'decreased';
                  const isUp = d.dueChangeDirection === 'increased';
                  const isSelected = selectedDept === d.dept;
                  return (
                    <button
                      key={d.dept}
                      type="button"
                      onClick={() => setSelectedDept(isSelected ? 'All' : d.dept)}
                      className={`rounded-xl border p-2.5 text-left transition-all ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500 dark:border-indigo-500 dark:bg-indigo-950/40'
                          : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-white dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {d.dept}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold font-mono-tabular ${
                            isDown
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : isUp
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                                : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-sky-300'
                          }`}
                        >
                          {isDown
                            ? `↓${d.dueDeltaPct !== null ? ` ${d.dueDeltaPct}%` : ''}`
                            : isUp
                              ? `↑${d.dueDeltaPct !== null ? ` +${d.dueDeltaPct}%` : ''}`
                              : formatBdtCompact(d.outstanding)}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1">
                        {d.semesterBreakdown.map((s) => {
                          const sDown = s.dueChangeDirection === 'decreased';
                          const sUp = s.dueChangeDirection === 'increased';
                          return (
                            <div
                              key={s.semester}
                              className="flex items-center justify-between gap-2 text-[10px]"
                            >
                              <span className="truncate text-slate-600 dark:text-slate-400">
                                {s.shortLabel}
                              </span>
                              <span
                                className={`shrink-0 font-mono-tabular font-bold ${
                                  sDown
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : sUp
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {formatBdtCompact(s.outstanding)}
                                {sDown ? ' ↓' : sUp ? ' ↑' : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Year-wise Due Amount Comparison (Ups & Downs) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs xl:col-span-12 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Year-wise Due Amount Comparison (Ups &amp; Downs)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unpaid due (BDT) by academic year — bars highlight year-over-year rise or drop
                  </p>
                </div>
                <DueChangeLegend />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={yearSeries.map((y) => ({
                      ...y,
                      barLabel: `${formatBdtCompact(y.outstanding)}${getDueArrowSuffix(y.dueChangeDirection)}`,
                    }))}
                    margin={{ top: 24, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="year"
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatBdtCompact(Number(v))}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload as (typeof yearSeries)[number];
                        return (
                          <div style={tooltipStyle} className="border p-3 text-xs">
                            <p className="font-bold text-slate-900 dark:text-white">
                              Academic Year {row.year}
                            </p>
                            <div className="mt-1.5 space-y-1 font-mono-tabular">
                              <p className="font-bold text-slate-900 dark:text-slate-100">
                                Due (Unpaid): ৳{formatBdtFull(row.outstanding)}
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                Total Committed: ৳{formatBdtFull(row.totalDue)} · Paid: ৳{formatBdtFull(row.collected)}
                              </p>
                              {row.dueChangeDirection === 'decreased' && row.dueDelta !== null && (
                                <p className="font-bold text-emerald-600 dark:text-emerald-400">
                                  ↓ Decreased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                  {row.dueDeltaPct !== null ? ` (${row.dueDeltaPct}%)` : ''} vs prev. year
                                </p>
                              )}
                              {row.dueChangeDirection === 'increased' && row.dueDelta !== null && (
                                <p className="font-bold text-rose-600 dark:text-rose-400">
                                  ↑ Increased by ৳{formatBdtFull(Math.abs(row.dueDelta))}
                                  {row.dueDeltaPct !== null ? ` (+${row.dueDeltaPct}%)` : ''} vs prev. year
                                </p>
                              )}
                              {row.dueChangeDirection === 'unchanged' && (
                                <p className="font-medium text-slate-500 dark:text-slate-400">
                                  No change vs prev. year
                                </p>
                              )}
                              {row.dueChangeDirection === 'baseline' && (
                                <p className="font-medium text-indigo-600 dark:text-sky-400">
                                  Baseline year
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="outstanding"
                      name="Outstanding Due"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={64}
                      isAnimationActive={false}
                    >
                      {yearSeries.map((entry) => (
                        <Cell
                          key={entry.year}
                          fill={getDueBarColor(entry.dueChangeDirection)}
                        />
                      ))}
                      <LabelList
                        dataKey="barLabel"
                        position="top"
                        style={{ fill: isDark ? '#e2e8f0' : '#0f172a', fontSize: 11, fontWeight: 700 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {yearSeries.length >= 2 && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {yearSeries.slice(1).map((row, idx) => {
                    const prev = yearSeries[idx];
                    const isDown = row.dueChangeDirection === 'decreased';
                    const isUp = row.dueChangeDirection === 'increased';
                    return (
                      <span
                        key={row.year}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                          isDown
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                            : isUp
                              ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200'
                              : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-semibold">{prev.year} → {row.year}</span>
                        <span className="font-mono-tabular font-bold">
                          {isDown
                            ? `↓ -${formatBdtCompact(Math.abs(row.dueDelta || 0))}${row.dueDeltaPct !== null ? ` (${row.dueDeltaPct}%)` : ''}`
                            : isUp
                              ? `↑ +${formatBdtCompact(Math.abs(row.dueDelta || 0))}${row.dueDeltaPct !== null ? ` (+${row.dueDeltaPct}%)` : ''}`
                              : '= 0'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Breakdown Table + Top Students Table */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Semester Breakdown
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click a row to filter dashboard metrics to that semester
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <th className="px-4 py-2.5">Semester</th>
                      <th className="px-3 py-2.5">Term</th>
                      <th className="px-3 py-2.5 text-right">Apps</th>
                      <th className="px-3 py-2.5 text-right">Total Due</th>
                      <th className="px-3 py-2.5 text-right">Collected</th>
                      <th className="px-4 py-2.5 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {semesterSeries.map((s) => (
                      <tr
                        key={s.semester}
                        onClick={() =>
                          setSelectedSemester(s.semester === selectedSemester ? 'All' : s.semester)
                        }
                        className="cursor-pointer transition-colors hover:bg-indigo-50/70 dark:hover:bg-slate-800/60"
                      >
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {s.semester}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                          {s.term} {s.year !== 'Other' ? s.year : ''}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-700 dark:text-slate-300">
                          {s.applications}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                          {formatBdtFull(s.totalDue)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-teal-700 dark:text-teal-400">
                          {formatBdtFull(s.collected)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold text-indigo-700 dark:text-indigo-400">
                          {s.collectionRate}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Students with Highest Outstanding Due (Clickable IDs!) */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Student Dues Snapshot
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click any Student ID to view complete cross-semester due history
                </p>
              </div>
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {topOutstandingStudents.map((s) => (
                  <li
                    key={s.studentId}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(s.studentId)}
                        className="font-mono-tabular text-sm font-bold text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                      >
                        {s.studentId}
                      </button>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {s.dept} · {s.totalApplications} app{s.totalApplications === 1 ? '' : 's'} ·{' '}
                        {s.overdueCount > 0 ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {s.overdueCount} overdue
                          </span>
                        ) : (
                          `${s.approvedCount}/${s.totalApplications} approved`
                        )}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono-tabular text-xs font-bold text-slate-900 dark:text-slate-100">
                        {formatBdtFull(s.latestDue)} BDT
                      </p>
                      <p
                        className={`text-[10px] font-semibold ${
                          s.trendDirection === 'decreased'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : s.trendDirection === 'increased'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {s.trendDirection === 'decreased'
                          ? `↓ -${formatBdtCompact(Math.abs(s.trendDelta))} vs prev.`
                          : s.trendDirection === 'increased'
                            ? `↑ +${formatBdtCompact(Math.abs(s.trendDelta))} vs prev.`
                            : s.trendDirection === 'unchanged'
                              ? 'No change'
                              : s.latestPay === 'Paid'
                                ? 'Paid'
                                : 'Latest sem'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Overdue attention strip when any overdue records exist */}
          {kpis.overdueCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 px-5 py-3.5 dark:border-rose-900/60 dark:bg-rose-950/35">
              <div className="flex items-center gap-3 text-xs text-rose-900 dark:text-rose-200">
                <CalendarClock className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  <strong>{kpis.overdueCount}</strong> overdue payment
                  {kpis.overdueCount === 1 ? '' : 's'} totaling{' '}
                  <strong className="font-mono-tabular">
                    {formatBdtFull(kpis.overdueAmount)} BDT
                  </strong>{' '}
                  in the current filter:{' '}
                  {filteredRecords
                    .filter((r) => isRecordOverdue(r, todayIso))
                    .slice(0, 4)
                    .map((r, i) => (
                      <span key={r.id}>
                        {i > 0 ? ', ' : ''}
                        <button
                          type="button"
                          onClick={() => onOpenStudent(r.studentId)}
                          className="font-mono-tabular font-semibold underline hover:text-rose-700 dark:hover:text-rose-100"
                        >
                          {r.studentId}
                        </button>
                      </span>
                    ))}
                </span>
              </div>
              <button
                type="button"
                onClick={() => openFilteredRecords('overdue')}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 whitespace-nowrap"
              >
                Review Overdue
              </button>
            </div>
          )}
        </>
      )}

      {/* Department-wise Summary Modal (styled after Image 2) */}
      {showDeptSummaryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dept-summary-modal-title"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/55 p-3 sm:items-center sm:p-5 backdrop-blur-xs"
          onClick={() => setShowDeptSummaryModal(false)}
        >
          <div
            className="relative my-3 w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-[#f6f8fb] shadow-2xl dark:border-slate-700/80 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3
                  id="dept-summary-modal-title"
                  className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
                >
                  Department-wise Summary
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Filter: <span className="font-medium text-slate-700 dark:text-slate-300">{activeFilterSummary}</span>
                  {' · '}Click any department card to inspect its records or filter the dashboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDeptSummaryModal(false)}
                aria-label="Close department-wise summary"
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(100vh-11rem)] space-y-5 overflow-y-auto p-5 sm:p-6">
              {deptSeries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                  No department records match the current filter.
                </div>
              ) : (
                <>
                  {/* Department Cards matching Image 2 */}
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                    {deptSeries.map((d) => {
                      const isSelected = effectiveFocusedDept === d.dept;
                      const appliedLabel =
                        selectedSemester !== 'All'
                          ? selectedSemester.replace(/\s*\[.*?\]|\s*\(.*?\)/g, '').trim()
                          : selectedTerm !== 'All' || selectedYear !== 'All'
                            ? [selectedTerm !== 'All' ? selectedTerm : '', selectedYear !== 'All' ? selectedYear : '']
                                .filter(Boolean)
                                .join(' ')
                            : 'All Semesters';
                      return (
                        <button
                          key={d.dept}
                          type="button"
                          onClick={() => setFocusedDept(d.dept)}
                          className={`group rounded-2xl border bg-white p-5 text-left transition-all dark:bg-slate-900 ${
                            isSelected
                              ? 'border-blue-600 ring-2 ring-blue-600/15 shadow-sm dark:border-blue-500 dark:ring-blue-500/20'
                              : 'border-slate-200 hover:border-blue-300 hover:shadow-xs dark:border-slate-800 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                            {d.dept}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                            {DEPT_FULL_NAMES[d.dept] || d.dept}
                          </div>

                          <div className="mt-3.5 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Applied ({appliedLabel})
                              </span>
                              <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                                {d.applications.toLocaleString('en-US')}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Commitment kept
                              </span>
                              <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                                {d.commitmentKeptRate}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Unpaid balance
                              </span>
                              <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                                ৳{formatBdtFull(d.outstanding)}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected department drill-down */}
                  {effectiveFocusedDept && (
                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            {effectiveFocusedDept} — {DEPT_FULL_NAMES[effectiveFocusedDept]}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {focusedDeptRecords.length} record{focusedDeptRecords.length === 1 ? '' : 's'} shown (unpaid first)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDept(effectiveFocusedDept);
                            setShowDeptSummaryModal(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                        >
                          Filter Dashboard to {effectiveFocusedDept}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                              <th className="px-4 py-2.5">Student ID</th>
                              <th className="px-3 py-2.5">Semester</th>
                              <th className="px-3 py-2.5 text-right">Due Amount</th>
                              <th className="px-3 py-2.5">Due Date</th>
                              <th className="px-3 py-2.5">Status</th>
                              <th className="px-4 py-2.5">Payment</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {focusedDeptRecords.map((r) => {
                              const overdue = isRecordOverdue(r, todayIso);
                              return (
                                <tr
                                  key={r.id}
                                  className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <td className="px-4 py-2.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setShowDeptSummaryModal(false);
                                        onOpenStudent(r.studentId);
                                      }}
                                      className="font-mono-tabular font-bold text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                                    >
                                      {r.studentId}
                                    </button>
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                                    {r.semesterName || '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-slate-900 dark:text-white">
                                    ৳{formatBdtFull(Math.max(0, parseDueAmountNumber(r.due)))}
                                  </td>
                                  <td
                                    className={`px-3 py-2.5 font-mono-tabular ${
                                      overdue
                                        ? 'font-semibold text-rose-600 dark:text-rose-400'
                                        : 'text-slate-600 dark:text-slate-400'
                                    }`}
                                  >
                                    {r.dueDate || '—'}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span
                                      className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                        r.status === 'Approved'
                                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                          : r.status === 'Rejected'
                                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                      }`}
                                    >
                                      {r.status}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <span
                                      className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                        r.pay === 'Paid'
                                          ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                                          : overdue
                                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                      }`}
                                    >
                                      {r.pay === 'Paid' ? 'Paid' : overdue ? 'Overdue' : 'Due'}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Outstanding Balance High-Due (> 50,000/-) Students Modal */}
      {showHighDueModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="high-due-modal-title"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/55 p-3 sm:items-center sm:p-5 backdrop-blur-xs"
          onClick={() => setShowHighDueModal(false)}
        >
          <div
            className="relative my-3 w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-[#f6f8fb] shadow-2xl dark:border-slate-700/80 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h3
                  id="high-due-modal-title"
                  className="text-lg font-bold tracking-tight text-slate-900 dark:text-white"
                >
                  High-Due Students List ({highDueOperator === 'gt' ? '> 50,000' : '≥ 50,000'} BDT)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Unpaid commitments {highDueOperator === 'gt' ? 'above' : 'of or above'} 50,000/- BDT in current filter ({activeFilterSummary}). Click any Student ID for full history.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHighDueModal(false)}
                aria-label="Close high-due student list"
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[calc(100vh-11rem)] space-y-4 overflow-y-auto p-5 sm:p-6">
              {/* Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setHighDueOperator('gt')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        highDueOperator === 'gt'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      &gt; 50,000 BDT
                    </button>
                    <button
                      type="button"
                      onClick={() => setHighDueOperator('gte')}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        highDueOperator === 'gte'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      ≥ 50,000 BDT
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={highDueSearch}
                      onChange={(e) => setHighDueSearch(e.target.value)}
                      placeholder="Search ID, email, phone..."
                      className="w-52 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-rose-500 focus:outline-2 focus:outline-rose-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>

                  <select
                    value={highDueDept}
                    onChange={(e) => setHighDueDept(e.target.value as 'All' | DeptCode)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-rose-500 focus:outline-2 focus:outline-rose-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="All">All Depts</option>
                    {DEPTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={exportHighDueCsv}
                  disabled={modalHighDueRecords.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-rose-600 dark:hover:bg-rose-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>

              {/* Summary Strip */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Unpaid Records
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold text-slate-900 font-mono-tabular dark:text-white">
                    {modalHighDueRecords.length}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Unique Students
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold text-slate-900 font-mono-tabular dark:text-white">
                    {new Set(modalHighDueRecords.map((r) => normalizeStudentId(r.studentId))).size}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-900/60 dark:bg-rose-950/35">
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                    Total Unpaid in List
                  </p>
                  <p className="mt-0.5 text-xl font-extrabold text-rose-700 font-mono-tabular dark:text-rose-200">
                    ৳{formatBdtFull(
                      modalHighDueRecords.reduce(
                        (sum, r) => sum + Math.max(0, parseDueAmountNumber(r.due)),
                        0,
                      ),
                    )}
                  </p>
                </div>
              </div>

              {/* Table */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                {modalHighDueRecords.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No unpaid records found with due {highDueOperator === 'gt' ? 'above' : 'of or above'} 50,000 BDT matching your filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                          <th className="px-4 py-2.5">Student ID</th>
                          <th className="px-3 py-2.5">Dept</th>
                          <th className="px-3 py-2.5">Semester</th>
                          <th className="px-3 py-2.5 text-right">Due Amount</th>
                          <th className="px-3 py-2.5">Due Date</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Contact</th>
                          <th className="px-4 py-2.5 text-right">History</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {modalHighDueRecords.map((r) => {
                          const overdue = isRecordOverdue(r, todayIso);
                          return (
                            <tr
                              key={r.id}
                              className="transition-colors hover:bg-rose-50/40 dark:hover:bg-slate-800/50"
                            >
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowHighDueModal(false);
                                    onOpenStudent(r.studentId);
                                  }}
                                  className="font-mono-tabular font-bold text-blue-700 underline-offset-2 hover:underline dark:text-blue-400"
                                >
                                  {r.studentId}
                                </button>
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-300">
                                {r.dept}
                              </td>
                              <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                                {r.semesterName || '—'}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono-tabular font-bold text-rose-700 dark:text-rose-400">
                                ৳{formatBdtFull(Math.max(0, parseDueAmountNumber(r.due)))}
                              </td>
                              <td
                                className={`px-3 py-2.5 font-mono-tabular whitespace-nowrap ${
                                  overdue
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {r.dueDate || '—'}
                                {overdue ? ' (Overdue)' : ''}
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                    r.status === 'Approved'
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : r.status === 'Rejected'
                                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {r.status}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                                <div className="font-mono-tabular">{r.phone || '—'}</div>
                                <div className="max-w-[180px] truncate opacity-80">{r.email || '—'}</div>
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowHighDueModal(false);
                                    onOpenStudent(r.studentId);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                >
                                  View
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type AccentKey = 'blue' | 'indigo' | 'violet' | 'teal' | 'rose' | 'amber' | 'emerald' | 'red';

const ACCENT_STYLES: Record<
  AccentKey,
  {
    iconBg: string;
    valueText: string;
    borderHover: string;
    bar: string;
  }
> = {
  blue: {
    iconBg: 'bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300',
    valueText: 'text-slate-900 dark:text-white',
    borderHover: 'hover:border-blue-300 dark:hover:border-blue-700',
    bar: 'from-blue-500 to-sky-400',
  },
  indigo: {
    iconBg: 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300',
    valueText: 'text-slate-900 dark:text-white',
    borderHover: 'hover:border-indigo-300 dark:hover:border-indigo-700',
    bar: 'from-indigo-500 to-blue-400',
  },
  violet: {
    iconBg: 'bg-violet-500/12 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300',
    valueText: 'text-violet-700 dark:text-violet-300',
    borderHover: 'hover:border-violet-300 dark:hover:border-violet-700',
    bar: 'from-violet-500 to-indigo-400',
  },
  teal: {
    iconBg: 'bg-teal-500/12 text-teal-600 dark:bg-teal-500/20 dark:text-teal-300',
    valueText: 'text-teal-700 dark:text-teal-300',
    borderHover: 'hover:border-teal-300 dark:hover:border-teal-700',
    bar: 'from-teal-500 to-emerald-400',
  },
  rose: {
    iconBg: 'bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300',
    valueText: 'text-rose-700 dark:text-rose-300',
    borderHover: 'hover:border-rose-300 dark:hover:border-rose-700',
    bar: 'from-rose-500 to-pink-400',
  },
  amber: {
    iconBg: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300',
    valueText: 'text-amber-700 dark:text-amber-300',
    borderHover: 'hover:border-amber-300 dark:hover:border-amber-700',
    bar: 'from-amber-500 to-orange-400',
  },
  emerald: {
    iconBg: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300',
    valueText: 'text-emerald-700 dark:text-emerald-300',
    borderHover: 'hover:border-emerald-300 dark:hover:border-emerald-700',
    bar: 'from-emerald-500 to-teal-400',
  },
  red: {
    iconBg: 'bg-red-500/12 text-red-600 dark:bg-red-500/20 dark:text-red-300',
    valueText: 'text-red-700 dark:text-red-300',
    borderHover: 'hover:border-red-300 dark:hover:border-red-700',
    bar: 'from-red-500 to-rose-400',
  },
};

function KpiCard({
  label,
  value,
  sub,
  icon,
  accent,
  action,
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  accent: AccentKey;
  action?: React.ReactNode;
  onClick?: () => void;
}) {
  const s = ACCENT_STYLES[accent];
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 ${s.borderHover} ${
        onClick ? 'cursor-pointer focus:outline-2 focus:outline-indigo-500/40' : ''
      }`}
    >
      <div className={`h-1 w-full bg-gradient-to-r ${s.bar} absolute inset-x-0 top-0 opacity-85`} />
      <div className="flex items-start justify-between gap-3 pt-1">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
          <p className={`mt-1.5 text-2xl font-bold tracking-tight font-mono-tabular ${s.valueText}`}>
            {value}
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${s.iconBg}`}>
          {icon}
        </div>
      </div>
      {action && <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">{action}</div>}
    </div>
  );
}
