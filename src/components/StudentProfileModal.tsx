import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LabelList,
} from 'recharts';
import {
  X,
  Copy,
  Check,
  Mail,
  Phone,
  ShieldCheck,
  Calendar,
  ExternalLink,
  FileText,
  TrendingUp,
  TrendingDown,
  Minus,
  MessageSquare,
  Pencil,
  Clock,
  GraduationCap,
  ArrowRight,
} from 'lucide-react';
import type { EmailLogEntry, PermissionRecord } from '../types';
import {
  buildStudentProfile,
  formatBdtCompact,
  formatBdtFull,
  isRecordOverdue,
} from '../lib/analytics';
import { formatDueAmount } from '../lib/emailTemplate';

interface StudentProfileModalProps {
  studentId: string;
  allRecords: PermissionRecord[];
  allEmails: EmailLogEntry[];
  todayIso: string;
  isDark: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onFollowup: (record: PermissionRecord) => void;
  onEditDue: (record: PermissionRecord) => void;
  onDownloadPdf: (record: PermissionRecord) => void;
  onMarkPaidToggle: (record: PermissionRecord) => void;
}

export function StudentProfileModal({
  studentId,
  allRecords,
  allEmails,
  todayIso,
  isDark,
  readOnly = false,
  onClose,
  onFollowup,
  onEditDue,
  onDownloadPdf,
  onMarkPaidToggle,
}: StudentProfileModalProps) {
  const [copiedId, setCopiedId] = useState(false);

  const profile = useMemo(
    () => buildStudentProfile(studentId, allRecords, allEmails, todayIso),
    [studentId, allRecords, allEmails, todayIso],
  );

  if (!profile) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-sm text-slate-700 dark:text-slate-300">
            No records found for Student ID <strong className="font-mono-tabular">{studentId}</strong>.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-profile-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 sm:items-center sm:p-6 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative my-4 w-full max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl dark:border-slate-700/80 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Gradient Banner Header */}
        <div className="bg-gradient-to-r from-[#1f4e79] via-indigo-700 to-violet-700 px-5 py-5 text-white sm:px-7 sm:py-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur-xs">
                <GraduationCap className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2
                    id="student-profile-title"
                    className="text-xl font-bold tracking-tight font-mono-tabular sm:text-2xl"
                  >
                    {profile.studentId}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(profile.studentId).then(() => {
                        setCopiedId(true);
                        window.setTimeout(() => setCopiedId(false), 1800);
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/25"
                    title="Copy Student ID"
                  >
                    {copiedId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedId ? 'Copied' : 'Copy ID'}
                  </button>
                </div>
                <p className="mt-1 text-xs text-blue-100 sm:text-sm">
                  {profile.dept} · First seen {profile.firstSemester} · Latest {profile.latestSemester}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-white/90">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-blue-200" />
                    {profile.email || '—'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                    <Phone className="h-3.5 w-3.5 text-teal-200" />
                    {profile.phone || '—'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-violet-200" />
                    Guardian: <span className="font-mono-tabular">{profile.guardian || '—'}</span>
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close student profile"
              className="rounded-lg bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[calc(100vh-14rem)] space-y-5 overflow-y-auto p-5 sm:p-6">
          {/* 5 Non-Cumulative KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-blue-200/70 bg-white p-3.5 shadow-xs dark:border-blue-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Applications
              </p>
              <p className="mt-1 text-2xl font-bold text-blue-700 font-mono-tabular dark:text-blue-400">
                {profile.totalApplications}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Across {profile.semestersCount} semester{profile.semestersCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-xl border border-indigo-200/70 bg-white p-3.5 shadow-xs dark:border-indigo-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Latest Semester Due
              </p>
              <p className="mt-1 text-xl font-bold text-indigo-700 font-mono-tabular dark:text-indigo-400">
                {formatBdtFull(profile.latestDue)} BDT
              </p>
              <p
                title={profile.latestSemester}
                className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400"
              >
                {profile.latestSemester}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Previous Semester Due
              </p>
              <p className="mt-1 text-xl font-bold text-slate-800 font-mono-tabular dark:text-slate-200">
                {profile.previousDue !== null ? `${formatBdtFull(profile.previousDue)} BDT` : '—'}
              </p>
              <p
                title={profile.previousSemester || ''}
                className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400"
              >
                {profile.previousSemester || 'First semester entry'}
              </p>
            </div>

            <div
              className={`rounded-xl border bg-white p-3.5 shadow-xs dark:bg-slate-900 ${
                profile.trendDirection === 'decreased'
                  ? 'border-emerald-200/80 dark:border-emerald-900/50'
                  : profile.trendDirection === 'increased'
                    ? 'border-rose-200/80 dark:border-rose-900/50'
                    : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Due Change (vs Prev.)
              </p>
              {profile.trendDirection === 'decreased' && (
                <>
                  <p className="mt-1 inline-flex items-center gap-1 text-lg font-bold text-emerald-700 font-mono-tabular dark:text-emerald-400">
                    <TrendingDown className="h-4 w-4 shrink-0" />
                    -{formatBdtFull(Math.abs(profile.trendDelta))} BDT
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Decreased{profile.trendPercent !== null ? ` by ${Math.abs(profile.trendPercent)}%` : ''}
                  </p>
                </>
              )}
              {profile.trendDirection === 'increased' && (
                <>
                  <p className="mt-1 inline-flex items-center gap-1 text-lg font-bold text-rose-700 font-mono-tabular dark:text-rose-400">
                    <TrendingUp className="h-4 w-4 shrink-0" />
                    +{formatBdtFull(Math.abs(profile.trendDelta))} BDT
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    Increased{profile.trendPercent !== null ? ` by ${Math.abs(profile.trendPercent)}%` : ''}
                  </p>
                </>
              )}
              {profile.trendDirection === 'unchanged' && (
                <>
                  <p className="mt-1 inline-flex items-center gap-1 text-lg font-bold text-slate-700 font-mono-tabular dark:text-slate-300">
                    <Minus className="h-4 w-4 shrink-0" />0 BDT
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    No change from prev.
                  </p>
                </>
              )}
              {profile.trendDirection === 'baseline' && (
                <>
                  <p className="mt-1 text-lg font-bold text-slate-700 dark:text-slate-300">
                    Baseline
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Need 2+ semesters
                  </p>
                </>
              )}
            </div>

            <div className="col-span-2 rounded-xl border border-teal-200/70 bg-white p-3.5 shadow-xs sm:col-span-1 dark:border-teal-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Latest Status
              </p>
              <p
                className={`mt-1 text-xl font-bold ${
                  profile.latestPay === 'Paid'
                    ? 'text-teal-700 dark:text-teal-400'
                    : profile.overdueCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {profile.latestPay === 'Paid'
                  ? 'Paid'
                  : profile.overdueCount > 0
                    ? `${profile.overdueCount} Overdue`
                    : 'Due'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {profile.paidCount} paid · {profile.unpaidCount} unpaid
              </p>
            </div>
          </div>

          {/* Semester-wise Due Comparison Trend (Non-Cumulative) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Semester-wise Due &amp; Payment Trend
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Each semester&apos;s own due amount is shown separately (never added together) — comparing only how much the due decreased or increased from the previous semester.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
                  Baseline
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                  Decreased
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                  Increased
                </span>
              </div>
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={profile.trendPoints}
                  margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                  barCategoryGap="28%"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="label"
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
                    cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(99,102,241,0.06)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const pt = payload[0].payload as (typeof profile.trendPoints)[number];
                      return (
                        <div
                          className="rounded-xl border p-3 text-xs shadow-xl"
                          style={{
                            backgroundColor: tooltipBg,
                            borderColor: tooltipBorder,
                          }}
                        >
                          <p className="font-bold text-slate-900 dark:text-white">{pt.semester}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Submitted: {pt.pdate} · {pt.status} · {pt.pay}
                          </p>
                          <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 dark:border-slate-700">
                            <p className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                              This Semester Due: BDT {formatBdtFull(pt.totalDue)}
                            </p>
                            {pt.previousDue !== null && (
                              <p className="font-mono-tabular text-slate-600 dark:text-slate-300">
                                Previous Semester: BDT {formatBdtFull(pt.previousDue)}
                              </p>
                            )}
                            {pt.changeDirection === 'decreased' && pt.delta !== null && (
                              <p className="font-mono-tabular font-bold text-emerald-600 dark:text-emerald-400">
                                ↓ Decreased by BDT {formatBdtFull(Math.abs(pt.delta))}
                                {pt.deltaPct !== null ? ` (${pt.deltaPct}%)` : ''}
                              </p>
                            )}
                            {pt.changeDirection === 'increased' && pt.delta !== null && (
                              <p className="font-mono-tabular font-bold text-rose-600 dark:text-rose-400">
                                ↑ Increased by BDT {formatBdtFull(Math.abs(pt.delta))}
                                {pt.deltaPct !== null ? ` (+${pt.deltaPct}%)` : ''}
                              </p>
                            )}
                            {pt.changeDirection === 'unchanged' && (
                              <p className="font-semibold text-slate-500 dark:text-slate-400">
                                No change from previous semester
                              </p>
                            )}
                            {pt.changeDirection === 'baseline' && (
                              <p className="font-semibold text-indigo-600 dark:text-sky-400">
                                Baseline (first recorded semester)
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="totalDue" radius={[8, 8, 0, 0]} maxBarSize={68}>
                    {profile.trendPoints.map((pt) => (
                      <Cell
                        key={pt.recordId}
                        fill={
                          pt.changeDirection === 'decreased'
                            ? '#10b981'
                            : pt.changeDirection === 'increased'
                              ? '#f43f5e'
                              : pt.changeDirection === 'unchanged'
                                ? '#64748b'
                                : '#6366f1'
                        }
                      />
                    ))}
                    <LabelList
                      dataKey="totalDue"
                      position="top"
                      formatter={(v: unknown) => `${formatBdtCompact(Number(v) || 0)}`}
                      style={{
                        fill: isDark ? '#e2e8f0' : '#1e293b',
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Semester-to-Semester Increase / Decrease Comparison Strip */}
            {profile.trendPoints.length >= 2 ? (
              <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-200 pt-4 sm:grid-cols-2 dark:border-slate-800">
                {profile.trendPoints.slice(1).map((pt, idx) => {
                  const prev = profile.trendPoints[idx];
                  const isDown = pt.changeDirection === 'decreased';
                  const isUp = pt.changeDirection === 'increased';
                  return (
                    <div
                      key={pt.recordId}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        isDown
                          ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                          : isUp
                            ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30'
                            : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                          <span>{prev.label}</span>
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                            ({formatBdtFull(prev.totalDue)})
                          </span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                          <span>{pt.label}</span>
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                            ({formatBdtFull(pt.totalDue)})
                          </span>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 font-mono-tabular text-xs font-bold whitespace-nowrap ${
                          isDown
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isUp
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {isDown && (
                          <>
                            <TrendingDown className="h-3.5 w-3.5" />
                            Decreased {formatBdtFull(Math.abs(pt.delta || 0))} BDT
                            {pt.deltaPct !== null ? ` (${pt.deltaPct}%)` : ''}
                          </>
                        )}
                        {isUp && (
                          <>
                            <TrendingUp className="h-3.5 w-3.5" />
                            Increased {formatBdtFull(Math.abs(pt.delta || 0))} BDT
                            {pt.deltaPct !== null ? ` (+${pt.deltaPct}%)` : ''}
                          </>
                        )}
                        {!isDown && !isUp && (
                          <>
                            <Minus className="h-3.5 w-3.5" />
                            No change (0 BDT)
                          </>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                Only 1 semester recorded so far (baseline: BDT {formatBdtFull(profile.latestDue)}).
                Once this student submits in another semester, the due increase or decrease will
                appear here automatically.
              </div>
            )}
          </div>

          {/* Complete Semester-wise Due History Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Complete Semester-wise Due &amp; Application History
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Newest first · All commitment deadlines, payment statuses, and actions linked to{' '}
                <span className="font-mono-tabular font-semibold">{profile.studentId}</span>
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                    <th className="px-4 py-2.5 whitespace-nowrap">Semester</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Submitted</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Due Amount</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">vs Prev. Sem</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Deadline</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Approval</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Payment</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Last Reminder</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Docs</th>
                    {!readOnly && (
                      <th className="px-4 py-2.5 text-right whitespace-nowrap">Quick Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {profile.recordsNewestFirst.map((r) => {
                    const overdue = isRecordOverdue(r, todayIso);
                    return (
                      <tr
                        key={r.id}
                        className={
                          overdue
                            ? 'bg-rose-50/60 hover:bg-rose-50 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap dark:text-slate-100">
                          <div>{r.semesterName || 'Unspecified'}</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {r.dept}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono-tabular text-slate-600 whitespace-nowrap dark:text-slate-300">
                          {r.pdate}
                        </td>
                        <td className="px-3 py-3 text-right font-mono-tabular font-semibold text-slate-900 whitespace-nowrap dark:text-slate-100">
                          <span className="inline-flex items-center gap-1">
                            {formatDueAmount(r.due)} BDT
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => onEditDue(r)}
                                title="Edit Due Amount"
                                aria-label={`Edit due amount for ${r.semesterName || r.pdate}`}
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-700"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono-tabular whitespace-nowrap">
                          {(() => {
                            const ch = profile.changeByRecordId[r.id];
                            if (!ch || ch.changeDirection === 'baseline') {
                              return (
                                <span className="inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-sky-300">
                                  Baseline
                                </span>
                              );
                            }
                            if (ch.changeDirection === 'decreased') {
                              return (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                  <TrendingDown className="h-3 w-3" />
                                  -{formatBdtFull(Math.abs(ch.delta || 0))} BDT
                                  {ch.deltaPct !== null ? ` (${ch.deltaPct}%)` : ''}
                                </span>
                              );
                            }
                            if (ch.changeDirection === 'increased') {
                              return (
                                <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                  <TrendingUp className="h-3 w-3" />
                                  +{formatBdtFull(Math.abs(ch.delta || 0))} BDT
                                  {ch.deltaPct !== null ? ` (+${ch.deltaPct}%)` : ''}
                                </span>
                              );
                            }
                            return (
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                <Minus className="h-3 w-3" />0 BDT
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 font-mono-tabular whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              overdue
                                ? 'font-semibold text-rose-700 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <Calendar className="h-3 w-3 opacity-60" />
                            {r.dueDate}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div
                            className={`font-semibold ${
                              r.status === 'Approved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : r.status === 'Rejected'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {r.status}
                          </div>
                          {r.approved && (
                            <div className="text-[10px] font-mono-tabular text-slate-500 dark:text-slate-400">
                              {r.approved}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              r.pay === 'Paid'
                                ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                                : overdue
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {r.pay === 'Paid' ? 'Paid' : overdue ? 'Overdue' : 'Due'}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono-tabular text-slate-600 whitespace-nowrap dark:text-slate-400">
                          {r.remind || '—'}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {r.applicationFileUrl &&
                              /^https:\/\/drive\.google\.com\//i.test(r.applicationFileUrl) && (
                                <a
                                  href={r.applicationFileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  Drive
                                </a>
                              )}
                            {r.applicationFileId && (
                              <button
                                type="button"
                                onClick={() => onDownloadPdf(r)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
                              >
                                <FileText className="h-3 w-3" />
                                PDF
                              </button>
                            )}
                            {!r.applicationFileUrl && !r.applicationFileId && (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        {!readOnly && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onMarkPaidToggle(r)}
                                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                {r.pay === 'Paid' ? 'Mark Due' : 'Mark Paid'}
                              </button>
                              {r.pay !== 'Paid' && (
                                <button
                                  type="button"
                                  onClick={() => onFollowup(r)}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  Follow-up
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Approval & Follow-up Email Timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Approval, Reminder &amp; Follow-up History
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  All emails &amp; notices recorded for this student ({profile.historyEmails.length})
                </p>
              </div>
            </div>
            {profile.historyEmails.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                No approval emails, reminders, or follow-up notices have been dispatched for this student yet.
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {profile.historyEmails.map((mail) => (
                  <li key={mail.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            mail.kind === 'approval'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : mail.kind === 'followup'
                                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {mail.kind === 'approval'
                            ? 'Approval Email'
                            : mail.kind === 'followup'
                              ? 'Follow-up'
                              : mail.kind === 'reminder'
                                ? 'Overdue Reminder'
                                : 'Summary'}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          To: {mail.to}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={
                            mail.deliveryStatus === 'sent'
                              ? 'font-medium text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          {mail.deliveryStatus === 'sent' ? 'Sent via Gmail' : 'Logged'}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        <Clock className="h-3 w-3" />
                        {mail.sentAt}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {mail.subject}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
