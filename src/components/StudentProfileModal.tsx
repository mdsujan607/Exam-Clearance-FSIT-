import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  X,
  Copy,
  Check,
  Mail,
  Phone,
  ShieldCheck,
  ExternalLink,
  FileText,
  TrendingUp,
  TrendingDown,
  Minus,
  MessageSquare,
  Pencil,
  Clock,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type { EmailLogEntry, PermissionRecord } from '../types';
import {
  buildStudentProfile,
  formatBdtCompact,
  formatBdtFull,
  isRecordOverdue,
  parseSemesterInfo,
} from '../lib/analytics';
import { formatDueAmount, parseDueAmountNumber } from '../lib/emailTemplate';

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

  const firstPoint = profile.trendPoints[0];
  const lastPoint = profile.trendPoints[profile.trendPoints.length - 1];
  const firstRest = firstPoint?.outstanding ?? 0;
  const lastRest = lastPoint?.outstanding ?? 0;

  // Commitment outcome counts (non-cumulative — each round evaluated individually)
  const commitmentsGiven = profile.totalApplications;
  const pendingRounds = profile.pendingCount;
  const resolvedRounds = Math.max(0, commitmentsGiven - pendingRounds);
  const fulfilledCount = profile.recordsChronological.filter((r) => r.pay === 'Paid').length;
  const partlyCount = profile.recordsChronological.filter((r) => {
    const ch = profile.changeByRecordId[r.id];
    return r.pay !== 'Paid' && ch?.changeDirection === 'decreased';
  }).length;
  const notFulfilledCount = profile.recordsChronological.filter((r) => {
    const ch = profile.changeByRecordId[r.id];
    return (
      r.pay !== 'Paid' &&
      (ch?.changeDirection === 'increased' || isRecordOverdue(r, todayIso))
    );
  }).length;
  const commitmentRate =
    resolvedRounds > 0 ? Math.round((fulfilledCount / resolvedRounds) * 100) : 0;

  const latestChange = lastPoint?.changeDirection || 'baseline';
  const latestDelta = lastPoint?.delta ?? 0;
  const latestDeltaPct = lastPoint?.deltaPct ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-profile-title"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/55 p-3 sm:items-center sm:p-5 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative my-3 w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-[#f6f8fb] shadow-2xl dark:border-slate-700/80 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header matching reference layout */}
        <div className="border-b border-slate-200 bg-white px-5 py-4 sm:px-7 sm:py-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="student-profile-title"
                  className="text-xl font-bold tracking-tight text-slate-900 font-mono-tabular sm:text-2xl dark:text-white"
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
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  title="Copy Student ID"
                >
                  {copiedId ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copiedId ? 'Copied' : 'Copy ID'}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{profile.dept}</span>
                {' · '}first seen {profile.firstSemester}
                {' · '}last application {profile.latestSemester}
                {' · '}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {profile.overdueCount > 0
                    ? `${profile.overdueCount} overdue commitment${profile.overdueCount === 1 ? '' : 's'}`
                    : 'applied in the latest round'}
                </span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {profile.email || '—'}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  {profile.phone || '—'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                  Guardian: <span className="font-mono-tabular">{profile.guardian || '—'}</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close student profile"
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="max-h-[calc(100vh-11rem)] space-y-5 overflow-y-auto p-5 sm:p-6">
          {/* 5 KPI Cards + Line Chart Card (exact Image 2 layout) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {/* 1. Applications */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Applications
                </p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 font-mono-tabular dark:text-white">
                  {profile.totalApplications}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  across {profile.semestersCount} semester{profile.semestersCount === 1 ? '' : 's'}
                </p>
              </div>

              {/* 2. Commitments given */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Commitments given
                </p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 font-mono-tabular dark:text-white">
                  {commitmentsGiven}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {pendingRounds} still pending
                </p>
              </div>

              {/* 3. Fulfilled */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Fulfilled
                </p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight text-emerald-600 font-mono-tabular dark:text-emerald-400">
                  {fulfilledCount}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {partlyCount} reduced · {notFulfilledCount} not fulfilled
                </p>
              </div>

              {/* 4. Commitment rate */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Commitment rate
                </p>
                <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 font-mono-tabular dark:text-white">
                  {commitmentRate}%
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {fulfilledCount} of {resolvedRounds || 0} paid
                  {latestDeltaPct !== null && profile.trendPoints.length >= 2
                    ? ` · last ${latestDeltaPct > 0 ? `+${latestDeltaPct}` : latestDeltaPct}%`
                    : ''}
                </p>
              </div>

              {/* 5. Dues trend (NO cross-semester summing — strictly first → latest & last step delta) */}
              <div className="col-span-2 rounded-xl border border-slate-200/90 bg-white p-3.5 sm:col-span-1 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Dues trend
                </p>
                <div className="mt-1.5">
                  {latestChange === 'increased' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-900">
                      <TrendingUp className="h-3 w-3" /> Getting worse
                    </span>
                  ) : latestChange === 'decreased' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900">
                      <TrendingDown className="h-3 w-3" /> Improving
                    </span>
                  ) : latestChange === 'unchanged' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                      <Minus className="h-3 w-3" /> Steady
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-950/60 dark:text-sky-300 dark:ring-blue-900">
                      Baseline
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-600 font-mono-tabular dark:text-slate-400">
                  {profile.trendPoints.length >= 2 ? (
                    <>
                      {formatBdtFull(firstRest)} → {formatBdtFull(lastRest)} ৳ ·{' '}
                      <span className="font-sans">
                        last step{' '}
                        {latestDelta < 0
                          ? `-${formatBdtFull(Math.abs(latestDelta))} ৳`
                          : latestDelta > 0
                            ? `+${formatBdtFull(latestDelta)} ৳`
                            : 'no change'}
                      </span>
                    </>
                  ) : (
                    <>
                      {formatBdtFull(profile.latestDue)} ৳ ·{' '}
                      <span className="font-sans">first recorded round</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Line Chart matching Image 2 */}
            <div className="mt-5">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Rest of dues after payment (৳), by round
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Each round shows its own balance — never added across semesters
                </p>
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={profile.trendPoints}
                    margin={{ top: 14, right: 20, left: 2, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke={gridColor}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      tickFormatter={(v) => formatBdtCompact(Number(v))}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const pt = payload[0].payload as (typeof profile.trendPoints)[number];
                        return (
                          <div
                            className="rounded-xl border p-3 text-xs shadow-xl"
                            style={{ backgroundColor: tooltipBg, borderColor: tooltipBorder }}
                          >
                            <p className="font-bold text-slate-900 dark:text-white">{pt.semester}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Submitted {pt.pdate} · {pt.status} · {pt.pay}
                            </p>
                            <div className="mt-2 space-y-1 border-t border-slate-200 pt-2 font-mono-tabular dark:border-slate-700">
                              <p className="font-bold text-blue-700 dark:text-sky-400">
                                Rest of dues: {formatBdtFull(pt.outstanding)} ৳
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                Total dues: {formatBdtFull(pt.totalDue)} ৳ · Paid:{' '}
                                {formatBdtFull(pt.paid)} ৳
                              </p>
                              {pt.changeDirection === 'decreased' && pt.delta !== null && (
                                <p className="font-bold text-emerald-600 dark:text-emerald-400">
                                  ↓ Decreased by {formatBdtFull(Math.abs(pt.delta))} ৳
                                  {pt.deltaPct !== null ? ` (${pt.deltaPct}%)` : ''}
                                </p>
                              )}
                              {pt.changeDirection === 'increased' && pt.delta !== null && (
                                <p className="font-bold text-rose-600 dark:text-rose-400">
                                  ↑ Increased by {formatBdtFull(Math.abs(pt.delta))} ৳
                                  {pt.deltaPct !== null ? ` (+${pt.deltaPct}%)` : ''}
                                </p>
                              )}
                              {pt.changeDirection === 'unchanged' && (
                                <p className="font-semibold text-slate-500 dark:text-slate-400">
                                  No change from previous round
                                </p>
                              )}
                              {pt.changeDirection === 'baseline' && (
                                <p className="font-semibold text-blue-600 dark:text-sky-400">
                                  Baseline round
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Line
                      type="linear"
                      dataKey="outstanding"
                      name="Rest of dues"
                      stroke="#1d4ed8"
                      strokeWidth={2.5}
                      dot={(props) => {
                        const { cx, cy, payload } = props as {
                          cx?: number;
                          cy?: number;
                          payload?: (typeof profile.trendPoints)[number];
                        };
                        if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) {
                          return <circle key="empty" cx={0} cy={0} r={0} />;
                        }
                        const dotColor =
                          payload.changeDirection === 'decreased'
                            ? '#10b981'
                            : payload.changeDirection === 'increased'
                              ? '#e11d48'
                              : '#1d4ed8';
                        return (
                          <circle
                            key={payload.recordId}
                            cx={cx}
                            cy={cy}
                            r={4.5}
                            fill={dotColor}
                            stroke={isDark ? '#0f172a' : '#ffffff'}
                            strokeWidth={2}
                          />
                        );
                      }}
                      activeDot={{ r: 6, strokeWidth: 2, stroke: '#ffffff' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Compact step-by-step comparison pills right beneath the chart */}
              {profile.trendPoints.length >= 2 && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {profile.trendPoints.slice(1).map((pt, idx) => {
                    const prev = profile.trendPoints[idx];
                    const isDown = pt.changeDirection === 'decreased';
                    const isUp = pt.changeDirection === 'increased';
                    return (
                      <div
                        key={pt.recordId}
                        className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                          isDown
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                            : isUp
                              ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200'
                              : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
                        }`}
                      >
                        <span className="font-semibold">{prev.label}</span>
                        <span className="font-mono-tabular opacity-75">
                          ({formatBdtFull(prev.totalDue)})
                        </span>
                        <ArrowRight className="h-3 w-3 opacity-60" />
                        <span className="font-semibold">{pt.label}</span>
                        <span className="font-mono-tabular opacity-75">
                          ({formatBdtFull(pt.totalDue)})
                        </span>
                        <span className="ml-1 font-mono-tabular font-bold">
                          {isDown
                            ? `↓ -${formatBdtFull(Math.abs(pt.delta || 0))} ৳${pt.deltaPct !== null ? ` (${pt.deltaPct}%)` : ''}`
                            : isUp
                              ? `↑ +${formatBdtFull(Math.abs(pt.delta || 0))} ৳${pt.deltaPct !== null ? ` (+${pt.deltaPct}%)` : ''}`
                              : '= 0 ৳'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Application history table (matching Image 2 structure & columns) */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Application history
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Newest first. &ldquo;Promised by&rdquo; is the submitted commitment date; &ldquo;Result&rdquo; shows whether the due decreased, increased, or was fulfilled.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                    <th className="px-5 py-2.5 whitespace-nowrap">Round</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Total dues</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Paid</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Rest</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Commitment</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Promised by</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Result</th>
                    <th className="px-5 py-2.5 text-right whitespace-nowrap">Docs &amp; Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {profile.recordsNewestFirst.map((r, idx) => {
                    const overdue = isRecordOverdue(r, todayIso);
                    const totalAmt = Math.max(0, parseDueAmountNumber(r.due));
                    const paidAmt = r.pay === 'Paid' ? totalAmt : 0;
                    const restAmt = totalAmt - paidAmt;
                    const ch = profile.changeByRecordId[r.id];
                    const semInfo = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
                    const isLatest = idx === 0;

                    return (
                      <tr
                        key={r.id}
                        className="align-top transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        {/* Round */}
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="text-[13px] font-bold text-slate-900 dark:text-white">
                            {r.semesterName || 'Unspecified'}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {r.dept} · <span className="font-mono-tabular">{r.pdate}</span>
                          </div>
                        </td>

                        {/* Total dues */}
                        <td className="px-3 py-3.5 text-right font-mono-tabular text-[13px] text-slate-700 whitespace-nowrap dark:text-slate-300">
                          <span className="inline-flex items-center justify-end gap-1">
                            {formatDueAmount(r.due)}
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

                        {/* Paid */}
                        <td className="px-3 py-3.5 text-right font-mono-tabular text-[13px] text-slate-600 whitespace-nowrap dark:text-slate-400">
                          {formatBdtFull(paidAmt)}
                        </td>

                        {/* Rest */}
                        <td className="px-3 py-3.5 text-right font-mono-tabular text-[13px] font-extrabold text-slate-900 whitespace-nowrap dark:text-white">
                          {formatBdtFull(restAmt)}
                        </td>

                        {/* Commitment / status summary */}
                        <td className="px-3 py-3.5 max-w-[230px] text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          <p>
                            {r.pay === 'Paid'
                              ? 'Payment settled in full.'
                              : `Committed to pay ${formatDueAmount(r.due)} ৳ within ${r.dueDate}.`}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                            Approval:{' '}
                            <span
                              className={
                                r.status === 'Approved'
                                  ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                  : r.status === 'Rejected'
                                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                                    : 'font-semibold text-amber-600 dark:text-amber-400'
                              }
                            >
                              {r.status}
                            </span>
                            {r.remind ? ` · Reminded ${r.remind}` : ''}
                          </p>
                        </td>

                        {/* Promised by */}
                        <td className="px-3 py-3.5 whitespace-nowrap">
                          <div
                            className={`text-[12px] font-semibold font-mono-tabular ${
                              overdue
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {r.dueDate}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                            {semInfo.shortLabel}
                          </div>
                        </td>

                        {/* Result (exact Image 2 pill style + delta detail) */}
                        <td className="px-3 py-3.5 min-w-[170px]">
                          {r.pay === 'Paid' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900">
                              <CheckCircle2 className="h-3 w-3" /> Fulfilled
                            </span>
                          ) : ch?.changeDirection === 'increased' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-900">
                              <XCircle className="h-3 w-3" /> Not fulfilled
                            </span>
                          ) : ch?.changeDirection === 'decreased' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900">
                              <TrendingDown className="h-3 w-3" /> Reduced
                            </span>
                          ) : isLatest || r.status === 'Pending' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700">
                              ··· Pending
                            </span>
                          ) : overdue ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-900">
                              <XCircle className="h-3 w-3" /> Overdue
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 ring-1 ring-blue-200/70 dark:bg-blue-950/60 dark:text-sky-300 dark:ring-blue-900">
                              Baseline
                            </span>
                          )}

                          {/* Subtext describing exact increase/decrease */}
                          <p className="mt-1 text-[11px] leading-snug text-slate-500 font-mono-tabular dark:text-slate-400">
                            {ch?.changeDirection === 'decreased' && ch.delta !== null && ch.previousDue !== null ? (
                              <>
                                dropped {formatBdtFull(Math.abs(ch.delta))} ৳ (
                                {formatBdtFull(ch.previousDue)} → {formatBdtFull(totalAmt)})
                                {ch.deltaPct !== null ? ` · ${ch.deltaPct}%` : ''}
                              </>
                            ) : ch?.changeDirection === 'increased' && ch.delta !== null && ch.previousDue !== null ? (
                              <>
                                rose +{formatBdtFull(Math.abs(ch.delta))} ৳ (
                                {formatBdtFull(ch.previousDue)} → {formatBdtFull(totalAmt)})
                                {ch.deltaPct !== null ? ` · +${ch.deltaPct}%` : ''}
                              </>
                            ) : ch?.changeDirection === 'unchanged' ? (
                              'same due as previous round'
                            ) : overdue ? (
                              'past committed due date'
                            ) : (
                              'first recorded round'
                            )}
                          </p>
                        </td>

                        {/* Docs & Actions */}
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {r.applicationFileUrl &&
                              /^https:\/\/drive\.google\.com\//i.test(r.applicationFileUrl) && (
                                <a
                                  href={r.applicationFileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  Drive
                                </a>
                              )}
                            {r.applicationFileId && (
                              <button
                                type="button"
                                onClick={() => onDownloadPdf(r)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
                              >
                                <FileText className="h-3 w-3" />
                                PDF
                              </button>
                            )}
                            {!readOnly && (
                              <>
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
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Approval & Follow-up Email Timeline */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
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
