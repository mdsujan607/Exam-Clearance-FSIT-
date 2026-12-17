import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderSync,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  clearCachedGoogleToken,
  extractSpreadsheetId,
  initGoogleAuth,
  signInWithGoogleSheets,
  signOutGoogleSheets,
} from '../lib/googleWorkspace';
import type { SheetMetadataResponse, SheetSettings } from '../types';

interface GoogleSheetsPanelProps {
  adminToken: string;
  sheetSettings: SheetSettings;
  totalRecords: number;
  unsyncedCount: number;
  onAdminUnauthorized: () => void;
  onRefreshDashboard: () => Promise<void>;
}

type ConfirmActionKind = 'create' | 'sync' | 'import';

interface PendingConfirm {
  kind: ConfirmActionKind;
  title: string;
  description: string;
  confirmLabel: string;
}

export function GoogleSheetsPanel({
  adminToken,
  sheetSettings,
  totalRecords,
  unsyncedCount,
  onAdminUnauthorized,
  onRefreshDashboard,
}: GoogleSheetsPanelProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [backupEmail, setBackupEmail] = useState(sheetSettings.backupEmail);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState(sheetSettings.spreadsheetUrl);
  const [selectedTab, setSelectedTab] = useState(sheetSettings.sheetName);

  const [metadata, setMetadata] = useState<SheetMetadataResponse | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [panelMsg, setPanelMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  useEffect(() => {
    setBackupEmail(sheetSettings.backupEmail);
    setSpreadsheetUrl(sheetSettings.spreadsheetUrl);
    setSelectedTab(sheetSettings.sheetName);
  }, [sheetSettings]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user, tok) => {
        setGoogleUser(user);
        setGoogleToken(tok);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  const inspectSpreadsheet = useCallback(
    async (tok: string, urlToInspect: string, preferredTab: string) => {
      const parsedId = extractSpreadsheetId(urlToInspect);
      if (!parsedId) {
        setPanelMsg({
          text: 'Enter a valid Google Sheet link (https://docs.google.com/spreadsheets/d/...) or Sheet ID.',
          tone: 'err',
        });
        return;
      }

      setInspecting(true);
      setPanelMsg(null);
      try {
        const res = await fetch('/api/admin/sheets/inspect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
            'X-Google-Token': tok,
          },
          body: JSON.stringify({
            spreadsheetUrl: urlToInspect,
            sheetName: preferredTab,
          }),
        });
        if (res.status === 401) {
          const errData = (await res.json()) as { googleAuthExpired?: boolean; error?: string };
          if (errData.googleAuthExpired) {
            clearCachedGoogleToken();
            setGoogleToken(null);
            setNeedsAuth(true);
            setAuthNotice('Your Google Sheets session expired. Please sign in with Google again.');
            return;
          }
          onAdminUnauthorized();
          return;
        }
        const data = (await res.json()) as SheetMetadataResponse & { error?: string };
        if (!res.ok) {
          setMetadata(null);
          setPanelMsg({
            text:
              data.error ||
              'Unable to access this Google Sheet. Make sure your signed-in Google account has Editor access.',
            tone: 'err',
          });
          return;
        }
        setMetadata(data);
        setSelectedTab(data.selectedTab);
        setSpreadsheetUrl(data.spreadsheetUrl);
        await onRefreshDashboard();
      } catch {
        setPanelMsg({ text: 'Network error inspecting Google Sheet.', tone: 'err' });
      } finally {
        setInspecting(false);
      }
    },
    [adminToken, onAdminUnauthorized, onRefreshDashboard],
  );

  useEffect(() => {
    if (googleToken && !needsAuth && sheetSettings.spreadsheetUrl) {
      void inspectSpreadsheet(
        googleToken,
        sheetSettings.spreadsheetUrl,
        sheetSettings.sheetName,
      );
    }
    // Run on initial sign-in when googleToken becomes available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleToken, needsAuth]);

  async function handleGoogleLogin() {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await signInWithGoogleSheets();
      setGoogleUser(result.user);
      setGoogleToken(result.accessToken);
      setNeedsAuth(false);
    } catch {
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleGoogleSignOut() {
    await signOutGoogleSheets();
    setGoogleUser(null);
    setGoogleToken(null);
    setMetadata(null);
    setNeedsAuth(true);
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setPanelMsg(null);
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/sheet-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          backupEmail,
          spreadsheetUrl,
          sheetName: selectedTab,
        }),
      });
      if (res.status === 401) {
        onAdminUnauthorized();
        return;
      }
      const data = (await res.json()) as { error?: string; sheetSettings?: SheetSettings };
      if (!res.ok) {
        setPanelMsg({ text: data.error || 'Failed to save settings.', tone: 'err' });
        return;
      }
      setPanelMsg({ text: 'Backup email and Google Sheet link saved.', tone: 'ok' });
      await onRefreshDashboard();
      if (googleToken) {
        await inspectSpreadsheet(googleToken, spreadsheetUrl, selectedTab);
      }
    } catch {
      setPanelMsg({ text: 'Network error saving settings.', tone: 'err' });
    } finally {
      setSavingSettings(false);
    }
  }

  async function executeConfirmedSheetAction(kind: ConfirmActionKind) {
    if (!googleToken) return;
    setMutating(true);
    setPanelMsg(null);
    try {
      let endpoint = '/api/admin/sheets/sync';
      if (kind === 'create') endpoint = '/api/admin/sheets/create';
      if (kind === 'import') endpoint = '/api/admin/sheets/import';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
          'X-Google-Token': googleToken,
        },
        body: JSON.stringify({
          spreadsheetUrl,
          sheetName: selectedTab,
        }),
      });

      if (res.status === 401) {
        const errData = (await res.json()) as { googleAuthExpired?: boolean };
        if (errData.googleAuthExpired) {
          clearCachedGoogleToken();
          setGoogleToken(null);
          setNeedsAuth(true);
          setAuthNotice('Your Google Sheets session expired. Please sign in again.');
          return;
        }
        onAdminUnauthorized();
        return;
      }

      const data = (await res.json()) as {
        error?: string;
        appended?: number;
        updated?: number;
        imported?: number;
        sheetSettings?: SheetSettings;
      };
      if (!res.ok) {
        setPanelMsg({ text: data.error || 'Google Sheets operation failed.', tone: 'err' });
        return;
      }

      if (kind === 'create' && data.sheetSettings) {
        setSpreadsheetUrl(data.sheetSettings.spreadsheetUrl);
        setSelectedTab(data.sheetSettings.sheetName);
        setPanelMsg({
          text: 'Created new Google Sheet with Exam Permission headers.',
          tone: 'ok',
        });
        await onRefreshDashboard();
        await inspectSpreadsheet(
          googleToken,
          data.sheetSettings.spreadsheetUrl,
          data.sheetSettings.sheetName,
        );
      } else if (kind === 'sync') {
        setPanelMsg({
          text: `Synced to Google Sheet: ${data.appended ?? 0} row(s) appended, ${data.updated ?? 0} row(s) updated.`,
          tone: 'ok',
        });
        await onRefreshDashboard();
        await inspectSpreadsheet(googleToken, spreadsheetUrl, selectedTab);
      } else if (kind === 'import') {
        setPanelMsg({
          text: `Imported from Google Sheet: ${data.imported ?? 0} new record(s), ${data.updated ?? 0} updated.`,
          tone: 'ok',
        });
        await onRefreshDashboard();
      }
    } catch {
      setPanelMsg({ text: 'Network error communicating with Google Sheets.', tone: 'err' });
    } finally {
      setMutating(false);
      setPendingConfirm(null);
    }
  }

  if (isCheckingAuth) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-100" />
        <div className="mt-3 h-4 w-80 animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8">
        <div className="max-w-xl">
          <div className="flex items-center gap-2.5 text-[#1f4e79]">
            <FileSpreadsheet className="h-5 w-5 shrink-0" />
            <h2 className="text-lg font-bold text-slate-900">
              Connect Google Sheets Storage
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Sign in with Google (for example{' '}
            <span className="font-medium text-slate-900">{backupEmail}</span> or an account
            with Editor access) to connect your Google Sheets spreadsheet as storage for form
            submissions, approvals, and payment updates.
          </p>

          <dl className="mt-5 grid grid-cols-1 gap-3 border-y border-slate-200 py-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-slate-500">Configured Backup Email</dt>
              <dd className="mt-1 font-medium text-slate-900">{backupEmail}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Target Google Sheet ID</dt>
              <dd className="mt-1 truncate font-mono-tabular text-slate-800">
                {sheetSettings.spreadsheetId}
              </dd>
            </div>
          </dl>

          {authNotice && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <span>{authNotice}</span>
            </div>
          )}

          <div className="mt-6">
            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={isSigningIn}
              className="inline-flex items-center gap-3 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              <svg
                aria-hidden="true"
                className="h-5 w-5 shrink-0"
                viewBox="0 0 48 48"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connected Account & Live Sheet Status */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="text-sm font-semibold">Google Sheets Connected</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Signed in as{' '}
              <span className="font-semibold text-slate-900">
                {googleUser?.email || 'Google Account'}
              </span>
              {googleUser?.email &&
                googleUser.email.toLowerCase() !== backupEmail.toLowerCase() && (
                  <span className="ml-2 text-xs text-amber-700">
                    (Note: ensure this account has Editor access to {backupEmail}&apos;s sheet)
                  </span>
                )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleGoogleSignOut()}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Disconnect Google
          </button>
        </div>

        <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="backup-email"
                className="block text-sm font-semibold text-slate-800"
              >
                Backup &amp; Office Summary Email
              </label>
              <input
                id="backup-email"
                type="email"
                required
                value={backupEmail}
                onChange={(e) => setBackupEmail(e.target.value)}
                placeholder="deanoffice-fsit@daffodilvarsity.edu.bd"
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
              />
              <p className="mt-1 text-xs text-slate-500">
                Receives daily overdue reminder summaries and is recorded as the office backup
                address.
              </p>
            </div>

            <div>
              <label
                htmlFor="sheet-url"
                className="block text-sm font-semibold text-slate-800"
              >
                Google Sheet Link (or Spreadsheet ID)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="sheet-url"
                  type="text"
                  required
                  value={spreadsheetUrl}
                  onChange={(e) => setSpreadsheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
                <button
                  type="button"
                  disabled={inspecting || !googleToken}
                  onClick={() =>
                    googleToken && void inspectSpreadsheet(googleToken, spreadsheetUrl, selectedTab)
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                  Load Tabs
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-end">
            <div>
              <label
                htmlFor="sheet-tab"
                className="block text-sm font-semibold text-slate-800"
              >
                Worksheet Tab
              </label>
              {metadata?.tabs.length ? (
                <select
                  id="sheet-tab"
                  value={selectedTab}
                  onChange={(e) => setSelectedTab(e.target.value)}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                >
                  {metadata.tabs.map((tab) => (
                    <option key={tab.sheetId} value={tab.title}>
                      {tab.title}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="sheet-tab"
                  type="text"
                  value={selectedTab}
                  onChange={(e) => setSelectedTab(e.target.value)}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {savingSettings ? 'Saving…' : 'Save Link & Backup Email'}
              </button>
              {metadata?.spreadsheetUrl && (
                <a
                  href={metadata.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Open Sheet
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </form>

        {panelMsg && (
          <div
            role="status"
            className={`mt-4 rounded-md border px-3.5 py-2.5 text-sm ${
              panelMsg.tone === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {panelMsg.text}
          </div>
        )}
      </div>

      {/* Live Sync Summary & Confirmed Actions */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {inspecting ? 'Checking spreadsheet…' : metadata?.title || 'Spreadsheet Sync'}
            </h3>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular">
              Tab: {selectedTab || '—'} · Sheet rows: {metadata?.sheetRowCount ?? '—'} · Portal
              records: {totalRecords} · Pending sync: {unsyncedCount}
              {sheetSettings.lastSyncedAt ? ` · Last synced: ${sheetSettings.lastSyncedAt}` : ''}
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={mutating || totalRecords === 0}
            onClick={() =>
              setPendingConfirm({
                kind: 'sync',
                title: 'Sync Records to Google Sheet',
                description: `Write and update ${totalRecords} portal record(s) in "${
                  metadata?.title || sheetSettings.spreadsheetId
                }" (tab "${selectedTab}")? Existing rows matched by Date and Student ID will be updated, and new form submissions will be appended.`,
                confirmLabel: 'Confirm Sync to Sheet',
              })
            }
            className="inline-flex items-center gap-2 rounded-md bg-[#1f4e79] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FolderSync className="h-4 w-4" />
            Sync Form Records to Sheet ({unsyncedCount > 0 ? `${unsyncedCount} pending` : 'Up to date'})
          </button>

          <button
            type="button"
            disabled={mutating}
            onClick={() =>
              setPendingConfirm({
                kind: 'import',
                title: 'Import Rows from Google Sheet',
                description: `Read rows from "${
                  metadata?.title || sheetSettings.spreadsheetId
                }" (tab "${selectedTab}") and merge them into this Admin Console?`,
                confirmLabel: 'Confirm Import',
              })
            }
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-4 w-4" />
            Import Existing Rows from Sheet
          </button>

          <button
            type="button"
            disabled={mutating}
            onClick={() =>
              setPendingConfirm({
                kind: 'create',
                title: 'Create New Google Sheet',
                description:
                  'Create a new Google Sheet titled "FSIT One Day Exam Permission - Summer 2026" in your signed-in Google account with the 13 exam permission columns and link it as storage?',
                confirmLabel: 'Create Google Sheet',
              })
            }
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Create New Sheet
          </button>
        </div>
      </div>

      {/* Explicit Confirmation Modal for Mutating Google Sheets Operations */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheets-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="sheets-confirm-title" className="text-lg font-bold text-slate-900">
              {pendingConfirm.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {pendingConfirm.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={mutating}
                onClick={() => setPendingConfirm(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={() => void executeConfirmedSheetAction(pendingConfirm.kind)}
                className="rounded-md bg-[#1f4e79] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60"
              >
                {mutating ? 'Working…' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
