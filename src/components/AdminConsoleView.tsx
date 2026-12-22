import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Search,
  RefreshCw,
  Download,
  Mail,
  Check,
  Undo2,
  AlertCircle,
  Lock,
  BellRing,
  FileSpreadsheet,
  Copy,
  MessageSquare,
  X,
  QrCode,
  FileText,
  Pencil,
  Plus,
} from 'lucide-react';
import { GoogleSheetsPanel } from './GoogleSheetsPanel';
import { StudentQrCodeModal } from './StudentQrCode';
import {
  clearCachedGoogleToken,
  initGoogleAuth,
  signInAdminWithGoogle,
  signInWithGoogleSheets,
  signOutGoogleSheets,
} from '../lib/googleWorkspace';
import {
  SEMESTER_PRESETS,
  type AdminActionType,
  type AdminAuthStatus,
  type AdminDashboardResponse,
  type PermissionRecord,
} from '../types';

interface AdminConsoleViewProps {
  token: string | null;
  onAuthenticated: (token: string) => void;
  onUnauthorized: () => void;
  onOpenStudentForm: () => void;
  onSemesterUpdated?: (semesterName: string, semesterOptions?: string[]) => void;
}

type FilterMode = '' | 'Pending' | 'Approved' | 'overdue';
type AdminSubTab = 'records' | 'sheets' | 'outbox';

export function AdminConsoleView({
  token,
  onAuthenticated,
  onUnauthorized,
  onOpenStudentForm,
  onSemesterUpdated,
}: AdminConsoleViewProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [showPinFallback, setShowPinFallback] = useState(false);

  const [subTab, setSubTab] = useState<AdminSubTab>('records');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('');
  const [dashboard, setDashboard] = useState<AdminDashboardResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null,
  );
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);
  const [runningReminders, setRunningReminders] = useState(false);
  const [confirmRunReminders, setConfirmRunReminders] = useState(false);
  const [pendingApproveRecord, setPendingApproveRecord] = useState<PermissionRecord | null>(null);
  const [copiedFormUrl, setCopiedFormUrl] = useState(false);
  const [followupRecord, setFollowupRecord] = useState<PermissionRecord | null>(null);
  const [followupTargetEmail, setFollowupTargetEmail] = useState('');
  const [followupMessage, setFollowupMessage] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [copiedSmsText, setCopiedSmsText] = useState(false);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isCheckingGoogleAuth, setIsCheckingGoogleAuth] = useState(true);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);
  const [semesterDraft, setSemesterDraft] = useState('');
  const [savingSemester, setSavingSemester] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [editingSemesterRecord, setEditingSemesterRecord] = useState<PermissionRecord | null>(null);
  const [recordSemesterDraft, setRecordSemesterDraft] = useState('');
  const [savingRecordSemester, setSavingRecordSemester] = useState(false);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, accessToken) => {
        setGoogleUser(user);
        setGoogleToken(accessToken);
        setIsCheckingGoogleAuth(false);
        setGoogleAuthNotice(null);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
        setIsCheckingGoogleAuth(false);
      },
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setIsSigningInGoogle(true);
    setGoogleAuthNotice(null);
    try {
      const { user, accessToken } = await signInWithGoogleSheets();
      setGoogleUser(user);
      setGoogleToken(accessToken);
      setStatusMessage({
        text: `Connected Google account (${user.email || 'signed in'}) for Google Sheets & Gmail delivery.`,
        tone: 'ok',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked by popup settings.';
      setGoogleAuthNotice(msg);
      setStatusMessage({ text: msg, tone: 'err' });
    } finally {
      setIsSigningInGoogle(false);
    }
  }, []);

  const handleAdminGoogleLogin = useCallback(async () => {
    setAuthError('');
    setIsSigningInGoogle(true);
    try {
      const { user, accessToken, idToken } = await signInAdminWithGoogle();
      const res = await fetch('/api/admin/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json()) as { token?: string; email?: string; error?: string };
      if (!res.ok || !data.token) {
        await signOutGoogleSheets().catch(() => undefined);
        setGoogleUser(null);
        setGoogleToken(null);
        setAuthError(
          data.error ||
            'Access denied. Only deanoffice-fsit@daffodilvarsity.edu.bd is authorized to log in as Admin.',
        );
        return;
      }
      setGoogleUser(user);
      setGoogleToken(accessToken);
      setPinInput('');
      setConfirmPinInput('');
      onAuthenticated(data.token);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked by popup settings.';
      setAuthError(msg);
    } finally {
      setIsSigningInGoogle(false);
    }
  }, [onAuthenticated]);

  const handleGoogleSignOut = useCallback(async () => {
    await signOutGoogleSheets();
    setGoogleUser(null);
    setGoogleToken(null);
    setGoogleAuthNotice(null);
  }, []);

  const handleGoogleTokenExpired = useCallback((message: string) => {
    clearCachedGoogleToken();
    setGoogleToken(null);
    setGoogleUser(null);
    setGoogleAuthNotice(message);
    setStatusMessage({ text: message, tone: 'err' });
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/auth-status');
      if (res.ok) {
        const data = (await res.json()) as AdminAuthStatus;
        setAuthStatus(data);
      }
    } catch {
      setAuthError('Unable to reach server.');
    }
  }, []);

  useEffect(() => {
    if (!token) {
      void loadAuthStatus();
    }
  }, [token, loadAuthStatus]);

  const fetchRecords = useCallback(
    async (searchText: string) => {
      if (!token) return;
      setLoadingData(true);
      try {
        const params = new URLSearchParams();
        if (searchText.trim()) params.set('q', searchText.trim());
        const res = await fetch(`/api/admin/records?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as AdminDashboardResponse & { error?: string };
        if (!res.ok) {
          setStatusMessage({ text: data.error || 'Failed to load records.', tone: 'err' });
          return;
        }
        setDashboard(data);
        if (data.semesterName) {
          onSemesterUpdated?.(data.semesterName, data.semesterOptions);
        }
      } catch {
        setStatusMessage({ text: 'Network error loading records.', tone: 'err' });
      } finally {
        setLoadingData(false);
      }
    },
    [token, onUnauthorized, onSemesterUpdated],
  );

  const semesterButtons = useMemo(() => {
    const list = dashboard?.semesterOptions;
    return Array.isArray(list) && list.length > 0 ? list : [...SEMESTER_PRESETS];
  }, [dashboard?.semesterOptions]);

  async function saveSemesterSettings(
    payload: { semesterName?: string; semesterOptions?: string[] },
    successText: string,
    clearDraft = false,
  ) {
    if (!token) return;
    setSavingSemester(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/semester-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        semesterName?: string;
        semesterOptions?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok || !data.semesterName) {
        setStatusMessage({ text: data.error || 'Failed to update semester buttons.', tone: 'err' });
        return;
      }
      if (clearDraft) {
        setSemesterDraft('');
      }
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              semesterName: data.semesterName!,
              semesterOptions: data.semesterOptions || prev.semesterOptions,
            }
          : prev,
      );
      onSemesterUpdated?.(data.semesterName, data.semesterOptions);
      setStatusMessage({ text: successText.replace('{name}', data.semesterName), tone: 'ok' });
    } catch {
      setStatusMessage({ text: 'Network error updating semester.', tone: 'err' });
    } finally {
      setSavingSemester(false);
    }
  }

  async function handleAddSemesterButton(rawName: string) {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setStatusMessage({ text: 'Enter a semester name to add.', tone: 'err' });
      return;
    }
    const alreadyExists = semesterButtons.some(
      (opt) => opt.toLowerCase() === trimmed.toLowerCase(),
    );
    const nextOptions = alreadyExists ? semesterButtons : [...semesterButtons, trimmed];
    await saveSemesterSettings(
      { semesterName: trimmed, semesterOptions: nextOptions },
      alreadyExists
        ? 'Active semester switched to "{name}".'
        : 'Added "{name}" button and synced to Student Form.',
      true,
    );
  }

  async function handleRemoveSemesterButton(labelToRemove: string) {
    if (semesterButtons.length <= 1) {
      setStatusMessage({ text: 'At least one semester button is required.', tone: 'err' });
      return;
    }
    const nextOptions = semesterButtons.filter((opt) => opt !== labelToRemove);
    const currentActive = dashboard?.semesterName || semesterButtons[0];
    const nextActive =
      currentActive === labelToRemove ? nextOptions[0] : currentActive;
    await saveSemesterSettings(
      { semesterName: nextActive, semesterOptions: nextOptions },
      `Removed "${labelToRemove}". Student Form updated.`,
      false,
    );
  }

  useEffect(() => {
    if (!token) return;
    const handle = window.setTimeout(() => {
      void fetchRecords(query);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [token, query, fetchRecords]);

  async function handleSetupPin(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    if (pinInput.trim().length < 4) {
      setAuthError('Choose a PIN with at least 4 characters.');
      return;
    }
    if (pinInput !== confirmPinInput) {
      setAuthError('PIN entries do not match.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/setup-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Failed to configure Admin PIN.');
        return;
      }
      setPinInput('');
      setConfirmPinInput('');
      onAuthenticated(data.token);
    } catch {
      setAuthError('Network error while setting up PIN.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    if (!pinInput) {
      setAuthError('Enter your Admin PIN.');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Login failed.');
        void loadAuthStatus();
        return;
      }
      setPinInput('');
      onAuthenticated(data.token);
    } catch {
      setAuthError('Network error while verifying PIN.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function executeAction(recordId: string, action: AdminActionType) {
    if (!token) return;
    setBusyRecordId(recordId);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
      }
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recordId, action }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        emailDelivery?: 'sent' | 'logged';
        googleAuthExpired?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusMessage({ text: data.error || 'Action failed.', tone: 'err' });
        return;
      }
      if (data.googleAuthExpired) {
        handleGoogleTokenExpired(
          'Approval was saved, but your Google session expired before Gmail could send the email. Sign in with Google again.',
        );
        await fetchRecords(query);
        return;
      }
      const labelMap: Record<AdminActionType, string> = {
        approve:
          data.emailDelivery === 'sent'
            ? 'Approved and confirmation email sent via Gmail.'
            : 'Approved and logged in Email Outbox (sign in with Google to send via Gmail).',
        unapprove: 'Approval reverted to Pending.',
        paid: 'Marked Paid. Reminders stopped.',
        due: 'Marked Due.',
      };
      setStatusMessage({ text: labelMap[action], tone: 'ok' });
      await fetchRecords(query);
    } catch {
      setStatusMessage({ text: 'Network error updating record.', tone: 'err' });
    } finally {
      setBusyRecordId(null);
      setPendingApproveRecord(null);
    }
  }

  async function handleRunReminders() {
    if (!token) return;
    setRunningReminders(true);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
      }
      const res = await fetch('/api/admin/run-reminders', {
        method: 'POST',
        headers,
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        sent?: number;
        gmailSentCount?: number;
        googleAuthExpired?: boolean;
        overdue?: string[];
        error?: string;
      };
      if (!res.ok) {
        setStatusMessage({ text: data.error || 'Failed to run reminder check.', tone: 'err' });
        return;
      }
      const sentCount = data.sent ?? 0;
      const gmailCount = data.gmailSentCount ?? 0;
      if (data.googleAuthExpired) {
        handleGoogleTokenExpired(
          `Checked records (${sentCount} logged in Outbox), but your Google session expired before Gmail could send. Sign in with Google again.`,
        );
        await fetchRecords(query);
        return;
      }
      setStatusMessage({
        text:
          sentCount > 0
            ? gmailCount > 0
              ? `Sent ${gmailCount} email(s) via Gmail for ${sentCount} overdue reminder(s) and updated Outbox.`
              : `Logged ${sentCount} overdue reminder(s) and summary in Email Outbox (sign in with Google to send via Gmail).`
            : 'Checked records: no new overdue reminders due right now.',
        tone: 'ok',
      });
      await fetchRecords(query);
    } catch {
      setStatusMessage({ text: 'Network error running reminders.', tone: 'err' });
    } finally {
      setRunningReminders(false);
      setConfirmRunReminders(false);
    }
  }

  async function handleExportCsv() {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/export.csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        setStatusMessage({ text: 'Failed to export CSV.', tone: 'err' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `FSIT_Exam_Permission_${dashboard?.todayIso || 'export'}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setStatusMessage({ text: 'Network error exporting CSV.', tone: 'err' });
    }
  }

  async function handleDownloadPdf(record: PermissionRecord) {
    if (!token) return;
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/admin/application/${encodeURIComponent(record.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusMessage({
          text: data.error || 'Unable to download PDF application.',
          tone: 'err',
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = record.applicationFileName || `${record.studentId}_application.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setStatusMessage({ text: 'Network error downloading PDF.', tone: 'err' });
    }
  }

  async function handleSaveRecordSemester(nextName: string) {
    if (!token || !editingSemesterRecord) return;
    const trimmed = nextName.trim();
    if (!trimmed) {
      setStatusMessage({ text: 'Enter a semester name before saving.', tone: 'err' });
      return;
    }
    setSavingRecordSemester(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/record-semester', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recordId: editingSemesterRecord.id,
          semesterName: trimmed,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setStatusMessage({
          text: data.error || 'Failed to update record semester.',
          tone: 'err',
        });
        return;
      }
      setStatusMessage({
        text: `Updated semester for ${editingSemesterRecord.studentId} to "${trimmed}".`,
        tone: 'ok',
      });
      setEditingSemesterRecord(null);
      await fetchRecords(query);
    } catch {
      setStatusMessage({ text: 'Network error updating record semester.', tone: 'err' });
    } finally {
      setSavingRecordSemester(false);
    }
  }

  const todayIso = dashboard?.todayIso || '';
  const allRecords = useMemo(() => dashboard?.records ?? [], [dashboard]);

  const metrics = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let overdueCount = 0;
    let overdueBdt = 0;
    for (const r of allRecords) {
      if (r.status === 'Approved') approved += 1;
      else pending += 1;
      const isOverdue =
        r.pay !== 'Paid' && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate) && todayIso && r.dueDate < todayIso;
      if (isOverdue) {
        overdueCount += 1;
        const amt = Number(r.due);
        if (!Number.isNaN(amt)) overdueBdt += amt;
      }
    }
    return {
      total: allRecords.length,
      pending,
      approved,
      overdueCount,
      overdueBdt,
    };
  }, [allRecords, todayIso]);

  const unsyncedCount = useMemo(
    () => allRecords.filter((r) => !r.sheetSynced).length,
    [allRecords],
  );

  const visibleRecords = useMemo(() => {
    return allRecords.filter((r) => {
      const over =
        r.pay !== 'Paid' && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate) && todayIso && r.dueDate < todayIso;
      if (!filter) return true;
      if (filter === 'overdue') return Boolean(over);
      return r.status === filter;
    });
  }, [allRecords, filter, todayIso]);

  if (!token) {
    const needsSetup = authStatus && !authStatus.pinConfigured;
    const isLocked = Boolean(authStatus?.locked);
    const allowedAdminEmail =
      authStatus?.adminEmail || 'deanoffice-fsit@daffodilvarsity.edu.bd';

    return (
      <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
        <div className="rounded-lg border border-slate-200 border-t-4 border-t-[#1f4e79] bg-white p-6 sm:p-8">
          <div className="flex items-center gap-2.5 text-[#1f4e79]">
            <Lock className="h-5 w-5 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">Admin Login</h1>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Verify with Google using the authorized FSIT admin account:{' '}
            <span className="font-semibold text-slate-900">{allowedAdminEmail}</span>
          </p>

          <div className="mt-6 space-y-4">
            <button
              type="button"
              onClick={() => void handleAdminGoogleLogin()}
              disabled={isSigningInGoogle || authLoading}
              className="flex w-full items-center justify-center gap-2.5 rounded-md bg-[#1f4e79] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#163a5c] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 rounded-full bg-white p-0.5"
              >
                <path
                  fill="#4285F4"
                  d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.27a12 12 0 0 0 0 10.8l4.01-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75z"
                />
              </svg>
              <span>
                {isSigningInGoogle ? 'Verifying with Google…' : 'Sign in with Google'}
              </span>
            </button>

            {authError && !showPinFallback && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{authError}</span>
              </div>
            )}

            <div className="relative pt-2">
              <div className="absolute inset-x-0 top-1/2 border-t border-slate-200" />
              <div className="relative flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError('');
                    setShowPinFallback((prev) => !prev);
                  }}
                  className="bg-white px-3 text-xs font-medium text-slate-500 transition-colors hover:text-[#1f4e79]"
                >
                  {showPinFallback
                    ? 'Hide Admin PIN login'
                    : needsSetup
                      ? 'Or configure backup Admin PIN'
                      : 'Or sign in with Admin PIN'}
                </button>
              </div>
            </div>
          </div>

          {showPinFallback &&
            (needsSetup ? (
              <form onSubmit={handleSetupPin} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="setup-pin" className="block text-sm font-semibold text-slate-800">
                    Choose Admin PIN
                  </label>
                  <input
                    id="setup-pin"
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Enter new PIN (min 4 chars)"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="confirm-pin"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Confirm Admin PIN
                  </label>
                  <input
                    id="confirm-pin"
                    type="password"
                    value={confirmPinInput}
                    onChange={(e) => setConfirmPinInput(e.target.value)}
                    placeholder="Re-enter PIN"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                  />
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full rounded-md border border-[#1f4e79] bg-white px-4 py-2.5 text-sm font-semibold text-[#1f4e79] transition-colors hover:bg-slate-50 disabled:opacity-60"
                >
                  {authLoading ? 'Saving PIN…' : 'Save PIN & Open Console'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="admin-pin" className="block text-sm font-semibold text-slate-800">
                    Admin PIN
                  </label>
                  <input
                    id="admin-pin"
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Enter Admin PIN"
                    disabled={isLocked}
                    className="mt-1.5 block w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20 disabled:bg-slate-100"
                  />
                </div>

                {(authError || isLocked) && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <span>
                      {authError ||
                        `Too many wrong attempts. Try again in ${Math.ceil(
                          (authStatus?.retryAfterSeconds || 600) / 60,
                        )} minute(s).`}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading || isLocked}
                  className="w-full rounded-md border border-[#1f4e79] bg-white px-4 py-2.5 text-sm font-semibold text-[#1f4e79] transition-colors hover:bg-slate-50 disabled:opacity-60"
                >
                  {authLoading ? 'Verifying…' : 'Login with PIN'}
                </button>
              </form>
            ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-sm font-medium text-[#1f4e79]">FSIT Exam Office · Admin Console</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Exam Permission and Commitment on Outstanding Dues and Followup
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono-tabular">
          <span>Dhaka Date: {dashboard?.todayDisplay || '—'}</span>
          <span aria-hidden="true">·</span>
          <span>
            System Admin &amp; Backup:{' '}
            {dashboard?.sheetSettings?.backupEmail || 'deanoffice-fsit@daffodilvarsity.edu.bd'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Reminder Cycle: Every {dashboard?.remindEveryDays ?? 3} days at 09:00 AM</span>
          <span aria-hidden="true">·</span>
          {googleToken ? (
            <span className="font-sans font-medium text-emerald-700 whitespace-nowrap shrink-0">
              Google Connected ({googleUser?.email || 'Gmail & Sheets'})
            </span>
          ) : !isCheckingGoogleAuth ? (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={isSigningInGoogle}
              className="font-sans rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSigningInGoogle ? 'Signing in…' : 'Sign in with Google'}
            </button>
          ) : null}
        </div>
      </div>

      {/* 4-column flat summary strip */}
      <div className="mb-6 grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4 sm:px-5">
          <p className="text-xs font-medium text-slate-500">Total Submissions</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
            {metrics.total}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-xs font-medium text-slate-500">Pending Approval</p>
          <p className="mt-1 text-2xl font-bold text-amber-700 font-mono-tabular">
            {metrics.pending}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-xs font-medium text-slate-500">Approved</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 font-mono-tabular">
            {metrics.approved}
          </p>
        </div>
        <div className="p-4 sm:px-5">
          <p className="text-xs font-medium text-slate-500">Overdue Unpaid</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-red-700 font-mono-tabular">
              {metrics.overdueCount}
            </span>
            <span className="text-xs text-slate-500 font-mono-tabular">
              ({metrics.overdueBdt.toLocaleString()} BDT)
            </span>
          </div>
        </div>
      </div>

      {/* Active Semester Name manual setup bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0">
            Active Semester{' '}
            <span className="font-normal text-slate-500">(only selected shown to students):</span>
          </span>
          {semesterButtons.map((option) => {
            const isActive = (dashboard?.semesterName || semesterButtons[0]) === option;
            return (
              <div
                key={option}
                className={`inline-flex items-center overflow-hidden rounded border transition-colors ${
                  isActive
                    ? 'border-[#1f4e79] bg-[#1f4e79] text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <button
                  type="button"
                  disabled={savingSemester}
                  onClick={() =>
                    void saveSemesterSettings(
                      { semesterName: option },
                      'Active semester set to "{name}" on Student Form.',
                    )
                  }
                  className={`px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isActive ? 'hover:bg-[#163a5c]' : 'hover:bg-slate-50'
                  }`}
                >
                  {option}
                </button>
                <button
                  type="button"
                  disabled={savingSemester || semesterButtons.length <= 1}
                  onClick={() => void handleRemoveSemesterButton(option)}
                  aria-label={`Remove ${option}`}
                  title={
                    semesterButtons.length <= 1
                      ? 'Keep at least one semester button'
                      : `Remove "${option}"`
                  }
                  className={`border-l px-1.5 py-1 transition-colors disabled:opacity-30 ${
                    isActive
                      ? 'border-white/25 hover:bg-[#163a5c]'
                      : 'border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-700'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddSemesterButton(semesterDraft);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            aria-label="New semester button name"
            value={semesterDraft}
            onChange={(e) => setSemesterDraft(e.target.value)}
            maxLength={80}
            placeholder="Add semester name"
            className="w-48 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
          />
          <button
            type="submit"
            disabled={savingSemester || !semesterDraft.trim()}
            className="inline-flex items-center gap-1 rounded-md bg-[#1f4e79] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {savingSemester ? 'Saving…' : 'Add'}
          </button>
        </form>
      </div>

      {/* Sub-navigation + Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubTab('records')}
            className={`rounded px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'records'
                ? 'bg-[#1f4e79] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Permission Records
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sheets')}
            className={`inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'sheets'
                ? 'bg-[#1f4e79] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Google Sheets{unsyncedCount > 0 ? ` (${unsyncedCount} pending)` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('outbox')}
            className={`inline-flex items-center gap-1.5 rounded px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'outbox'
                ? 'bg-[#1f4e79] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            Email Outbox ({dashboard?.emails.length ?? 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <QrCode className="h-3.5 w-3.5 text-[#1f4e79]" />
            Student Form QR
          </button>
          <button
            type="button"
            onClick={() => {
              const url = `${window.location.origin}/`;
              void navigator.clipboard?.writeText(url).then(() => {
                setCopiedFormUrl(true);
                window.setTimeout(() => setCopiedFormUrl(false), 2000);
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5 text-[#1f4e79]" />
            {copiedFormUrl ? 'Student Link Copied' : 'Copy Student Link'}
          </button>
          <button
            type="button"
            onClick={() => void fetchRecords(query)}
            disabled={loadingData}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setConfirmRunReminders(true)}
            disabled={runningReminders}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <BellRing className="h-3.5 w-3.5 text-[#1f4e79]" />
            {runningReminders ? 'Checking…' : 'Run Reminders Now'}
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {statusMessage && !(subTab === 'sheets' && statusMessage.text === googleAuthNotice) && (
        <div
          role="status"
          className={`mb-4 flex items-start justify-between gap-3 rounded-md border px-4 py-2.5 text-sm ${
            statusMessage.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {subTab === 'records' ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Student ID, email, dept, phone"
                className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-md bg-slate-100 p-1">
              {(
                [
                  ['', 'All'],
                  ['Pending', 'Pending approval'],
                  ['Approved', 'Approved'],
                  ['overdue', 'Overdue payment'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setFilter(value)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Semester</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Student ID</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Dept.</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Student</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Guardian</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Email</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Due Amount</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Due Date</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Payment</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Last Reminder</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Application</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">Sheet</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loadingData && !dashboard ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx} className="h-11">
                      <td colSpan={15} className="px-3.5 py-2.5">
                        <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : visibleRecords.length === 0 ? (
                  <tr>
                    <td colSpan={15} className="px-6 py-12 text-center">
                      <p className="text-sm font-medium text-slate-700">
                        {allRecords.length === 0
                          ? 'No student permission requests have been submitted yet.'
                          : 'No records match the current search or filter.'}
                      </p>
                      {allRecords.length === 0 && (
                        <button
                          type="button"
                          onClick={onOpenStudentForm}
                          className="mt-3 rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a5c]"
                        >
                          Submit Test Student Request
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  visibleRecords.map((r) => {
                    const isOverdue =
                      r.pay !== 'Paid' &&
                      /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate) &&
                      Boolean(todayIso) &&
                      r.dueDate < todayIso;
                    const busy = busyRecordId === r.id;

                    return (
                      <tr
                        key={r.id}
                        className={
                          isOverdue
                            ? 'bg-red-50/70 hover:bg-red-50'
                            : 'hover:bg-slate-50/80'
                        }
                      >
                        <td className="px-3.5 py-2.5 text-slate-700 font-mono-tabular whitespace-nowrap">
                          {r.pdate}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-slate-700 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{r.semesterName || '—'}</span>
                            <button
                              type="button"
                              aria-label={`Edit semester for ${r.studentId}`}
                              onClick={() => {
                                setEditingSemesterRecord(r);
                                setRecordSemesterDraft(
                                  r.semesterName || dashboard?.semesterName || 'Fall Registration',
                                );
                              }}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-[#1f4e79]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900 font-mono-tabular whitespace-nowrap">
                          {r.studentId}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                          {r.dept}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 font-mono-tabular whitespace-nowrap">
                          {r.phone}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 font-mono-tabular whitespace-nowrap">
                          {r.guardian}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                          {r.email}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-medium text-slate-900 font-mono-tabular whitespace-nowrap">
                          {Number(r.due).toLocaleString()} BDT
                        </td>
                        <td className="px-3.5 py-2.5 font-mono-tabular whitespace-nowrap">
                          <span className={isOverdue ? 'font-semibold text-red-700' : 'text-slate-700'}>
                            {r.dueDate}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div
                            className={`text-xs font-semibold ${
                              r.status === 'Approved' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {r.status}
                          </div>
                          {r.approved && (
                            <div className="text-[11px] text-slate-500 font-mono-tabular">
                              {r.approved}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${
                              r.pay === 'Paid' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {r.pay}
                          </span>
                          {isOverdue && (
                            <span className="ml-1.5 text-xs font-medium text-red-700">
                              · Overdue
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-slate-600 font-mono-tabular whitespace-nowrap">
                          {r.remind || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs whitespace-nowrap">
                          {r.applicationFileId ? (
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(r)}
                              title={r.applicationFileName || 'Download PDF'}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#1f4e79] hover:bg-slate-50"
                            >
                              <FileText className="h-3 w-3" />
                              PDF
                            </button>
                          ) : (
                            <span className="text-slate-400">
                              {r.applicationFileName ? r.applicationFileName : '—'}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs whitespace-nowrap">
                          <span
                            className={
                              r.sheetSynced ? 'text-emerald-700 font-medium' : 'text-amber-700'
                            }
                          >
                            {r.sheetSynced ? 'Synced' : 'Pending sync'}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {r.status === 'Approved' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void executeAction(r.id, 'unapprove')}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <Undo2 className="h-3 w-3" />
                                Undo
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setPendingApproveRecord(r)}
                                className="inline-flex items-center gap-1 rounded bg-[#1f4e79] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#163a5c] disabled:opacity-50"
                              >
                                <Check className="h-3 w-3" />
                                Approve
                              </button>
                            )}

                            {r.pay === 'Paid' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void executeAction(r.id, 'due')}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                Mark Due
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void executeAction(r.id, 'paid')}
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                  Mark Paid
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setFollowupRecord(r);
                                    setFollowupTargetEmail(r.email);
                                    setCopiedSmsText(false);
                                    setFollowupMessage(
                                      `FSIT Exam Office: Dear Student (${r.studentId}), your due payment of ${r.due} BDT was due on ${r.dueDate} and is still unpaid. Please pay immediately and contact FSIT Office.`,
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  Follow-up
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'sheets' && dashboard?.sheetSettings ? (
        <GoogleSheetsPanel
          adminToken={token}
          sheetSettings={dashboard.sheetSettings}
          totalRecords={allRecords.length}
          unsyncedCount={unsyncedCount}
          googleUser={googleUser}
          googleToken={googleToken}
          isCheckingGoogleAuth={isCheckingGoogleAuth}
          isSigningInGoogle={isSigningInGoogle}
          googleAuthNotice={googleAuthNotice}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleSignOut={handleGoogleSignOut}
          onGoogleTokenExpired={handleGoogleTokenExpired}
          onAdminUnauthorized={onUnauthorized}
          onRefreshDashboard={() => fetchRecords(query)}
        />
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">Dispatched Email Log</h2>
            <p className="mt-1 text-xs text-slate-600">
              Every approval confirmation, overdue reminder, and daily office summary generated
              by the portal is recorded here for verification.
            </p>
          </div>
          {dashboard?.emails.length ? (
            <ul className="divide-y divide-slate-200">
              {dashboard.emails.map((mail) => (
                <li key={mail.id} className="p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          mail.kind === 'approval'
                            ? 'text-emerald-700'
                            : mail.kind === 'reminder' || mail.kind === 'followup'
                              ? 'text-red-700'
                              : 'text-[#1f4e79]'
                        }`}
                      >
                        {mail.kind === 'approval'
                          ? 'Approval Email'
                          : mail.kind === 'reminder'
                            ? 'Overdue Reminder'
                            : mail.kind === 'followup'
                              ? 'SMS Follow-up via Email'
                              : 'Admin Summary'}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="text-slate-700">To: {mail.to}</span>
                      {mail.phone && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-600 font-mono-tabular">
                            Phone: {mail.phone}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span
                        className={
                          mail.deliveryStatus === 'sent' ? 'text-emerald-700' : 'text-slate-500'
                        }
                      >
                        {mail.deliveryStatus === 'sent' ? 'Sent via Gmail' : 'Logged in Outbox'}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 font-mono-tabular">
                      {mail.sentAt}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900">{mail.subject}</p>
                  <pre className="mt-2 whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 font-sans">
                    {mail.body}
                  </pre>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-6 py-12 text-center text-sm text-slate-600">
              No emails dispatched yet. Approving a student or running overdue reminders will
              record emails here.
            </div>
          )}
        </div>
      )}

      {/* Confirmation dialog for physical approval */}
      {pendingApproveRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="approve-dialog-title" className="text-lg font-bold text-slate-900">
              Confirm In-Person Verification
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Has student{' '}
              <span className="font-semibold text-slate-900 font-mono-tabular">
                {pendingApproveRecord.studentId}
              </span>{' '}
              confirmed physically at the FSIT office? Approving will record the timestamp
              and dispatch an approval email to{' '}
              <span className="font-medium text-slate-900">{pendingApproveRecord.email}</span>.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingApproveRecord(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyRecordId === pendingApproveRecord.id}
                onClick={() => void executeAction(pendingApproveRecord.id, 'approve')}
                className="rounded-md bg-[#1f4e79] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60"
              >
                {busyRecordId === pendingApproveRecord.id
                  ? 'Approving…'
                  : 'Approve & Send Email'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Follow-up SMS via Email dialog */}
      {followupRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="followup-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="followup-dialog-title" className="text-lg font-bold text-slate-900">
              Send Follow-up SMS via Email
            </h2>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular">
              Student: {followupRecord.studentId} · Phone: {followupRecord.phone} · Guardian:{' '}
              {followupRecord.guardian} · Due: {followupRecord.due} BDT ({followupRecord.dueDate})
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="followup-email"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Recipient Email
                </label>
                <input
                  id="followup-email"
                  type="email"
                  value={followupTargetEmail}
                  onChange={(e) => setFollowupTargetEmail(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="followup-msg"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Follow-up SMS Message
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono-tabular">
                    {followupMessage.length} chars
                  </span>
                </div>
                <textarea
                  id="followup-msg"
                  rows={4}
                  value={followupMessage}
                  onChange={(e) => setFollowupMessage(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
              </div>

              {!googleToken ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                  <span>
                    Sign in with Google to send this directly through Gmail without SMTP
                    passwords, or use Copy SMS Text / Open Email App.
                  </span>
                  <button
                    type="button"
                    disabled={isSigningInGoogle}
                    onClick={() => void handleGoogleSignIn()}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {isSigningInGoogle ? 'Signing in…' : 'Sign in with Google'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-emerald-700">
                  Will send directly from Gmail ({googleUser?.email || 'connected account'}) and
                  update Last Reminder date.
                </p>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(followupMessage).then(() => {
                      setCopiedSmsText(true);
                      window.setTimeout(() => setCopiedSmsText(false), 1800);
                    });
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedSmsText ? 'SMS Copied' : 'Copy SMS Text'}
                </button>
                <a
                  href={`mailto:${encodeURIComponent(followupTargetEmail)}?subject=${encodeURIComponent(
                    `SMS Follow-up: Due Payment (${followupRecord.due} BDT) - ${followupRecord.studentId}`,
                  )}&body=${encodeURIComponent(followupMessage)}`}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Open Email App
                </a>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sendingFollowup}
                  onClick={() => setFollowupRecord(null)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sendingFollowup || !followupMessage.trim()}
                  onClick={async () => {
                    if (!token || !followupRecord) return;
                    setSendingFollowup(true);
                    setStatusMessage(null);
                    try {
                      const headers: Record<string, string> = {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      };
                      if (googleToken) {
                        headers['X-Google-Token'] = googleToken;
                      }
                      const res = await fetch('/api/admin/followup', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                          recordId: followupRecord.id,
                          targetEmail: followupTargetEmail,
                          message: followupMessage,
                        }),
                      });
                      if (res.status === 401) {
                        onUnauthorized();
                        return;
                      }
                      const data = (await res.json()) as {
                        ok?: boolean;
                        deliveryStatus?: string;
                        googleAuthExpired?: boolean;
                        gmailError?: string;
                        error?: string;
                      };
                      if (!res.ok || !data.ok) {
                        setStatusMessage({
                          text: data.error || 'Failed to send follow-up.',
                          tone: 'err',
                        });
                        return;
                      }
                      if (data.googleAuthExpired) {
                        handleGoogleTokenExpired(
                          `Follow-up saved in Outbox, but your Google session expired before Gmail could send. Sign in with Google again.`,
                        );
                      } else {
                        setStatusMessage({
                          text:
                            data.deliveryStatus === 'sent'
                              ? `Follow-up SMS/email sent via Gmail to ${followupTargetEmail}.`
                              : data.gmailError
                                ? `Logged in Email Outbox (Gmail error: ${data.gmailError}).`
                                : `Follow-up recorded in Email Outbox and Last Reminder updated for ${followupRecord.studentId}.`,
                          tone: data.gmailError ? 'err' : 'ok',
                        });
                      }
                      setFollowupRecord(null);
                      await fetchRecords(query);
                    } catch {
                      setStatusMessage({
                        text: 'Network error sending follow-up.',
                        tone: 'err',
                      });
                    } finally {
                      setSendingFollowup(false);
                    }
                  }}
                  className="rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60"
                >
                  {sendingFollowup
                    ? 'Sending…'
                    : googleToken
                      ? 'Send via Gmail'
                      : 'Log Follow-up'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation dialog for running overdue reminders */}
      {confirmRunReminders && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reminders-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="reminders-confirm-title" className="text-lg font-bold text-slate-900">
              Send Overdue Payment Reminders?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Check all unpaid submissions whose due payment date has passed (every{' '}
              {dashboard?.remindEveryDays ?? 3} days){' '}
              {googleToken
                ? `and dispatch reminder emails via Gmail (${googleUser?.email || 'connected account'}) plus the office backup summary to ${dashboard?.sheetSettings?.backupEmail || 'deanoffice-fsit@daffodilvarsity.edu.bd'}?`
                : `and record reminder notices in Email Outbox? (Sign in with Google first to send emails automatically via Gmail.)`}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={runningReminders}
                onClick={() => setConfirmRunReminders(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={runningReminders}
                onClick={() => void handleRunReminders()}
                className="rounded-md bg-[#1f4e79] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60"
              >
                {runningReminders
                  ? 'Sending…'
                  : googleToken
                    ? 'Check & Send via Gmail'
                    : 'Check & Log Reminders'}
              </button>
            </div>
          </div>
        </div>
      )}
      {showQrModal && (
        <StudentQrCodeModal
          semesterName={dashboard?.semesterName || semesterButtons[0]}
          onClose={() => setShowQrModal(false)}
        />
      )}

      {editingSemesterRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-semester-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="edit-semester-title" className="text-lg font-bold text-slate-900">
              Edit Semester Name
            </h2>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular">
              Student: {editingSemesterRecord.studentId} ({editingSemesterRecord.pdate})
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              {semesterButtons.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRecordSemesterDraft(preset)}
                  className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                    recordSemesterDraft === preset
                      ? 'border-[#1f4e79] bg-[#1f4e79] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveRecordSemester(recordSemesterDraft);
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="record-semester-input"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Semester Name
                </label>
                <input
                  id="record-semester-input"
                  type="text"
                  value={recordSemesterDraft}
                  onChange={(e) => setRecordSemesterDraft(e.target.value)}
                  maxLength={80}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingRecordSemester}
                  onClick={() => setEditingSemesterRecord(null)}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecordSemester || !recordSemesterDraft.trim()}
                  className="rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60"
                >
                  {savingRecordSemester ? 'Saving…' : 'Save Semester'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
