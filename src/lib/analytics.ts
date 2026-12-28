import { DEPTS, type DeptCode, type EmailLogEntry, type PermissionRecord } from '../types';
import { parseDueAmountNumber } from './emailTemplate';

export type AcademicTerm = 'Spring' | 'Summer' | 'Fall' | 'Other';
export type DashboardScope = 'overall' | 'semester';

export const TERM_OPTIONS: readonly AcademicTerm[] = ['Spring', 'Summer', 'Fall'];

export interface ParsedSemesterInfo {
  raw: string;
  term: AcademicTerm;
  year: string;
  shortLabel: string;
  sortKey: number;
}

const TERM_ORDER: Record<AcademicTerm, number> = {
  Spring: 1,
  Summer: 2,
  Fall: 3,
  Other: 0,
};

export function extractYearFromDate(dateStr?: string): string | null {
  if (!dateStr) return null;
  const isoMatch = dateStr.match(/^(\d{4})-\d{2}-\d{2}/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = dateStr.match(/^\d{2}\/\d{2}\/(\d{4})/);
  if (dmyMatch) return dmyMatch[1];
  const anyYear = dateStr.match(/\b(20\d{2})\b/);
  return anyYear ? anyYear[1] : null;
}

export function parseRecordDateMs(rec: PermissionRecord): number {
  if (rec.timestamp) {
    const t = Date.parse(rec.timestamp);
    if (Number.isFinite(t)) return t;
  }
  const dmy = rec.pdate?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const d = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    if (Number.isFinite(d)) return d;
  }
  const iso = rec.dueDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const d = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    if (Number.isFinite(d)) return d;
  }
  return 0;
}

export function parseSemesterInfo(
  semesterName?: string,
  fallbackDate?: string,
  fallbackDueDate?: string,
): ParsedSemesterInfo {
  const raw = (semesterName || 'Unspecified').trim() || 'Unspecified';
  const lower = raw.toLowerCase();

  let term: AcademicTerm = 'Other';
  if (/\bspring\b/.test(lower)) term = 'Spring';
  else if (/\bsummer\b/.test(lower)) term = 'Summer';
  else if (/\bfall\b|\bautumn\b/.test(lower)) term = 'Fall';

  const yearMatch = raw.match(/\b(20\d{2})\b/);
  const year =
    yearMatch?.[1] ||
    extractYearFromDate(fallbackDate) ||
    extractYearFromDate(fallbackDueDate) ||
    'Other';

  const numericYear = /^\d{4}$/.test(year) ? Number(year) : 0;
  const sortKey = numericYear * 10 + TERM_ORDER[term];

  let shortLabel = raw;
  if (term !== 'Other' && /^\d{4}$/.test(year)) {
    const termShort =
      term === 'Spring' ? 'Sp' : term === 'Summer' ? 'Su' : term === 'Fall' ? 'Fa' : term;
    const bracketTag = raw.match(/[\[(]([^\]\)]+)[\])]/);
    const shortTag = bracketTag
      ? bracketTag[1]
          .replace(/final\s*exam/i, 'Final')
          .replace(/mid\s*term/i, 'Mid')
          .replace(/registration/i, 'Reg.')
          .trim()
      : /\bfinal\b/i.test(raw)
        ? 'Final'
        : /\bmid\b/i.test(raw)
          ? 'Mid'
          : /\breg(istration)?\b/i.test(raw)
            ? 'Reg.'
            : '';
    shortLabel = `${termShort}'${year.slice(2)}${shortTag ? ` ${shortTag}` : ''}`;
  } else if (raw.length > 18) {
    shortLabel = `${raw.slice(0, 16)}…`;
  }

  return { raw, term, year, shortLabel, sortKey };
}

export function normalizeStudentId(studentId?: string): string {
  return String(studentId || '').trim().toUpperCase();
}

export function isRecordOverdue(rec: PermissionRecord, todayIso: string): boolean {
  return (
    rec.pay !== 'Paid' &&
    /^\d{4}-\d{2}-\d{2}$/.test(rec.dueDate) &&
    Boolean(todayIso) &&
    rec.dueDate < todayIso
  );
}

export function formatBdtCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
}

export function formatBdtFull(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function getAvailableYears(records: PermissionRecord[]): string[] {
  const years = new Set<string>();
  for (const r of records) {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    if (info.year && info.year !== 'Other') years.add(info.year);
  }
  return Array.from(years).sort((a, b) => Number(b) - Number(a));
}

export function getAvailableSemesters(records: PermissionRecord[]): string[] {
  const map = new Map<string, number>();
  for (const r of records) {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    if (!map.has(info.raw)) map.set(info.raw, info.sortKey);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);
}

export interface AnalyticsFilterState {
  term: 'All' | AcademicTerm;
  year: 'All' | string;
  semesterName: 'All' | string;
  dept: 'All' | DeptCode;
}

export function filterRecordsByAnalytics(
  records: PermissionRecord[],
  filters: AnalyticsFilterState,
): PermissionRecord[] {
  return records.filter((r) => {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    if (filters.term !== 'All' && info.term !== filters.term) return false;
    if (filters.year !== 'All' && info.year !== filters.year) return false;
    if (filters.semesterName !== 'All' && info.raw !== filters.semesterName) return false;
    if (filters.dept !== 'All' && r.dept !== filters.dept) return false;
    return true;
  });
}

export interface DashboardKpis {
  totalApplications: number;
  uniqueStudents: number;
  totalDue: number;
  totalCollected: number;
  outstandingBalance: number;
  pendingApprovals: number;
  approvedApplications: number;
  overdueCount: number;
  overdueAmount: number;
  paidCount: number;
  unpaidCount: number;
  collectionRate: number;
  approvalRate: number;
}

export function computeKpis(records: PermissionRecord[], todayIso: string): DashboardKpis {
  const students = new Set<string>();
  let totalDue = 0;
  let totalCollected = 0;
  let outstandingBalance = 0;
  let pendingApprovals = 0;
  let approvedApplications = 0;
  let overdueCount = 0;
  let overdueAmount = 0;
  let paidCount = 0;
  let unpaidCount = 0;

  for (const r of records) {
    const sid = normalizeStudentId(r.studentId);
    if (sid) students.add(sid);

    const amount = Math.max(0, parseDueAmountNumber(r.due));
    totalDue += amount;

    if (r.pay === 'Paid') {
      totalCollected += amount;
      paidCount += 1;
    } else {
      outstandingBalance += amount;
      unpaidCount += 1;
      if (isRecordOverdue(r, todayIso)) {
        overdueCount += 1;
        overdueAmount += amount;
      }
    }

    if (r.status === 'Approved') approvedApplications += 1;
    else if (r.status === 'Pending') pendingApprovals += 1;
  }

  return {
    totalApplications: records.length,
    uniqueStudents: students.size,
    totalDue,
    totalCollected,
    outstandingBalance,
    pendingApprovals,
    approvedApplications,
    overdueCount,
    overdueAmount,
    paidCount,
    unpaidCount,
    collectionRate: totalDue > 0 ? Math.round((totalCollected / totalDue) * 100) : 0,
    approvalRate: records.length > 0 ? Math.round((approvedApplications / records.length) * 100) : 0,
  };
}

export interface SemesterSeriesRow {
  semester: string;
  shortLabel: string;
  term: AcademicTerm;
  year: string;
  sortKey: number;
  applications: number;
  uniqueStudents: number;
  totalDue: number;
  collected: number;
  outstanding: number;
  overdueCount: number;
  approved: number;
  pending: number;
  collectionRate: number;
  prevOutstanding: number | null;
  dueDelta: number | null;
  dueDeltaPct: number | null;
  dueChangeDirection: DueChangeDirection;
}

export function buildSemesterSeries(
  records: PermissionRecord[],
  todayIso: string,
): SemesterSeriesRow[] {
  const bucketMap = new Map<
    string,
    SemesterSeriesRow & { studentSet: Set<string> }
  >();

  for (const r of records) {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    let bucket = bucketMap.get(info.raw);
    if (!bucket) {
      bucket = {
        semester: info.raw,
        shortLabel: info.shortLabel,
        term: info.term,
        year: info.year,
        sortKey: info.sortKey,
        applications: 0,
        uniqueStudents: 0,
        totalDue: 0,
        collected: 0,
        outstanding: 0,
        overdueCount: 0,
        approved: 0,
        pending: 0,
        collectionRate: 0,
        prevOutstanding: null,
        dueDelta: null,
        dueDeltaPct: null,
        dueChangeDirection: 'baseline',
        studentSet: new Set<string>(),
      };
      bucketMap.set(info.raw, bucket);
    }

    const amt = Math.max(0, parseDueAmountNumber(r.due));
    bucket.applications += 1;
    const sid = normalizeStudentId(r.studentId);
    if (sid) bucket.studentSet.add(sid);
    bucket.totalDue += amt;
    if (r.pay === 'Paid') bucket.collected += amt;
    else {
      bucket.outstanding += amt;
      if (isRecordOverdue(r, todayIso)) bucket.overdueCount += 1;
    }
    if (r.status === 'Approved') bucket.approved += 1;
    else if (r.status === 'Pending') bucket.pending += 1;
  }

  const ordered = Array.from(bucketMap.values())
    .sort((a, b) => a.sortKey - b.sortKey || a.semester.localeCompare(b.semester))
    .map(({ studentSet, ...rest }) => ({
      ...rest,
      uniqueStudents: studentSet.size,
      collectionRate: rest.totalDue > 0 ? Math.round((rest.collected / rest.totalDue) * 100) : 0,
    }));

  return ordered.map((row, idx) => {
    if (idx === 0) return row;
    const prev = ordered[idx - 1].outstanding;
    const delta = row.outstanding - prev;
    const deltaPct = prev > 0 ? Math.round((delta / prev) * 100) : null;
    const dir: DueChangeDirection =
      delta < 0 ? 'decreased' : delta > 0 ? 'increased' : 'unchanged';
    return {
      ...row,
      prevOutstanding: prev,
      dueDelta: delta,
      dueDeltaPct: deltaPct,
      dueChangeDirection: dir,
    };
  });
}

export interface YearSeriesRow {
  year: string;
  applications: number;
  uniqueStudents: number;
  semestersCount: number;
  totalDue: number;
  collected: number;
  outstanding: number;
  overdueCount: number;
  approved: number;
  pending: number;
  springCount: number;
  summerCount: number;
  fallCount: number;
  collectionRate: number;
  prevOutstanding: number | null;
  dueDelta: number | null;
  dueDeltaPct: number | null;
  dueChangeDirection: DueChangeDirection;
}

export function buildYearSeries(
  records: PermissionRecord[],
  todayIso: string,
): YearSeriesRow[] {
  const bucketMap = new Map<
    string,
    YearSeriesRow & { studentSet: Set<string>; semesterSet: Set<string> }
  >();

  for (const r of records) {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    let bucket = bucketMap.get(info.year);
    if (!bucket) {
      bucket = {
        year: info.year,
        applications: 0,
        uniqueStudents: 0,
        semestersCount: 0,
        totalDue: 0,
        collected: 0,
        outstanding: 0,
        overdueCount: 0,
        approved: 0,
        pending: 0,
        springCount: 0,
        summerCount: 0,
        fallCount: 0,
        collectionRate: 0,
        prevOutstanding: null,
        dueDelta: null,
        dueDeltaPct: null,
        dueChangeDirection: 'baseline',
        studentSet: new Set<string>(),
        semesterSet: new Set<string>(),
      };
      bucketMap.set(info.year, bucket);
    }

    const amt = Math.max(0, parseDueAmountNumber(r.due));
    bucket.applications += 1;
    const sid = normalizeStudentId(r.studentId);
    if (sid) bucket.studentSet.add(sid);
    bucket.semesterSet.add(info.raw);
    bucket.totalDue += amt;
    if (r.pay === 'Paid') bucket.collected += amt;
    else {
      bucket.outstanding += amt;
      if (isRecordOverdue(r, todayIso)) bucket.overdueCount += 1;
    }
    if (r.status === 'Approved') bucket.approved += 1;
    else if (r.status === 'Pending') bucket.pending += 1;
    if (info.term === 'Spring') bucket.springCount += 1;
    else if (info.term === 'Summer') bucket.summerCount += 1;
    else if (info.term === 'Fall') bucket.fallCount += 1;
  }

  const ordered = Array.from(bucketMap.values())
    .sort((a, b) => {
      const na = /^\d{4}$/.test(a.year) ? Number(a.year) : 0;
      const nb = /^\d{4}$/.test(b.year) ? Number(b.year) : 0;
      return na - nb;
    })
    .map(({ studentSet, semesterSet, ...rest }) => ({
      ...rest,
      uniqueStudents: studentSet.size,
      semestersCount: semesterSet.size,
      collectionRate: rest.totalDue > 0 ? Math.round((rest.collected / rest.totalDue) * 100) : 0,
    }));

  return ordered.map((row, idx) => {
    if (idx === 0) return row;
    const prev = ordered[idx - 1].outstanding;
    const delta = row.outstanding - prev;
    const deltaPct = prev > 0 ? Math.round((delta / prev) * 100) : null;
    const dir: DueChangeDirection =
      delta < 0 ? 'decreased' : delta > 0 ? 'increased' : 'unchanged';
    return {
      ...row,
      prevOutstanding: prev,
      dueDelta: delta,
      dueDeltaPct: deltaPct,
      dueChangeDirection: dir,
    };
  });
}

export interface DeptSemesterBreakdown {
  semester: string;
  shortLabel: string;
  sortKey: number;
  applications: number;
  outstanding: number;
  collected: number;
  prevOutstanding: number | null;
  dueDelta: number | null;
  dueDeltaPct: number | null;
  dueChangeDirection: DueChangeDirection;
}

export interface DeptSeriesRow {
  dept: DeptCode;
  applications: number;
  uniqueStudents: number;
  paidCount: number;
  unpaidCount: number;
  totalDue: number;
  collected: number;
  outstanding: number;
  overdueCount: number;
  collectionRate: number;
  commitmentKeptRate: number;
  sharePct: number;
  prevOutstanding: number | null;
  dueDelta: number | null;
  dueDeltaPct: number | null;
  dueChangeDirection: DueChangeDirection;
  latestSemesterLabel: string;
  prevSemesterLabel: string | null;
  semesterBreakdown: DeptSemesterBreakdown[];
}

export function buildDeptSeries(
  records: PermissionRecord[],
  todayIso: string,
): DeptSeriesRow[] {
  const bucketMap = new Map<
    string,
    Omit<DeptSeriesRow, 'semesterBreakdown'> & {
      studentSet: Set<string>;
      semMap: Map<
        string,
        {
          semester: string;
          label: string;
          sortKey: number;
          applications: number;
          outstanding: number;
          collected: number;
        }
      >;
    }
  >();

  let totalAllOutstanding = 0;

  for (const r of records) {
    const deptKey = DEPTS.includes(r.dept) ? r.dept : ('CSE' as DeptCode);
    let bucket = bucketMap.get(deptKey);
    if (!bucket) {
      bucket = {
        dept: deptKey,
        applications: 0,
        uniqueStudents: 0,
        paidCount: 0,
        unpaidCount: 0,
        totalDue: 0,
        collected: 0,
        outstanding: 0,
        overdueCount: 0,
        collectionRate: 0,
        commitmentKeptRate: 0,
        sharePct: 0,
        prevOutstanding: null,
        dueDelta: null,
        dueDeltaPct: null,
        dueChangeDirection: 'baseline',
        latestSemesterLabel: '',
        prevSemesterLabel: null,
        studentSet: new Set<string>(),
        semMap: new Map(),
      };
      bucketMap.set(deptKey, bucket);
    }

    const amt = Math.max(0, parseDueAmountNumber(r.due));
    const semInfo = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    let semEntry = bucket.semMap.get(semInfo.raw);
    if (!semEntry) {
      semEntry = {
        semester: semInfo.raw,
        label: semInfo.shortLabel,
        sortKey: semInfo.sortKey,
        applications: 0,
        outstanding: 0,
        collected: 0,
      };
      bucket.semMap.set(semInfo.raw, semEntry);
    }

    bucket.applications += 1;
    semEntry.applications += 1;
    const sid = normalizeStudentId(r.studentId);
    if (sid) bucket.studentSet.add(sid);
    bucket.totalDue += amt;
    if (r.pay === 'Paid') {
      bucket.paidCount += 1;
      bucket.collected += amt;
      semEntry.collected += amt;
    } else {
      bucket.unpaidCount += 1;
      bucket.outstanding += amt;
      semEntry.outstanding += amt;
      totalAllOutstanding += amt;
      if (isRecordOverdue(r, todayIso)) bucket.overdueCount += 1;
    }
  }

  return Array.from(bucketMap.values())
    .sort((a, b) => b.outstanding - a.outstanding || b.totalDue - a.totalDue || b.applications - a.applications)
    .map(({ studentSet, semMap, ...rest }) => {
      const sortedSems = Array.from(semMap.values()).sort(
        (a, b) => a.sortKey - b.sortKey || a.semester.localeCompare(b.semester),
      );
      const semesterBreakdown: DeptSemesterBreakdown[] = sortedSems.map((s, idx) => {
        const prev = idx > 0 ? sortedSems[idx - 1].outstanding : null;
        const delta = prev !== null ? s.outstanding - prev : null;
        const deltaPct = prev !== null && prev > 0 && delta !== null ? Math.round((delta / prev) * 100) : null;
        const dir: DueChangeDirection =
          delta === null
            ? 'baseline'
            : delta < 0
              ? 'decreased'
              : delta > 0
                ? 'increased'
                : 'unchanged';
        return {
          semester: s.semester,
          shortLabel: s.label,
          sortKey: s.sortKey,
          applications: s.applications,
          outstanding: s.outstanding,
          collected: s.collected,
          prevOutstanding: prev,
          dueDelta: delta,
          dueDeltaPct: deltaPct,
          dueChangeDirection: dir,
        };
      });

      const lastSem = semesterBreakdown[semesterBreakdown.length - 1];
      const prevSem =
        semesterBreakdown.length >= 2
          ? semesterBreakdown[semesterBreakdown.length - 2]
          : null;

      return {
        ...rest,
        uniqueStudents: studentSet.size,
        collectionRate: rest.totalDue > 0 ? Math.round((rest.collected / rest.totalDue) * 100) : 0,
        commitmentKeptRate:
          rest.applications > 0 ? Math.round((rest.paidCount / rest.applications) * 100) : 0,
        sharePct:
          totalAllOutstanding > 0 ? Math.round((rest.outstanding / totalAllOutstanding) * 100) : 0,
        prevOutstanding: prevSem ? prevSem.outstanding : null,
        dueDelta: lastSem ? lastSem.dueDelta : null,
        dueDeltaPct: lastSem ? lastSem.dueDeltaPct : null,
        dueChangeDirection: lastSem ? lastSem.dueChangeDirection : 'baseline',
        latestSemesterLabel: lastSem?.shortLabel || '',
        prevSemesterLabel: prevSem?.shortLabel || null,
        semesterBreakdown,
      };
    });
}

export type DueChangeDirection = 'baseline' | 'decreased' | 'increased' | 'unchanged';

export interface StudentSummary {
  studentId: string;
  dept: DeptCode;
  phone: string;
  guardian: string;
  email: string;
  totalApplications: number;
  semestersCount: number;
  totalDue: number;
  totalPaid: number;
  outstandingBalance: number;
  latestDue: number;
  latestOutstanding: number;
  latestPay: string;
  latestStatus: string;
  previousDue: number | null;
  previousSemester: string | null;
  paidCount: number;
  unpaidCount: number;
  approvedCount: number;
  pendingCount: number;
  overdueCount: number;
  paymentRate: number;
  firstSemester: string;
  latestSemester: string;
  latestDate: string;
  trend: 'improving' | 'worsening' | 'stable' | 'single';
  trendDelta: number;
  trendPercent: number | null;
  trendDirection: DueChangeDirection;
}

export interface StudentTrendPoint {
  recordId: string;
  label: string;
  semester: string;
  pdate: string;
  totalDue: number;
  paid: number;
  outstanding: number;
  previousDue: number | null;
  delta: number | null;
  deltaPct: number | null;
  changeDirection: DueChangeDirection;
  status: string;
  pay: string;
}

export interface StudentProfileData extends StudentSummary {
  recordsNewestFirst: PermissionRecord[];
  recordsChronological: PermissionRecord[];
  trendPoints: StudentTrendPoint[];
  changeByRecordId: Record<
    string,
    {
      previousDue: number | null;
      delta: number | null;
      deltaPct: number | null;
      changeDirection: DueChangeDirection;
    }
  >;
  historyEmails: EmailLogEntry[];
}

export function buildStudentSummaries(
  allRecords: PermissionRecord[],
  todayIso: string,
): StudentSummary[] {
  const groups = new Map<string, PermissionRecord[]>();
  for (const r of allRecords) {
    const sid = normalizeStudentId(r.studentId);
    if (!sid) continue;
    const list = groups.get(sid);
    if (list) list.push(r);
    else groups.set(sid, [r]);
  }

  const summaries: StudentSummary[] = [];
  for (const [sid, list] of groups.entries()) {
    const chrono = [...list].sort((a, b) => {
      const sa = parseSemesterInfo(a.semesterName, a.pdate, a.dueDate).sortKey;
      const sb = parseSemesterInfo(b.semesterName, b.pdate, b.dueDate).sortKey;
      if (sa !== sb) return sa - sb;
      return parseRecordDateMs(a) - parseRecordDateMs(b);
    });
    const first = chrono[0];
    const latest = chrono[chrono.length - 1];

    const semesters = new Set<string>();
    let totalDue = 0;
    let totalPaid = 0;
    let outstandingBalance = 0;
    let paidCount = 0;
    let unpaidCount = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;

    for (const r of chrono) {
      semesters.add(parseSemesterInfo(r.semesterName, r.pdate, r.dueDate).raw);
      const amt = Math.max(0, parseDueAmountNumber(r.due));
      totalDue += amt;
      if (r.pay === 'Paid') {
        totalPaid += amt;
        paidCount += 1;
      } else {
        outstandingBalance += amt;
        unpaidCount += 1;
        if (isRecordOverdue(r, todayIso)) overdueCount += 1;
      }
      if (r.status === 'Approved') approvedCount += 1;
      else if (r.status === 'Pending') pendingCount += 1;
    }

    const latestDue = Math.max(0, parseDueAmountNumber(latest.due));
    const latestOutstanding = latest.pay === 'Paid' ? 0 : latestDue;
    const prevRecord = chrono.length >= 2 ? chrono[chrono.length - 2] : null;
    const previousDue = prevRecord ? Math.max(0, parseDueAmountNumber(prevRecord.due)) : null;

    let trend: StudentSummary['trend'] = 'single';
    let trendDelta = 0;
    let trendPercent: number | null = null;
    let trendDirection: DueChangeDirection = 'baseline';

    if (previousDue !== null) {
      trendDelta = latestDue - previousDue;
      trendPercent =
        previousDue > 0 ? Math.round(((latestDue - previousDue) / previousDue) * 100) : null;
      if (trendDelta < 0) {
        trend = 'improving';
        trendDirection = 'decreased';
      } else if (trendDelta > 0) {
        trend = 'worsening';
        trendDirection = 'increased';
      } else {
        trend = 'stable';
        trendDirection = 'unchanged';
      }
    }

    summaries.push({
      studentId: sid,
      dept: latest.dept,
      phone: latest.phone || first.phone || '',
      guardian: latest.guardian || first.guardian || '',
      email: latest.email || first.email || '',
      totalApplications: chrono.length,
      semestersCount: semesters.size,
      totalDue,
      totalPaid,
      outstandingBalance,
      latestDue,
      latestOutstanding,
      latestPay: latest.pay,
      latestStatus: latest.status,
      previousDue,
      previousSemester: prevRecord ? prevRecord.semesterName || 'Unspecified' : null,
      paidCount,
      unpaidCount,
      approvedCount,
      pendingCount,
      overdueCount,
      paymentRate: totalDue > 0 ? Math.round((totalPaid / totalDue) * 100) : 0,
      firstSemester: first.semesterName || 'Unspecified',
      latestSemester: latest.semesterName || 'Unspecified',
      latestDate: latest.pdate || '',
      trend,
      trendDelta,
      trendPercent,
      trendDirection,
    });
  }

  return summaries.sort(
    (a, b) =>
      b.latestDue - a.latestDue ||
      b.semestersCount - a.semestersCount ||
      a.studentId.localeCompare(b.studentId),
  );
}

export function buildStudentProfile(
  rawStudentId: string,
  allRecords: PermissionRecord[],
  allEmails: EmailLogEntry[],
  todayIso: string,
): StudentProfileData | null {
  const sid = normalizeStudentId(rawStudentId);
  if (!sid) return null;

  const matching = allRecords.filter((r) => normalizeStudentId(r.studentId) === sid);
  if (matching.length === 0) return null;

  const recordsChronological = [...matching].sort((a, b) => {
    const sa = parseSemesterInfo(a.semesterName, a.pdate, a.dueDate).sortKey;
    const sb = parseSemesterInfo(b.semesterName, b.pdate, b.dueDate).sortKey;
    if (sa !== sb) return sa - sb;
    return parseRecordDateMs(a) - parseRecordDateMs(b);
  });
  const recordsNewestFirst = [...recordsChronological].reverse();

  const summary = buildStudentSummaries(matching, todayIso)[0];
  if (!summary) return null;

  const knownEmails = new Set(matching.map((r) => r.email.trim().toLowerCase()).filter(Boolean));
  const historyEmails = allEmails
    .filter((mail) => {
      if (mail.studentId && normalizeStudentId(mail.studentId) === sid) return true;
      if (!mail.studentId && mail.subject.toUpperCase().includes(sid)) return true;
      if (!mail.studentId && mail.body.toUpperCase().includes(sid)) return true;
      if (mail.kind === 'approval' || mail.kind === 'followup' || mail.kind === 'reminder') {
        if (!mail.studentId && knownEmails.has(mail.to.trim().toLowerCase())) return true;
      }
      return false;
    })
    .slice()
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));

  const changeByRecordId: StudentProfileData['changeByRecordId'] = {};
  const trendPoints: StudentTrendPoint[] = recordsChronological.map((r, idx) => {
    const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
    const amt = Math.max(0, parseDueAmountNumber(r.due));
    const prevAmt =
      idx > 0 ? Math.max(0, parseDueAmountNumber(recordsChronological[idx - 1].due)) : null;
    const delta = prevAmt !== null ? amt - prevAmt : null;
    const deltaPct =
      prevAmt !== null && prevAmt > 0 && delta !== null
        ? Math.round((delta / prevAmt) * 100)
        : null;
    const changeDirection: DueChangeDirection =
      delta === null
        ? 'baseline'
        : delta < 0
          ? 'decreased'
          : delta > 0
            ? 'increased'
            : 'unchanged';

    changeByRecordId[r.id] = {
      previousDue: prevAmt,
      delta,
      deltaPct,
      changeDirection,
    };

    const dupCount = recordsChronological.length > 1 ? ` #${idx + 1}` : '';
    return {
      recordId: r.id,
      label:
        recordsChronological.filter((x) => (x.semesterName || '') === (r.semesterName || ''))
          .length > 1
          ? `${info.shortLabel}${dupCount}`
          : info.shortLabel,
      semester: info.raw,
      pdate: r.pdate,
      totalDue: amt,
      paid: r.pay === 'Paid' ? amt : 0,
      outstanding: r.pay === 'Paid' ? 0 : amt,
      previousDue: prevAmt,
      delta,
      deltaPct,
      changeDirection,
      status: r.status,
      pay: r.pay,
    };
  });

  return {
    ...summary,
    recordsNewestFirst,
    recordsChronological,
    trendPoints,
    changeByRecordId,
    historyEmails,
  };
}
