import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FolderSync,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { extractSpreadsheetId } from '../lib/googleWorkspace';
import type { SheetMetadataResponse, SheetSettings } from '../types';

const DEFAULT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1VTWIGqx2-YxE-S0YiFyNmD1KPVgdO4uJ?usp=sharing';

const APPS_SCRIPT_BACKUP_CODE = `// Paste into Extensions → Apps Script in your "Exam Permission Tracking" Google Sheet
// Deploy → Manage deployments → Edit → New version → Deploy (Execute as: Me, Who has access: Anyone)
var DEFAULT_DRIVE_FOLDER_ID = '1VTWIGqx2-YxE-S0YiFyNmD1KPVgdO4uJ';

function safeCell_(v) {
  var s = String(v == null ? '' : v);
  return /^[=+\\-@\\t\\r]/.test(s) ? "'" + s : s;
}

function sanitizeTabName_(raw, fallback) {
  var s = String(raw || fallback || 'Exam Permission')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/\\[/g, '(')
    .replace(/\\]/g, ')')
    .replace(/[:\\\\/?*]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
  if (!s) s = String(fallback || 'Exam Permission').trim() || 'Exam Permission';
  return s.length > 100 ? s.slice(0, 100).trim() : s;
}

function sanitizeDriveFolderName_(raw, fallback) {
  var s = String(raw || fallback || 'Exam Permission')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/[\\/\\\\]/g, '-')
    .replace(/\\s+/g, ' ')
    .trim();
  if (!s) s = String(fallback || 'Exam Permission').trim() || 'Exam Permission';
  return s.length > 100 ? s.slice(0, 100).trim() : s;
}

function getOrCreateSemesterFolder_(rootFolder, semesterName) {
  var folderName = sanitizeDriveFolderName_(semesterName, 'General');
  var existing = rootFolder.getFoldersByName(folderName);
  while (existing.hasNext()) {
    var candidate = existing.next();
    if (!candidate.isTrashed()) return candidate;
  }
  return rootFolder.createFolder(folderName);
}

function extractDriveUrl_(rawCell) {
  var s = String(rawCell || '').trim();
  if (!s) return '';
  if (/^https:\\/\\/drive\\.google\\.com\\//i.test(s)) return s;
  var m = s.match(/^=HYPERLINK\\(\\s*"([^"]+)"/i);
  if (m && m[1] && /^https:\\/\\/drive\\.google\\.com\\//i.test(m[1])) {
    return m[1].trim();
  }
  return '';
}

function buildPdfHyperlinkFormula_(url, label) {
  var cleanUrl = String(url || '').trim().replace(/"/g, '%22');
  var cleanLabel = String(label || 'Application PDF.pdf')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, ' ')
    .replace(/"/g, '""')
    .trim();
  return '=HYPERLINK("' + cleanUrl + '","' + cleanLabel + '")';
}

function buildPdfLinkLabel_(studentId, semesterName) {
  var safeId = String(studentId || 'student')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/\\s+/g, ' ')
    .trim()
    .toUpperCase();
  var safeSem = String(semesterName || '')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/\\s+/g, ' ')
    .trim();
  return safeSem ? (safeId + ', ' + safeSem) : safeId;
}

function buildPdfFileName_(studentId, semesterName) {
  var safeId = String(studentId || 'student')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/[\\/\\\\:*?"<>|]/g, '-')
    .replace(/\\s+/g, ' ')
    .trim()
    .toUpperCase();
  var safeSem = String(semesterName || '')
    .replace(/[\\r\\n\\x00-\\x1f\\x7f]/g, '')
    .replace(/[\\/\\\\:*?"<>|]/g, '-')
    .replace(/\\s+/g, ' ')
    .trim();
  var name = safeSem ? (safeId + ', ' + safeSem + '.pdf') : (safeId + '.pdf');
  return name.length > 140 ? name.slice(0, 136) + '.pdf' : name;
}

function ensureSheetTab_(ss, tabName, headers) {
  var safeName = sanitizeTabName_(tabName, 'Exam Permission');
  var sh = ss.getSheetByName(safeName) || ss.insertSheet(safeName);
  if (sh.getLastRow() === 0 || sh.getRange(1, 12).getValue() !== 'Payment' || sh.getRange(1, 14).getValue() !== 'Semester' || sh.getRange(1, 15).getValue() !== 'Application PDF') {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({
      ok: true,
      version: 3,
      driveFolderId: DEFAULT_DRIVE_FOLDER_ID,
      driveSubfolders: true,
      pdfHyperlink: true,
      status: 'FSIT Exam Permission Tracking backup webhook v3 is active.'
    })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss && payload.spreadsheetId) {
      ss = SpreadsheetApp.openById(payload.spreadsheetId);
    }
    var driveFolderId = String(payload.driveFolderId || DEFAULT_DRIVE_FOLDER_ID).trim();
    var fallbackTab = sanitizeTabName_(payload.sheetName, 'Exam Permission');
    var headers = payload.headers || [
      'Timestamp','Permission Date','Student ID','Dept.','Contact Number Student',
      'Contact Number Guardian','Due Amount','Due Payment Date','Email ID',
      'Status','Approved At','Payment','Last Reminder','Semester','Application PDF'
    ];
    var rootDriveFolder = null;
    var driveError = '';
    if (driveFolderId) {
      try {
        rootDriveFolder = DriveApp.getFolderById(driveFolderId);
      } catch (folderErr) {
        driveError = 'Cannot open Drive folder ' + driveFolderId + ': ' + String(folderErr);
        rootDriveFolder = null;
      }
    }
    if (payload.action === 'ping' || payload.action === 'ensureTab') {
      var ensured = ensureSheetTab_(ss, fallbackTab, headers);
      var createdFolders = [];
      if (payload.action === 'ensureTab' && rootDriveFolder) {
        var semNames = [];
        if (payload.semesterName) semNames.push(String(payload.semesterName).trim());
        if (Array.isArray(payload.semesterOptions)) {
          for (var s = 0; s < payload.semesterOptions.length; s++) {
            var optName = String(payload.semesterOptions[s] || '').trim();
            if (optName && semNames.indexOf(optName) === -1) semNames.push(optName);
          }
        }
        if (semNames.length === 0) semNames.push(fallbackTab);
        for (var f = 0; f < semNames.length; f++) {
          try {
            var sub = getOrCreateSemesterFolder_(rootDriveFolder, semNames[f]);
            createdFolders.push(sub.getName());
          } catch (subErr) {
            driveError = String(subErr);
          }
        }
      }
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        version: 3,
        sheet: ensured.getName(),
        folders: createdFolders,
        driveError: driveError || undefined
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (payload.action === 'list') {
      var allSheets = ss.getSheets();
      var exportedTabs = [];
      var exportedRows = [];
      for (var si = 0; si < allSheets.length; si++) {
        var sheetObj = allSheets[si];
        var sName = sheetObj.getName();
        exportedTabs.push(sName);
        var sLastRow = sheetObj.getLastRow();
        if (sLastRow < 2) continue;
        var sVals = sheetObj.getRange(2, 1, sLastRow - 1, 15).getDisplayValues();
        var sForms = sheetObj.getRange(2, 15, sLastRow - 1, 1).getFormulas();
        for (var ri = 0; ri < sVals.length; ri++) {
          exportedRows.push({
            tabName: sName,
            values: sVals[ri],
            pdfFormula: (sForms[ri] && sForms[ri][0]) || ''
          });
        }
      }
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        version: 3,
        tabs: exportedTabs,
        rows: exportedRows
      })).setMimeType(ContentService.MimeType.JSON);
    }
    var records = Array.isArray(payload.records) ? payload.records : [];
    var grouped = {};
    for (var j = 0; j < records.length; j++) {
      var rec = records[j];
      var tabKey = sanitizeTabName_(rec.semesterName || fallbackTab, fallbackTab);
      if (!grouped[tabKey]) grouped[tabKey] = [];
      grouped[tabKey].push(rec);
    }
    var appended = 0, updated = 0, tabs = [], uploadedFiles = {};
    var tabNames = Object.keys(grouped);
    for (var t = 0; t < tabNames.length; t++) {
      var targetTab = tabNames[t];
      var sh = ensureSheetTab_(ss, targetTab, headers);
      tabs.push(sh.getName());
      var lastRow = sh.getLastRow();
      var keyMap = {};
      var studentRowsMap = {};
      var existingPdfUrlMap = {};
      var existingPdfLabelMap = {};
      if (lastRow > 1) {
        var existingRows = sh.getRange(2, 2, lastRow - 1, 14).getDisplayValues();
        var existingPdfFormulas = sh.getRange(2, 15, lastRow - 1, 1).getFormulas();
        for (var i = 0; i < existingRows.length; i++) {
          var rowNum = i + 2;
          var rDate = String(existingRows[i][0]).trim();
          var rSid = String(existingRows[i][1]).trim().toUpperCase();
          var rowKey = rDate + '|' + rSid;
          keyMap[rowKey] = rowNum;
          if (rSid) {
            if (!studentRowsMap[rSid]) studentRowsMap[rSid] = [];
            studentRowsMap[rSid].push(rowNum);
          }
          var displayVal = String(existingRows[i][13] || '').trim();
          var formulaVal = String((existingPdfFormulas[i] && existingPdfFormulas[i][0]) || '').trim();
          var foundUrl = extractDriveUrl_(formulaVal) || extractDriveUrl_(displayVal);
          if (foundUrl) existingPdfUrlMap[rowNum] = foundUrl;
          if (displayVal) existingPdfLabelMap[rowNum] = displayVal;
        }
      }
      var list = grouped[targetTab];
      for (var m = 0; m < list.length; m++) {
        var r = list[m];
        var semLabel = String(r.semesterName || targetTab).trim();
        var driveUrl = String(r.applicationFileUrl || '').trim();
        var driveFileId = String(r.applicationDriveFileId || '').trim();
        var driveFileName = r.applicationPdfName
          ? String(r.applicationPdfName).trim()
          : buildPdfFileName_(r.studentId, semLabel);

        // Save new approved PDF inside its Semester subfolder in Google Drive
        if (r.applicationPdfBase64 && !driveUrl) {
          if (!rootDriveFolder) {
            if (!driveError) driveError = 'Root Drive folder is not accessible.';
          } else {
            try {
              var semFolder = getOrCreateSemesterFolder_(rootDriveFolder, semLabel);
              var bytes = Utilities.base64Decode(r.applicationPdfBase64);
              var blob = Utilities.newBlob(bytes, 'application/pdf', driveFileName);
              var file = semFolder.createFile(blob);
              try {
                file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
              } catch (shareErr) {
                // Folder/domain sharing policy still keeps the file accessible to office accounts
              }
              driveUrl = file.getUrl();
              driveFileId = file.getId();
              if (r.id) {
                uploadedFiles[r.id] = { fileUrl: driveUrl, fileId: driveFileId, fileName: driveFileName };
              }
            } catch (uploadErr) {
              driveError = 'Failed to upload PDF to Drive: ' + String(uploadErr);
            }
          }
        } else if (driveFileId && driveFileName) {
          // Keep Drive file name & semester subfolder synced if admin edits semester
          try {
            var existingFile = DriveApp.getFileById(driveFileId);
            if (existingFile.getName() !== driveFileName) {
              existingFile.setName(driveFileName);
            }
            if (rootDriveFolder) {
              var desiredFolder = getOrCreateSemesterFolder_(rootDriveFolder, semLabel);
              var parents = existingFile.getParents();
              var inDesired = false;
              while (parents.hasNext()) {
                if (parents.next().getId() === desiredFolder.getId()) {
                  inDesired = true;
                  break;
                }
              }
              if (!inDesired) {
                existingFile.moveTo(desiredFolder);
              }
            }
          } catch (syncFileErr) {
            // ignore rename/move failure
          }
        }

        var sidKey = String(r.studentId || '').trim().toUpperCase();
        var k = String(r.pdate || '').trim() + '|' + sidKey;
        var sidMatches = studentRowsMap[sidKey] || [];
        var targetRow = keyMap[k] || (sidMatches.length === 1 ? sidMatches[0] : 0);
        if (!targetRow) {
          targetRow = sh.getLastRow() + 1;
          keyMap[k] = targetRow;
          if (!studentRowsMap[sidKey]) studentRowsMap[sidKey] = [];
          studentRowsMap[sidKey].push(targetRow);
          appended++;
        } else {
          updated++;
        }

        var finalDriveUrl = extractDriveUrl_(driveUrl) || existingPdfUrlMap[targetRow] || '';
        var displayLabel = buildPdfLinkLabel_(r.studentId, semLabel);

        var textVals = [
          safeCell_(r.timestamp), safeCell_(r.pdate), safeCell_(sidKey),
          safeCell_(r.dept), safeCell_(r.phone), safeCell_(r.guardian),
          safeCell_(r.due), safeCell_(r.dueDate), safeCell_(r.email),
          safeCell_(r.status || 'Pending'), safeCell_(r.approved || ''),
          safeCell_(r.pay || 'Due'), safeCell_(r.remind || ''),
          safeCell_(r.semesterName || '')
        ];
        var textRange = sh.getRange(targetRow, 1, 1, textVals.length);
        textRange.setNumberFormat('@');
        textRange.setValues([textVals]);

        var pdfRange = sh.getRange(targetRow, 15, 1, 1);
        if (finalDriveUrl) {
          pdfRange.setNumberFormat('General');
          pdfRange.setFormula(buildPdfHyperlinkFormula_(finalDriveUrl, displayLabel));
          existingPdfUrlMap[targetRow] = finalDriveUrl;
          existingPdfLabelMap[targetRow] = displayLabel;
        } else {
          pdfRange.setNumberFormat('@');
          pdfRange.setValue(safeCell_(r.applicationFileName || existingPdfLabelMap[targetRow] || ''));
        }
      }
    }
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      version: 3,
      appended: appended,
      updated: updated,
      tabs: tabs,
      uploadedFiles: uploadedFiles,
      driveError: driveError || undefined
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}`;

interface GoogleSheetsPanelProps {
  adminToken: string;
  sheetSettings: SheetSettings;
  semesterName: string;
  semesterOptions: string[];
  totalRecords: number;
  unsyncedCount: number;
  googleUser: User | null;
  googleToken: string | null;
  isCheckingGoogleAuth: boolean;
  isSigningInGoogle: boolean;
  googleAuthNotice: string | null;
  onGoogleSignIn: (options?: { forceSelect?: boolean }) => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onGoogleTokenExpired: (message: string) => void;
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
  semesterName,
  semesterOptions,
  totalRecords,
  unsyncedCount,
  googleUser,
  googleToken,
  isCheckingGoogleAuth,
  isSigningInGoogle,
  googleAuthNotice,
  onGoogleSignIn,
  onGoogleSignOut,
  onGoogleTokenExpired,
  onAdminUnauthorized,
  onRefreshDashboard,
}: GoogleSheetsPanelProps) {
  const [backupEmail, setBackupEmail] = useState(sheetSettings.backupEmail);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState(sheetSettings.spreadsheetUrl);
  const [selectedTab, setSelectedTab] = useState(sheetSettings.sheetName);
  const [webhookUrl, setWebhookUrl] = useState(sheetSettings.webhookUrl || '');
  const [driveFolderUrl, setDriveFolderUrl] = useState(
    sheetSettings.driveFolderUrl || DEFAULT_DRIVE_FOLDER_URL,
  );
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState<{ text: string; tone: 'ok' | 'err' | 'warn' } | null>(
    null,
  );
  const [scriptOutdated, setScriptOutdated] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);

  const [metadata, setMetadata] = useState<SheetMetadataResponse | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [panelMsg, setPanelMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const autoSyncedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setBackupEmail(sheetSettings.backupEmail);
    setSpreadsheetUrl(sheetSettings.spreadsheetUrl);
    setSelectedTab(sheetSettings.sheetName);
    setWebhookUrl(sheetSettings.webhookUrl || '');
    setDriveFolderUrl(sheetSettings.driveFolderUrl || DEFAULT_DRIVE_FOLDER_URL);
  }, [sheetSettings]);

  async function handleWebhookAction(mode: 'save' | 'test' | 'sync') {
    setWebhookBusy(true);
    setWebhookMsg(null);
    try {
      const endpoint =
        mode === 'save'
          ? '/api/admin/webhook-settings'
          : mode === 'test'
            ? '/api/admin/webhook/test'
            : '/api/admin/webhook/sync-all';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ webhookUrl, driveFolderUrl }),
      });
      if (res.status === 401) {
        onAdminUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        appended?: number;
        updated?: number;
        total?: number;
        scriptOutdated?: boolean;
        driveError?: string;
      };
      if (!res.ok || !data.ok) {
        setWebhookMsg({ text: data.error || 'Auto-backup request failed.', tone: 'err' });
        return;
      }
      if (mode === 'save') {
        setWebhookMsg({
          text: webhookUrl.trim()
            ? 'Auto-backup URL and fixed Google Drive folder link saved. Student PDFs will be saved by semester subfolder and linked as clickable hyperlinks in column O.'
            : 'Auto-backup Web App URL cleared. Fixed Google Drive folder link saved.',
          tone: 'ok',
        });
      } else if (mode === 'test') {
        if (data.scriptOutdated) {
          setScriptOutdated(true);
          setShowScriptCode(true);
          setWebhookMsg({
            text: 'Your Google Sheet is connected, but its Apps Script is still the old Version 1. Follow the 4 simple steps right below to copy the new script and update it once.',
            tone: 'warn',
          });
        } else if (data.driveError) {
          setScriptOutdated(false);
          setWebhookMsg({
            text: `Script v3 is active, but Google Drive folder access failed: ${data.driveError}`,
            tone: 'warn',
          });
        } else {
          setScriptOutdated(false);
          setWebhookMsg({
            text: 'Connection verified (v3). Semester-wise Drive PDF backup and clickable Google Sheet column O hyperlinks are active.',
            tone: 'ok',
          });
        }
      } else {
        if (data.driveError) {
          if (/older version/i.test(data.driveError)) {
            setScriptOutdated(true);
            setShowScriptCode(true);
          }
          setWebhookMsg({
            text: `Sheet rows backed up (${data.appended ?? 0} added, ${data.updated ?? 0} updated), with a Drive notice: ${data.driveError}`,
            tone: 'warn',
          });
        } else {
          setWebhookMsg({
            text: `Backed up ${data.total ?? 0} record(s) to Google Sheet (${data.appended ?? 0} added, ${data.updated ?? 0} updated).`,
            tone: 'ok',
          });
        }
      }
      await onRefreshDashboard();
    } catch {
      setWebhookMsg({ text: 'Network error contacting server.', tone: 'err' });
    } finally {
      setWebhookBusy(false);
    }
  }

  function renderOverviewStrip() {
    const active = Boolean(sheetSettings.webhookUrl?.trim());
    const driveUrl = sheetSettings.driveFolderUrl || DEFAULT_DRIVE_FOLDER_URL;
    const sheetUrl = metadata?.spreadsheetUrl || sheetSettings.spreadsheetUrl;
    return (
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Selected Google Sheet
          </p>
          <p className="truncate text-sm font-semibold text-slate-900">
            {metadata?.title || 'FSIT Exam Permission Sheet'}
          </p>
          <p className="text-xs text-slate-600">
            Tab: <span className="font-medium text-slate-800">{selectedTab || sheetSettings.sheetName}</span>
            {' · '}
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-[#1f4e79] hover:underline"
            >
              Open Sheet
              <ExternalLink className="h-3 w-3" />
            </a>
          </p>
        </div>

        <div className="space-y-1 border-t border-slate-100 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Drive PDF Backup Folder
          </p>
          <a
            href={driveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[#1f4e79] hover:underline"
          >
            Open Drive Folder
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <p className="text-xs text-slate-600">
            Saved as <span className="font-mono-tabular">ID, Semester.pdf</span> · linked in column O
          </p>
        </div>

        <div className="space-y-1 border-t border-slate-100 pt-3 md:border-l md:border-t-0 md:pl-5 md:pt-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Active Semesters &amp; Auto-Sync
            </p>
            <span
              className={`text-[11px] font-semibold whitespace-nowrap ${
                active ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {active ? 'Auto-sync active' : 'Not configured'}
            </span>
          </div>
          <p className="text-xs font-medium text-slate-800 leading-relaxed">
            {semesterOptions.length > 0 ? semesterOptions.join(' · ') : semesterName}
          </p>
          <p className="text-xs text-slate-500">
            Student form shows: <span className="font-medium text-slate-700">{semesterName}</span>
          </p>
        </div>
      </div>
    );
  }

  function renderAutoBackupCard() {
    const active = Boolean(sheetSettings.webhookUrl?.trim());
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-[#1f4e79]">
              <FolderSync className="h-4 w-4 shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                Automatic Student Form Backup to Google Sheet
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Automatically creates a separate tab for each semester (e.g.{' '}
              <span className="font-mono-tabular text-xs font-medium text-slate-800">
                Fall 2026 (Final)
              </span>
              ) and backs up every student submission into its own semester sheet—works 24/7 even
              without Google Sign-In.
            </p>
          </div>
          <span
            className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
              active ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {active ? 'Auto-backup active' : 'Not configured yet'}
          </span>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="webhook-url"
              className="block text-sm font-semibold text-slate-800"
            >
              Google Apps Script Web App URL
            </label>
            <input
              id="webhook-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
            />
            {sheetSettings.lastWebhookAt && (
              <p className="mt-1 text-xs text-slate-500 font-mono-tabular">
                Last backup write: {sheetSettings.lastWebhookAt}
              </p>
            )}
            <div className="mt-4">
              <label
                htmlFor="drive-folder-url"
                className="block text-sm font-semibold text-slate-800"
              >
                Google Drive PDF Backup Folder Link (fixed until changed by Admin)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="drive-folder-url"
                  type="url"
                  value={driveFolderUrl}
                  onChange={(e) => setDriveFolderUrl(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 font-mono-tabular focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                />
                <a
                  href={sheetSettings.driveFolderUrl || DEFAULT_DRIVE_FOLDER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#1f4e79] hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Open Folder
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Each student PDF is stored inside a semester subfolder (e.g.{' '}
                <span className="font-mono-tabular">Fall 2026 [Final Exam]/</span>) as{' '}
                <span className="font-mono-tabular">ID, Semester.pdf</span> and shown in Google
                Sheet <strong>column O</strong> as a clickable hyperlink.
              </p>
            </div>
            {sheetSettings.lastWebhookError && (
              <div
                role="alert"
                className="mt-2 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" />
                <span>Last auto-sync error: {sheetSettings.lastWebhookError}</span>
              </div>
            )}
            {active && unsyncedCount > 0 && !sheetSettings.lastWebhookError && (
              <p className="mt-1.5 text-xs text-amber-700">
                {unsyncedCount} record(s) not synced yet — click{' '}
                <strong>Backup All Records</strong> below to push them into their semester sheet
                tabs.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={webhookBusy}
              onClick={() => void handleWebhookAction('save')}
              className="rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              Save Backup URL &amp; Drive Link
            </button>
            <button
              type="button"
              disabled={webhookBusy || !webhookUrl.trim()}
              onClick={() => void handleWebhookAction('test')}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Test Connection
            </button>
            <button
              type="button"
              disabled={webhookBusy || !webhookUrl.trim() || totalRecords === 0}
              onClick={() => void handleWebhookAction('sync')}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Backup All Records ({totalRecords})
            </button>
            <button
              type="button"
              onClick={() => setShowScriptCode((prev) => !prev)}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {showScriptCode ? 'Hide Setup Script' : 'Show Setup Script (2-min setup)'}
            </button>
          </div>

          {webhookMsg && (
            <div
              role="status"
              className={`rounded-md border px-3.5 py-2.5 text-sm ${
                webhookMsg.tone === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : webhookMsg.tone === 'warn'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              {webhookMsg.text}
            </div>
          )}

          {(scriptOutdated ||
            /older version/i.test(sheetSettings.lastWebhookError || '')) && (
            <div
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950"
            >
              <p className="text-sm font-semibold text-amber-950">
                One-time Google update needed (takes 1 minute)
              </p>
              <p className="mt-1 text-amber-900">
                Your app is already fixed, but Google requires the Sheet owner (
                <strong>{backupEmail}</strong>) to paste the updated script once so PDFs save into
                semester folders and column <strong>O</strong> becomes a clickable link.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowScriptCode(true);
                    void navigator.clipboard?.writeText(APPS_SCRIPT_BACKUP_CODE).then(() => {
                      setCopiedScript(true);
                      window.setTimeout(() => setCopiedScript(false), 2500);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1f4e79] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a5c]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedScript ? 'Copied! Now paste in Apps Script' : '1. Copy Fixed Script (v3)'}
                </button>
                <a
                  href={sheetSettings.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100"
                >
                  2. Open Google Sheet
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
              <ol className="mt-3 space-y-1 text-xs text-amber-950">
                <li>
                  <strong>Step 1:</strong> Click <strong>Copy Fixed Script (v3)</strong> above.
                </li>
                <li>
                  <strong>Step 2:</strong> Open your Google Sheet →{' '}
                  <strong>Extensions → Apps Script</strong> (or click your{' '}
                  <strong>Untitled project</strong> browser tab).
                </li>
                <li>
                  <strong>Step 3:</strong> Click inside the code area, press{' '}
                  <span className="font-mono-tabular font-semibold">Ctrl + A</span>, then{' '}
                  <span className="font-mono-tabular font-semibold">Delete</span>, then{' '}
                  <span className="font-mono-tabular font-semibold">Ctrl + V</span>, then{' '}
                  <span className="font-mono-tabular font-semibold">Ctrl + S</span> (Save).
                </li>
                <li>
                  <strong>Step 4:</strong> Click <strong>Deploy → Manage deployments</strong> →
                  click the <strong>Pencil (Edit)</strong> icon → change Version to{' '}
                  <strong>New version</strong> → click <strong>Deploy</strong> → approve Google
                  Drive access.
                </li>
                <li>
                  <strong>Step 5:</strong> Come back here and click{' '}
                  <strong>Test Connection</strong> — it will show{' '}
                  <strong>Connection verified (v3)</strong>.
                </li>
              </ol>
            </div>
          )}

          {showScriptCode && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  Google Apps Script v3 (Semester Drive Subfolders + Column O Clickable Hyperlink)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(APPS_SCRIPT_BACKUP_CODE).then(() => {
                      setCopiedScript(true);
                      window.setTimeout(() => setCopiedScript(false), 2000);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedScript ? 'Script Copied' : 'Copy Apps Script'}
                </button>
              </div>
              <pre className="max-h-64 overflow-auto rounded border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-800 font-mono-tabular">
                {APPS_SCRIPT_BACKUP_CODE}
              </pre>
            </div>
          )}
        </div>
      </div>
    );
  }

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
            onGoogleTokenExpired('Your Google session expired. Please sign in with Google again.');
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
    [adminToken, onAdminUnauthorized, onGoogleTokenExpired, onRefreshDashboard],
  );

  useEffect(() => {
    if (googleToken && sheetSettings.spreadsheetUrl) {
      void inspectSpreadsheet(
        googleToken,
        sheetSettings.spreadsheetUrl,
        sheetSettings.sheetName,
      );
    }
    // Run when googleToken becomes available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleToken]);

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
          driveFolderUrl,
        }),
      });
      if (res.status === 401) {
        onAdminUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        error?: string;
        autoSynced?: boolean;
        autoSyncAppended?: number;
        autoSyncUpdated?: number;
        autoSyncError?: string;
      };
      if (!res.ok) {
        setPanelMsg({ text: data.error || 'Failed to save settings.', tone: 'err' });
        return;
      }
      if (data.autoSynced) {
        setPanelMsg({
          text: `Saved settings and automatically synced to Google Sheet (${data.autoSyncAppended ?? 0} added, ${data.autoSyncUpdated ?? 0} updated).`,
          tone: 'ok',
        });
      } else if (data.autoSyncError) {
        setPanelMsg({
          text: `Settings saved, but auto-sync reported: ${data.autoSyncError}`,
          tone: 'err',
        });
      } else {
        setPanelMsg({ text: 'Backup email and Google Sheet link saved.', tone: 'ok' });
      }
      autoSyncedKeyRef.current = null;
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
          onGoogleTokenExpired('Your Google session expired. Please sign in again.');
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
        tabsSynced?: string[];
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
        const tabsText =
          Array.isArray(data.tabsSynced) && data.tabsSynced.length > 0
            ? ` across semester tab(s): ${data.tabsSynced.join(', ')}`
            : '';
        setPanelMsg({
          text: `Synced to Google Sheet${tabsText} (${data.appended ?? 0} row(s) appended, ${data.updated ?? 0} row(s) updated).`,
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

  // Automatically push records to the selected Google Sheet once per session when connected
  useEffect(() => {
    if (!googleToken || !metadata || mutating || inspecting || totalRecords === 0) return;
    const allSheetRows = metadata.totalSheetRows ?? metadata.sheetRowCount;
    const needsSync = unsyncedCount > 0 || allSheetRows === 0;
    if (!needsSync) return;

    const syncKey = `${metadata.spreadsheetId}|${totalRecords}|${unsyncedCount}`;
    if (autoSyncedKeyRef.current === syncKey) return;
    autoSyncedKeyRef.current = syncKey;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/admin/sheets/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
            'X-Google-Token': googleToken,
          },
          body: JSON.stringify({
            spreadsheetUrl: metadata.spreadsheetUrl,
            sheetName: metadata.selectedTab,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          appended?: number;
          updated?: number;
          tabsSynced?: string[];
        };
        if (cancelled) return;
        const tabsText =
          Array.isArray(data.tabsSynced) && data.tabsSynced.length > 0
            ? ` (${data.tabsSynced.join(', ')})`
            : '';
        setPanelMsg({
          text: `Automatically synced ${data.appended ?? 0} new / ${data.updated ?? 0} updated row(s) to Google Sheet${tabsText}.`,
          tone: 'ok',
        });
        await onRefreshDashboard();
        await inspectSpreadsheet(googleToken, metadata.spreadsheetUrl, metadata.selectedTab);
      } catch {
        // Silent; admin can still trigger manual sync button
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    adminToken,
    googleToken,
    inspectSpreadsheet,
    inspecting,
    metadata,
    mutating,
    onRefreshDashboard,
    totalRecords,
    unsyncedCount,
  ]);

  if (isCheckingGoogleAuth) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-100" />
        <div className="mt-3 h-4 w-80 animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  if (!googleToken) {
    return (
      <div className="space-y-6">
        {renderOverviewStrip()}
        {renderAutoBackupCard()}

        <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2.5 text-[#1f4e79]">
              <FileSpreadsheet className="h-5 w-5 shrink-0" />
              <h2 className="text-lg font-bold text-slate-900">
                Optional: Connect Google Sheets &amp; Gmail Sign-In
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {googleUser?.email ? (
                <>
                  Remembered Google account:{' '}
                  <span className="font-semibold text-slate-900">{googleUser.email}</span>.
                  Click below to reconnect Google Sheets &amp; Gmail in one click.
                </>
              ) : (
                <>
                  Sign in with Google (for example{' '}
                  <span className="font-medium text-slate-900">{backupEmail}</span>) to browse
                  tabs, import existing rows, and send approval/reminder emails directly through
                  Gmail without SMTP passwords.
                </>
              )}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Your <strong>Admin Console login stays active for 30 days</strong>. Google keeps your
              account remembered across reloads, while Google&apos;s browser Sheets/Gmail permission
              refreshes in 1 click every ~1 hour. The Automatic Backup Webhook above runs 24/7
              without needing Google Sign-In.
            </p>

            <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
              <strong className="text-slate-800">Tip (only if Google blocks sign-in):</strong>{' '}
              If you ever see &quot;Error 403: access_denied&quot;, open{' '}
              <a
                href="https://console.cloud.google.com/apis/credentials/consent?project=gen-lang-client-0615706190"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-[#1f4e79]"
              >
                Google Cloud OAuth Audience
              </a>
              , add <span className="font-mono-tabular">{backupEmail}</span> under{' '}
              <strong>Test users</strong>, and click Save.
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-3 border-y border-slate-200 py-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">System Admin, Backup &amp; Storage Email</dt>
                <dd className="mt-1 font-medium text-slate-900">{backupEmail}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Target Google Sheet ID</dt>
                <dd className="mt-1 truncate font-mono-tabular text-slate-800">
                  {sheetSettings.spreadsheetId}
                </dd>
              </div>
            </dl>

            {googleAuthNotice && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span>{googleAuthNotice}</span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void onGoogleSignIn({ forceSelect: false })}
                disabled={isSigningInGoogle}
                className="inline-flex items-center gap-3 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                <svg aria-hidden="true" className="h-5 w-5 shrink-0" viewBox="0 0 48 48">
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
                <span>
                  {isSigningInGoogle
                    ? 'Connecting…'
                    : googleUser?.email
                      ? `Reconnect ${googleUser.email}`
                      : 'Sign in with Google'}
                </span>
              </button>

              {googleUser?.email && (
                <button
                  type="button"
                  onClick={() => void onGoogleSignIn({ forceSelect: true })}
                  disabled={isSigningInGoogle}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Switch Google Account
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const allTabsRows = metadata?.totalSheetRows ?? metadata?.sheetRowCount ?? 0;
  const selectedTabRows = metadata?.sheetRowCount ?? 0;
  const needsSyncButton =
    totalRecords > 0 && (unsyncedCount > 0 || (metadata !== null && allTabsRows < totalRecords));
  const rowsInOtherTab =
    metadata !== null && selectedTabRows === 0 && allTabsRows > 0;

  return (
    <div className="space-y-6">
      {renderOverviewStrip()}

      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="text-sm font-semibold">Google Sheets &amp; Gmail Connected</span>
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
            onClick={() => void onGoogleSignOut()}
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
                System Admin, Backup &amp; Storage Email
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
                Saved as System Admin, Reply-To, BCC backup copy, daily summary recipient, and
                Google Sheet storage account.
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
                  {metadata.tabs.map((tab) => {
                    const count = metadata.tabDataCounts?.[tab.title];
                    return (
                      <option key={tab.sheetId} value={tab.title}>
                        {tab.title}
                        {typeof count === 'number' ? ` (${count} row${count === 1 ? '' : 's'})` : ''}
                      </option>
                    );
                  })}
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

      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {inspecting
                ? 'Checking spreadsheet…'
                : `Sheet Sync Status${metadata?.title ? ` — ${metadata.title}` : ''}`}
            </h3>
            <p className="mt-1 text-xs text-slate-600 font-mono-tabular">
              Selected tab: {selectedTab || '—'} ({metadata ? selectedTabRows : '—'} rows) · All
              tabs total: {metadata ? allTabsRows : '—'} · Portal records: {totalRecords} · Pending
              sync: {unsyncedCount}
              {sheetSettings.lastSyncedAt ? ` · Last synced: ${sheetSettings.lastSyncedAt}` : ''}
            </p>
            {rowsInOtherTab && (
              <p className="mt-1.5 text-xs text-amber-700">
                Records are stored in their semester-specific worksheet tab(s) ({allTabsRows} total
                row{allTabsRows === 1 ? '' : 's'} across the sheet). Select a tab with rows above to
                inspect it.
              </p>
            )}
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
                }" across their semester worksheet tab(s)? Existing rows matched by Date and Student ID will be updated, and new form submissions will be appended.`,
                confirmLabel: 'Confirm Sync to Sheet',
              })
            }
            className="inline-flex items-center gap-2 rounded-md bg-[#1f4e79] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FolderSync className="h-4 w-4" />
            {unsyncedCount > 0
              ? `Sync Form Records to Sheet (${unsyncedCount} pending)`
              : needsSyncButton
                ? `Sync Form Records to Sheet (${totalRecords} to sync)`
                : 'Sync Form Records to Sheet (Up to date)'}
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
                  'Create a new Google Sheet titled "FSIT Exam Permission and Commitment on Outstanding Dues and Followup" in your signed-in Google account with the 15 exam permission columns (including Semester and Application PDF) and link it as storage?',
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

      {renderAutoBackupCard()}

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
