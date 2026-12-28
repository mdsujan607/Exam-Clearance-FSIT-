import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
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
          {/* 5 KPI Summary Cards */}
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

            <div className="rounded-xl border border-violet-200/70 bg-white p-3.5 shadow-xs dark:border-violet-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Due
              </p>
              <p className="mt-1 text-xl font-bold text-violet-700 font-mono-tabular dark:text-violet-400">
                {formatBdtFull(profile.totalDue)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                BDT committed
              </p>
            </div>

            <div className="rounded-xl border border-teal-200/70 bg-white p-3.5 shadow-xs dark:border-teal-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total Paid
              </p>
              <p className="mt-1 text-xl font-bold text-teal-700 font-mono-tabular dark:text-teal-400">
                {formatBdtFull(profile.totalPaid)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {profile.paidCount} paid record{profile.paidCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-xl border border-rose-200/70 bg-white p-3.5 shadow-xs dark:border-rose-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Outstanding Balance
              </p>
              <p className="mt-1 text-xl font-bold text-rose-700 font-mono-tabular dark:text-rose-400">
                {formatBdtFull(profile.outstandingBalance)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {profile.overdueCount > 0
                  ? `${profile.overdueCount} overdue`
                  : `${profile.unpaidCount} unpaid`}
              </p>
            </div>

            <div className="col-span-2 rounded-xl border border-indigo-200/70 bg-white p-3.5 shadow-xs sm:col-span-1 dark:border-indigo-900/50 dark:bg-slate-900">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Fulfillment &amp; Trend
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-indigo-700 font-mono-tabular dark:text-indigo-400">
                  {profile.paymentRate}%
                </span>
                {profile.trend === 'improving' && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <TrendingDown className="h-3 w-3" /> Improving
                  </span>
                )}
                {profile.trend === 'worsening' && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    <TrendingUp className="h-3 w-3" /> Higher due
                  </span>
                )}
                {profile.trend === 'stable' && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Minus className="h-3 w-3" /> Steady
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {profile.approvedCount} approved · {profile.pendingCount} pending
              </p>
            </div>
          </div>

          {/* Trend Chart */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Semester-wise Due &amp; Payment Trend
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Comparing total committed due, paid, and remaining outstanding balance (BDT)
                </p>
              </div>
            </div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={profile.trendPoints}
                  margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="studentDueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="studentPaidGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14b8a6" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#14b8a6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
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
                    width={52}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '10px',
                      fontSize: '12px',
                      boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.15)',
                    }}
                    formatter={(value: unknown, name: unknown) => [
                      `BDT ${formatBdtFull(Number(value) || 0)}`,
                      String(name),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="totalDue"
                    name="Total Due"
                    stroke="#6366f1"
                    strokeWidth={2.5}
                    fill="url(#studentDueGrad)"
                    dot={{ r: 4, fill: '#6366f1', strokeWidth: 2, stroke: '#fff' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="paid"
                    name="Paid"
                    stroke="#14b8a6"
                    strokeWidth={2}
                    fill="url(#studentPaidGrad)"
                    dot={{ r: 3.5, fill: '#14b8a6', strokeWidth: 2, stroke: '#fff' }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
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
