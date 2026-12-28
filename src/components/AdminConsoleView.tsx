import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
  ExternalLink,
  LayoutDashboard,
  CalendarRange,
  Table2,
  UserSearch,
  Sun,
  Moon,
  Menu,
  LogIn,
  Ban,
  Trash2,
  AlertTriangle,
  Eye,
  ShieldCheck,
  History,
} from 'lucide-react';
import { GoogleSheetsPanel } from './GoogleSheetsPanel';
import { StudentQrCodeModal } from './StudentQrCode';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { StudentHistoryDirectory } from './StudentHistoryDirectory';
import { StudentProfileModal } from './StudentProfileModal';
import { AccessControlPanel } from './AccessControlPanel';
import { ActivityLogPanel } from './ActivityLogPanel';
import {
  SUPER_ADMIN_EMAILS,
  clearCachedGoogleToken,
  getCachedGoogleScopeMode,
  initGoogleAuth,
  signInWithGoogleGmail,
  signInWithGoogleLogin,
  signInWithGoogleSheets,
  signOutGoogleSheets,
} from '../lib/googleWorkspace';
import {
  DEPTS,
  SEMESTER_PRESETS,
  type AdminActionType,
  type AdminAuthStatus,
  type AdminDashboardResponse,
  type AdminSessionUser,
  type CommitmentDateEntry,
  type DeptCode,
  type PermissionRecord,
} from '../types';
import {
  buildStudentPaymentEmailBody,
  buildStudentPaymentEmailSubject,
  convertMessageToTemplate,
  formatDueAmount,
  getPaymentTerminology,
} from '../lib/emailTemplate';
import {
  getAvailableYears,
  isRecordOverdue,
  parseSemesterInfo,
  type AcademicTerm,
  type DashboardScope,
} from '../lib/analytics';

interface AdminConsoleViewProps {
  token: string | null;
  currentUser: AdminSessionUser | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (token: string, user: AdminSessionUser) => void;
  onUnauthorized: () => void;
  onOpenStudentForm: () => void;
  onSemesterUpdated?: (semesterName: string, semesterOptions?: string[]) => void;
}

type FilterMode = '' | 'Pending' | 'Approved' | 'Rejected' | 'overdue' | 'Paid';
type AdminSubTab =
  | 'overview'
  | 'semester'
  | 'records'
  | 'students'
  | 'sheets'
  | 'outbox'
  | 'access'
  | 'activity';

export function AdminConsoleView({
  token,
  currentUser,
  isDark,
  onToggleTheme,
  onAuthenticated,
  onUnauthorized,
  onOpenStudentForm,
  onSemesterUpdated,
}: AdminConsoleViewProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authError, setAuthError] = useState('');
  const [deniedEmail, setDeniedEmail] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [subTab, setSubTab] = useState<AdminSubTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('');
  const [recordTermFilter, setRecordTermFilter] = useState<'All' | AcademicTerm>('All');
  const [recordYearFilter, setRecordYearFilter] = useState<'All' | string>('All');

  const [dashboard, setDashboard] = useState<AdminDashboardResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null,
  );
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);
  const [runningReminders, setRunningReminders] = useState(false);
  const [confirmRunReminders, setConfirmRunReminders] = useState(false);
  const [pendingApproveRecord, setPendingApproveRecord] = useState<PermissionRecord | null>(null);
  const [approveTargetEmail, setApproveTargetEmail] = useState('');
  const [approveEmailBody, setApproveEmailBody] = useState('');
  const [approveModeBusy, setApproveModeBusy] = useState<'sheet-only' | 'with-email' | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<{ text: string; tone: 'ok' | 'err' } | null>(
    null,
  );
  const [copiedFormUrl, setCopiedFormUrl] = useState(false);
  const [followupRecord, setFollowupRecord] = useState<PermissionRecord | null>(null);
  const [followupTargetEmail, setFollowupTargetEmail] = useState('');
  const [followupMessage, setFollowupMessage] = useState('');
  const [sendingFollowup, setSendingFollowup] = useState(false);
  const [copiedSmsText, setCopiedSmsText] = useState(false);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [googleScopeMode, setGoogleScopeMode] = useState<'gmail' | 'all' | null>(null);
  const [isCheckingGoogleAuth, setIsCheckingGoogleAuth] = useState(true);
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);
  const [semesterDraft, setSemesterDraft] = useState('');
  const [savingSemester, setSavingSemester] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [editingSemesterRecord, setEditingSemesterRecord] = useState<PermissionRecord | null>(null);
  const [recordSemesterDraft, setRecordSemesterDraft] = useState('');
  const [savingRecordSemester, setSavingRecordSemester] = useState(false);
  const [editingDueRecord, setEditingDueRecord] = useState<PermissionRecord | null>(null);
  const [recordDueDraft, setRecordDueDraft] = useState('');
  const [savingRecordDue, setSavingRecordDue] = useState(false);
  const [editingCommitmentsRecord, setEditingCommitmentsRecord] = useState<PermissionRecord | null>(
    null,
  );
  const [commitmentDrafts, setCommitmentDrafts] = useState<CommitmentDateEntry[]>([]);
  const [newCommitmentDate, setNewCommitmentDate] = useState('');
  const [newCommitmentAmount, setNewCommitmentAmount] = useState('');
  const [newCommitmentNote, setNewCommitmentNote] = useState('');
  const [savingCommitments, setSavingCommitments] = useState(false);
  const [commitmentError, setCommitmentError] = useState('');
  const [editingFullRecord, setEditingFullRecord] = useState<PermissionRecord | null>(null);
  const [editDraft, setEditDraft] = useState<{
    studentId: string;
    dept: DeptCode;
    semesterName: string;
    phone: string;
    guardian: string;
    email: string;
    due: string;
    dueDate: string;
  }>({
    studentId: '',
    dept: 'CSE',
    semesterName: '',
    phone: '',
    guardian: '',
    email: '',
    due: '',
    dueDate: '',
  });
  const [editConfirmStep, setEditConfirmStep] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [confirmRejectRecord, setConfirmRejectRecord] = useState<PermissionRecord | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<PermissionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [viewingRecordId, setViewingRecordId] = useState<string | null>(null);
  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);
  const [syncingBothWays, setSyncingBothWays] = useState(false);
  const autoTwoWayKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, accessToken) => {
        setGoogleUser(user);
        setGoogleToken(accessToken);
        setGoogleScopeMode(getCachedGoogleScopeMode() || 'all');
        setIsCheckingGoogleAuth(false);
        setGoogleAuthNotice(null);
      },
      (rememberedUser) => {
        setGoogleUser(rememberedUser);
        setGoogleToken(null);
        setGoogleScopeMode(null);
        setIsCheckingGoogleAuth(false);
      },
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = useCallback(
    async (options?: { forceSelect?: boolean; gmailOnly?: boolean; hintEmail?: string }) => {
      setIsSigningInGoogle(true);
      setGoogleAuthNotice(null);
      try {
        const activeUser = dashboard?.currentUser || currentUser;
        const userIsAllDept = Boolean(
          activeUser &&
            (activeUser.isSuperAdmin ||
              (activeUser.role === 'admin' && activeUser.department === 'ALL')),
        );
        const useGmailOnly = options?.gmailOnly ?? !userIsAllDept;
        const loginHint = options?.forceSelect
          ? undefined
          : options?.hintEmail || activeUser?.email || googleUser?.email || undefined;

        if (useGmailOnly) {
          const { user, accessToken, scopeMode } = await signInWithGoogleGmail({
            loginHint,
            forceSelect: options?.forceSelect ?? true,
          });
          setGoogleUser(user);
          setGoogleToken(accessToken);
          setGoogleScopeMode(scopeMode);
          setStatusMessage({
            text: `Connected Gmail (${user.email || 'signed in'}) to send approval & follow-up emails.`,
            tone: 'ok',
          });
        } else {
          const { user, accessToken, scopeMode } = await signInWithGoogleSheets({
            reconnectEmail: loginHint,
            forceSelect: options?.forceSelect ?? !loginHint,
          });
          setGoogleUser(user);
          setGoogleToken(accessToken);
          setGoogleScopeMode(scopeMode);
          setStatusMessage({
            text: `Connected Google account (${user.email || 'signed in'}) for Google Sheets & Gmail delivery.`,
            tone: 'ok',
          });
        }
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
    },
    [dashboard?.currentUser, currentUser, googleUser?.email],
  );

  const handleGoogleSignOut = useCallback(async () => {
    await signOutGoogleSheets();
    setGoogleUser(null);
    setGoogleToken(null);
    setGoogleScopeMode(null);
    setGoogleAuthNotice(null);
  }, []);

  const handleGoogleTokenExpired = useCallback((message: string) => {
    clearCachedGoogleToken();
    setGoogleToken(null);
    setGoogleScopeMode(null);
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

  // Always load the FULL dataset so analytics & Student Due History never lose cross-semester records
  const fetchRecords = useCallback(async () => {
    if (!token) return;
    setLoadingData(true);
    try {
      const res = await fetch('/api/admin/records', {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'same-origin',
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
  }, [token, onUnauthorized, onSemesterUpdated]);

  const runTwoWaySync = useCallback(
    async (options?: { silent?: boolean; tok?: string | null }) => {
      if (!token) return;
      const gTok = options?.tok !== undefined ? options.tok : googleToken;
      setSyncingBothWays(true);
      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        };
        if (gTok) {
          headers['X-Google-Token'] = gTok;
        }
        const res = await fetch('/api/admin/sheets/sync-both', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (!res.ok) {
          if (!options?.silent) {
            setStatusMessage({
              text: 'Unable to complete two-way sync with Google Sheet.',
              tone: 'err',
            });
          }
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          pullSource?: string;
          imported?: number;
          updated?: number;
          pushed?: number;
          totalRecords?: number;
          pushError?: string;
          googleAuthExpired?: boolean;
        };
        const importedCount = data.imported ?? 0;
        const pushedCount = data.pushed ?? 0;
        if (data.googleAuthExpired && !options?.silent) {
          handleGoogleTokenExpired('Your Google session expired. Reconnect to sync both ways.');
        } else if (importedCount > 0 || pushedCount > 0) {
          const parts: string[] = [];
          if (importedCount > 0) parts.push(`${importedCount} restored from Google Sheet`);
          if (pushedCount > 0) parts.push(`${pushedCount} pushed to Google Sheet`);
          setStatusMessage({
            text: `Two-way sync complete: ${parts.join(', ')}.`,
            tone: data.pushError ? 'err' : 'ok',
          });
        } else if (!options?.silent) {
          setStatusMessage({
            text:
              data.pullSource && data.pullSource !== 'none'
                ? 'System and Google Sheet are synced both ways.'
                : 'Records refreshed. Connect Google above to restore rows from Google Sheet automatically.',
            tone: data.pushError ? 'err' : 'ok',
          });
        }
        await fetchRecords();
      } catch {
        if (!options?.silent) {
          setStatusMessage({
            text: 'Network error during two-way Google Sheet sync.',
            tone: 'err',
          });
        }
      } finally {
        setSyncingBothWays(false);
      }
    },
    [token, googleToken, onUnauthorized, handleGoogleTokenExpired, fetchRecords],
  );

  const sessionUser = dashboard?.currentUser || currentUser;
  const isViewer = sessionUser?.role === 'viewer';
  const isSuperAdmin = Boolean(sessionUser?.isSuperAdmin);
  const isAllDeptAdmin = Boolean(
    sessionUser && (sessionUser.isSuperAdmin || (sessionUser.role === 'admin' && sessionUser.department === 'ALL')),
  );
  const canManageAccess = Boolean(
    sessionUser && (sessionUser.isSuperAdmin || sessionUser.role === 'admin'),
  );

  useEffect(() => {
    if (!token || isCheckingGoogleAuth || !isAllDeptAdmin) return;
    const syncKey = `${token.slice(0, 12)}|${googleToken ? 'g1' : 'g0'}`;
    if (autoTwoWayKeyRef.current === syncKey) return;
    autoTwoWayKeyRef.current = syncKey;
    void runTwoWaySync({ silent: true, tok: googleToken });
  }, [token, googleToken, isCheckingGoogleAuth, isAllDeptAdmin, runTwoWaySync]);

  useEffect(() => {
    if (!sessionUser) return;
    if (subTab === 'sheets' && !isAllDeptAdmin) {
      setSubTab('overview');
    } else if (subTab === 'access' && !canManageAccess) {
      setSubTab('overview');
    }
  }, [sessionUser, subTab, isAllDeptAdmin, canManageAccess]);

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
    const nextActive = currentActive === labelToRemove ? nextOptions[0] : currentActive;
    await saveSemesterSettings(
      { semesterName: nextActive, semesterOptions: nextOptions },
      `Removed "${labelToRemove}". Student Form updated.`,
      false,
    );
  }

  useEffect(() => {
    if (!token) return;
    void fetchRecords();
  }, [token, fetchRecords]);

  async function handleGoogleConsoleSignIn() {
    setAuthError('');
    setDeniedEmail('');
    setAuthLoading(true);
    try {
      const { user, idToken } = await signInWithGoogleLogin({ forceSelect: true });
      const res = await fetch('/api/admin/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ idToken }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        user?: AdminSessionUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        const failedEmail = (user.email || '').toLowerCase();
        setDeniedEmail(failedEmail);
        setAuthError(
          data.error ||
            `Access denied for ${failedEmail || 'this Google account'}. Ask a primary administrator to authorize your email under Access Control.`,
        );
        await signOutGoogleSheets().catch(() => undefined);
        return;
      }
      setAuthError('');
      setDeniedEmail('');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Google Sign-In failed or was cancelled. Please try again.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  }

  async function executeAction(
    recordId: string,
    action: AdminActionType,
    approveOpts?: { sendEmail?: boolean; customEmailBody?: string; targetEmail?: string },
  ) {
    if (!token) return;
    setBusyRecordId(recordId);
    if (action === 'approve') {
      setApproveModeBusy(approveOpts?.sendEmail === false ? 'sheet-only' : 'with-email');
    }
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
        if (googleScopeMode === 'gmail') {
          headers['X-Google-Scope'] = 'gmail';
        }
      }
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId,
          action,
          ...(action === 'approve' && approveOpts
            ? {
                sendEmail: approveOpts.sendEmail,
                ...(approveOpts.customEmailBody
                  ? { customEmailBody: approveOpts.customEmailBody }
                  : {}),
                ...(approveOpts.targetEmail ? { targetEmail: approveOpts.targetEmail } : {}),
              }
            : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        emailDelivery?: 'sent' | 'logged' | 'skipped';
        googleAuthExpired?: boolean;
        gmailError?: string;
        sentFrom?: string;
        sheetSynced?: boolean;
        sheetSyncError?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusMessage({ text: data.error || 'Action failed.', tone: 'err' });
        return;
      }
      if (data.googleAuthExpired) {
        handleGoogleTokenExpired(
          'Approval was saved, but your Google session expired before Gmail could send the email. Connect your Gmail again.',
        );
        await fetchRecords();
        return;
      }
      const labelMap: Record<AdminActionType, string> = {
        approve:
          data.emailDelivery === 'skipped'
            ? 'Approved (no email sent).'
            : data.emailDelivery === 'sent'
              ? `Approved and email sent via Gmail${data.sentFrom ? ` (${data.sentFrom})` : ''}.`
              : data.gmailError
                ? `Approved and logged in Outbox (Gmail error: ${data.gmailError}).`
                : 'Approved and logged in Email Outbox (connect your Gmail to send automatically).',
        unapprove: 'Approval reverted to Pending.',
        reject: 'Permission marked Rejected.',
        paid: 'Marked Paid. Reminders stopped.',
        due: 'Marked Due.',
      };
      const sheetNote = data.sheetSyncError
        ? ` Notice: ${data.sheetSyncError}`
        : data.sheetSynced
          ? ' Google Sheet updated.'
          : '';
      setStatusMessage({
        text: `${labelMap[action]}${sheetNote}`,
        tone: data.gmailError || data.sheetSyncError ? 'err' : 'ok',
      });
      await fetchRecords();
    } catch {
      setStatusMessage({ text: 'Network error updating record.', tone: 'err' });
    } finally {
      setBusyRecordId(null);
      setApproveModeBusy(null);
      setPendingApproveRecord(null);
    }
  }

  async function handleSaveEmailTemplate(
    editedMessage: string,
    record: PermissionRecord,
    mode: 'save' | 'reset',
  ) {
    if (!token) return;
    setSavingTemplate(true);
    setTemplateNotice(null);
    try {
      const nextTemplate =
        mode === 'reset'
          ? ''
          : convertMessageToTemplate(editedMessage, {
              studentId: record.studentId,
              due: record.due,
              dueDate: record.dueDate,
            });
      const res = await fetch('/api/admin/email-template', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(mode === 'reset' ? { reset: true } : { template: nextTemplate }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        emailTemplate?: string | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setTemplateNotice({ text: data.error || 'Could not save template.', tone: 'err' });
        return;
      }
      const savedTpl = data.emailTemplate || null;
      setDashboard((prev) => (prev ? { ...prev, emailTemplate: savedTpl } : prev));
      const rendered = buildStudentPaymentEmailBody({
        studentId: record.studentId,
        due: record.due,
        dueDate: record.dueDate,
        template: savedTpl,
      });
      if (pendingApproveRecord?.id === record.id) setApproveEmailBody(rendered);
      if (followupRecord?.id === record.id) setFollowupMessage(rendered);
      setTemplateNotice({
        text:
          mode === 'reset'
            ? 'Reset to default official message.'
            : 'Saved as default message for future approvals & follow-ups.',
        tone: 'ok',
      });
    } catch {
      setTemplateNotice({ text: 'Network error saving template.', tone: 'err' });
    } finally {
      setSavingTemplate(false);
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
        await fetchRecords();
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
      await fetchRecords();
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
      await fetchRecords();
    } catch {
      setStatusMessage({ text: 'Network error updating record semester.', tone: 'err' });
    } finally {
      setSavingRecordSemester(false);
    }
  }

  async function handleSaveRecordDue(nextDueRaw: string) {
    if (!token || !editingDueRecord) return;
    const cleaned = nextDueRaw.replace(/,/g, '').trim();
    const parsed = Number(cleaned);
    if (!cleaned || !Number.isFinite(parsed) || parsed < 0 || parsed > 100000000) {
      setStatusMessage({
        text: 'Enter a valid Due Amount between 0 and 100,000,000.',
        tone: 'err',
      });
      return;
    }
    setSavingRecordDue(true);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
      }
      const res = await fetch('/api/admin/record-due', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId: editingDueRecord.id,
          due: cleaned,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sheetSynced?: boolean;
        sheetSyncError?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusMessage({
          text: data.error || 'Failed to update Due Amount.',
          tone: 'err',
        });
        return;
      }
      const formatted = formatDueAmount(cleaned);
      setStatusMessage({
        text: data.sheetSynced
          ? `Updated Due Amount for ${editingDueRecord.studentId} to ${formatted} BDT. Google Sheet updated.`
          : `Updated Due Amount for ${editingDueRecord.studentId} to ${formatted} BDT.${
              data.sheetSyncError ? ` Sheet sync pending: ${data.sheetSyncError}` : ' Sheet sync pending.'
            }`,
        tone: data.sheetSynced ? 'ok' : 'err',
      });
      setEditingDueRecord(null);
      await fetchRecords();
    } catch {
      setStatusMessage({ text: 'Network error updating Due Amount.', tone: 'err' });
    } finally {
      setSavingRecordDue(false);
    }
  }

  function openCommitmentsEditor(record: PermissionRecord) {
    const existing =
      Array.isArray(record.commitmentDates) && record.commitmentDates.length > 0
        ? record.commitmentDates.map((e) => ({ ...e }))
        : [
            {
              id: `cmt_init_${record.id}`,
              date: record.dueDate || todayIso,
              note: 'Initial commitment',
            },
          ];
    existing.sort((a, b) => a.date.localeCompare(b.date));
    setEditingCommitmentsRecord(record);
    setCommitmentDrafts(existing);
    setNewCommitmentDate('');
    setNewCommitmentAmount('');
    setNewCommitmentNote('');
    setCommitmentError('');
  }

  function handleAddCommitmentDraft() {
    const date = newCommitmentDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setCommitmentError('Please choose a valid commitment date.');
      return;
    }
    const amtClean = newCommitmentAmount.replace(/,/g, '').trim();
    if (amtClean) {
      const parsed = Number(amtClean);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000000) {
        setCommitmentError('Amount must be a number between 0 and 100,000,000.');
        return;
      }
    }
    if (commitmentDrafts.length >= 20) {
      setCommitmentError('Maximum 20 commitment dates allowed per record.');
      return;
    }
    const next: CommitmentDateEntry[] = [
      ...commitmentDrafts,
      {
        id: `cmt_${Date.now()}_${commitmentDrafts.length}`,
        date,
        ...(amtClean ? { amount: amtClean } : {}),
        ...(newCommitmentNote.trim() ? { note: newCommitmentNote.trim().slice(0, 160) } : {}),
      },
    ].sort((a, b) => a.date.localeCompare(b.date));

    setCommitmentDrafts(next);
    setNewCommitmentDate('');
    setNewCommitmentAmount('');
    setNewCommitmentNote('');
    setCommitmentError('');
  }

  async function handleSaveCommitments() {
    if (!token || !editingCommitmentsRecord) return;
    if (commitmentDrafts.length === 0) {
      setCommitmentError('Add at least one commitment date.');
      return;
    }
    for (let i = 0; i < commitmentDrafts.length; i += 1) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(commitmentDrafts[i].date.trim())) {
        setCommitmentError(`Invalid date at entry #${i + 1}.`);
        return;
      }
    }

    setSavingCommitments(true);
    setCommitmentError('');
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
        if (googleScopeMode === 'gmail') headers['X-Google-Scope'] = 'gmail';
      }
      const res = await fetch('/api/admin/record-commitments', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId: editingCommitmentsRecord.id,
          commitmentDates: commitmentDrafts,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        record?: PermissionRecord;
        sheetSynced?: boolean;
        sheetSyncError?: string;
      };
      if (!res.ok || !data.ok) {
        setCommitmentError(data.error || 'Failed to save commitment dates.');
        return;
      }
      const latest = data.record?.dueDate || commitmentDrafts[commitmentDrafts.length - 1].date;
      setStatusMessage({
        text: data.sheetSynced
          ? `Saved ${commitmentDrafts.length} commitment date${commitmentDrafts.length === 1 ? '' : 's'} for ${editingCommitmentsRecord.studentId} (active: ${latest}). Google Sheet updated.`
          : `Saved ${commitmentDrafts.length} commitment date${commitmentDrafts.length === 1 ? '' : 's'} for ${editingCommitmentsRecord.studentId} (active: ${latest}).${
              data.sheetSyncError ? ` Sheet sync pending: ${data.sheetSyncError}` : ' Sheet sync pending.'
            }`,
        tone: data.sheetSynced ? 'ok' : 'err',
      });
      setEditingCommitmentsRecord(null);
      await fetchRecords();
    } catch {
      setCommitmentError('Network error saving commitment dates.');
    } finally {
      setSavingCommitments(false);
    }
  }

  function openFollowupModal(r: PermissionRecord) {
    setFollowupRecord(r);
    setFollowupTargetEmail(r.email);
    setCopiedSmsText(false);
    setTemplateNotice(null);
    setFollowupMessage(
      buildStudentPaymentEmailBody({
        studentId: r.studentId,
        due: r.due,
        dueDate: r.dueDate,
        template: dashboard?.emailTemplate,
      }),
    );
  }

  function openFullEditModal(r: PermissionRecord) {
    setEditingFullRecord(r);
    setEditDraft({
      studentId: r.studentId,
      dept: DEPTS.includes(r.dept) ? r.dept : 'CSE',
      semesterName: r.semesterName || dashboard?.semesterName || SEMESTER_PRESETS[0],
      phone: r.phone,
      guardian: r.guardian,
      email: r.email,
      due: String(r.due ?? '').replace(/,/g, '').trim(),
      dueDate: r.dueDate,
    });
    setEditConfirmStep(false);
    setEditError('');
  }

  function validateEditDraft(): string | null {
    const sid = editDraft.studentId.trim();
    const sem = editDraft.semesterName.trim();
    const phone = editDraft.phone.trim();
    const guardian = editDraft.guardian.trim();
    const email = editDraft.email.trim();
    const rawDue = editDraft.due.replace(/,/g, '').trim();
    const dueDate = editDraft.dueDate.trim();
    if (!sid || !editDraft.dept || !sem || !phone || !guardian || !email || !rawDue || !dueDate) {
      return 'Please fill in all fields before continuing.';
    }
    if (sem.length > 80) {
      return 'Semester name must be 80 characters or fewer.';
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return 'Enter a valid email address.';
    }
    if (!/^[0-9+\- ]{10,16}$/.test(phone) || !/^[0-9+\- ]{10,16}$/.test(guardian)) {
      return 'Enter valid student and guardian phone numbers (10–16 digits).';
    }
    const parsedDue = Number(rawDue);
    if (!Number.isFinite(parsedDue) || parsedDue < 0 || parsedDue > 100000000) {
      return 'Due amount must be a number between 0 and 100,000,000.';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return 'Enter a valid due payment date (YYYY-MM-DD).';
    }
    return null;
  }

  function handleReviewEditChanges(e: FormEvent) {
    e.preventDefault();
    const validationError = validateEditDraft();
    if (validationError) {
      setEditError(validationError);
      return;
    }
    setEditError('');
    setEditConfirmStep(true);
  }

  async function handleSaveEditedRecord() {
    if (!token || !editingFullRecord) return;
    const validationError = validateEditDraft();
    if (validationError) {
      setEditError(validationError);
      setEditConfirmStep(false);
      return;
    }
    setSavingEdit(true);
    setEditError('');
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
      }
      const cleanedDue = editDraft.due.replace(/,/g, '').trim();
      const res = await fetch('/api/admin/record-update', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId: editingFullRecord.id,
          studentId: editDraft.studentId.trim().toUpperCase(),
          dept: editDraft.dept,
          semesterName: editDraft.semesterName.trim(),
          phone: editDraft.phone.trim(),
          guardian: editDraft.guardian.trim(),
          email: editDraft.email.trim().toLowerCase(),
          due: cleanedDue,
          dueDate: editDraft.dueDate.trim(),
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sheetSynced?: boolean;
        sheetSyncError?: string;
      };
      if (!res.ok || !data.ok) {
        setEditError(data.error || 'Failed to update record.');
        setEditConfirmStep(false);
        return;
      }
      const sheetNote = data.sheetSynced
        ? ' Google Sheet updated.'
        : data.sheetSyncError
          ? ` Sheet sync pending: ${data.sheetSyncError}`
          : ' Sheet sync pending.';
      setStatusMessage({
        text: `Updated record for ${editDraft.studentId.trim().toUpperCase()}.${sheetNote}`,
        tone: data.sheetSyncError ? 'err' : 'ok',
      });
      setEditingFullRecord(null);
      setEditConfirmStep(false);
      await fetchRecords();
    } catch {
      setEditError('Network error saving changes.');
      setEditConfirmStep(false);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmRejectRecord() {
    if (!confirmRejectRecord) return;
    setRejecting(true);
    try {
      await executeAction(confirmRejectRecord.id, 'reject');
    } finally {
      setRejecting(false);
      setConfirmRejectRecord(null);
    }
  }

  async function handleConfirmDeleteRecord() {
    if (!token || !confirmDeleteRecord) return;
    const target = confirmDeleteRecord;
    setDeleting(true);
    setStatusMessage(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      if (googleToken) {
        headers['X-Google-Token'] = googleToken;
      }
      const res = await fetch('/api/admin/record-delete', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recordId: target.id }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sheetDeleted?: boolean;
        sheetNote?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusMessage({ text: data.error || 'Failed to remove record.', tone: 'err' });
        return;
      }
      const sheetInfo = data.sheetDeleted
        ? ' Also removed from Google Sheet.'
        : data.sheetNote
          ? ` ${data.sheetNote}`
          : '';
      setStatusMessage({
        text: `Removed record for ${target.studentId} (${target.semesterName || target.pdate}).${sheetInfo}`,
        tone: 'ok',
      });
      setConfirmDeleteRecord(null);
      if (viewingRecordId === target.id) {
        setViewingRecordId(null);
      }
      await fetchRecords();
    } catch {
      setStatusMessage({ text: 'Network error removing record.', tone: 'err' });
    } finally {
      setDeleting(false);
    }
  }

  const todayIso = dashboard?.todayIso || '';
  const allRecords = useMemo(() => dashboard?.records ?? [], [dashboard]);
  const allEmails = useMemo(() => dashboard?.emails ?? [], [dashboard]);
  const viewingRecord = useMemo(
    () => (viewingRecordId ? allRecords.find((r) => r.id === viewingRecordId) || null : null),
    [allRecords, viewingRecordId],
  );

  const availableYears = useMemo(() => getAvailableYears(allRecords), [allRecords]);

  const unsyncedCount = useMemo(
    () => allRecords.filter((r) => !r.sheetSynced).length,
    [allRecords],
  );

  const visibleRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRecords.filter((r) => {
      const info = parseSemesterInfo(r.semesterName, r.pdate, r.dueDate);
      if (recordTermFilter !== 'All' && info.term !== recordTermFilter) return false;
      if (recordYearFilter !== 'All' && info.year !== recordYearFilter) return false;
      if (q) {
        const hay = `${r.studentId} ${r.email} ${r.dept} ${r.phone} ${r.guardian} ${r.semesterName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const over = isRecordOverdue(r, todayIso);
      if (!filter) return true;
      if (filter === 'overdue') return over;
      if (filter === 'Paid') return r.pay === 'Paid';
      return r.status === filter;
    });
  }, [allRecords, query, filter, recordTermFilter, recordYearFilter, todayIso]);

  const activeScope: DashboardScope | null =
    subTab === 'overview'
      ? 'overall'
      : subTab === 'semester'
        ? 'semester'
        : null;

  if (!token) {
    const primaryAdmins =
      authStatus?.primaryAdmins && authStatus.primaryAdmins.length > 0
        ? authStatus.primaryAdmins
        : [...SUPER_ADMIN_EMAILS];

    return (
      <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-slate-800 dark:bg-slate-900">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#1f4e79] via-indigo-600 to-teal-500" />
          <div className="p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-50 to-violet-50 text-indigo-700 ring-1 ring-indigo-100 dark:from-indigo-950/70 dark:to-violet-950/60 dark:text-sky-400 dark:ring-indigo-900">
                <ShieldCheck className="h-5.5 w-5.5 shrink-0" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-sky-400">
                  Verified Access Only
                </p>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  FSIT Admin Console Sign-In
                </h1>
              </div>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Sign in with an authorized Google email address. Only primary administrators and
              department emails granted under Access Control can open this portal.
            </p>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs dark:border-slate-700/80 dark:bg-slate-800/60">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                Primary Super Administrators:
              </p>
              <ul className="mt-1.5 space-y-1 font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                {primaryAdmins.map((email) => (
                  <li key={email} className="flex items-center gap-1.5">
                    <Lock className="h-3 w-3 shrink-0 text-indigo-500 dark:text-sky-400" />
                    <span className="break-all">{email}</span>
                  </li>
                ))}
              </ul>
            </div>

            {authError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-relaxed text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                <div className="min-w-0">
                  <p className="font-semibold">
                    {deniedEmail ? `Access denied for ${deniedEmail}` : 'Sign-in unsuccessful'}
                  </p>
                  <p className="mt-0.5">{authError}</p>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={authLoading}
              onClick={() => void handleGoogleConsoleSignIn()}
              className="mt-5 flex w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#1f4e79] via-indigo-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {authLoading
                ? 'Verifying Google Email…'
                : deniedEmail
                  ? 'Try a different Google account'
                  : 'Sign in with Google'}
            </button>

            <p className="mt-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
              All sign-in attempts and record changes are recorded in the Activity Log.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const navGroups: Array<{
    label: string;
    items: Array<{
      id: AdminSubTab;
      label: string;
      icon: React.ReactNode;
      count?: number;
      alert?: boolean;
    }>;
  }> = [
    {
      label: 'Analytics',
      items: [
        {
          id: 'overview',
          label: 'Overall Dashboard',
          icon: <LayoutDashboard className="h-4 w-4" />,
        },
        {
          id: 'semester',
          label: 'Semester-wise',
          icon: <CalendarRange className="h-4 w-4" />,
        },
      ],
    },
    {
      label: 'Operations',
      items: [
        {
          id: 'records',
          label: 'Permission Records',
          icon: <Table2 className="h-4 w-4" />,
          count: allRecords.length,
        },
        {
          id: 'students',
          label: 'Student History',
          icon: <UserSearch className="h-4 w-4" />,
        },
      ],
    },
    {
      label: 'Integrations',
      items: [
        ...(isAllDeptAdmin
          ? [
              {
                id: 'sheets' as AdminSubTab,
                label: 'Google Sheets',
                icon: <FileSpreadsheet className="h-4 w-4" />,
                count: unsyncedCount > 0 ? unsyncedCount : undefined,
                alert: unsyncedCount > 0,
              },
            ]
          : []),
        {
          id: 'outbox',
          label: 'Email Outbox',
          icon: <Mail className="h-4 w-4" />,
          count: allEmails.length,
        },
      ],
    },
    {
      label: 'Administration',
      items: [
        ...(canManageAccess
          ? [
              {
                id: 'access' as AdminSubTab,
                label: 'Access Control',
                icon: <ShieldCheck className="h-4 w-4" />,
                count: dashboard?.usersCount,
              },
            ]
          : []),
        {
          id: 'activity',
          label: 'Activity Log',
          icon: <History className="h-4 w-4" />,
          count: dashboard?.activityCount,
        },
      ],
    },
  ];

  const currentTabTitle =
    navGroups.flatMap((g) => g.items).find((item) => item.id === subTab)?.label || 'Admin Console';

  function selectTab(next: AdminSubTab) {
    setSubTab(next);
    setMobileNavOpen(false);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between gap-5 p-4">
      <div className="space-y-5">
        <div className="px-2 pt-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-sky-400">
            FSIT Admin Portal
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
            Dues &amp; Exam Clearance
          </p>
          <p className="mt-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
            Dhaka: {dashboard?.todayDisplay || '—'}
          </p>
        </div>

        <nav aria-label="Admin sections" className="space-y-5">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const active = subTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-all whitespace-nowrap ${
                        active
                          ? 'bg-gradient-to-r from-[#1f4e79] via-indigo-600 to-violet-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0 truncate">
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold ${
                            active
                              ? 'bg-white/20 text-white'
                              : item.alert
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
        {/* Theme Switcher */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <span className="inline-flex items-center gap-2">
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-indigo-600" />
            )}
            <span>{isDark ? 'Light Theme' : 'Dark Theme'}</span>
          </span>
          <span className="text-[10px] text-slate-400">{isDark ? 'On' : 'Off'}</span>
        </button>

        {/* Signed-in account & Google Workspace status card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs space-y-2 dark:border-slate-700 dark:bg-slate-800/70">
          {sessionUser && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    isSuperAdmin
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-sky-300'
                      : isViewer
                        ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                        : 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300'
                  }`}
                >
                  {isSuperAdmin ? 'Super Admin' : isViewer ? 'Viewer (Read-Only)' : 'Admin'}
                </span>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {sessionUser.department === 'ALL'
                    ? 'All Depts'
                    : `${sessionUser.department} Only`}
                </span>
              </div>
              <p
                title={sessionUser.email}
                className="truncate font-mono-tabular text-[11px] font-semibold text-slate-800 dark:text-slate-200"
              >
                {sessionUser.email}
              </p>
            </div>
          )}

          {!isViewer && (
            <div className="border-t border-slate-200 pt-2 space-y-1.5 dark:border-slate-700">
              {googleToken ? (
                <>
                  <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    {isAllDeptAdmin && googleScopeMode === 'all'
                      ? 'Gmail & Sheets Connected'
                      : 'Gmail Sender Connected'}
                  </p>
                  {googleUser?.email && (
                    <p
                      title={googleUser.email}
                      className="truncate font-mono-tabular text-[10px] text-slate-600 dark:text-slate-400"
                    >
                      From: {googleUser.email}
                    </p>
                  )}
                  {sessionUser?.email &&
                    googleUser?.email &&
                    googleUser.email.toLowerCase() !== sessionUser.email.toLowerCase() && (
                      <button
                        type="button"
                        disabled={isSigningInGoogle}
                        onClick={() =>
                          void handleGoogleSignIn({
                            gmailOnly: !isAllDeptAdmin,
                            hintEmail: sessionUser.email,
                          })
                        }
                        className="text-[10px] font-semibold text-indigo-600 hover:underline dark:text-sky-400"
                      >
                        Switch to {sessionUser.email}
                      </button>
                    )}
                </>
              ) : !isCheckingGoogleAuth ? (
                <button
                  type="button"
                  onClick={() =>
                    void handleGoogleSignIn({
                      gmailOnly: !isAllDeptAdmin,
                      hintEmail: sessionUser?.email,
                    })
                  }
                  disabled={isSigningInGoogle}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1f4e79] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#163a5c] disabled:opacity-60"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {isSigningInGoogle
                    ? 'Connecting…'
                    : isAllDeptAdmin
                      ? googleUser?.email
                        ? 'Reconnect Gmail & Sheets'
                        : 'Connect Gmail & Sheets'
                      : 'Connect My Gmail'}
                </button>
              ) : (
                <p className="text-[11px] text-slate-500">Checking Google session…</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex w-full min-h-[calc(100vh-140px)]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white/95 backdrop-blur-xs lg:block dark:border-slate-800 dark:bg-slate-900/95">
        <div className="sticky top-0 max-h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] border-r border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="h-full overflow-y-auto">{sidebarContent}</div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-7">
        {/* Top Workspace Action Header */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium text-indigo-600 dark:text-sky-400">
                Admin Console / {currentTabTitle}
              </p>
              <h1 className="truncate text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-white">
                Exam Permission &amp; Outstanding Dues Management
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <QrCode className="h-3.5 w-3.5 text-indigo-600 dark:text-sky-400" />
              QR Code
            </button>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/?view=student`;
                void navigator.clipboard?.writeText(url).then(() => {
                  setCopiedFormUrl(true);
                  window.setTimeout(() => setCopiedFormUrl(false), 2000);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Copy className="h-3.5 w-3.5 text-indigo-600 dark:text-sky-400" />
              {copiedFormUrl ? 'Copied' : 'Student Link'}
            </button>
            {isAllDeptAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => void runTwoWaySync({ silent: false })}
                  disabled={loadingData || syncingBothWays}
                  title="Sync both ways between this system and Google Sheet/Drive"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-teal-600 dark:text-teal-400 ${
                      loadingData || syncingBothWays ? 'animate-spin' : ''
                    }`}
                  />
                  {syncingBothWays ? 'Syncing…' : 'Sync & Refresh'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRunReminders(true)}
                  disabled={runningReminders}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <BellRing className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  {runningReminders ? 'Checking…' : 'Run Reminders'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-700 px-3 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Active Semester Name manual setup bar (full admins edit; others read-only) */}
        {isAllDeptAdmin ? (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 dark:text-slate-200">
                Active Student Form Semester:
              </span>
              {semesterButtons.map((option) => {
                const isActive = (dashboard?.semesterName || semesterButtons[0]) === option;
                return (
                  <div
                    key={option}
                    className={`inline-flex items-center overflow-hidden rounded-lg border transition-colors ${
                      isActive
                        ? 'border-indigo-600 bg-gradient-to-r from-[#1f4e79] to-indigo-600 text-white'
                        : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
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
                        isActive ? 'hover:bg-white/10' : 'hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      {option}
                    </button>
                    <button
                      type="button"
                      disabled={savingSemester || semesterButtons.length <= 1}
                      onClick={() => void handleRemoveSemesterButton(option)}
                      aria-label={`Remove ${option}`}
                      className={`border-l px-1.5 py-1 transition-colors disabled:opacity-30 ${
                        isActive
                          ? 'border-white/25 hover:bg-white/10'
                          : 'border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:hover:bg-red-950/50 dark:hover:text-red-300'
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
                className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="submit"
                disabled={savingSemester || !semesterDraft.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1f4e79] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                {savingSemester ? 'Saving…' : 'Add'}
              </button>
            </form>
          </div>
        ) : (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="text-slate-600 dark:text-slate-300">
              Active Semester:{' '}
              <strong className="text-slate-900 dark:text-white">
                {dashboard?.semesterName || semesterButtons[0]}
              </strong>
            </span>
            {sessionUser && (
              <span className="text-slate-500 dark:text-slate-400">
                Access:{' '}
                <strong className="text-indigo-700 dark:text-sky-400">
                  {sessionUser.role === 'viewer' ? 'Viewer (Read-Only)' : 'Admin'}
                </strong>{' '}
                ·{' '}
                {sessionUser.department === 'ALL'
                  ? 'All Departments'
                  : `${sessionUser.department} Only`}
              </span>
            )}
          </div>
        )}

        {/* Status Toast Banner */}
        {statusMessage && !(subTab === 'sheets' && statusMessage.text === googleAuthNotice) && (
          <div
            role="status"
            className={`mb-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm ${
              statusMessage.tone === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'border-red-200 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200'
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

        {/* Sync Alert Banner */}
        {isAllDeptAdmin && dashboard?.sheetSettings?.lastWebhookError && subTab !== 'sheets' && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0">
                <p className="font-medium text-amber-950 dark:text-amber-100">
                  Google Sheet &amp; Drive Sync Issue
                </p>
                <p className="mt-0.5 break-words text-xs text-amber-800 dark:text-amber-200/90">
                  {dashboard.sheetSettings.lastWebhookError}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectTab('sheets')}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-100"
            >
              Open Google Sheets Setup
            </button>
          </div>
        )}

        {/* Active View Content */}
        {activeScope ? (
          <AnalyticsDashboard
            scope={activeScope}
            onChangeScope={(next) => selectTab(next === 'overall' ? 'overview' : 'semester')}
            records={allRecords}
            todayIso={todayIso}
            isDark={isDark}
            onOpenStudent={(sid) => setProfileStudentId(sid)}
            onOpenRecords={(filterMode, term, year) => {
              setFilter(filterMode ?? '');
              setRecordTermFilter(term ?? 'All');
              setRecordYearFilter(year ?? 'All');
              setQuery('');
              selectTab('records');
            }}
            onOpenStudents={() => selectTab('students')}
          />
        ) : subTab === 'students' ? (
          <StudentHistoryDirectory
            records={allRecords}
            todayIso={todayIso}
            onOpenStudent={(sid) => setProfileStudentId(sid)}
          />
        ) : subTab === 'records' ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
                <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search Student ID, email, dept, phone"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <select
                  aria-label="Filter records by term"
                  value={recordTermFilter}
                  onChange={(e) => setRecordTermFilter(e.target.value as 'All' | AcademicTerm)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="All">All Terms</option>
                  <option value="Spring">Spring</option>
                  <option value="Summer">Summer</option>
                  <option value="Fall">Fall</option>
                </select>
                <select
                  aria-label="Filter records by academic year"
                  value={recordYearFilter}
                  onChange={(e) => setRecordYearFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="All">All Years</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    ['', 'All'],
                    ['Pending', 'Pending'],
                    ['Approved', 'Approved'],
                    ['Rejected', 'Rejected'],
                    ['Paid', 'Paid'],
                    ['overdue', 'Overdue'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setFilter(value)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      filter === value
                        ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-sky-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                    <th className="px-2 py-2 whitespace-nowrap">Date</th>
                    <th className="px-2 py-2 whitespace-nowrap">Semester</th>
                    <th className="px-2 py-2 whitespace-nowrap">Student ID</th>
                    <th className="px-1.5 py-2 whitespace-nowrap">Dept.</th>
                    <th className="px-2 py-2 whitespace-nowrap">Student</th>
                    <th className="px-2 py-2 whitespace-nowrap">Guardian</th>
                    <th className="px-2 py-2 whitespace-nowrap">Email</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Due Amount</th>
                    <th className="px-2 py-2 whitespace-nowrap">Due Date</th>
                    <th className="px-2 py-2 whitespace-nowrap">Status</th>
                    <th className="px-1.5 py-2 whitespace-nowrap">Payment</th>
                    <th className="px-2 py-2 whitespace-nowrap">Reminder</th>
                    <th className="px-1.5 py-2 text-center whitespace-nowrap">App.</th>
                    <th className="px-1.5 py-2 text-center whitespace-nowrap">Sheet</th>
                    <th className="px-2 py-2 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {loadingData && !dashboard ? (
                    Array.from({ length: 4 }).map((_, idx) => (
                      <tr key={idx} className="h-11">
                        <td colSpan={15} className="px-3.5 py-2.5">
                          <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                        </td>
                      </tr>
                    ))
                  ) : visibleRecords.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="px-6 py-12 text-center">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          {allRecords.length === 0
                            ? 'No student permission requests have been submitted yet.'
                            : 'No records match the current search or filter.'}
                        </p>
                        {allRecords.length === 0 && (
                          <button
                            type="button"
                            onClick={onOpenStudentForm}
                            className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Submit Test Student Request
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleRecords.map((r) => {
                      const isOverdue = isRecordOverdue(r, todayIso);
                      const busy = busyRecordId === r.id;

                      return (
                        <tr
                          key={r.id}
                          className={
                            isOverdue
                              ? 'bg-rose-50/70 hover:bg-rose-50 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                              : 'hover:bg-indigo-50/40 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="px-2 py-2 text-slate-700 font-mono-tabular whitespace-nowrap dark:text-slate-300">
                            {r.pdate}
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-700 whitespace-nowrap dark:text-slate-300">
                            <div className="inline-flex items-center gap-1 max-w-[148px]">
                              <span className="truncate" title={r.semesterName || ''}>
                                {r.semesterName || '—'}
                              </span>
                              {!isViewer && (
                                <button
                                  type="button"
                                  aria-label={`Edit semester for ${r.studentId}`}
                                  onClick={() => {
                                    setEditingSemesterRecord(r);
                                    setRecordSemesterDraft(
                                      r.semesterName ||
                                        dashboard?.semesterName ||
                                        'Fall 2026 [Final Exam]',
                                    );
                                  }}
                                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 font-mono-tabular whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setProfileStudentId(r.studentId)}
                              title={`View complete due history for ${r.studentId}`}
                              className="font-bold text-blue-700 underline-offset-2 hover:text-indigo-700 hover:underline dark:text-sky-400 dark:hover:text-sky-300"
                            >
                              {r.studentId}
                            </button>
                          </td>
                          <td className="px-1.5 py-2 text-slate-700 font-medium whitespace-nowrap dark:text-slate-300">
                            {r.dept}
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-700 font-mono-tabular whitespace-nowrap dark:text-slate-300">
                            {r.phone}
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-700 font-mono-tabular whitespace-nowrap dark:text-slate-300">
                            {r.guardian}
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-700 whitespace-nowrap dark:text-slate-300">
                            <span className="block max-w-[155px] truncate" title={r.email}>
                              {r.email}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right font-semibold text-slate-900 font-mono-tabular whitespace-nowrap dark:text-white">
                            <div className="inline-flex items-center justify-end gap-1">
                              <span>{formatDueAmount(r.due)} BDT</span>
                              {!isViewer && (
                                <button
                                  type="button"
                                  aria-label={`Edit due amount for ${r.studentId}`}
                                  title="Edit Due Amount"
                                  onClick={() => {
                                    setEditingDueRecord(r);
                                    setRecordDueDraft(String(r.due ?? '').replace(/,/g, '').trim());
                                  }}
                                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 text-[11px] font-mono-tabular whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <span
                                title={
                                  r.commitmentDates && r.commitmentDates.length > 0
                                    ? `Commitment dates (${r.commitmentDates.length}):\n${r.commitmentDates
                                        .map(
                                          (c, idx) =>
                                            `${idx + 1}. ${c.date}${c.amount ? ` (৳${formatDueAmount(c.amount)})` : ''}${c.note ? ` — ${c.note}` : ''}`,
                                        )
                                        .join('\n')}`
                                    : `Due payment date: ${r.dueDate}`
                                }
                                className={
                                  isOverdue
                                    ? 'font-semibold text-rose-700 dark:text-rose-400'
                                    : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {r.dueDate}
                              </span>
                              {r.commitmentDates && r.commitmentDates.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => openCommitmentsEditor(r)}
                                  title={`${r.commitmentDates.length} commitment dates saved — click to view/manage`}
                                  className="rounded bg-indigo-50 px-1 py-0.5 text-[9px] font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-sky-300 dark:hover:bg-indigo-900/60"
                                >
                                  +{r.commitmentDates.length - 1}
                                </button>
                              )}
                              {!isViewer && (
                                <button
                                  type="button"
                                  aria-label={`Manage commitment dates for ${r.studentId}`}
                                  title="Manage / Add Multiple Commitment Dates"
                                  onClick={() => openCommitmentsEditor(r)}
                                  className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                r.status === 'Approved'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : r.status === 'Rejected'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {r.status}
                            </span>
                            {r.approved && (
                              <div className="mt-0.5 text-[9px] text-slate-500 font-mono-tabular dark:text-slate-400">
                                {r.approved}
                              </div>
                            )}
                          </td>
                          <td className="px-1.5 py-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                r.pay === 'Paid'
                                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                                  : isOverdue
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                    : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              }`}
                            >
                              {r.pay === 'Paid' ? 'Paid' : isOverdue ? 'Overdue' : 'Due'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-[11px] text-slate-600 font-mono-tabular whitespace-nowrap dark:text-slate-400">
                            {r.remind || '—'}
                          </td>
                          <td className="px-1.5 py-2 text-center text-[11px] whitespace-nowrap">
                            <div className="inline-flex items-center justify-center gap-1">
                              {r.applicationFileUrl &&
                                /^https:\/\/drive\.google\.com\//i.test(r.applicationFileUrl) && (
                                  <a
                                    href={r.applicationFileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={r.applicationFileName || 'Open PDF in Google Drive'}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Drive
                                  </a>
                                )}
                              {r.applicationFileId && (
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadPdf(r)}
                                  title={r.applicationFileName || 'Download PDF'}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#1f4e79] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                                >
                                  <FileText className="h-3 w-3" />
                                  PDF
                                </button>
                              )}
                              {r.applicationFileId && !r.applicationFileUrl && (
                                <span
                                  title="Re-deploy Apps Script v3 in Google Sheets tab to upload this PDF to Google Drive and create the column O link."
                                  className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 border border-amber-200 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                >
                                  No link
                                </span>
                              )}
                              {!r.applicationFileUrl && !r.applicationFileId && (
                                <span
                                  title={r.applicationFileName || 'No PDF attached'}
                                  className={
                                    r.applicationFileName
                                      ? 'inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                                      : 'text-slate-400'
                                  }
                                >
                                  {r.applicationFileName ? (
                                    <>
                                      <FileText className="h-3 w-3" />
                                      PDF
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-1.5 py-2 text-center text-[11px] whitespace-nowrap">
                            <span
                              className={
                                r.sheetSynced
                                  ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                  : 'font-medium text-amber-700 dark:text-amber-400'
                              }
                            >
                              {r.sheetSynced ? 'Synced' : 'Pending'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setViewingRecordId(r.id)}
                              title={`View details and actions for ${r.studentId}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-sky-300 dark:hover:bg-indigo-950"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : subTab === 'sheets' && isAllDeptAdmin && dashboard?.sheetSettings ? (
          <div className="rounded-2xl bg-slate-50 p-1 text-slate-900 dark:bg-slate-100">
            <GoogleSheetsPanel
              adminToken={token}
              sheetSettings={dashboard.sheetSettings}
              semesterName={dashboard.semesterName}
              semesterOptions={dashboard.semesterOptions}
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
              onRefreshDashboard={fetchRecords}
            />
          </div>
        ) : subTab === 'access' && canManageAccess && sessionUser ? (
          <AccessControlPanel
            adminToken={token}
            currentUser={sessionUser}
            onUnauthorized={onUnauthorized}
            onUsersChanged={() => void fetchRecords()}
          />
        ) : subTab === 'activity' && sessionUser ? (
          <ActivityLogPanel
            adminToken={token}
            currentUser={sessionUser}
            todayIso={todayIso}
            onUnauthorized={onUnauthorized}
          />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Dispatched Email Log
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Every approval confirmation, overdue reminder, and daily office summary generated by
                the portal is recorded here for verification.
              </p>
            </div>
            {allEmails.length ? (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {allEmails.map((mail) => (
                  <li key={mail.id} className="p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            mail.kind === 'approval'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : mail.kind === 'reminder' || mail.kind === 'followup'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          }`}
                        >
                          {mail.kind === 'approval'
                            ? 'Approval Email'
                            : mail.kind === 'reminder'
                              ? 'Overdue Reminder'
                              : mail.kind === 'followup'
                                ? 'Follow-up Email'
                                : 'Admin Summary'}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">To: {mail.to}</span>
                        {mail.sentBy && (
                          <span className="text-slate-500 dark:text-slate-400">
                            (From: {mail.sentBy})
                          </span>
                        )}
                        {mail.studentId && (
                          <button
                            type="button"
                            onClick={() => setProfileStudentId(mail.studentId!)}
                            className="font-mono-tabular font-semibold text-blue-700 hover:underline dark:text-sky-400"
                          >
                            {mail.studentId}
                          </button>
                        )}
                        {mail.phone && (
                          <span className="text-slate-600 font-mono-tabular dark:text-slate-400">
                            · {mail.phone}
                          </span>
                        )}
                        <span
                          className={
                            mail.deliveryStatus === 'sent'
                              ? 'font-medium text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }
                        >
                          · {mail.deliveryStatus === 'sent' ? 'Sent via Gmail' : 'Logged in Outbox'}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 font-mono-tabular dark:text-slate-400">
                        {mail.sentAt}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                      {mail.subject}
                    </p>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 font-sans dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                      {mail.body}
                    </pre>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="px-6 py-12 text-center text-sm text-slate-600 dark:text-slate-400">
                No emails dispatched yet. Approving a student or running overdue reminders will
                record emails here.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Record View & Actions Modal */}
      {viewingRecord && (() => {
        const r = viewingRecord;
        const isOverdue = isRecordOverdue(r, todayIso);
        const busy = busyRecordId === r.id;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-view-title"
            className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-xs"
            onClick={() => setViewingRecordId(null)}
          >
            <div
              className="my-4 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-[#1f4e79] via-indigo-700 to-violet-700 px-6 py-4 text-white">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        id="record-view-title"
                        className="text-lg font-bold tracking-tight font-mono-tabular sm:text-xl"
                      >
                        <button
                          type="button"
                          onClick={() => setProfileStudentId(r.studentId)}
                          title="Open complete student due history"
                          className="underline-offset-4 hover:underline"
                        >
                          {r.studentId}
                        </button>
                      </h2>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          r.status === 'Approved'
                            ? 'bg-emerald-400/25 text-emerald-100 ring-1 ring-emerald-300/40'
                            : r.status === 'Rejected'
                              ? 'bg-rose-400/25 text-rose-100 ring-1 ring-rose-300/40'
                              : 'bg-amber-400/25 text-amber-100 ring-1 ring-amber-300/40'
                        }`}
                      >
                        {r.status}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          r.pay === 'Paid'
                            ? 'bg-teal-400/25 text-teal-100 ring-1 ring-teal-300/40'
                            : isOverdue
                              ? 'bg-rose-500/40 text-white ring-1 ring-rose-300/50'
                              : 'bg-white/15 text-white ring-1 ring-white/25'
                        }`}
                      >
                        {r.pay === 'Paid' ? 'Paid' : isOverdue ? 'Overdue' : 'Due'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-blue-100">
                      {r.dept} · {r.semesterName || 'Unspecified semester'} · Submitted{' '}
                      <span className="font-mono-tabular">{r.pdate}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close record details"
                    onClick={() => setViewingRecordId(null)}
                    className="rounded-lg bg-white/10 p-1.5 text-white transition-colors hover:bg-white/20"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Details Grid */}
              <div className="space-y-4 p-6">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Due Amount
                    </p>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="text-base font-bold font-mono-tabular text-slate-900 dark:text-white">
                        {formatDueAmount(r.due)} BDT
                      </span>
                      {!isViewer && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDueRecord(r);
                            setRecordDueDraft(String(r.due ?? '').replace(/,/g, '').trim());
                          }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:text-sky-300 dark:hover:bg-slate-700"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit Due
                        </button>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Email wording: {getPaymentTerminology(r.due)}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Due Payment Date{r.commitmentDates && r.commitmentDates.length > 1 ? ` (${r.commitmentDates.length} dates)` : ''}
                      </p>
                      {!isViewer && (
                        <button
                          type="button"
                          onClick={() => openCommitmentsEditor(r)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-sky-300 dark:hover:bg-indigo-950/60"
                        >
                          <Plus className="h-3 w-3" />
                          Manage Dates
                        </button>
                      )}
                    </div>
                    <p
                      className={`mt-0.5 text-base font-bold font-mono-tabular ${
                        isOverdue
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {r.dueDate}
                    </p>
                    {r.commitmentDates && r.commitmentDates.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-700/80">
                        {r.commitmentDates.map((c, idx) => {
                          const isLatest = idx === r.commitmentDates!.length - 1;
                          return (
                            <div
                              key={c.id}
                              className="flex flex-wrap items-center justify-between gap-1 text-[11px]"
                            >
                              <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                                #{idx + 1} {c.date}
                                {c.amount ? ` · ৳${formatDueAmount(c.amount)}` : ''}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {c.note || (isLatest ? 'Active' : 'Previous')}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Last reminder: <span className="font-mono-tabular">{r.remind || '—'}</span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Student Phone
                    </p>
                    <p className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-white">
                      {r.phone}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Guardian Phone
                    </p>
                    <p className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-white">
                      {r.guardian}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 sm:col-span-2 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Email
                    </p>
                    <p className="mt-0.5 break-all text-sm font-medium text-slate-900 dark:text-white">
                      {r.email}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Google Sheet Status
                    </p>
                    <p
                      className={`mt-0.5 text-sm font-semibold ${
                        r.sheetSynced
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {r.sheetSynced ? 'Synced' : 'Pending sync'}
                    </p>
                    {r.approved && (
                      <p className="mt-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                        Approved: {r.approved}
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Application Document
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {r.applicationFileUrl &&
                        /^https:\/\/drive\.google\.com\//i.test(r.applicationFileUrl) && (
                          <a
                            href={r.applicationFileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Drive
                          </a>
                        )}
                      {r.applicationFileId && (
                        <button
                          type="button"
                          onClick={() => void handleDownloadPdf(r)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-[#1f4e79] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                        >
                          <FileText className="h-3 w-3" />
                          PDF
                        </button>
                      )}
                      {!r.applicationFileUrl && !r.applicationFileId && (
                        <span className="text-xs text-slate-400">No file attached</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions Panel — exact same functions (hidden for read-only Viewers) */}
                {isViewer ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                    Read-only Viewer access — you can view details, download PDFs, and export CSV
                    for your assigned department.
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Actions
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === 'Approved' || r.status === 'Rejected' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void executeAction(r.id, 'unapprove')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setPendingApproveRecord(r);
                            setApproveTargetEmail(r.email);
                            setTemplateNotice(null);
                            setApproveEmailBody(
                              buildStudentPaymentEmailBody({
                                studentId: r.studentId,
                                due: r.due,
                                dueDate: r.dueDate,
                                template: dashboard?.emailTemplate,
                              }),
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      )}

                      {r.pay === 'Paid' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void executeAction(r.id, 'due')}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          Mark Due
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void executeAction(r.id, 'paid')}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            Mark Paid
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openFollowupModal(r)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Follow-up
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        title="Edit record details"
                        onClick={() => openFullEditModal(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>

                      {r.status !== 'Rejected' && (
                        <button
                          type="button"
                          disabled={busy}
                          title="Reject this permission request"
                          onClick={() => setConfirmRejectRecord(r)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950/80"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        title="Remove record permanently"
                        onClick={() => setConfirmDeleteRecord(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950/80"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setProfileStudentId(r.studentId)}
                  className="text-xs font-semibold text-indigo-700 hover:underline dark:text-sky-400"
                >
                  Open full Student Due History →
                </button>
                <button
                  type="button"
                  onClick={() => setViewingRecordId(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Student Due History Profile Modal */}
      {profileStudentId && (
        <StudentProfileModal
          studentId={profileStudentId}
          allRecords={allRecords}
          allEmails={allEmails}
          todayIso={todayIso}
          isDark={isDark}
          readOnly={isViewer}
          onClose={() => setProfileStudentId(null)}
          onFollowup={(r) => openFollowupModal(r)}
          onEditDue={(r) => {
            setEditingDueRecord(r);
            setRecordDueDraft(String(r.due ?? '').replace(/,/g, '').trim());
          }}
          onDownloadPdf={(r) => void handleDownloadPdf(r)}
          onMarkPaidToggle={(r) => void executeAction(r.id, r.pay === 'Paid' ? 'due' : 'paid')}
        />
      )}

      {/* Confirmation dialog for approval with two options */}
      {pendingApproveRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-dialog-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h2 id="approve-dialog-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Approve Student Permission
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Student:{' '}
              <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                {pendingApproveRecord.studentId}
              </span>{' '}
              · Due:{' '}
              <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                {formatDueAmount(pendingApproveRecord.due)} BDT
              </span>{' '}
              ({pendingApproveRecord.dueDate})
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="approve-email"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Recipient Email (for &ldquo;Approve &amp; Send Email&rdquo;)
                </label>
                <input
                  id="approve-email"
                  type="email"
                  value={approveTargetEmail}
                  onChange={(e) => setApproveTargetEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="approve-msg"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Approval Email Message
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono-tabular dark:text-slate-400">
                    {approveEmailBody.length} chars
                  </span>
                </div>
                <textarea
                  id="approve-msg"
                  rows={12}
                  value={approveEmailBody}
                  onChange={(e) => {
                    setApproveEmailBody(e.target.value);
                    if (templateNotice) setTemplateNotice(null);
                  }}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Edit text above and save to reuse for future students (ID, Due Amount, Payment
                    Type &amp; Date stay automatic).
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingTemplate || !approveEmailBody.trim()}
                      onClick={() =>
                        void handleSaveEmailTemplate(approveEmailBody, pendingApproveRecord, 'save')
                      }
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1f4e79] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                    >
                      {savingTemplate ? 'Saving…' : 'Save Template'}
                    </button>
                    {dashboard?.emailTemplate && (
                      <button
                        type="button"
                        disabled={savingTemplate}
                        onClick={() =>
                          void handleSaveEmailTemplate('', pendingApproveRecord, 'reset')
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>
                {templateNotice && (
                  <p
                    className={`mt-1 text-xs font-medium ${
                      templateNotice.tone === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {templateNotice.text}
                  </p>
                )}
              </div>

              {googleToken ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <span>
                    Will send from <strong>{googleUser?.email || sessionUser?.email || 'your Gmail'}</strong>.
                    Click <strong>Approved</strong> to update Sheet only, or{' '}
                    <strong>Approve &amp; Send Email</strong> to send.
                  </span>
                  {sessionUser?.email &&
                    googleUser?.email &&
                    googleUser.email.toLowerCase() !== sessionUser.email.toLowerCase() && (
                      <button
                        type="button"
                        disabled={isSigningInGoogle}
                        onClick={() =>
                          void handleGoogleSignIn({
                            gmailOnly: !isAllDeptAdmin,
                            hintEmail: sessionUser.email,
                          })
                        }
                        className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800 dark:bg-slate-800 dark:text-emerald-300"
                      >
                        Switch to {sessionUser.email}
                      </button>
                    )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <span>
                    Use <strong>Open in Gmail</strong> below to send immediately from your own email with zero setup, or connect Gmail for 1-click automatic sending.
                  </span>
                  <button
                    type="button"
                    disabled={isSigningInGoogle}
                    onClick={() =>
                      void handleGoogleSignIn({
                        gmailOnly: !isAllDeptAdmin,
                        hintEmail: sessionUser?.email,
                      })
                    }
                    className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-amber-800 dark:bg-slate-800 dark:text-amber-200"
                  >
                    {isSigningInGoogle ? 'Connecting…' : 'Connect My Gmail'}
                  </button>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                  approveTargetEmail || pendingApproveRecord.email,
                )}&su=${encodeURIComponent(
                  buildStudentPaymentEmailSubject('approval', {
                    studentId: pendingApproveRecord.studentId,
                    due: pendingApproveRecord.due,
                  }),
                )}&body=${encodeURIComponent(approveEmailBody)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Mail className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                Open in Gmail
              </a>
              <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyRecordId === pendingApproveRecord.id}
                onClick={() => setPendingApproveRecord(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                title="Approve and automatically update Google Sheet without sending email"
                disabled={busyRecordId === pendingApproveRecord.id}
                onClick={() =>
                  void executeAction(pendingApproveRecord.id, 'approve', { sendEmail: false })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-600 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:border-sky-400 dark:bg-slate-800 dark:text-sky-300"
              >
                <Check className="h-3.5 w-3.5" />
                {busyRecordId === pendingApproveRecord.id && approveModeBusy === 'sheet-only'
                  ? 'Updating Sheet…'
                  : 'Approved'}
              </button>
              <button
                type="button"
                disabled={busyRecordId === pendingApproveRecord.id || !approveEmailBody.trim()}
                onClick={() =>
                  void executeAction(pendingApproveRecord.id, 'approve', {
                    sendEmail: true,
                    customEmailBody: approveEmailBody,
                    targetEmail: approveTargetEmail,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
              >
                <Mail className="h-3.5 w-3.5" />
                {busyRecordId === pendingApproveRecord.id && approveModeBusy === 'with-email'
                  ? 'Sending Email…'
                  : 'Approve & Send Email'}
              </button>
              </div>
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
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h2
              id="followup-dialog-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Send Follow-up SMS via Email
            </h2>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular dark:text-slate-400">
              Student: {followupRecord.studentId} · Phone: {followupRecord.phone} · Guardian:{' '}
              {followupRecord.guardian} · Due: {formatDueAmount(followupRecord.due)} BDT (
              {followupRecord.dueDate})
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="followup-email"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Recipient Email
                </label>
                <input
                  id="followup-email"
                  type="email"
                  value={followupTargetEmail}
                  onChange={(e) => setFollowupTargetEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="followup-msg"
                    className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Follow-up SMS Message
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono-tabular dark:text-slate-400">
                    {followupMessage.length} chars
                  </span>
                </div>
                <textarea
                  id="followup-msg"
                  rows={12}
                  value={followupMessage}
                  onChange={(e) => {
                    setFollowupMessage(e.target.value);
                    if (templateNotice) setTemplateNotice(null);
                  }}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Edit text above and save to reuse for future students (ID, Due Amount, Payment
                    Type &amp; Date stay automatic).
                  </p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingTemplate || !followupMessage.trim()}
                      onClick={() =>
                        void handleSaveEmailTemplate(followupMessage, followupRecord, 'save')
                      }
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1f4e79] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-sky-300"
                    >
                      {savingTemplate ? 'Saving…' : 'Save Template'}
                    </button>
                    {dashboard?.emailTemplate && (
                      <button
                        type="button"
                        disabled={savingTemplate}
                        onClick={() => void handleSaveEmailTemplate('', followupRecord, 'reset')}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>
                {templateNotice && (
                  <p
                    className={`mt-1 text-xs font-medium ${
                      templateNotice.tone === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {templateNotice.text}
                  </p>
                )}
              </div>

              {!googleToken ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <span>
                    Connect your Gmail ({sessionUser?.email || 'departmental email'}) to send follow-ups directly from your account, or use Copy SMS Text / Open Email App.
                  </span>
                  <button
                    type="button"
                    disabled={isSigningInGoogle}
                    onClick={() =>
                      void handleGoogleSignIn({
                        gmailOnly: !isAllDeptAdmin,
                        hintEmail: sessionUser?.email,
                      })
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0 dark:border-slate-600 dark:bg-slate-700 dark:text-white"
                  >
                    {isSigningInGoogle ? 'Connecting…' : 'Connect My Gmail'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                  <span>
                    Will send directly from Gmail (<strong>{googleUser?.email || sessionUser?.email || 'connected account'}</strong>) and update Last Reminder date.
                  </span>
                  {sessionUser?.email &&
                    googleUser?.email &&
                    googleUser.email.toLowerCase() !== sessionUser.email.toLowerCase() && (
                      <button
                        type="button"
                        disabled={isSigningInGoogle}
                        onClick={() =>
                          void handleGoogleSignIn({
                            gmailOnly: !isAllDeptAdmin,
                            hintEmail: sessionUser.email,
                          })
                        }
                        className="font-semibold text-indigo-600 hover:underline dark:text-sky-400"
                      >
                        Switch to {sessionUser.email}
                      </button>
                    )}
                </div>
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
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {copiedSmsText ? 'SMS Copied' : 'Copy SMS Text'}
                </button>
                <a
                  href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                    followupTargetEmail,
                  )}&su=${encodeURIComponent(
                    buildStudentPaymentEmailSubject('followup', {
                      studentId: followupRecord.studentId,
                      due: followupRecord.due,
                    }),
                  )}&body=${encodeURIComponent(followupMessage)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Open in Gmail
                </a>
                <a
                  href={`mailto:${encodeURIComponent(followupTargetEmail)}?subject=${encodeURIComponent(
                    buildStudentPaymentEmailSubject('followup', {
                      studentId: followupRecord.studentId,
                      due: followupRecord.due,
                    }),
                  )}&body=${encodeURIComponent(followupMessage)}`}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Open Email App
                </a>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sendingFollowup}
                  onClick={() => setFollowupRecord(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                        if (googleScopeMode === 'gmail') {
                          headers['X-Google-Scope'] = 'gmail';
                        }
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
                        sentFrom?: string;
                        sheetSynced?: boolean;
                        sheetSyncError?: string;
                        error?: string;
                      };
                      if (!res.ok || !data.ok) {
                        setStatusMessage({
                          text: data.error || 'Failed to send follow-up.',
                          tone: 'err',
                        });
                        return;
                      }
                      const sheetNote = data.sheetSyncError
                        ? ` (Sheet notice: ${data.sheetSyncError})`
                        : data.sheetSynced
                          ? ' Google Sheet updated.'
                          : '';
                      if (data.googleAuthExpired) {
                        handleGoogleTokenExpired(
                          `Follow-up saved in Outbox, but your Google session expired before Gmail could send. Connect your Gmail again.${sheetNote}`,
                        );
                      } else {
                        setStatusMessage({
                          text:
                            data.deliveryStatus === 'sent'
                              ? `Follow-up email sent via Gmail${data.sentFrom ? ` (${data.sentFrom})` : ''} to ${followupTargetEmail}.${sheetNote}`
                              : data.gmailError
                                ? `Logged in Email Outbox (Gmail error: ${data.gmailError}).${sheetNote}`
                                : `Follow-up recorded in Email Outbox and Last Reminder updated for ${followupRecord.studentId}.${sheetNote}`,
                          tone: data.gmailError || data.sheetSyncError ? 'err' : 'ok',
                        });
                      }
                      setFollowupRecord(null);
                      await fetchRecords();
                    } catch {
                      setStatusMessage({
                        text: 'Network error sending follow-up.',
                        tone: 'err',
                      });
                    } finally {
                      setSendingFollowup(false);
                    }
                  }}
                  className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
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
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h2
              id="reminders-confirm-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Send Overdue Payment Reminders?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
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
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={runningReminders}
                onClick={() => void handleRunReminders()}
                className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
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
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h2
              id="edit-semester-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Edit Semester Name
            </h2>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular dark:text-slate-400">
              Student: {editingSemesterRecord.studentId} ({editingSemesterRecord.pdate})
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              {semesterButtons.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRecordSemesterDraft(preset)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    recordSemesterDraft === preset
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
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
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Semester Name
                </label>
                <input
                  id="record-semester-input"
                  type="text"
                  value={recordSemesterDraft}
                  onChange={(e) => setRecordSemesterDraft(e.target.value)}
                  maxLength={80}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingRecordSemester}
                  onClick={() => setEditingSemesterRecord(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecordSemester || !recordSemesterDraft.trim()}
                  className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {savingRecordSemester ? 'Saving…' : 'Save Semester'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingDueRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-due-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h2 id="edit-due-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Edit Due Amount
            </h2>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular dark:text-slate-400">
              Student: {editingDueRecord.studentId} ({editingDueRecord.pdate}) · Current:{' '}
              {formatDueAmount(editingDueRecord.due)} BDT
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveRecordDue(recordDueDraft);
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="record-due-input"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Due Amount (BDT)
                </label>
                <input
                  id="record-due-input"
                  type="number"
                  min="0"
                  max="100000000"
                  step="any"
                  inputMode="decimal"
                  value={recordDueDraft}
                  onChange={(e) => setRecordDueDraft(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  autoFocus
                />
                {recordDueDraft.trim() !== '' &&
                  Number.isFinite(Number(recordDueDraft.replace(/,/g, '').trim())) &&
                  Number(recordDueDraft.replace(/,/g, '').trim()) >= 0 && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      Email wording:{' '}
                      <span className="font-semibold text-indigo-700 dark:text-sky-400">
                        {getPaymentTerminology(recordDueDraft)}
                      </span>{' '}
                      (BDT {formatDueAmount(recordDueDraft)})
                    </p>
                  )}
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Saves immediately and syncs automatically to the student&apos;s Google Sheet row.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingRecordDue}
                  onClick={() => setEditingDueRecord(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRecordDue || !recordDueDraft.trim()}
                  className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {savingRecordDue ? 'Saving & Syncing…' : 'Save & Sync'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Multiple Commitment Dates Modal */}
      {editingCommitmentsRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-commitments-title"
          className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="my-4 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="manage-commitments-title"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  Commitment Dates
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 font-mono-tabular dark:text-slate-400">
                  Student: {editingCommitmentsRecord.studentId} ·{' '}
                  {editingCommitmentsRecord.semesterName || '—'} ·{' '}
                  {formatDueAmount(editingCommitmentsRecord.due)} BDT
                </p>
              </div>
              <button
                type="button"
                aria-label="Close commitment dates modal"
                onClick={() => setEditingCommitmentsRecord(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2.5 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
              Add multiple installment or extended commitment dates. The <strong>latest date</strong>{' '}
              automatically becomes the active Due Date (used for overdue tracking, reminders, and
              Google Sheets sync).
            </p>

            {/* Saved/Draft Commitment Date List */}
            <div className="mt-4 max-h-60 space-y-2 overflow-y-auto pr-1">
              {commitmentDrafts.map((entry, idx) => {
                const isLatest = idx === commitmentDrafts.length - 1;
                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl border p-2.5 ${
                      isLatest
                        ? 'border-indigo-300 bg-indigo-50/50 dark:border-indigo-700 dark:bg-indigo-950/30'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/50'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        <span>#{idx + 1}</span>
                        {isLatest ? (
                          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white">
                            Active / Latest
                          </span>
                        ) : (
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                            Previous
                          </span>
                        )}
                      </span>
                      {commitmentDrafts.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove commitment date #${idx + 1}`}
                          onClick={() =>
                            setCommitmentDrafts((prev) => prev.filter((item) => item.id !== entry.id))
                          }
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="date"
                        aria-label={`Commitment date #${idx + 1}`}
                        value={entry.date}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCommitmentDrafts((prev) =>
                            prev
                              .map((item) => (item.id === entry.id ? { ...item, date: val } : item))
                              .sort((a, b) => a.date.localeCompare(b.date)),
                          );
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-4 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <input
                        type="number"
                        min="0"
                        max="100000000"
                        step="any"
                        placeholder="Amount (opt.)"
                        aria-label={`Commitment amount #${idx + 1}`}
                        value={entry.amount || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCommitmentDrafts((prev) =>
                            prev.map((item) =>
                              item.id === entry.id ? { ...item, amount: val || undefined } : item,
                            ),
                          );
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-3 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="Note (e.g. Extended)"
                        aria-label={`Commitment note #${idx + 1}`}
                        value={entry.note || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCommitmentDrafts((prev) =>
                            prev.map((item) =>
                              item.id === entry.id ? { ...item, note: val || undefined } : item,
                            ),
                          );
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-5 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Add Another Commitment Date Row */}
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 p-3 dark:border-slate-700 dark:bg-slate-800/30">
              <p className="mb-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                Add New Commitment Date
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  type="date"
                  aria-label="New commitment date"
                  value={newCommitmentDate}
                  onChange={(e) => setNewCommitmentDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-4 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="number"
                  min="0"
                  max="100000000"
                  step="any"
                  placeholder="Amount (opt.)"
                  aria-label="New commitment amount"
                  value={newCommitmentAmount}
                  onChange={(e) => setNewCommitmentAmount(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-3 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Note (e.g. 2nd promise)"
                  aria-label="New commitment note"
                  value={newCommitmentNote}
                  onChange={(e) => setNewCommitmentNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCommitmentDraft();
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 sm:col-span-5 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={handleAddCommitmentDraft}
                className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-sky-300 dark:hover:bg-indigo-900/60"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Commitment Date
              </button>
            </div>

            {commitmentError && (
              <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {commitmentError}
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingCommitments}
                onClick={() => setEditingCommitmentsRecord(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingCommitments || commitmentDrafts.length === 0}
                onClick={() => void handleSaveCommitments()}
                className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
              >
                {savingCommitments ? 'Saving & Syncing…' : 'Save & Sync'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Full Record Edit Modal + Confirm Edit Popup */}
      {editingFullRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-record-title"
          className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="my-4 w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            {!editConfirmStep ? (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2
                      id="edit-record-title"
                      className="text-lg font-bold text-slate-900 dark:text-white"
                    >
                      Edit Student Record
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 font-mono-tabular dark:text-slate-400">
                      Submitted: {editingFullRecord.pdate} · Current ID: {editingFullRecord.studentId}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close edit dialog"
                    onClick={() => setEditingFullRecord(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {editError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{editError}</span>
                  </div>
                )}

                <form onSubmit={handleReviewEditChanges} className="mt-4 space-y-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="edit-student-id"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Student ID
                      </label>
                      <input
                        id="edit-student-id"
                        type="text"
                        value={editDraft.studentId}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, studentId: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-dept"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Department
                      </label>
                      <select
                        id="edit-dept"
                        value={editDraft.dept}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, dept: e.target.value as DeptCode }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      >
                        {DEPTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-semester"
                      className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      Semester
                    </label>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {semesterButtons.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setEditDraft((prev) => ({ ...prev, semesterName: preset }))
                          }
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            editDraft.semesterName === preset
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <input
                      id="edit-semester"
                      type="text"
                      maxLength={80}
                      value={editDraft.semesterName}
                      onChange={(e) =>
                        setEditDraft((prev) => ({ ...prev, semesterName: e.target.value }))
                      }
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="edit-phone"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Student Phone
                      </label>
                      <input
                        id="edit-phone"
                        type="text"
                        value={editDraft.phone}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, phone: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-guardian"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Guardian Phone
                      </label>
                      <input
                        id="edit-guardian"
                        type="text"
                        value={editDraft.guardian}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, guardian: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-email"
                      className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      Email
                    </label>
                    <input
                      id="edit-email"
                      type="email"
                      value={editDraft.email}
                      onChange={(e) =>
                        setEditDraft((prev) => ({ ...prev, email: e.target.value }))
                      }
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="edit-due"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Due Amount (BDT)
                      </label>
                      <input
                        id="edit-due"
                        type="number"
                        min="0"
                        max="100000000"
                        step="any"
                        inputMode="decimal"
                        value={editDraft.due}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, due: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      {editDraft.due.trim() !== '' &&
                        Number.isFinite(Number(editDraft.due.replace(/,/g, '').trim())) &&
                        Number(editDraft.due.replace(/,/g, '').trim()) >= 0 && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Email wording:{' '}
                            <span className="font-semibold text-indigo-700 dark:text-sky-400">
                              {getPaymentTerminology(editDraft.due)}
                            </span>
                          </p>
                        )}
                    </div>
                    <div>
                      <label
                        htmlFor="edit-due-date"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Due Payment Date
                      </label>
                      <input
                        id="edit-due-date"
                        type="date"
                        value={editDraft.dueDate}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, dueDate: e.target.value }))
                        }
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingFullRecord(null)}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95"
                    >
                      Review Changes
                    </button>
                  </div>
                </form>
              </>
            ) : (
              (() => {
                const diffs: Array<{ label: string; before: string; after: string }> = [];
                const nextSid = editDraft.studentId.trim().toUpperCase();
                const nextSem = editDraft.semesterName.trim();
                const nextPhone = editDraft.phone.trim();
                const nextGuardian = editDraft.guardian.trim();
                const nextEmail = editDraft.email.trim().toLowerCase();
                const nextDueClean = editDraft.due.replace(/,/g, '').trim();
                const prevDueClean = String(editingFullRecord.due ?? '').replace(/,/g, '').trim();

                if (nextSid !== editingFullRecord.studentId.toUpperCase()) {
                  diffs.push({
                    label: 'Student ID',
                    before: editingFullRecord.studentId,
                    after: nextSid,
                  });
                }
                if (editDraft.dept !== editingFullRecord.dept) {
                  diffs.push({
                    label: 'Department',
                    before: editingFullRecord.dept,
                    after: editDraft.dept,
                  });
                }
                if (nextSem !== (editingFullRecord.semesterName || '')) {
                  diffs.push({
                    label: 'Semester',
                    before: editingFullRecord.semesterName || '—',
                    after: nextSem,
                  });
                }
                if (nextPhone !== editingFullRecord.phone) {
                  diffs.push({
                    label: 'Student Phone',
                    before: editingFullRecord.phone,
                    after: nextPhone,
                  });
                }
                if (nextGuardian !== editingFullRecord.guardian) {
                  diffs.push({
                    label: 'Guardian Phone',
                    before: editingFullRecord.guardian,
                    after: nextGuardian,
                  });
                }
                if (nextEmail !== editingFullRecord.email.toLowerCase()) {
                  diffs.push({
                    label: 'Email',
                    before: editingFullRecord.email,
                    after: nextEmail,
                  });
                }
                if (Number(nextDueClean) !== Number(prevDueClean)) {
                  diffs.push({
                    label: 'Due Amount',
                    before: `${formatDueAmount(prevDueClean)} BDT`,
                    after: `${formatDueAmount(nextDueClean)} BDT`,
                  });
                }
                if (editDraft.dueDate !== editingFullRecord.dueDate) {
                  diffs.push({
                    label: 'Due Payment Date',
                    before: editingFullRecord.dueDate,
                    after: editDraft.dueDate,
                  });
                }

                return (
                  <>
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        <Pencil className="h-5 w-5" />
                      </div>
                      <div>
                        <h2
                          id="edit-record-title"
                          className="text-lg font-bold text-slate-900 dark:text-white"
                        >
                          Confirm Record Changes?
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                          Review the updates for{' '}
                          <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                            {editingFullRecord.studentId}
                          </span>{' '}
                          ({editingFullRecord.pdate}) before saving and syncing to Google Sheet.
                        </p>
                      </div>
                    </div>

                    {diffs.length === 0 ? (
                      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                        No fields were modified. You can go back to edit or cancel.
                      </div>
                    ) : (
                      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              <th className="px-3 py-2">Field</th>
                              <th className="px-3 py-2">Before</th>
                              <th className="px-3 py-2">After</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                            {diffs.map((item) => (
                              <tr key={item.label}>
                                <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">
                                  {item.label}
                                </td>
                                <td className="px-3 py-2 text-slate-500 line-through dark:text-slate-400">
                                  {item.before}
                                </td>
                                <td className="px-3 py-2 font-semibold text-indigo-700 dark:text-sky-300">
                                  {item.after}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="mt-6 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => setEditConfirmStep(false)}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit || diffs.length === 0}
                        onClick={() => void handleSaveEditedRecord()}
                        className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                      >
                        {savingEdit ? 'Saving & Syncing…' : 'Confirm & Save'}
                      </button>
                    </div>
                  </>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* Confirm Reject Popup */}
      {confirmRejectRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-confirm-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                <Ban className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="reject-confirm-title"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  Reject Permission Request?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  This will mark the request as <strong>Rejected</strong> and sync the updated status
                  to Google Sheet. Rejected students are allowed to submit a corrected application in
                  the same semester.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Student ID</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {confirmRejectRecord.studentId} ({confirmRejectRecord.dept})
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Semester</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {confirmRejectRecord.semesterName || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Due Amount</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {formatDueAmount(confirmRejectRecord.due)} BDT
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Email</span>
                <span className="truncate font-medium text-slate-900 dark:text-white">
                  {confirmRejectRecord.email}
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={rejecting}
                onClick={() => setConfirmRejectRecord(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejecting}
                onClick={() => void handleConfirmRejectRecord()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {rejecting ? 'Rejecting…' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Remove Popup */}
      {confirmDeleteRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="delete-confirm-title"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  Remove Student Record?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  This permanently deletes the record and any uploaded PDF from the system
                  {googleToken
                    ? ' and removes the matching row from Google Sheet automatically.'
                    : '. Reconnect Google first if you also want the Google Sheet row deleted automatically.'}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs dark:border-rose-900/60 dark:bg-rose-950/30">
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 dark:text-slate-400">Student ID</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {confirmDeleteRecord.studentId} ({confirmDeleteRecord.dept})
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 dark:text-slate-400">Semester</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {confirmDeleteRecord.semesterName || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 dark:text-slate-400">Submitted Date</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {confirmDeleteRecord.pdate}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 dark:text-slate-400">Due Amount</span>
                <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                  {formatDueAmount(confirmDeleteRecord.due)} BDT
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteRecord(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteRecord()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? 'Removing…' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
