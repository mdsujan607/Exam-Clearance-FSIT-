import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  DEPTS,
  SEMESTER_PRESETS,
  type AdminActionType,
  type DeptCode,
  type EmailLogEntry,
  type PermissionRecord,
  type SheetSettings,
} from './src/types.ts';
import {
  buildStudentPaymentEmailBody,
  buildStudentPaymentEmailSubject,
} from './src/lib/emailTemplate.ts';

const PORT = Number(process.env.PORT) || 3000;
const TZ = 'Asia/Dhaka';
const REMIND_EVERY_DAYS = 3;
const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ADMIN_COOKIE_NAME = 'fsit_admin_session';
const ADMIN_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

const DEFAULT_BACKUP_EMAIL =
  process.env.ADMIN_EMAIL?.trim() || 'deanoffice-fsit@daffodilvarsity.edu.bd';
const DEFAULT_SHEET_ID = '1yXHqBalriycyyW6Ow3WSj-4pWKz0N72ZtbWX6BwWI0k';
const DEFAULT_SHEET_NAME = 'Exam Permission';
const DEFAULT_DRIVE_FOLDER_ID =
  process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || '1VTWIGqx2-YxE-S0YiFyNmD1KPVgdO4uJ';
const DEFAULT_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${DEFAULT_DRIVE_FOLDER_ID}?usp=sharing`;
const LEGACY_V1_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbzByZxePYwlVMXwP28UyNw2GTxDTTDQmM8SxlFLnhvuHS1V7Bnu-HNzfQgA1ed0nvkh/exec';
const DEFAULT_WEBHOOK_URL =
  process.env.GOOGLE_SHEET_WEBHOOK_URL?.trim() ||
  'https://script.google.com/macros/s/AKfycbx4dYoTgo19Y1h_96WQp61Q_pa2MOVq8bHOYkbeqyPVve33XHJZThbr-8oL6Y7Jg4LL/exec';
const DEFAULT_SEMESTER_NAME = process.env.SEMESTER_NAME?.trim() || 'Fall 2026 [Final Exam]';

function cleanSemesterLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\0-\x1f\x7f]/g, '').trim();
}

function normalizeSemesterOptions(input: unknown, fallbackActive = DEFAULT_SEMESTER_NAME): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      const label = cleanSemesterLabel(item);
      if (!label || label.length > 80) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(label);
      if (out.length >= 20) break;
    }
  }
  if (out.length === 0) {
    return fallbackActive ? [fallbackActive] : [...SEMESTER_PRESETS];
  }
  return out;
}

function sanitizeSheetTabName(raw: unknown, fallback = DEFAULT_SHEET_NAME): string {
  const cleaned = cleanSemesterLabel(raw)
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/[:\\/?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = cleaned || cleanSemesterLabel(fallback) || DEFAULT_SHEET_NAME;
  return safe.length > 100 ? safe.slice(0, 100).trim() : safe;
}

const HEADERS = [
  'Timestamp',
  'Permission Date',
  'Student ID',
  'Dept.',
  'Contact Number Student',
  'Contact Number Guardian',
  'Due Amount',
  'Due Payment Date',
  'Email ID',
  'Status',
  'Approved At',
  'Payment',
  'Last Reminder',
  'Semester',
  'Application PDF',
];

interface StoreData {
  adminPinHash: string | null;
  records: PermissionRecord[];
  emails: EmailLogEntry[];
  lastAutoReminderDate: string | null;
  emailTemplate?: string | null;
  deletedKeys?: string[];
  sheetSettings: SheetSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'exam-permissions.json');
const MAX_PDF_BYTES = 2 * 1024 * 1024;
const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

function sanitizePdfFilename(raw: unknown): string {
  if (typeof raw !== 'string') return 'application.pdf';
  const base = path.basename(raw.replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[\r\n\0-\x1f\x7f"<>:|?*]/g, '')
    .replace(/[^a-zA-Z0-9._\- ,[\]()]/g, '_')
    .trim();
  const safeBase = cleaned || 'application.pdf';
  const withExt = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  return withExt.length > 140 ? `${withExt.slice(0, 136)}.pdf` : withExt;
}

function buildApplicationPdfName(studentId: string, semesterName: string): string {
  const safeId = String(studentId || 'student')
    .replace(/[\r\n\0-\x1f\x7f]/g, '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const safeSemester = String(semesterName || DEFAULT_SEMESTER_NAME)
    .replace(/[\r\n\0-\x1f\x7f]/g, '')
    .replace(/[/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const combined = safeSemester ? `${safeId}, ${safeSemester}.pdf` : `${safeId}.pdf`;
  return combined.length > 140 ? `${combined.slice(0, 136)}.pdf` : combined;
}

function isValidGoogleDriveUrl(input: unknown): input is string {
  if (typeof input !== 'string') return false;
  try {
    const parsed = new URL(input.trim());
    return parsed.protocol === 'https:' && parsed.hostname === 'drive.google.com';
  } catch {
    return false;
  }
}

function parseDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'drive.google.com') {
        return '';
      }
      const match = parsed.pathname.match(/\/folders\/([a-zA-Z0-9-_]+)/);
      return match && match[1] ? match[1] : '';
    }
  } catch {
    return '';
  }
  return /^[a-zA-Z0-9-_]{10,128}$/.test(trimmed) ? trimmed : '';
}

function extractDriveUrlFromCell(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (isValidGoogleDriveUrl(raw as string)) return text;
  const match = text.match(/^=HYPERLINK\(\s*"([^"]+)"\s*[,;]/i) || text.match(/^=HYPERLINK\(\s*"([^"]+)"/i);
  if (match && match[1] && isValidGoogleDriveUrl(match[1])) {
    return match[1].trim();
  }
  return '';
}

function extractDriveFileIdFromUrl(url: string): string {
  const text = String(url || '').trim();
  if (!text) return '';
  const fileMatch = text.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch && fileMatch[1]) return fileMatch[1];
  const openMatch = text.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openMatch && openMatch[1]) return openMatch[1];
  return '';
}

function extractHyperlinkLabelFromCell(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const match = text.match(/^=HYPERLINK\(\s*"[^"]+"\s*[,;]\s*"((?:""|[^"])*)"\s*\)/i);
  if (match && match[1]) {
    return match[1].replace(/""/g, '"').trim();
  }
  return '';
}

function buildSheetPdfLinkLabel(studentId: string, semesterName: string): string {
  const safeId = String(studentId || 'student')
    .replace(/[\r\n\0-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  const safeSem = String(semesterName || DEFAULT_SEMESTER_NAME)
    .replace(/[\r\n\0-\x1f\x7f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return safeSem ? `${safeId}, ${safeSem}` : safeId;
}

function buildSheetPdfHyperlinkCell(rec: PermissionRecord): string {
  const sem = rec.semesterName || DEFAULT_SEMESTER_NAME;
  const linkLabel = buildSheetPdfLinkLabel(rec.studentId, sem);
  if (rec.applicationFileUrl && isValidGoogleDriveUrl(rec.applicationFileUrl)) {
    const safeUrl = rec.applicationFileUrl.trim().replace(/"/g, '%22');
    const safeLabel = linkLabel
      .replace(/[\r\n\0-\x1f\x7f]/g, ' ')
      .replace(/"/g, '""')
      .trim();
    return `=HYPERLINK("${safeUrl}","${safeLabel}")`;
  }
  return rec.applicationFileName || linkLabel || '';
}

function resolveUploadPath(fileId: string): string | null {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i.test(fileId)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, fileId);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function saveValidatedPdfBase64(
  base64Input: string,
  originalName: unknown,
): { fileId: string; fileName: string; fileSize: number } {
  const cleaned = base64Input.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error('Uploaded file must be a valid PDF.');
  }
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4);
  if (estimatedBytes > MAX_PDF_BYTES + 1024) {
    throw new Error('Approved Student Application PDF must be 2 MB or smaller.');
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Uploaded file is not a valid PDF document.');
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new Error('Approved Student Application PDF must be 2 MB or smaller.');
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  const fileId = `${crypto.randomUUID()}.pdf`;
  const target = resolveUploadPath(fileId);
  if (!target) {
    throw new Error('Unable to save uploaded PDF.');
  }
  fs.writeFileSync(target, buffer);
  return {
    fileId,
    fileName: sanitizePdfFilename(originalName),
    fileSize: buffer.length,
  };
}

let lockChain: Promise<void> = Promise.resolve();
function withLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const run = lockChain.then(fn, fn);
  lockChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function defaultSheetSettings(): SheetSettings {
  return {
    backupEmail: DEFAULT_BACKUP_EMAIL,
    spreadsheetId: DEFAULT_SHEET_ID,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${DEFAULT_SHEET_ID}/edit`,
    sheetName: DEFAULT_SHEET_NAME,
    lastSyncedAt: null,
    webhookUrl: DEFAULT_WEBHOOK_URL,
    lastWebhookAt: null,
    lastWebhookError: null,
    driveFolderId: DEFAULT_DRIVE_FOLDER_ID,
    driveFolderUrl: DEFAULT_DRIVE_FOLDER_URL,
    semesterName: DEFAULT_SEMESTER_NAME,
    semesterOptions: [...SEMESTER_PRESETS],
  };
}

function readStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      adminPinHash: null,
      records: [],
      emails: [],
      lastAutoReminderDate: null,
      sheetSettings: defaultSheetSettings(),
    };
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const defaults = defaultSheetSettings();
    const s = parsed.sheetSettings;
    return {
      adminPinHash: typeof parsed.adminPinHash === 'string' ? parsed.adminPinHash : null,
      records: Array.isArray(parsed.records) ? parsed.records : [],
      emails: Array.isArray(parsed.emails) ? parsed.emails : [],
      lastAutoReminderDate:
        typeof parsed.lastAutoReminderDate === 'string' ? parsed.lastAutoReminderDate : null,
      emailTemplate:
        typeof parsed.emailTemplate === 'string' && parsed.emailTemplate.trim()
          ? parsed.emailTemplate.trim()
          : null,
      sheetSettings: {
        backupEmail:
          typeof s?.backupEmail === 'string' && s.backupEmail.trim()
            ? s.backupEmail.trim()
            : defaults.backupEmail,
        spreadsheetId:
          typeof s?.spreadsheetId === 'string' && s.spreadsheetId.trim()
            ? s.spreadsheetId.trim()
            : defaults.spreadsheetId,
        spreadsheetUrl:
          typeof s?.spreadsheetUrl === 'string' && s.spreadsheetUrl.trim()
            ? s.spreadsheetUrl.trim()
            : defaults.spreadsheetUrl,
        sheetName:
          typeof s?.sheetName === 'string' && s.sheetName.trim()
            ? s.sheetName.trim()
            : defaults.sheetName,
        lastSyncedAt: typeof s?.lastSyncedAt === 'string' ? s.lastSyncedAt : null,
        webhookUrl:
          typeof s?.webhookUrl === 'string' &&
          s.webhookUrl.trim() &&
          s.webhookUrl.trim() !== LEGACY_V1_WEBHOOK_URL
            ? s.webhookUrl.trim()
            : defaults.webhookUrl,
        lastWebhookAt: typeof s?.lastWebhookAt === 'string' ? s.lastWebhookAt : null,
        lastWebhookError:
          typeof s?.webhookUrl === 'string' && s.webhookUrl.trim() === LEGACY_V1_WEBHOOK_URL
            ? null
            : typeof s?.lastWebhookError === 'string'
              ? s.lastWebhookError
              : null,
        driveFolderId:
          typeof s?.driveFolderId === 'string' && /^[a-zA-Z0-9_-]{10,}$/.test(s.driveFolderId.trim())
            ? s.driveFolderId.trim()
            : defaults.driveFolderId,
        driveFolderUrl:
          typeof s?.driveFolderUrl === 'string' && isValidGoogleDriveUrl(s.driveFolderUrl)
            ? s.driveFolderUrl.trim()
            : defaults.driveFolderUrl,
        semesterName:
          typeof s?.semesterName === 'string' && s.semesterName.trim()
            ? s.semesterName.trim()
            : defaults.semesterName,
        semesterOptions: Array.isArray(s?.semesterOptions) && s.semesterOptions.length > 0
          ? normalizeSemesterOptions(s.semesterOptions, defaults.semesterName)
          : [...SEMESTER_PRESETS],
      },
    };
  } catch {
    return {
      adminPinHash: null,
      records: [],
      emails: [],
      lastAutoReminderDate: null,
      sheetSettings: defaultSheetSettings(),
    };
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function getDhakaParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    day: map.day,
    month: map.month,
    year: map.year,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

function formatDhakaDate(date = new Date()): string {
  const p = getDhakaParts(date);
  return `${p.day}/${p.month}/${p.year}`;
}

function formatDhakaTimestamp(date = new Date()): string {
  const p = getDhakaParts(date);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

function formatDhakaIso(date = new Date()): string {
  const p = getDhakaParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(pin, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function timingSafeEqualsText(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

let pinFailCount = 0;
let pinLockedUntil = 0;

function getLockState() {
  const now = Date.now();
  if (pinLockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.ceil((pinLockedUntil - now) / 1000),
    };
  }
  if (pinLockedUntil !== 0 && pinLockedUntil <= now) {
    pinFailCount = 0;
    pinLockedUntil = 0;
  }
  return { locked: false, retryAfterSeconds: 0 };
}

function signToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function parseCookieHeader(header: string | undefined, name: string): string {
  if (!header) return '';
  const parts = header.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return '';
}

function setAdminSessionCookie(res: Response, token: string): void {
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${ADMIN_COOKIE_MAX_AGE_SEC}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearAdminSessionCookie(res: Response): void {
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function getTokenExpiry(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualsText(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now()) {
      return parsed.exp;
    }
    return null;
  } catch {
    return null;
  }
}

function verifyToken(token: string): boolean {
  return getTokenExpiry(token) !== null;
}

function hasValidSameOrigin(req: Request): boolean {
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    return Boolean((fwdHost && originHost === fwdHost) || (host && originHost === host));
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (bearer && bearer !== 'cookie') {
    if (verifyToken(bearer)) {
      next();
      return;
    }
    res.status(401).json({ error: 'Unauthorized. Please log in with your Admin PIN.' });
    return;
  }

  const cookieToken = parseCookieHeader(req.headers.cookie, ADMIN_COOKIE_NAME);
  if (!cookieToken || !verifyToken(cookieToken)) {
    res.status(401).json({ error: 'Unauthorized. Please log in with your Admin PIN.' });
    return;
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!hasValidSameOrigin(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
  }

  next();
}

function getGoogleToken(req: Request): string {
  const raw = req.headers['x-google-token'];
  return typeof raw === 'string' ? raw.trim() : '';
}

function parseSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{10,128})/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{10,128}$/.test(trimmed)) return trimmed;
  return '';
}

function escapeSheetTitle(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

function isValidAppsScriptWebhookUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'script.google.com') return false;
    return /^\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

interface UploadedFileMeta {
  fileUrl?: string;
  fileId?: string;
  fileName?: string;
}

interface WebhookCallResult {
  ok: boolean;
  error?: string;
  version?: number;
  driveError?: string;
  appended?: number;
  updated?: number;
  uploadedFiles?: Record<string, UploadedFileMeta>;
}

async function callAppsScriptWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
  timeoutMs = 25000,
): Promise<WebhookCallResult> {
  if (!isValidAppsScriptWebhookUrl(webhookUrl)) {
    return {
      ok: false,
      error:
        'Webhook URL must start with https://script.google.com/macros/s/ and end with /exec.',
    };
  }
  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await resp.text();
    if (!resp.ok) {
      if (resp.status === 401 || resp.status === 403) {
        return {
          ok: false,
          error: `Google Apps Script returned HTTP ${resp.status} (access denied). Open Apps Script → Deploy → Manage deployments → Edit → set "Who has access" to "Anyone" (not "Only myself" or organization-only) → New version → Deploy.`,
        };
      }
      if (resp.status === 404) {
        return {
          ok: false,
          error:
            'Google Apps Script returned HTTP 404 (not found). Re-deploy the Web App and paste the latest URL ending in /exec.',
        };
      }
      return { ok: false, error: `Google Apps Script returned HTTP ${resp.status}.` };
    }
    try {
      const parsed = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        version?: number;
        driveError?: string;
        appended?: number;
        updated?: number;
        uploadedFiles?: Record<string, UploadedFileMeta>;
      };
      if (parsed.ok === false) {
        return { ok: false, error: parsed.error || 'Apps Script rejected the backup request.' };
      }
      return {
        ok: true,
        version: typeof parsed.version === 'number' ? parsed.version : undefined,
        driveError: typeof parsed.driveError === 'string' ? parsed.driveError : undefined,
        appended: parsed.appended,
        updated: parsed.updated,
        uploadedFiles: parsed.uploadedFiles,
      };
    } catch {
      if (/accounts\.google\.com/i.test(text) || /<html/i.test(text)) {
        return {
          ok: false,
          error:
            'Apps Script returned a Google sign-in or error page. Open Apps Script → Deploy → Manage deployments → Edit → set "Who has access" to "Anyone" → New version → Deploy.',
        };
      }
      return { ok: true };
    }
  } catch (err) {
    console.error('Apps Script webhook error:', err);
    return { ok: false, error: 'Could not reach the Google Apps Script Web App URL.' };
  }
}

function buildWebhookRecordPayload(
  rec: PermissionRecord,
  includePdfBase64: boolean,
): Record<string, unknown> {
  const canonicalPdfName = buildApplicationPdfName(
    rec.studentId,
    rec.semesterName || DEFAULT_SEMESTER_NAME,
  );
  const out: Record<string, unknown> = {
    ...rec,
    applicationFileName: rec.applicationFileId || rec.applicationFileUrl ? canonicalPdfName : rec.applicationFileName || '',
  };
  if (includePdfBase64 && rec.applicationFileId && !rec.applicationFileUrl) {
    const localPath = resolveUploadPath(rec.applicationFileId);
    if (localPath && fs.existsSync(localPath)) {
      try {
        const buf = fs.readFileSync(localPath);
        if (buf.length > 0 && buf.length <= MAX_PDF_BYTES) {
          out.applicationPdfBase64 = buf.toString('base64');
          out.applicationPdfName = canonicalPdfName;
        }
      } catch {
        // ignore read error; still sync metadata row
      }
    }
  }
  return out;
}

async function persistUploadedFiles(
  uploadedFiles: Record<string, UploadedFileMeta> | undefined,
): Promise<void> {
  if (!uploadedFiles || typeof uploadedFiles !== 'object') return;
  const entries = Object.entries(uploadedFiles);
  if (entries.length === 0) return;
  await withLock(() => {
    const store = readStore();
    let changed = false;
    for (const [recId, meta] of entries) {
      const rec = store.records.find((r) => r.id === recId);
      if (!rec || !meta) continue;
      if (meta.fileUrl && isValidGoogleDriveUrl(meta.fileUrl)) {
        rec.applicationFileUrl = meta.fileUrl.trim();
        changed = true;
      }
      if (typeof meta.fileId === 'string' && meta.fileId.trim()) {
        rec.applicationDriveFileId = meta.fileId.trim();
        changed = true;
      }
      if (typeof meta.fileName === 'string' && meta.fileName.trim()) {
        rec.applicationFileName = sanitizePdfFilename(meta.fileName.trim());
        changed = true;
      }
    }
    if (changed) writeStore(store);
  });
}

async function syncRecordsViaWebhook(
  records: PermissionRecord[],
  fallbackTabName?: string,
  options?: { attachMissingPdfs?: boolean },
): Promise<WebhookCallResult> {
  const snapshot = readStore();
  const webhookUrl = snapshot.sheetSettings.webhookUrl || '';
  if (!isValidAppsScriptWebhookUrl(webhookUrl)) {
    return { ok: false, error: 'Auto-backup Web App URL is not configured.' };
  }
  if (records.length === 0) {
    return { ok: true, appended: 0, updated: 0 };
  }
  const driveFolderId = snapshot.sheetSettings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
  const attachPdf = options?.attachMissingPdfs !== false;
  const targetTab = sanitizeSheetTabName(
    fallbackTabName || snapshot.sheetSettings.semesterName,
    snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
  );

  // If multiple records need Drive PDF upload, send them one by one so payloads stay small and reliable
  const needsPdfUpload = attachPdf
    ? records.filter((r) => Boolean(r.applicationFileId && !r.applicationFileUrl))
    : [];
  const otherRecords = attachPdf
    ? records.filter((r) => !(r.applicationFileId && !r.applicationFileUrl))
    : records;

  let totalAppended = 0;
  let totalUpdated = 0;
  let lastError: string | undefined;
  let driveWarning: string | undefined;

  for (const rec of needsPdfUpload) {
    const payloadRec = buildWebhookRecordPayload(rec, true);
    const hasPdf = typeof payloadRec.applicationPdfBase64 === 'string';
    const hookRes = await callAppsScriptWebhook(
      webhookUrl,
      {
        action: 'upsert',
        spreadsheetId: snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
        driveFolderId,
        sheetName: sanitizeSheetTabName(rec.semesterName, targetTab),
        semesterTabMode: true,
        headers: HEADERS,
        records: [payloadRec],
      },
      hasPdf ? 45000 : 25000,
    );
    if (!hookRes.ok) {
      lastError = hookRes.error || 'Auto-backup sync to Google Sheet failed.';
      break;
    }
    totalAppended += hookRes.appended ?? 0;
    totalUpdated += hookRes.updated ?? 0;
    await persistUploadedFiles(hookRes.uploadedFiles);

    if (hookRes.version !== undefined && hookRes.version < 3) {
      driveWarning =
        'Your deployed Google Apps Script is an older version. Open Google Sheets → Show Setup Script, replace all old code, and deploy a New version so PDFs upload to semester folders and column O becomes a clickable link.';
    } else if (hookRes.driveError) {
      driveWarning = `Google Drive PDF upload error: ${hookRes.driveError}`;
    } else if (hasPdf && !hookRes.uploadedFiles?.[rec.id]?.fileUrl) {
      driveWarning =
        hookRes.version === undefined
          ? 'Your deployed Google Apps Script is an older version (v1) without Drive PDF upload or column O hyperlinks. Open Google Sheets → Show Setup Script, paste the latest code, and click Deploy → Manage deployments → Edit → New version → Deploy.'
          : 'PDF was sent to Apps Script but no Google Drive link was returned. Verify the Drive folder is shared with Editor access to deanoffice-fsit@daffodilvarsity.edu.bd and re-deploy a New version.';
    }

    const syncedAt = formatDhakaTimestamp();
    await withLock(() => {
      const store = readStore();
      const found = store.records.find((r) => r.id === rec.id);
      if (found) found.sheetSynced = true;
      store.sheetSettings.lastWebhookAt = syncedAt;
      store.sheetSettings.lastSyncedAt = syncedAt;
      store.sheetSettings.lastWebhookError = driveWarning || null;
      writeStore(store);
    });
  }

  if (!lastError && otherRecords.length > 0) {
    const payloadRecords = otherRecords.map((r) => buildWebhookRecordPayload(r, false));
    const hookRes = await callAppsScriptWebhook(webhookUrl, {
      action: 'upsert',
      spreadsheetId: snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
      driveFolderId,
      sheetName: targetTab,
      semesterTabMode: true,
      headers: HEADERS,
      records: payloadRecords,
    });
    if (!hookRes.ok) {
      lastError = hookRes.error || 'Auto-backup sync to Google Sheet failed.';
    } else {
      totalAppended += hookRes.appended ?? 0;
      totalUpdated += hookRes.updated ?? 0;
      await persistUploadedFiles(hookRes.uploadedFiles);
      if (hookRes.version === undefined || hookRes.version < 3) {
        driveWarning =
          driveWarning ||
          'Your deployed Google Apps Script is an older version (v1) without Drive PDF folders or column O hyperlinks. Open Google Sheets → Show Setup Script, replace all old code, and deploy a New version.';
      } else if (hookRes.driveError) {
        driveWarning = driveWarning || `Google Drive PDF error: ${hookRes.driveError}`;
      }
      const syncedAt = formatDhakaTimestamp();
      const syncedIds = new Set(otherRecords.map((r) => r.id));
      await withLock(() => {
        const store = readStore();
        for (const r of store.records) {
          if (syncedIds.has(r.id)) r.sheetSynced = true;
        }
        store.sheetSettings.lastWebhookAt = syncedAt;
        store.sheetSettings.lastSyncedAt = syncedAt;
        store.sheetSettings.lastWebhookError = driveWarning || null;
        writeStore(store);
      });
    }
  }

  if (lastError) {
    console.error('[GoogleSheet AutoBackup]', lastError);
    await withLock(() => {
      const store = readStore();
      store.sheetSettings.lastWebhookError = lastError || 'Auto-backup sync failed.';
      writeStore(store);
    });
    return { ok: false, error: lastError, appended: totalAppended, updated: totalUpdated };
  }

  return {
    ok: true,
    driveError: driveWarning,
    appended: totalAppended,
    updated: totalUpdated,
  };
}

async function syncRecordsDirectToSheetsApi(
  googleToken: string,
  spreadsheetId: string,
  records: PermissionRecord[],
  fallbackTab: string,
): Promise<{ ok: boolean; error?: string; authExpired?: boolean }> {
  if (!googleToken || !spreadsheetId || records.length === 0) {
    return { ok: false, error: 'Missing Google sign-in token or spreadsheet ID.' };
  }
  const byTab = new Map<string, PermissionRecord[]>();
  for (const rec of records) {
    const tab = sanitizeSheetTabName(rec.semesterName || fallbackTab, fallbackTab);
    const list = byTab.get(tab) || [];
    list.push(rec);
    byTab.set(tab, list);
  }
  const metaResp = await googleSheetsFetch(
    googleToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
  );
  if (!metaResp.ok) {
    return {
      ok: false,
      authExpired: metaResp.status === 401,
      error: getGoogleErrorMessage(metaResp.data, 'Could not access Google Sheet.'),
    };
  }
  const existingTitles = new Set<string>(
    Array.isArray(metaResp.data.sheets)
      ? (metaResp.data.sheets as Array<{ properties?: { title?: string } }>).map((s) =>
          String(s.properties?.title || ''),
        )
      : [],
  );
  const toCreate = [...byTab.keys()].filter((t) => !existingTitles.has(t));
  if (toCreate.length > 0) {
    const addResp = await googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: toCreate.map((title) => ({
            addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
          })),
        }),
      },
    );
    if (!addResp.ok) {
      return {
        ok: false,
        authExpired: addResp.status === 401,
        error: getGoogleErrorMessage(addResp.data, 'Could not create semester tab.'),
      };
    }
  }

  for (const [tabName, tabRecords] of byTab.entries()) {
    const readRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A1:O`);
    const existingResp = await googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}?valueRenderOption=FORMULA`,
    );
    if (!existingResp.ok) {
      return {
        ok: false,
        authExpired: existingResp.status === 401,
        error: getGoogleErrorMessage(existingResp.data, `Could not read tab "${tabName}".`),
      };
    }
    const existingRows = Array.isArray(existingResp.data.values)
      ? (existingResp.data.values as string[][])
      : [];
    const headerRow = existingRows[0] || [];
    if (headerRow.length < HEADERS.length || headerRow[14] !== 'Application PDF') {
      const hdrRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A1:O1`);
      await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${hdrRange}?valueInputOption=USER_ENTERED`,
        { method: 'PUT', body: JSON.stringify({ values: [HEADERS] }) },
      );
    }

    const rowIndexByKey = new Map<string, number>();
    const rowIndexByStudentId = new Map<string, number[]>();
    const existingPdfByRow = new Map<number, string>();
    for (let i = 1; i < existingRows.length; i++) {
      const row = existingRows[i] || [];
      const rowNum = i + 1;
      const pdate = String(row[1] || '').trim();
      const sid = String(row[2] || '').trim().toUpperCase();
      if (pdate && sid) rowIndexByKey.set(`${pdate}|${sid}`, rowNum);
      if (sid) {
        const list = rowIndexByStudentId.get(sid) || [];
        list.push(rowNum);
        rowIndexByStudentId.set(sid, list);
      }
      const pdfVal = String(row[14] || '').trim();
      if (pdfVal) existingPdfByRow.set(rowNum, pdfVal);
    }

    const updates: Array<{ range: string; values: string[][] }> = [];
    const appends: string[][] = [];
    for (const rec of tabRecords) {
      const sid = rec.studentId.toUpperCase();
      const exactRow = rowIndexByKey.get(`${rec.pdate}|${sid}`);
      const sidMatches = rowIndexByStudentId.get(sid) || [];
      const targetRow = exactRow || (sidMatches.length === 1 ? sidMatches[0] : undefined);
      const rowValues = recordToSheetRow(rec);
      if (targetRow) {
        const existingDriveUrl = extractDriveUrlFromCell(existingPdfByRow.get(targetRow) || '');
        if (!rec.applicationFileUrl && existingDriveUrl) {
          const safeUrl = existingDriveUrl.replace(/"/g, '%22');
          const safeLabel = buildSheetPdfLinkLabel(
            rec.studentId,
            rec.semesterName || DEFAULT_SEMESTER_NAME,
          )
            .replace(/[\r\n\0-\x1f\x7f]/g, ' ')
            .replace(/"/g, '""')
            .trim();
          rowValues[14] = `=HYPERLINK("${safeUrl}","${safeLabel}")`;
        }
        updates.push({
          range: `${escapeSheetTitle(tabName)}!A${targetRow}:O${targetRow}`,
          values: [rowValues],
        });
      } else {
        appends.push(rowValues);
      }
    }

    if (updates.length > 0) {
      const batchResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }),
        },
      );
      if (!batchResp.ok) {
        return {
          ok: false,
          authExpired: batchResp.status === 401,
          error: getGoogleErrorMessage(batchResp.data, `Failed to update tab "${tabName}".`),
        };
      }
    }
    if (appends.length > 0) {
      const appendRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A:O`);
      const appendResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
        { method: 'POST', body: JSON.stringify({ values: appends }) },
      );
      if (!appendResp.ok) {
        return {
          ok: false,
          authExpired: appendResp.status === 401,
          error: getGoogleErrorMessage(appendResp.data, `Failed to append to tab "${tabName}".`),
        };
      }
    }
  }

  const syncedAt = formatDhakaTimestamp();
  const syncedIds = new Set(records.map((r) => r.id));
  await withLock(() => {
    const store = readStore();
    for (const r of store.records) {
      if (syncedIds.has(r.id)) r.sheetSynced = true;
    }
    store.sheetSettings.lastSyncedAt = syncedAt;
    writeStore(store);
  });
  return { ok: true };
}

async function deleteRecordFromSheetsApi(
  googleToken: string,
  spreadsheetId: string,
  record: PermissionRecord,
  fallbackTab: string,
): Promise<{ ok: boolean; deleted: boolean; error?: string; authExpired?: boolean }> {
  if (!googleToken || !spreadsheetId) {
    return { ok: false, deleted: false, error: 'Missing Google sign-in token or spreadsheet ID.' };
  }
  const tabName = sanitizeSheetTabName(record.semesterName || fallbackTab, fallbackTab);
  const metaResp = await googleSheetsFetch(
    googleToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
  );
  if (!metaResp.ok) {
    return {
      ok: false,
      deleted: false,
      authExpired: metaResp.status === 401,
      error: getGoogleErrorMessage(metaResp.data, 'Could not access Google Sheet.'),
    };
  }
  const sheets = Array.isArray(metaResp.data.sheets)
    ? (metaResp.data.sheets as Array<{ properties?: { sheetId?: number; title?: string } }>)
    : [];
  const targetSheet = sheets.find((s) => String(s.properties?.title || '') === tabName);
  const sheetId = targetSheet?.properties?.sheetId;
  if (typeof sheetId !== 'number') {
    return { ok: true, deleted: false };
  }

  const readRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A2:O`);
  const existingResp = await googleSheetsFetch(
    googleToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}?valueRenderOption=FORMATTED_VALUE`,
  );
  if (!existingResp.ok) {
    return {
      ok: false,
      deleted: false,
      authExpired: existingResp.status === 401,
      error: getGoogleErrorMessage(existingResp.data, `Could not read tab "${tabName}".`),
    };
  }
  const rows = Array.isArray(existingResp.data.values)
    ? (existingResp.data.values as string[][])
    : [];
  const targetSid = record.studentId.trim().toUpperCase();
  const targetDate = record.pdate.trim();
  const targetEmail = record.email.trim().toLowerCase();

  let matchIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const rDate = String(row[1] || '').trim();
    const rSid = String(row[2] || '').trim().toUpperCase();
    const rEmail = String(row[8] || '').trim().toLowerCase();
    if (rDate === targetDate && rSid === targetSid && (!targetEmail || rEmail === targetEmail)) {
      matchIndex = i;
      break;
    }
  }
  if (matchIndex === -1) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || [];
      if (String(row[1] || '').trim() === targetDate && String(row[2] || '').trim().toUpperCase() === targetSid) {
        matchIndex = i;
        break;
      }
    }
  }
  if (matchIndex === -1) {
    return { ok: true, deleted: false };
  }

  const rowNumberZeroBased = matchIndex + 1; // +1 for header row A1
  const delResp = await googleSheetsFetch(
    googleToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowNumberZeroBased,
                endIndex: rowNumberZeroBased + 1,
              },
            },
          },
        ],
      }),
    },
  );
  if (!delResp.ok) {
    return {
      ok: false,
      deleted: false,
      authExpired: delResp.status === 401,
      error: getGoogleErrorMessage(delResp.data, 'Could not remove row from Google Sheet.'),
    };
  }
  return { ok: true, deleted: true };
}

interface RawSheetRowEntry {
  tabName: string;
  values: string[];
  pdfFormula?: string;
}

async function mergeSheetRowsIntoStore(
  entries: RawSheetRowEntry[],
  meta?: { spreadsheetId?: string; sheetName?: string },
): Promise<{ imported: number; updated: number; totalRecords: number; lastSyncedAt: string }> {
  return withLock(() => {
    const store = readStore();
    let imported = 0;
    let updated = 0;

    for (const entry of entries) {
      const row = entry.values || [];
      const pdate = String(row[1] || '').trim();
      const studentId = String(row[2] || '').trim().toUpperCase();
      if (!pdate || !studentId) continue;
      const deletedSet = new Set(Array.isArray(store.deletedKeys) ? store.deletedKeys : []);
      if (deletedSet.has(`${pdate}|${studentId}`)) continue;

      const deptRaw = String(row[3] || '').trim() as DeptCode;
      const dept: DeptCode = DEPTS.includes(deptRaw) ? deptRaw : 'CSE';
      const statusRaw = String(row[9] || '').trim();
      const parsedStatus: PermissionRecord['status'] =
        statusRaw === 'Approved' ? 'Approved' : statusRaw === 'Rejected' ? 'Rejected' : 'Pending';
      const payRaw = String(row[11] || '').trim();
      const semesterFromRow = String(row[13] || '').trim();
      const fallbackSem =
        entry.tabName && entry.tabName !== DEFAULT_SHEET_NAME
          ? entry.tabName.replace(/\(([^)]+)\)/g, '[$1]')
          : '';
      const resolvedSemester = semesterFromRow || fallbackSem;

      const formulaCell = String(entry.pdfFormula || '').trim();
      const displayPdfCell = String(row[14] || '').trim();
      const extractedUrl =
        extractDriveUrlFromCell(formulaCell) || extractDriveUrlFromCell(displayPdfCell);
      const extractedDriveFileId = extractDriveFileIdFromUrl(extractedUrl);
      const extractedLabel =
        extractHyperlinkLabelFromCell(formulaCell) ||
        (!isValidGoogleDriveUrl(displayPdfCell) ? displayPdfCell : '');
      const normalizedFileName = extractedLabel
        ? sanitizePdfFilename(
            extractedLabel.toLowerCase().endsWith('.pdf')
              ? extractedLabel
              : `${extractedLabel}.pdf`,
          )
        : '';

      const sidMatches = store.records.filter(
        (r) => r.studentId.toUpperCase() === studentId,
      );
      const hasMultipleDatesInSheet = entries.some((e) => {
        const er = e.values || [];
        return (
          String(er[2] || '').trim().toUpperCase() === studentId &&
          String(er[1] || '').trim() !== pdate
        );
      });
      const existing =
        store.records.find(
          (r) => r.pdate === pdate && r.studentId.toUpperCase() === studentId,
        ) || (sidMatches.length === 1 && !hasMultipleDatesInSheet ? sidMatches[0] : undefined);

      if (existing) {
        if (extractedUrl && !existing.applicationFileUrl) {
          existing.applicationFileUrl = extractedUrl;
        }
        if (extractedDriveFileId && !existing.applicationDriveFileId) {
          existing.applicationDriveFileId = extractedDriveFileId;
        }
        if (normalizedFileName && !existing.applicationFileName) {
          existing.applicationFileName = normalizedFileName;
        }
        if (existing.sheetSynced) {
          existing.timestamp = String(row[0] || existing.timestamp).trim();
          existing.pdate = pdate || existing.pdate;
          existing.dept = dept;
          existing.phone = String(row[4] || existing.phone).trim();
          existing.guardian = String(row[5] || existing.guardian).trim();
          existing.due = String(row[6] || existing.due).trim();
          existing.dueDate = String(row[7] || existing.dueDate).trim();
          existing.email = String(row[8] || existing.email).trim().toLowerCase();
          existing.status = parsedStatus;
          existing.approved = String(row[10] || '').trim();
          existing.pay = payRaw === 'Paid' ? 'Paid' : 'Due';
          existing.remind = String(row[12] || '').trim();
          if (resolvedSemester) existing.semesterName = resolvedSemester;
          if (extractedUrl) existing.applicationFileUrl = extractedUrl;
          if (extractedDriveFileId) existing.applicationDriveFileId = extractedDriveFileId;
          if (normalizedFileName) existing.applicationFileName = normalizedFileName;
          updated += 1;
        }
      } else {
        const nextRow =
          store.records.reduce((max, r) => (r.row > max ? r.row : max), 1) + 1;
        store.records.push({
          id: crypto.randomUUID(),
          row: nextRow,
          timestamp: String(row[0] || formatDhakaTimestamp()).trim(),
          pdate,
          studentId,
          dept,
          phone: String(row[4] || '').trim(),
          guardian: String(row[5] || '').trim(),
          due: String(row[6] || '0').trim(),
          dueDate: String(row[7] || '').trim(),
          email: String(row[8] || '').trim().toLowerCase(),
          status: parsedStatus,
          approved: String(row[10] || '').trim(),
          pay: payRaw === 'Paid' ? 'Paid' : 'Due',
          remind: String(row[12] || '').trim(),
          semesterName: resolvedSemester,
          ...(extractedUrl ? { applicationFileUrl: extractedUrl } : {}),
          ...(extractedDriveFileId ? { applicationDriveFileId: extractedDriveFileId } : {}),
          ...(normalizedFileName ? { applicationFileName: normalizedFileName } : {}),
          sheetSynced: true,
        });
        imported += 1;
      }
    }

    const syncedAt = formatDhakaTimestamp();
    store.sheetSettings = {
      ...store.sheetSettings,
      ...(meta?.spreadsheetId
        ? {
            spreadsheetId: meta.spreadsheetId,
            spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`,
          }
        : {}),
      ...(meta?.sheetName ? { sheetName: meta.sheetName } : {}),
      lastSyncedAt: syncedAt,
    };
    writeStore(store);
    return { imported, updated, totalRecords: store.records.length, lastSyncedAt: syncedAt };
  });
}

async function importAllTabsFromSheetsApi(
  googleToken: string,
  spreadsheetId: string,
  preferredTab?: string,
): Promise<{
  ok: boolean;
  imported: number;
  updated: number;
  totalRecords: number;
  tabsRead: string[];
  lastSyncedAt?: string;
  error?: string;
  status?: number;
  authExpired?: boolean;
}> {
  const metaResp = await googleSheetsFetch(
    googleToken,
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
  );
  if (!metaResp.ok) {
    return {
      ok: false,
      imported: 0,
      updated: 0,
      totalRecords: readStore().records.length,
      tabsRead: [],
      status: metaResp.status,
      authExpired: metaResp.status === 401,
      error: getGoogleErrorMessage(metaResp.data, 'Unable to read tabs from Google Sheet.'),
    };
  }
  const sheetList = Array.isArray(metaResp.data.sheets)
    ? (metaResp.data.sheets as Array<{ properties?: { title?: string } }>)
    : [];
  const tabNames = sheetList
    .map((s) => String(s?.properties?.title || '').trim())
    .filter(Boolean);
  if (tabNames.length === 0) {
    return {
      ok: true,
      imported: 0,
      updated: 0,
      totalRecords: readStore().records.length,
      tabsRead: [],
    };
  }

  const displayRanges = tabNames
    .map((t) => `ranges=${encodeURIComponent(`${escapeSheetTitle(t)}!A2:O`)}`)
    .join('&');
  const formulaRanges = tabNames
    .map((t) => `ranges=${encodeURIComponent(`${escapeSheetTitle(t)}!O2:O`)}`)
    .join('&');

  const [displayResp, formulaResp] = await Promise.all([
    googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${displayRanges}&valueRenderOption=FORMATTED_VALUE`,
    ),
    googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${formulaRanges}&valueRenderOption=FORMULA`,
    ),
  ]);

  if (!displayResp.ok) {
    return {
      ok: false,
      imported: 0,
      updated: 0,
      totalRecords: readStore().records.length,
      tabsRead: tabNames,
      status: displayResp.status,
      authExpired: displayResp.status === 401,
      error: getGoogleErrorMessage(displayResp.data, 'Unable to read rows from Google Sheet.'),
    };
  }

  const displayRangesData = Array.isArray(displayResp.data.valueRanges)
    ? (displayResp.data.valueRanges as Array<{ values?: string[][] }>)
    : [];
  const formulaRangesData =
    formulaResp.ok && Array.isArray(formulaResp.data.valueRanges)
      ? (formulaResp.data.valueRanges as Array<{ values?: string[][] }>)
      : [];

  const entries: RawSheetRowEntry[] = [];
  for (let t = 0; t < tabNames.length; t++) {
    const tab = tabNames[t];
    const dRows = Array.isArray(displayRangesData[t]?.values)
      ? displayRangesData[t]!.values!
      : [];
    const fRows = Array.isArray(formulaRangesData[t]?.values)
      ? formulaRangesData[t]!.values!
      : [];
    for (let i = 0; i < dRows.length; i++) {
      const vals = Array.isArray(dRows[i]) ? dRows[i].map((v) => String(v ?? '')) : [];
      const fCell = fRows[i] && fRows[i][0] != null ? String(fRows[i][0]) : '';
      entries.push({ tabName: tab, values: vals, pdfFormula: fCell });
    }
  }

  const summary = await mergeSheetRowsIntoStore(entries, {
    spreadsheetId,
    ...(preferredTab ? { sheetName: preferredTab } : {}),
  });

  return {
    ok: true,
    ...summary,
    tabsRead: tabNames,
  };
}

async function pullRecordsViaWebhook(): Promise<{
  supported: boolean;
  ok: boolean;
  imported: number;
  updated: number;
  totalRecords: number;
  tabsRead: string[];
}> {
  const snapshot = readStore();
  const webhookUrl = snapshot.sheetSettings.webhookUrl || '';
  if (!isValidAppsScriptWebhookUrl(webhookUrl)) {
    return {
      supported: false,
      ok: false,
      imported: 0,
      updated: 0,
      totalRecords: snapshot.records.length,
      tabsRead: [],
    };
  }
  try {
    const resp = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'list',
        spreadsheetId: snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
      }),
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
    if (!resp.ok) {
      return {
        supported: false,
        ok: false,
        imported: 0,
        updated: 0,
        totalRecords: snapshot.records.length,
        tabsRead: [],
      };
    }
    const parsed = (await resp.json()) as {
      ok?: boolean;
      tabs?: string[];
      rows?: Array<{ tabName?: string; values?: string[]; pdfFormula?: string }>;
    };
    if (!parsed?.ok || !Array.isArray(parsed.rows)) {
      return {
        supported: false,
        ok: false,
        imported: 0,
        updated: 0,
        totalRecords: snapshot.records.length,
        tabsRead: [],
      };
    }
    const entries: RawSheetRowEntry[] = parsed.rows.map((r) => ({
      tabName: String(r?.tabName || ''),
      values: Array.isArray(r?.values) ? r.values.map((v) => String(v ?? '')) : [],
      pdfFormula: typeof r?.pdfFormula === 'string' ? r.pdfFormula : '',
    }));
    const summary = await mergeSheetRowsIntoStore(entries);
    return {
      supported: true,
      ok: true,
      ...summary,
      tabsRead: Array.isArray(parsed.tabs) ? parsed.tabs : [],
    };
  } catch {
    return {
      supported: false,
      ok: false,
      imported: 0,
      updated: 0,
      totalRecords: snapshot.records.length,
      tabsRead: [],
    };
  }
}

async function googleSheetsFetch(
  googleToken: string,
  url: string,
  init: RequestInit = {},
): Promise<{ status: number; ok: boolean; data: Record<string, unknown> }> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${googleToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { status: resp.status, ok: resp.ok, data };
}

function getGoogleErrorMessage(data: Record<string, unknown>, fallback: string): string {
  const errObj = data.error as { message?: string } | undefined;
  return errObj?.message || fallback;
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeBase64Mime(value: string): string {
  const b64 = Buffer.from(value, 'utf8').toString('base64');
  return b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

function formatEmailAsDocumentHtml(plainText: string): string {
  const normalized = plainText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((block) => {
      const inner = escapeHtmlText(block).replace(/\n/g, '<br />');
      return `<p style="margin:0 0 14px 0;padding:0;line-height:1.55;">${inner}</p>`;
    })
    .join('\n');

  return (
    `<!DOCTYPE html><html><head><meta charset="UTF-8" /></head>` +
    `<body style="margin:0;padding:16px 0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111827;">` +
    `<div style="max-width:640px;margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#111827;">` +
    paragraphs +
    `</div></body></html>`
  );
}

async function sendViaGmailApi(
  googleToken: string,
  to: string,
  subject: string,
  text: string,
  options?: { replyTo?: string; bcc?: string },
): Promise<{ sent: boolean; authExpired?: boolean; error?: string }> {
  if (!googleToken) {
    return { sent: false };
  }
  const cleanTo = to.replace(/[\r\n]+/g, ' ').trim();
  const cleanSubject = subject.replace(/[\r\n]+/g, ' ').trim();
  const cleanReplyTo = options?.replyTo?.replace(/[\r\n]+/g, ' ').trim() || '';
  const cleanBcc = options?.bcc?.replace(/[\r\n]+/g, ' ').trim() || '';
  const encodedSubject = `=?UTF-8?B?${Buffer.from(cleanSubject, 'utf8').toString('base64')}?=`;
  const boundary = `fsit_diu_${crypto.randomBytes(12).toString('hex')}`;
  const htmlBody = formatEmailAsDocumentHtml(text);

  const mimeLines = [
    `To: ${cleanTo}`,
    ...(cleanReplyTo ? [`Reply-To: ${cleanReplyTo}`] : []),
    ...(cleanBcc && cleanBcc.toLowerCase() !== cleanTo.toLowerCase() ? [`Bcc: ${cleanBcc}`] : []),
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Mime(text.replace(/\r?\n/g, '\r\n')),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Mime(htmlBody),
    '',
    `--${boundary}--`,
  ];
  const mime = mimeLines.join('\r\n');
  const raw = Buffer.from(mime, 'utf8').toString('base64url');

  try {
    const resp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${googleToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
    if (resp.status === 401) {
      return { sent: false, authExpired: true, error: 'Google session expired.' };
    }
    if (!resp.ok) {
      let data: Record<string, unknown> = {};
      try {
        data = (await resp.json()) as Record<string, unknown>;
      } catch {
        data = {};
      }
      return {
        sent: false,
        error: getGoogleErrorMessage(data, 'Gmail API rejected message.'),
      };
    }
    return { sent: true };
  } catch (err) {
    console.error('Gmail API send failed:', err);
    return { sent: false, error: 'Network error calling Gmail API.' };
  }
}

function recordEmail(
  store: StoreData,
  entry: Omit<EmailLogEntry, 'id' | 'sentAt'>,
): EmailLogEntry {
  const log: EmailLogEntry = {
    id: crypto.randomUUID(),
    sentAt: formatDhakaTimestamp(),
    deliveryStatus: 'logged',
    ...entry,
  };
  store.emails.unshift(log);
  if (store.emails.length > 500) {
    store.emails = store.emails.slice(0, 500);
  }
  return log;
}

function executeReminders(
  store: StoreData,
): { sent: number; overdue: string[]; updatedIds: string[] } {
  const todayIso = formatDhakaIso();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  let sent = 0;
  const overdue: string[] = [];
  const updatedIds: string[] = [];

  for (const rec of store.records) {
    const pay = rec.pay || 'Due';
    if (
      pay === 'Paid' ||
      !rec.email ||
      !/^\d{4}-\d{2}-\d{2}$/.test(rec.dueDate) ||
      rec.dueDate >= todayIso
    ) {
      continue;
    }
    if (rec.remind && /^\d{4}-\d{2}-\d{2}$/.test(rec.remind)) {
      const lastRMs = new Date(`${rec.remind}T00:00:00Z`).getTime();
      if ((todayMs - lastRMs) / 86400000 < REMIND_EVERY_DAYS) {
        continue;
      }
    }

    recordEmail(store, {
      to: rec.email,
      subject: buildStudentPaymentEmailSubject('reminder', {
        studentId: rec.studentId,
        due: rec.due,
      }),
      body: buildStudentPaymentEmailBody({
        studentId: rec.studentId,
        due: rec.due,
        dueDate: rec.dueDate,
        template: store.emailTemplate,
      }),
      kind: 'reminder',
      studentId: rec.studentId,
    });

    rec.remind = todayIso;
    rec.sheetSynced = false;
    updatedIds.push(rec.id);
    overdue.push(`${rec.studentId} (${rec.due} BDT, due ${rec.dueDate})`);
    sent += 1;
  }

  if (sent > 0) {
    const adminRecipient =
      store.sheetSettings.backupEmail || process.env.ADMIN_EMAIL?.trim() || DEFAULT_BACKUP_EMAIL;
    recordEmail(store, {
      to: adminRecipient,
      subject: `Exam permission: ${sent} reminder(s) sent`,
      body:
        `Backup Office Email: ${adminRecipient}\n` +
        `Google Sheet: ${store.sheetSettings.spreadsheetUrl}\n\n` +
        `Reminders sent today (${todayIso}) to:\n\n${overdue.join('\n')}`,
      kind: 'summary',
    });
  }

  store.lastAutoReminderDate = todayIso;
  return { sent, overdue, updatedIds };
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function recordToSheetRow(r: PermissionRecord): string[] {
  return [
    r.timestamp,
    r.pdate,
    r.studentId,
    r.dept,
    r.phone,
    r.guardian,
    r.due,
    r.dueDate,
    r.email,
    r.status,
    r.approved,
    r.pay,
    r.remind,
    r.semesterName || '',
    buildSheetPdfHyperlinkCell(r),
  ];
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const defaultJson = express.json({ limit: '1mb' });
  const submitJson = express.json({ limit: '4mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/submit' && req.method === 'POST') {
      submitJson(req, res, (err) => {
        if (err) {
          res.status(413).json({
            error: 'Approved Student Application PDF is too large. Maximum size is 2 MB.',
          });
          return;
        }
        next();
      });
      return;
    }
    defaultJson(req, res, next);
  });

  app.get('/api/meta', (_req, res) => {
    const store = readStore();
    const activeSemester = store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME;
    const semesterOptions = normalizeSemesterOptions(
      store.sheetSettings.semesterOptions,
      activeSemester,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      todayDisplay: formatDhakaDate(),
      todayIso: formatDhakaIso(),
      depts: DEPTS,
      remindEveryDays: REMIND_EVERY_DAYS,
      backupEmail: store.sheetSettings.backupEmail,
      semesterName: activeSemester,
      semesterOptions,
      autoBackupActive: isValidAppsScriptWebhookUrl(store.sheetSettings.webhookUrl || ''),
    });
  });

  app.post('/api/submit', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const clean = (v: unknown) =>
      typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';

    const studentId = clean(body.id).toUpperCase();
    const dept = clean(body.dept) as DeptCode;
    const phone = clean(body.phone);
    const guardian = clean(body.guardian);
    const email = clean(body.email).toLowerCase();
    const due = clean(body.due);
    const dueDate = clean(body.dueDate);
    const agree = body.agree === true;

    if (!studentId || !dept || !phone || !guardian || !due || !dueDate || !email) {
      res.status(400).json({ error: 'Please fill in all fields.' });
      return;
    }
    if (!agree) {
      res.status(400).json({ error: 'Please tick the commitment box.' });
      return;
    }
    if (!DEPTS.includes(dept)) {
      res.status(400).json({ error: 'Please select a valid department.' });
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (!/^[0-9+\- ]{10,16}$/.test(phone) || !/^[0-9+\- ]{10,16}$/.test(guardian)) {
      res.status(400).json({ error: 'Enter valid phone numbers.' });
      return;
    }
    if (Number.isNaN(Number(due)) || Number(due) < 0) {
      res.status(400).json({ error: 'Due amount must be a number.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Enter a valid due payment date.' });
      return;
    }

    let savedPdf: { fileId: string; fileName: string; fileSize: number } | null = null;
    if (typeof body.applicationPdfBase64 !== 'string' || !body.applicationPdfBase64.trim()) {
      res.status(400).json({
        error: 'Please upload your Approved Student Application (PDF, max 2 MB).',
      });
      return;
    }
    try {
      savedPdf = saveValidatedPdfBase64(body.applicationPdfBase64, body.applicationPdfName);
    } catch (pdfErr) {
      const msg = pdfErr instanceof Error ? pdfErr.message : 'Invalid PDF file.';
      res.status(400).json({ error: msg });
      return;
    }

    try {
      const result = await withLock(() => {
        const store = readStore();
        const today = formatDhakaDate();
        const activeSemesterLabel = store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME;
        const activeSemesterKey = activeSemesterLabel.trim().toLowerCase();
        const exactSameSemDuplicate = store.records.find((r) => {
          if (r.status === 'Rejected') return false;
          const rSem = (r.semesterName || DEFAULT_SEMESTER_NAME).trim().toLowerCase();
          if (rSem !== activeSemesterKey) return false;
          return (
            r.studentId.trim().toUpperCase() === studentId &&
            r.email.trim().toLowerCase() === email &&
            r.dept === dept
          );
        });
        if (exactSameSemDuplicate) {
          throw new Error(
            `Duplicate submission: Student ID ${studentId} (${dept}, ${email}) has already submitted for "${activeSemesterLabel}".`,
          );
        }
        const sameIdSameSem = store.records.find((r) => {
          if (r.status === 'Rejected') return false;
          const rSem = (r.semesterName || DEFAULT_SEMESTER_NAME).trim().toLowerCase();
          if (rSem !== activeSemesterKey) return false;
          return r.studentId.trim().toUpperCase() === studentId;
        });
        if (sameIdSameSem) {
          throw new Error(
            `Student ID ${studentId} already has an active submission (${sameIdSameSem.dept}, ${sameIdSameSem.email}) for "${activeSemesterLabel}".`,
          );
        }
        const sameEmailDeptSameSem = store.records.find((r) => {
          if (r.status === 'Rejected') return false;
          const rSem = (r.semesterName || DEFAULT_SEMESTER_NAME).trim().toLowerCase();
          if (rSem !== activeSemesterKey) return false;
          return r.email.trim().toLowerCase() === email && r.dept === dept;
        });
        if (sameEmailDeptSameSem) {
          throw new Error(
            `Email ${email} (${dept}) already has an active submission under Student ID ${sameEmailDeptSameSem.studentId} for "${activeSemesterLabel}".`,
          );
        }
        if (Array.isArray(store.deletedKeys) && store.deletedKeys.includes(`${today}|${studentId}`)) {
          store.deletedKeys = store.deletedKeys.filter((k) => k !== `${today}|${studentId}`);
        }
        const nextRow =
          store.records.reduce((max, r) => (r.row > max ? r.row : max), 1) + 1;
        const record: PermissionRecord = {
          id: crypto.randomUUID(),
          row: nextRow,
          timestamp: formatDhakaTimestamp(),
          pdate: today,
          studentId,
          dept,
          phone,
          guardian,
          due,
          dueDate,
          email,
          status: 'Pending',
          approved: '',
          pay: 'Due',
          remind: '',
          semesterName: store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME,
          ...(savedPdf
            ? {
                applicationFileId: savedPdf.fileId,
                applicationFileName: buildApplicationPdfName(
                  studentId,
                  store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME,
                ),
                applicationFileSize: savedPdf.fileSize,
              }
            : {}),
          sheetSynced: false,
        };
        store.records.push(record);
        writeStore(store);
        return {
          ok: true,
          id: studentId,
          date: today,
          semesterName: record.semesterName,
          applicationFileName: record.applicationFileName,
          record,
          webhookUrl: store.sheetSettings.webhookUrl || '',
          sheetName: sanitizeSheetTabName(
            record.semesterName,
            store.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
          ),
          spreadsheetId: store.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
        };
      });

      let backedUpToSheet = false;
      if (isValidAppsScriptWebhookUrl(result.webhookUrl)) {
        const hookRes = await syncRecordsViaWebhook([result.record], result.sheetName);
        backedUpToSheet = hookRes.ok;
      }

      res.status(201).json({
        ok: true,
        id: result.id,
        date: result.date,
        semesterName: result.semesterName,
        applicationFileName: result.applicationFileName,
        backedUpToSheet,
      });
    } catch (err) {
      if (savedPdf) {
        const orphan = resolveUploadPath(savedPdf.fileId);
        if (orphan && fs.existsSync(orphan)) {
          try {
            fs.unlinkSync(orphan);
          } catch {
            // ignore cleanup failure
          }
        }
      }
      const msg = err instanceof Error ? err.message : 'Unable to save submission.';
      res.status(409).json({ error: msg });
    }
  });

  app.get('/api/admin/auth-status', (_req, res) => {
    const envPin = process.env.ADMIN_PIN?.trim() || '';
    const store = readStore();
    const lock = getLockState();
    res.json({
      pinConfigured: Boolean(envPin || store.adminPinHash),
      usingEnvPin: Boolean(envPin),
      locked: lock.locked,
      retryAfterSeconds: lock.retryAfterSeconds,
    });
  });

  app.get('/api/admin/session', (req, res) => {
    const auth = req.headers.authorization || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const candidate =
      bearer && bearer !== 'cookie'
        ? bearer
        : parseCookieHeader(req.headers.cookie, ADMIN_COOKIE_NAME);
    const expiresAt = candidate ? getTokenExpiry(candidate) : null;
    if (!expiresAt) {
      res.json({ authenticated: false, expiresAt: null });
      return;
    }
    res.json({ authenticated: true, expiresAt });
  });

  app.post('/api/admin/logout', (_req, res) => {
    clearAdminSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/admin/setup-pin', async (req, res) => {
    const envPin = process.env.ADMIN_PIN?.trim() || '';
    if (envPin) {
      res.status(403).json({ error: 'Admin PIN is managed by environment configuration.' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 32) {
      res.status(400).json({ error: 'PIN must be between 4 and 32 characters.' });
      return;
    }
    try {
      const session = await withLock(() => {
        const store = readStore();
        if (store.adminPinHash) {
          throw new Error('Admin PIN is already configured.');
        }
        store.adminPinHash = hashPin(pin);
        writeStore(store);
        return signToken();
      });
      setAdminSessionCookie(res, session.token);
      res.json(session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Setup failed.';
      res.status(409).json({ error: msg });
    }
  });

  app.post('/api/admin/login', (req, res) => {
    const lock = getLockState();
    if (lock.locked) {
      res.status(429).json({
        error: 'Too many wrong attempts. Try again in 10 minutes.',
        retryAfterSeconds: lock.retryAfterSeconds,
      });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
    const envPin = process.env.ADMIN_PIN?.trim() || '';
    const store = readStore();

    if (!envPin && !store.adminPinHash) {
      res.status(400).json({ error: 'Admin PIN is not set yet.' });
      return;
    }

    const valid = envPin
      ? timingSafeEqualsText(pin, envPin)
      : Boolean(store.adminPinHash && verifyPinHash(pin, store.adminPinHash));

    if (!valid) {
      pinFailCount += 1;
      if (pinFailCount >= MAX_PIN_ATTEMPTS) {
        pinLockedUntil = Date.now() + LOCKOUT_MS;
        res.status(429).json({
          error: 'Too many wrong attempts. Try again in 10 minutes.',
          retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000),
        });
        return;
      }
      res.status(401).json({
        error: `Wrong PIN. ${MAX_PIN_ATTEMPTS - pinFailCount} attempt(s) remaining.`,
      });
      return;
    }

    pinFailCount = 0;
    pinLockedUntil = 0;
    const session = signToken();
    setAdminSessionCookie(res, session.token);
    res.json(session);
  });

  app.get('/api/admin/records', requireAdmin, (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';
    const store = readStore();
    const out: PermissionRecord[] = [];
    for (let i = store.records.length - 1; i >= 0; i--) {
      const r = store.records[i];
      const searchable = [
        r.timestamp,
        r.pdate,
        r.studentId,
        r.dept,
        r.phone,
        r.guardian,
        r.due,
        r.dueDate,
        r.email,
        r.status,
        r.approved,
        r.pay,
        r.remind,
        r.semesterName || '',
      ]
        .join(' ')
        .toLowerCase();
      if (query && !searchable.includes(query)) continue;
      out.push(r);
      if (out.length >= 300) break;
    }
    const activeSemester = store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME;
    const semesterOptions = normalizeSemesterOptions(
      store.sheetSettings.semesterOptions,
      activeSemester,
    );
    res.json({
      todayIso: formatDhakaIso(),
      todayDisplay: formatDhakaDate(),
      remindEveryDays: REMIND_EVERY_DAYS,
      semesterName: activeSemester,
      semesterOptions,
      records: out,
      emails: store.emails.slice(0, 100),
      lastAutoReminderDate: store.lastAutoReminderDate,
      emailTemplate: store.emailTemplate || null,
      sheetSettings: {
        ...store.sheetSettings,
        semesterName: activeSemester,
        semesterOptions,
      },
    });
  });

  app.post('/api/admin/email-template', requireAdmin, async (req, res) => {
    const reset = req.body?.reset === true;
    const rawTemplate =
      typeof req.body?.template === 'string' ? req.body.template.replace(/\r\n/g, '\n').trim() : '';

    if (!reset && (!rawTemplate || rawTemplate.length > 2000)) {
      res.status(400).json({ error: 'Template must be between 1 and 2000 characters.' });
      return;
    }

    const saved = await withLock(() => {
      const store = readStore();
      store.emailTemplate = reset ? null : rawTemplate;
      writeStore(store);
      return store.emailTemplate || null;
    });

    res.json({ ok: true, emailTemplate: saved });
  });

  app.post('/api/admin/action', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId : '';
    const action = req.body?.action as AdminActionType;
    const sendEmail = req.body?.sendEmail !== false;
    const customEmailBody =
      typeof req.body?.customEmailBody === 'string' ? req.body.customEmailBody.trim() : '';
    const targetEmailOverride =
      typeof req.body?.targetEmail === 'string' ? req.body.targetEmail.trim().toLowerCase() : '';

    if (!recordId || !['approve', 'unapprove', 'reject', 'paid', 'due'].includes(action)) {
      res.status(400).json({ error: 'Invalid action request.' });
      return;
    }
    if (action === 'approve' && sendEmail && customEmailBody.length > 2000) {
      res.status(400).json({ error: 'Approval email message must be 2000 characters or fewer.' });
      return;
    }
    if (
      action === 'approve' &&
      sendEmail &&
      targetEmailOverride &&
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(targetEmailOverride)
    ) {
      res.status(400).json({ error: 'Enter a valid recipient email address.' });
      return;
    }

    try {
      const { updated, emailEntry } = await withLock(() => {
        const store = readStore();
        const rec = store.records.find((r) => r.id === recordId);
        if (!rec) {
          throw new Error('Record not found.');
        }
        let createdEmail: EmailLogEntry | null = null;
        if (action === 'approve') {
          rec.status = 'Approved';
          rec.approved = formatDhakaTimestamp();
          if (sendEmail) {
            createdEmail = recordEmail(store, {
              to: targetEmailOverride || rec.email,
              subject: buildStudentPaymentEmailSubject('approval', {
                studentId: rec.studentId,
                due: rec.due,
              }),
              body:
                customEmailBody ||
                buildStudentPaymentEmailBody({
                  studentId: rec.studentId,
                  due: rec.due,
                  dueDate: rec.dueDate,
                  template: store.emailTemplate,
                }),
              kind: 'approval',
              studentId: rec.studentId,
            });
          }
        } else if (action === 'unapprove') {
          rec.status = 'Pending';
          rec.approved = '';
        } else if (action === 'reject') {
          rec.status = 'Rejected';
          rec.approved = '';
        } else if (action === 'paid') {
          rec.pay = 'Paid';
        } else if (action === 'due') {
          rec.pay = 'Due';
        }
        rec.sheetSynced = false;
        writeStore(store);
        return { updated: rec, emailEntry: createdEmail };
      });

      const googleToken = getGoogleToken(req);
      let emailDelivery: 'sent' | 'logged' | 'skipped' = sendEmail ? 'logged' : 'skipped';
      let googleAuthExpired = false;
      if (emailEntry && googleToken) {
        const adminEmail =
          readStore().sheetSettings.backupEmail || DEFAULT_BACKUP_EMAIL;
        const resGmail = await sendViaGmailApi(
          googleToken,
          emailEntry.to,
          emailEntry.subject,
          emailEntry.body,
          { replyTo: adminEmail, bcc: adminEmail },
        );
        if (resGmail.authExpired) {
          googleAuthExpired = true;
        } else if (resGmail.sent) {
          emailDelivery = 'sent';
          await withLock(() => {
            const store = readStore();
            const found = store.emails.find((e) => e.id === emailEntry.id);
            if (found) found.deliveryStatus = 'sent';
            writeStore(store);
          });
        }
      }

      const snapshotAfter = readStore();
      let finalRecord = updated;
      let sheetSynced = false;
      let sheetSyncError: string | undefined;
      if (isValidAppsScriptWebhookUrl(snapshotAfter.sheetSettings.webhookUrl || '')) {
        const hookRes = await syncRecordsViaWebhook([updated], updated.semesterName);
        if (hookRes.ok) {
          sheetSynced = true;
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...updated,
              sheetSynced: true,
            };
          if (hookRes.driveError) sheetSyncError = hookRes.driveError;
        } else {
          sheetSyncError = hookRes.error;
        }
      }
      if (!sheetSynced && googleToken && !googleAuthExpired) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          snapshotAfter.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          [finalRecord],
          finalRecord.semesterName || snapshotAfter.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (directRes.ok) {
          sheetSynced = true;
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...finalRecord,
              sheetSynced: true,
            };
        } else if (directRes.authExpired) {
          googleAuthExpired = true;
        } else if (directRes.error) {
          sheetSyncError = directRes.error;
        }
      }

      res.json({
        ok: true,
        record: finalRecord,
        emailDelivery,
        googleAuthExpired,
        sheetSynced,
        sheetSyncError,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed.';
      res.status(404).json({ error: msg });
    }
  });

  app.post('/api/admin/run-reminders', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    const { summary, toSend, updatedRecords, adminEmail } = await withLock(() => {
      const store = readStore();
      const beforeIds = new Set(store.emails.map((e) => e.id));
      const resSummary = executeReminders(store);
      const newEmails = store.emails.filter((e) => !beforeIds.has(e.id));
      const changed = store.records.filter((r) => resSummary.updatedIds.includes(r.id));
      writeStore(store);
      return {
        summary: resSummary,
        toSend: newEmails,
        updatedRecords: changed,
        adminEmail: store.sheetSettings.backupEmail || DEFAULT_BACKUP_EMAIL,
      };
    });

    let gmailSentCount = 0;
    let googleAuthExpired = false;
    if (googleToken && toSend.length > 0) {
      const sentIds: string[] = [];
      for (const mail of toSend) {
        const gmailRes = await sendViaGmailApi(googleToken, mail.to, mail.subject, mail.body, {
          replyTo: adminEmail,
          bcc: mail.kind === 'summary' ? undefined : adminEmail,
        });
        if (gmailRes.authExpired) {
          googleAuthExpired = true;
          break;
        }
        if (gmailRes.sent) {
          sentIds.push(mail.id);
          gmailSentCount += 1;
        }
      }
      if (sentIds.length > 0) {
        await withLock(() => {
          const store = readStore();
          for (const e of store.emails) {
            if (sentIds.includes(e.id)) e.deliveryStatus = 'sent';
          }
          writeStore(store);
        });
      }
    }

    if (updatedRecords.length > 0) {
      const snap = readStore();
      let synced = false;
      if (isValidAppsScriptWebhookUrl(snap.sheetSettings.webhookUrl || '')) {
        const hookRes = await syncRecordsViaWebhook(updatedRecords);
        synced = hookRes.ok;
      }
      if (!synced && googleToken && !googleAuthExpired) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          snap.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          updatedRecords,
          snap.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (directRes.authExpired) googleAuthExpired = true;
      }
    }

    res.json({
      sent: summary.sent,
      overdue: summary.overdue,
      gmailSentCount,
      googleAuthExpired,
    });
  });

  app.post('/api/admin/followup', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const targetEmailRaw =
      typeof req.body?.targetEmail === 'string' ? req.body.targetEmail.trim().toLowerCase() : '';

    if (!recordId || !message || message.length > 2000) {
      res.status(400).json({ error: 'Provide a valid follow-up message (1–2000 characters).' });
      return;
    }

    const snapshot = readStore();
    const rec = snapshot.records.find((r) => r.id === recordId);
    if (!rec) {
      res.status(404).json({ error: 'Student record not found.' });
      return;
    }

    const recipientEmail = targetEmailRaw || rec.email;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipientEmail)) {
      res.status(400).json({ error: 'Enter a valid recipient email address.' });
      return;
    }

    const subject = buildStudentPaymentEmailSubject('followup', {
      studentId: rec.studentId,
      due: rec.due,
    });
    const googleToken = getGoogleToken(req);
    const adminEmail = snapshot.sheetSettings.backupEmail || DEFAULT_BACKUP_EMAIL;
    let deliveryStatus: 'sent' | 'logged' = 'logged';
    let googleAuthExpired = false;
    let gmailError: string | undefined;

    if (googleToken) {
      const gmailRes = await sendViaGmailApi(googleToken, recipientEmail, subject, message, {
        replyTo: adminEmail,
        bcc: adminEmail,
      });
      if (gmailRes.authExpired) {
        googleAuthExpired = true;
      } else if (gmailRes.sent) {
        deliveryStatus = 'sent';
      } else if (gmailRes.error) {
        gmailError = gmailRes.error;
      }
    }

    const { entry: logged, updatedRecord, webhookUrl, sheetName, spreadsheetId } =
      await withLock(() => {
        const store = readStore();
        const targetRec = store.records.find((r) => r.id === recordId);
        if (!targetRec) throw new Error('Record not found.');
        const entry = recordEmail(store, {
          to: recipientEmail,
          subject,
          body: message,
          kind: 'followup',
          studentId: targetRec.studentId,
          phone: targetRec.phone,
          deliveryStatus,
        });
        targetRec.remind = formatDhakaIso();
        targetRec.sheetSynced = false;
        writeStore(store);
        return {
          entry,
          updatedRecord: targetRec,
          webhookUrl: store.sheetSettings.webhookUrl || '',
          sheetName: store.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
          spreadsheetId: store.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
        };
      });

    let sheetSynced = false;
    let sheetSyncError: string | undefined;
    if (isValidAppsScriptWebhookUrl(webhookUrl)) {
      const hookRes = await syncRecordsViaWebhook(
        [updatedRecord],
        updatedRecord.semesterName || sheetName,
      );
      sheetSynced = hookRes.ok;
      if (!hookRes.ok) sheetSyncError = hookRes.error;
      else if (hookRes.driveError) sheetSyncError = hookRes.driveError;
    }
    if (!sheetSynced && googleToken && !googleAuthExpired) {
      const directRes = await syncRecordsDirectToSheetsApi(
        googleToken,
        spreadsheetId,
        [updatedRecord],
        updatedRecord.semesterName || sheetName,
      );
      if (directRes.ok) {
        sheetSynced = true;
      } else if (directRes.authExpired) {
        googleAuthExpired = true;
      } else if (directRes.error) {
        sheetSyncError = directRes.error;
      }
    }

    res.json({
      ok: true,
      deliveryStatus,
      googleAuthExpired,
      gmailError,
      sheetSynced,
      sheetSyncError,
      entry: logged,
    });
  });

  app.post('/api/admin/sheet-settings', requireAdmin, async (req, res) => {
    const backupEmail =
      typeof req.body?.backupEmail === 'string' ? req.body.backupEmail.trim().toLowerCase() : '';
    const spreadsheetUrl =
      typeof req.body?.spreadsheetUrl === 'string' ? req.body.spreadsheetUrl.trim() : '';
    const sheetName =
      typeof req.body?.sheetName === 'string' ? req.body.sheetName.trim() : '';

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(backupEmail)) {
      res.status(400).json({ error: 'Enter a valid backup email address.' });
      return;
    }
    const spreadsheetId = parseSpreadsheetId(spreadsheetUrl);
    if (!spreadsheetId) {
      res.status(400).json({
        error: 'Enter a valid Google Sheet link (https://docs.google.com/spreadsheets/d/...) or Sheet ID.',
      });
      return;
    }

    const driveFolderInput =
      typeof req.body?.driveFolderUrl === 'string' ? req.body.driveFolderUrl.trim() : '';
    let parsedDriveFolderId = '';
    if (driveFolderInput) {
      parsedDriveFolderId = parseDriveFolderId(driveFolderInput);
      if (!parsedDriveFolderId) {
        res.status(400).json({
          error:
            'Enter a valid Google Drive folder link (https://drive.google.com/drive/folders/...) or Folder ID.',
        });
        return;
      }
    }

    const savedResult = await withLock(() => {
      const store = readStore();
      const canonicalUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      const prevSpreadsheetId = store.sheetSettings.spreadsheetId;
      const prevSheetName = store.sheetSettings.sheetName;
      const nextSheetName = sheetName || store.sheetSettings.sheetName || DEFAULT_SHEET_NAME;
      const nextDriveFolderId =
        parsedDriveFolderId || store.sheetSettings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
      const nextDriveFolderUrl = parsedDriveFolderId
        ? `https://drive.google.com/drive/folders/${parsedDriveFolderId}?usp=sharing`
        : store.sheetSettings.driveFolderUrl || DEFAULT_DRIVE_FOLDER_URL;
      store.sheetSettings = {
        ...store.sheetSettings,
        backupEmail,
        spreadsheetId,
        spreadsheetUrl: canonicalUrl,
        sheetName: nextSheetName,
        driveFolderId: nextDriveFolderId,
        driveFolderUrl: nextDriveFolderUrl,
      };
      if (prevSpreadsheetId !== spreadsheetId || prevSheetName !== nextSheetName) {
        for (const r of store.records) {
          r.sheetSynced = false;
        }
      }
      writeStore(store);
      return {
        sheetSettings: store.sheetSettings,
        records: [...store.records],
        semesterName: store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME,
      };
    });

    let autoSynced = false;
    let autoSyncAppended = 0;
    let autoSyncUpdated = 0;
    let autoSyncError: string | undefined;

    if (
      isValidAppsScriptWebhookUrl(savedResult.sheetSettings.webhookUrl || '') &&
      savedResult.records.length > 0
    ) {
      const hookRes = await syncRecordsViaWebhook(
        savedResult.records,
        savedResult.sheetSettings.sheetName || savedResult.semesterName || DEFAULT_SHEET_NAME,
        { attachMissingPdfs: true },
      );
      if (hookRes.ok) {
        autoSynced = true;
        autoSyncAppended = hookRes.appended ?? 0;
        autoSyncUpdated = hookRes.updated ?? 0;
        const syncedAt = formatDhakaTimestamp();
        await withLock(() => {
          const store = readStore();
          store.sheetSettings.lastWebhookAt = syncedAt;
          store.sheetSettings.lastSyncedAt = syncedAt;
          store.sheetSettings.lastWebhookError = null;
          writeStore(store);
        });
      } else {
        autoSyncError = hookRes.error || 'Auto-sync to Google Sheet failed.';
      }
    }

    const latestSettings = readStore().sheetSettings;
    res.json({
      ok: true,
      sheetSettings: latestSettings,
      autoSynced,
      autoSyncAppended,
      autoSyncUpdated,
      autoSyncError,
    });
  });

  app.post('/api/admin/semester-settings', requireAdmin, async (req, res) => {
    const hasName = typeof req.body?.semesterName === 'string';
    const hasOptions = Array.isArray(req.body?.semesterOptions);
    const rawName = cleanSemesterLabel(req.body?.semesterName);

    if (!hasName && !hasOptions) {
      res.status(400).json({ error: 'Provide a semester name or semester buttons list.' });
      return;
    }
    if (hasName && rawName && rawName.length > 80) {
      res.status(400).json({ error: 'Semester name must be 80 characters or fewer.' });
      return;
    }
    if (hasOptions) {
      const cleanedList = normalizeSemesterOptions(req.body.semesterOptions, '');
      if (req.body.semesterOptions.length === 0 || cleanedList.length === 0) {
        res.status(400).json({ error: 'Keep at least one semester button.' });
        return;
      }
      if (req.body.semesterOptions.length > 20) {
        res.status(400).json({ error: 'Maximum of 20 semester buttons allowed.' });
        return;
      }
    }

    const saved = await withLock(() => {
      const store = readStore();
      const currentActive = store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME;
      let nextOptions = hasOptions
        ? normalizeSemesterOptions(req.body.semesterOptions, currentActive)
        : normalizeSemesterOptions(store.sheetSettings.semesterOptions, currentActive);

      let nextActive = rawName || currentActive;
      if (rawName && !nextOptions.some((opt) => opt.toLowerCase() === rawName.toLowerCase())) {
        nextOptions = [...nextOptions, rawName].slice(0, 20);
      }
      if (!nextOptions.some((opt) => opt.toLowerCase() === nextActive.toLowerCase())) {
        nextActive = nextOptions[0] || DEFAULT_SEMESTER_NAME;
      }

      store.sheetSettings = {
        ...store.sheetSettings,
        semesterName: nextActive,
        semesterOptions: nextOptions,
      };
      writeStore(store);
      return {
        semesterName: nextActive,
        semesterOptions: nextOptions,
        webhookUrl: store.sheetSettings.webhookUrl || '',
        spreadsheetId: store.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
        driveFolderId: store.sheetSettings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
      };
    });

    let sheetTabCreated = false;
    let driveFolderCreated = false;
    const semesterTabName = sanitizeSheetTabName(saved.semesterName, DEFAULT_SHEET_NAME);
    if (isValidAppsScriptWebhookUrl(saved.webhookUrl)) {
      const hookRes = await callAppsScriptWebhook(saved.webhookUrl, {
        action: 'ensureTab',
        spreadsheetId: saved.spreadsheetId,
        sheetName: semesterTabName,
        semesterName: saved.semesterName,
        semesterOptions: saved.semesterOptions,
        driveFolderId: saved.driveFolderId,
        headers: HEADERS,
      });
      sheetTabCreated = hookRes.ok;
      driveFolderCreated = hookRes.ok;
    }

    res.json({
      ok: true,
      semesterName: saved.semesterName,
      semesterOptions: saved.semesterOptions,
      sheetTabName: semesterTabName,
      sheetTabCreated,
      driveFolderCreated,
    });
  });

  app.post('/api/admin/record-semester', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId.trim() : '';
    const rawSemester =
      typeof req.body?.semesterName === 'string'
        ? req.body.semesterName.replace(/[\r\n\0-\x1f\x7f]/g, '').trim()
        : '';
    if (!recordId || !rawSemester || rawSemester.length > 80) {
      res.status(400).json({ error: 'Enter a semester name between 1 and 80 characters.' });
      return;
    }
    try {
      const updated = await withLock(() => {
        const store = readStore();
        const rec = store.records.find((r) => r.id === recordId);
        if (!rec) throw new Error('Record not found.');
        rec.semesterName = rawSemester;
        if (rec.applicationFileId || rec.applicationFileUrl) {
          rec.applicationFileName = buildApplicationPdfName(rec.studentId, rawSemester);
        }
        rec.sheetSynced = false;
        writeStore(store);
        return rec;
      });
      const snapshot = readStore();
      const googleToken = getGoogleToken(req);
      let finalRecord = updated;
      let synced = false;
      if (isValidAppsScriptWebhookUrl(snapshot.sheetSettings.webhookUrl || '')) {
        const hookRes = await syncRecordsViaWebhook([updated], updated.semesterName);
        if (hookRes.ok) {
          synced = true;
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...updated,
              sheetSynced: true,
            };
        }
      }
      if (!synced && googleToken) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          [finalRecord],
          finalRecord.semesterName || snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (directRes.ok) {
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...finalRecord,
              sheetSynced: true,
            };
        }
      }
      res.json({ ok: true, record: finalRecord });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Record not found.' });
    }
  });

  app.post('/api/admin/record-due', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId.trim() : '';
    const rawDue =
      typeof req.body?.due === 'string' || typeof req.body?.due === 'number'
        ? String(req.body.due).replace(/,/g, '').trim()
        : '';
    if (!recordId || !rawDue) {
      res.status(400).json({ error: 'Enter a valid due amount.' });
      return;
    }
    const parsedDue = Number(rawDue);
    if (!Number.isFinite(parsedDue) || parsedDue < 0 || parsedDue > 100000000) {
      res.status(400).json({ error: 'Due amount must be a number between 0 and 100,000,000.' });
      return;
    }
    const normalizedDue = String(Math.round(parsedDue * 100) / 100);
    try {
      const updated = await withLock(() => {
        const store = readStore();
        const rec = store.records.find((r) => r.id === recordId);
        if (!rec) throw new Error('Record not found.');
        rec.due = normalizedDue;
        rec.sheetSynced = false;
        writeStore(store);
        return rec;
      });
      const snapshot = readStore();
      const googleToken = getGoogleToken(req);
      let finalRecord = updated;
      let synced = false;
      let sheetSyncError: string | undefined;
      if (isValidAppsScriptWebhookUrl(snapshot.sheetSettings.webhookUrl || '')) {
        const hookRes = await syncRecordsViaWebhook([updated], updated.semesterName, {
          attachMissingPdfs: false,
        });
        if (hookRes.ok) {
          synced = true;
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...updated,
              sheetSynced: true,
            };
        } else {
          sheetSyncError = hookRes.error;
        }
      }
      if (!synced && googleToken) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          [finalRecord],
          finalRecord.semesterName || snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (directRes.ok) {
          synced = true;
          sheetSyncError = undefined;
          finalRecord =
            readStore().records.find((r) => r.id === updated.id) || {
              ...finalRecord,
              sheetSynced: true,
            };
        } else if (!sheetSyncError) {
          sheetSyncError = directRes.error;
        }
      }
      res.json({
        ok: true,
        record: finalRecord,
        sheetSynced: synced,
        ...(sheetSyncError ? { sheetSyncError } : {}),
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Record not found.' });
    }
  });

  app.post('/api/admin/record-update', requireAdmin, async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const clean = (v: unknown) =>
      typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';

    const recordId = clean(body.recordId);
    const studentId = clean(body.studentId).toUpperCase();
    const dept = clean(body.dept) as DeptCode;
    const semesterName = cleanSemesterLabel(body.semesterName);
    const phone = clean(body.phone);
    const guardian = clean(body.guardian);
    const email = clean(body.email).toLowerCase();
    const rawDue = clean(body.due).replace(/,/g, '');
    const dueDate = clean(body.dueDate);

    if (!recordId || !studentId || !dept || !semesterName || !phone || !guardian || !email || !rawDue || !dueDate) {
      res.status(400).json({ error: 'Please fill in all fields before saving.' });
      return;
    }
    if (semesterName.length > 80) {
      res.status(400).json({ error: 'Semester name must be 80 characters or fewer.' });
      return;
    }
    if (!DEPTS.includes(dept)) {
      res.status(400).json({ error: 'Please select a valid department.' });
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (!/^[0-9+\- ]{10,16}$/.test(phone) || !/^[0-9+\- ]{10,16}$/.test(guardian)) {
      res.status(400).json({ error: 'Enter valid student and guardian phone numbers.' });
      return;
    }
    const parsedDue = Number(rawDue);
    if (!Number.isFinite(parsedDue) || parsedDue < 0 || parsedDue > 100000000) {
      res.status(400).json({ error: 'Due amount must be a number between 0 and 100,000,000.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      res.status(400).json({ error: 'Enter a valid due payment date (YYYY-MM-DD).' });
      return;
    }
    const normalizedDue = String(Math.round(parsedDue * 100) / 100);

    try {
      const updated = await withLock(() => {
        const store = readStore();
        const rec = store.records.find((r) => r.id === recordId);
        if (!rec) throw new Error('Record not found.');

        const targetSemKey = semesterName.toLowerCase();
        const conflict = store.records.find((other) => {
          if (other.id === recordId || other.status === 'Rejected') return false;
          const otherSemKey = (other.semesterName || DEFAULT_SEMESTER_NAME).trim().toLowerCase();
          if (otherSemKey !== targetSemKey) return false;
          return (
            other.studentId.trim().toUpperCase() === studentId ||
            (other.email.trim().toLowerCase() === email && other.dept === dept)
          );
        });
        if (conflict) {
          throw new Error(
            `Another active record already exists in "${semesterName}" for ${conflict.studentId} (${conflict.dept}, ${conflict.email}).`,
          );
        }

        rec.studentId = studentId;
        rec.dept = dept;
        rec.semesterName = semesterName;
        rec.phone = phone;
        rec.guardian = guardian;
        rec.email = email;
        rec.due = normalizedDue;
        rec.dueDate = dueDate;
        if (rec.applicationFileId || rec.applicationFileUrl) {
          rec.applicationFileName = buildApplicationPdfName(studentId, semesterName);
        }
        rec.sheetSynced = false;
        writeStore(store);
        return rec;
      });

      const snapshot = readStore();
      const googleToken = getGoogleToken(req);
      let finalRecord = updated;
      let synced = false;
      let sheetSyncError: string | undefined;
      if (isValidAppsScriptWebhookUrl(snapshot.sheetSettings.webhookUrl || '')) {
        const hookRes = await syncRecordsViaWebhook([updated], updated.semesterName, {
          attachMissingPdfs: false,
        });
        if (hookRes.ok) {
          synced = true;
          finalRecord = readStore().records.find((r) => r.id === updated.id) || {
            ...updated,
            sheetSynced: true,
          };
        } else {
          sheetSyncError = hookRes.error;
        }
      }
      if (!synced && googleToken) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          [finalRecord],
          finalRecord.semesterName || snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (directRes.ok) {
          synced = true;
          sheetSyncError = undefined;
          finalRecord = readStore().records.find((r) => r.id === updated.id) || {
            ...finalRecord,
            sheetSynced: true,
          };
        } else if (!sheetSyncError) {
          sheetSyncError = directRes.error;
        }
      }
      res.json({
        ok: true,
        record: finalRecord,
        sheetSynced: synced,
        ...(sheetSyncError ? { sheetSyncError } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update record.';
      res.status(msg.includes('not found') ? 404 : 409).json({ error: msg });
    }
  });

  app.post('/api/admin/record-delete', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId.trim() : '';
    if (!recordId) {
      res.status(400).json({ error: 'Missing record ID.' });
      return;
    }

    try {
      const removed = await withLock(() => {
        const store = readStore();
        const idx = store.records.findIndex((r) => r.id === recordId);
        if (idx === -1) throw new Error('Record not found.');
        const [rec] = store.records.splice(idx, 1);
        const delKey = `${rec.pdate}|${rec.studentId.toUpperCase()}`;
        const existingKeys = Array.isArray(store.deletedKeys) ? store.deletedKeys : [];
        if (!existingKeys.includes(delKey)) {
          store.deletedKeys = [...existingKeys, delKey].slice(-500);
        }
        writeStore(store);
        return rec;
      });

      if (removed.applicationFileId) {
        const filePath = resolveUploadPath(removed.applicationFileId);
        if (filePath && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch {
            // ignore cleanup failure
          }
        }
      }

      const snapshot = readStore();
      const googleToken = getGoogleToken(req);
      let sheetDeleted = false;
      let sheetNote: string | undefined;

      if (googleToken) {
        const delRes = await deleteRecordFromSheetsApi(
          googleToken,
          snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
          removed,
          removed.semesterName || snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
        );
        if (delRes.ok) {
          sheetDeleted = delRes.deleted;
        } else {
          sheetNote = delRes.error;
        }
      } else {
        sheetNote = 'Reconnect Google to also remove the row from Google Sheet automatically.';
      }

      res.json({
        ok: true,
        deletedId: removed.id,
        studentId: removed.studentId,
        sheetDeleted,
        ...(sheetNote ? { sheetNote } : {}),
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Record not found.' });
    }
  });

  app.get('/api/admin/application/:recordId', requireAdmin, (req, res) => {
    const recordId = typeof req.params.recordId === 'string' ? req.params.recordId : '';
    const store = readStore();
    const rec = store.records.find((r) => r.id === recordId);
    if (!rec || !rec.applicationFileId) {
      res.status(404).json({ error: 'No PDF application is attached to this record.' });
      return;
    }
    const filePath = resolveUploadPath(rec.applicationFileId);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Uploaded PDF file was not found on the server.' });
      return;
    }
    const downloadName = sanitizePdfFilename(
      rec.applicationFileName || `${rec.studentId}_application.pdf`,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(filePath);
  });

  app.post('/api/admin/webhook-settings', requireAdmin, async (req, res) => {
    const rawUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : '';
    if (rawUrl && !isValidAppsScriptWebhookUrl(rawUrl)) {
      res.status(400).json({
        error:
          'Enter a valid Google Apps Script Web App URL starting with https://script.google.com/macros/s/ and ending with /exec.',
      });
      return;
    }
    const rawDriveFolder =
      typeof req.body?.driveFolderUrl === 'string' ? req.body.driveFolderUrl.trim() : '';
    let nextDriveFolderId = '';
    if (rawDriveFolder) {
      nextDriveFolderId = parseDriveFolderId(rawDriveFolder);
      if (!nextDriveFolderId) {
        res.status(400).json({
          error:
            'Enter a valid Google Drive folder link (https://drive.google.com/drive/folders/...) or Folder ID.',
        });
        return;
      }
    }
    const saved = await withLock(() => {
      const store = readStore();
      store.sheetSettings = {
        ...store.sheetSettings,
        webhookUrl: rawUrl,
        lastWebhookError: null,
        ...(nextDriveFolderId
          ? {
              driveFolderId: nextDriveFolderId,
              driveFolderUrl: `https://drive.google.com/drive/folders/${nextDriveFolderId}?usp=sharing`,
            }
          : {}),
      };
      writeStore(store);
      return store.sheetSettings;
    });
    res.json({ ok: true, sheetSettings: saved });
  });

  app.post('/api/admin/webhook/test', requireAdmin, async (req, res) => {
    const rawUrl =
      typeof req.body?.webhookUrl === 'string'
        ? req.body.webhookUrl.trim()
        : readStore().sheetSettings.webhookUrl || '';
    if (!isValidAppsScriptWebhookUrl(rawUrl)) {
      res.status(400).json({
        error:
          'Enter a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).',
      });
      return;
    }
    const snapshot = readStore();
    const rawDriveFolder =
      typeof req.body?.driveFolderUrl === 'string' ? req.body.driveFolderUrl.trim() : '';
    const driveFolderId =
      (rawDriveFolder ? parseDriveFolderId(rawDriveFolder) : '') ||
      snapshot.sheetSettings.driveFolderId ||
      DEFAULT_DRIVE_FOLDER_ID;
    const activeTab = sanitizeSheetTabName(
      snapshot.sheetSettings.semesterName || snapshot.sheetSettings.sheetName,
      DEFAULT_SHEET_NAME,
    );
    const hookRes = await callAppsScriptWebhook(rawUrl, {
      action: 'ping',
      spreadsheetId: snapshot.sheetSettings.spreadsheetId,
      driveFolderId,
      sheetName: activeTab,
      headers: HEADERS,
    });
    if (!hookRes.ok) {
      const errMsg = hookRes.error || 'Webhook test failed.';
      await withLock(() => {
        const store = readStore();
        store.sheetSettings.lastWebhookError = errMsg;
        writeStore(store);
      });
      res.status(502).json({ error: errMsg });
      return;
    }
    let scriptOutdated = hookRes.version === undefined || hookRes.version < 3;
    if (!scriptOutdated) {
      try {
        const getController = new AbortController();
        const getTimer = setTimeout(() => getController.abort(), 8000);
        try {
          const getResp = await fetch(rawUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: getController.signal,
          });
          const ct = getResp.headers.get('content-type') || '';
          if (!ct.includes('application/json')) {
            scriptOutdated = true;
          } else {
            const getJson = (await getResp.json()) as { ok?: boolean; version?: number };
            if (!getJson?.ok || Number(getJson.version || 0) < 3) {
              scriptOutdated = true;
            }
          }
        } finally {
          clearTimeout(getTimer);
        }
      } catch {
        // Ignore GET probe network hiccup; POST ping already succeeded with v3
      }
    }

    const warningMsg = scriptOutdated
      ? 'Your Google Apps Script is still an older version. Click "Copy Fixed Script (v3)", paste it into Extensions → Apps Script (replace all old code), Save, and click Deploy → Manage deployments → Edit → New version → Deploy.'
      : hookRes.driveError
        ? `Google Drive folder error: ${hookRes.driveError}`
        : null;

    const checkedAt = formatDhakaTimestamp();
    await withLock(() => {
      const store = readStore();
      store.sheetSettings.webhookUrl = rawUrl;
      if (driveFolderId) {
        store.sheetSettings.driveFolderId = driveFolderId;
        store.sheetSettings.driveFolderUrl = `https://drive.google.com/drive/folders/${driveFolderId}?usp=sharing`;
      }
      store.sheetSettings.lastWebhookAt = checkedAt;
      store.sheetSettings.lastWebhookError = warningMsg;
      writeStore(store);
    });
    res.json({
      ok: true,
      checkedAt,
      scriptOutdated,
      version: hookRes.version,
      driveError: hookRes.driveError,
    });
  });

  app.post('/api/admin/webhook/sync-all', requireAdmin, async (req, res) => {
    const snapshot = readStore();
    const rawUrl =
      typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim()
        ? req.body.webhookUrl.trim()
        : snapshot.sheetSettings.webhookUrl || '';
    if (!isValidAppsScriptWebhookUrl(rawUrl)) {
      res.status(400).json({
        error: 'Save a valid Google Apps Script Web App URL first.',
      });
      return;
    }
    const hookRes = await syncRecordsViaWebhook(
      snapshot.records,
      snapshot.sheetSettings.semesterName || snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
      { attachMissingPdfs: true },
    );
    if (!hookRes.ok) {
      res.status(502).json({ error: hookRes.error || 'Backup sync failed.' });
      return;
    }
    const syncedAt = formatDhakaTimestamp();
    await withLock(() => {
      const store = readStore();
      store.sheetSettings.webhookUrl = rawUrl;
      store.sheetSettings.lastWebhookAt = syncedAt;
      store.sheetSettings.lastSyncedAt = syncedAt;
      store.sheetSettings.lastWebhookError = hookRes.driveError || null;
      writeStore(store);
    });
    res.json({
      ok: true,
      total: snapshot.records.length,
      appended: hookRes.appended ?? 0,
      updated: hookRes.updated ?? 0,
      driveError: hookRes.driveError,
      syncedAt,
    });
  });

  app.post('/api/admin/sheets/inspect', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({
        error: 'Google Sheets sign-in required.',
        googleAuthExpired: true,
      });
      return;
    }

    const rawUrl =
      typeof req.body?.spreadsheetUrl === 'string'
        ? req.body.spreadsheetUrl
        : readStore().sheetSettings.spreadsheetUrl;
    const spreadsheetId = parseSpreadsheetId(rawUrl);
    if (!spreadsheetId) {
      res.status(400).json({ error: 'Invalid Google Sheet link or ID.' });
      return;
    }

    const requestedTab =
      typeof req.body?.sheetName === 'string' ? req.body.sheetName.trim() : '';

    const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties.title,spreadsheetUrl,sheets.properties`;
    const metaResp = await googleSheetsFetch(googleToken, metaUrl);
    if (!metaResp.ok) {
      res.status(metaResp.status).json({
        error: getGoogleErrorMessage(
          metaResp.data,
          'Unable to read Google Sheet. Verify the link and that your signed-in account has access.',
        ),
        googleAuthExpired: metaResp.status === 401,
      });
      return;
    }

    const properties = metaResp.data.properties as { title?: string } | undefined;
    const sheetsArr = Array.isArray(metaResp.data.sheets)
      ? (metaResp.data.sheets as Array<{
          properties?: { sheetId?: number; title?: string; gridProperties?: { rowCount?: number } };
        }>)
      : [];

    const tabs = sheetsArr.map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? 'Sheet'),
      rowCount: Number(s.properties?.gridProperties?.rowCount ?? 0),
    }));

    const selectedTab =
      tabs.find((t) => t.title === requestedTab)?.title ||
      tabs.find((t) => t.title === DEFAULT_SHEET_NAME)?.title ||
      tabs[0]?.title ||
      DEFAULT_SHEET_NAME;

    let sheetRowCount = 0;
    let totalSheetRows = 0;
    const tabDataCounts: Record<string, number> = {};

    const tabsToInspect = tabs.slice(0, 25);
    if (tabsToInspect.length > 0) {
      const rangesQuery = tabsToInspect
        .map((t) => `ranges=${encodeURIComponent(`${escapeSheetTitle(t.title)}!A2:A`)}`)
        .join('&');
      const batchResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${rangesQuery}`,
      );
      if (batchResp.ok && Array.isArray(batchResp.data.valueRanges)) {
        const valueRanges = batchResp.data.valueRanges as Array<{
          values?: unknown[][];
        }>;
        tabsToInspect.forEach((tab, idx) => {
          const count = Array.isArray(valueRanges[idx]?.values)
            ? valueRanges[idx].values.length
            : 0;
          tabDataCounts[tab.title] = count;
          totalSheetRows += count;
        });
        sheetRowCount = tabDataCounts[selectedTab] ?? 0;
      } else if (selectedTab) {
        const range = encodeURIComponent(`${escapeSheetTitle(selectedTab)}!A2:A`);
        const rowsResp = await googleSheetsFetch(
          googleToken,
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
        );
        if (rowsResp.ok && Array.isArray(rowsResp.data.values)) {
          sheetRowCount = rowsResp.data.values.length;
          tabDataCounts[selectedTab] = sheetRowCount;
          totalSheetRows = sheetRowCount;
        }
      }
    }

    await withLock(() => {
      const store = readStore();
      store.sheetSettings = {
        ...store.sheetSettings,
        spreadsheetId,
        spreadsheetUrl:
          typeof metaResp.data.spreadsheetUrl === 'string'
            ? metaResp.data.spreadsheetUrl
            : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        sheetName: selectedTab,
      };
      writeStore(store);
    });

    res.json({
      spreadsheetId,
      title: properties?.title || 'Untitled Spreadsheet',
      spreadsheetUrl:
        typeof metaResp.data.spreadsheetUrl === 'string'
          ? metaResp.data.spreadsheetUrl
          : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      tabs,
      selectedTab,
      sheetRowCount,
      totalSheetRows,
      tabDataCounts,
    });
  });

  app.post('/api/admin/sheets/create', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({
        error: 'Google Sheets sign-in required.',
        googleAuthExpired: true,
      });
      return;
    }

    const createResp = await googleSheetsFetch(
      googleToken,
      'https://sheets.googleapis.com/v4/spreadsheets',
      {
        method: 'POST',
        body: JSON.stringify({
          properties: {
            title: 'FSIT Exam Permission and Commitment on Outstanding Dues and Followup',
            timeZone: TZ,
          },
          sheets: [
            {
              properties: {
                title: DEFAULT_SHEET_NAME,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          ],
        }),
      },
    );

    if (!createResp.ok) {
      res.status(createResp.status).json({
        error: getGoogleErrorMessage(createResp.data, 'Failed to create Google Sheet.'),
        googleAuthExpired: createResp.status === 401,
      });
      return;
    }

    const newId = String(createResp.data.spreadsheetId || '');
    const newUrl = String(
      createResp.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${newId}/edit`,
    );

    const headerRange = encodeURIComponent(`${escapeSheetTitle(DEFAULT_SHEET_NAME)}!A1:O1`);
    await googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${newId}/values/${headerRange}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [HEADERS] }),
      },
    );

    const saved = await withLock(() => {
      const store = readStore();
      store.sheetSettings = {
        ...store.sheetSettings,
        spreadsheetId: newId,
        spreadsheetUrl: newUrl,
        sheetName: DEFAULT_SHEET_NAME,
      };
      for (const r of store.records) {
        r.sheetSynced = false;
      }
      writeStore(store);
      return store.sheetSettings;
    });

    res.json({ ok: true, sheetSettings: saved });
  });

  app.post('/api/admin/sheets/sync', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({
        error: 'Google Sheets sign-in required.',
        googleAuthExpired: true,
      });
      return;
    }

    const snapshot = readStore();
    const spreadsheetId = parseSpreadsheetId(
      typeof req.body?.spreadsheetUrl === 'string'
        ? req.body.spreadsheetUrl
        : snapshot.sheetSettings.spreadsheetId,
    );
    const fallbackTab =
      (typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()) ||
      snapshot.sheetSettings.sheetName ||
      DEFAULT_SHEET_NAME;

    if (!spreadsheetId) {
      res.status(400).json({ error: 'Invalid Google Sheet ID.' });
      return;
    }

    // Group records by semester-wise worksheet tab name
    const recordsByTab = new Map<string, PermissionRecord[]>();
    for (const rec of snapshot.records) {
      const semTab = sanitizeSheetTabName(
        rec.semesterName || snapshot.sheetSettings.semesterName || fallbackTab,
        fallbackTab,
      );
      const list = recordsByTab.get(semTab) || [];
      list.push(rec);
      recordsByTab.set(semTab, list);
    }

    const activeSemTab = sanitizeSheetTabName(
      snapshot.sheetSettings.semesterName || fallbackTab,
      fallbackTab,
    );
    if (!recordsByTab.has(activeSemTab)) {
      recordsByTab.set(activeSemTab, []);
    }

    // Fetch existing tab titles so missing semester sheets can be created automatically
    const metaResp = await googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    );
    if (!metaResp.ok) {
      res.status(metaResp.status).json({
        error: getGoogleErrorMessage(
          metaResp.data,
          'Could not inspect Google Sheet tabs. Verify link and edit permissions.',
        ),
        googleAuthExpired: metaResp.status === 401,
      });
      return;
    }

    const existingTitles = new Set<string>(
      Array.isArray(metaResp.data.sheets)
        ? (metaResp.data.sheets as Array<{ properties?: { title?: string } }>).map((s) =>
            String(s.properties?.title || ''),
          )
        : [],
    );

    const tabsToCreate = [...recordsByTab.keys()].filter((t) => !existingTitles.has(t));
    if (tabsToCreate.length > 0) {
      const addResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: tabsToCreate.map((title) => ({
              addSheet: {
                properties: {
                  title,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            })),
          }),
        },
      );
      if (!addResp.ok) {
        res.status(addResp.status).json({
          error: getGoogleErrorMessage(addResp.data, 'Failed to create semester worksheet tab(s).'),
          googleAuthExpired: addResp.status === 401,
        });
        return;
      }
    }

    let totalAppended = 0;
    let totalUpdated = 0;

    for (const [tabName, tabRecords] of recordsByTab.entries()) {
      const readRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A1:O`);
      const existingResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}?valueRenderOption=FORMULA`,
      );
      if (!existingResp.ok) {
        res.status(existingResp.status).json({
          error: getGoogleErrorMessage(
            existingResp.data,
            `Could not read semester tab "${tabName}".`,
          ),
          googleAuthExpired: existingResp.status === 401,
        });
        return;
      }

      const existingRows = Array.isArray(existingResp.data.values)
        ? (existingResp.data.values as string[][])
        : [];

      const headerRow = existingRows[0] || [];
      if (
        headerRow.length < HEADERS.length ||
        headerRow[11] !== 'Payment' ||
        headerRow[13] !== 'Semester' ||
        headerRow[14] !== 'Application PDF'
      ) {
        const hdrRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A1:O1`);
        const hdrPut = await googleSheetsFetch(
          googleToken,
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${hdrRange}?valueInputOption=USER_ENTERED`,
          {
            method: 'PUT',
            body: JSON.stringify({ values: [HEADERS] }),
          },
        );
        if (!hdrPut.ok) {
          res.status(hdrPut.status).json({
            error: getGoogleErrorMessage(
              hdrPut.data,
              `Failed to write headers to semester tab "${tabName}".`,
            ),
            googleAuthExpired: hdrPut.status === 401,
          });
          return;
        }
      }

      if (tabRecords.length === 0) continue;

      const rowIndexByKey = new Map<string, number>();
      const existingPdfByKey = new Map<string, string>();
      for (let i = 1; i < existingRows.length; i++) {
        const row = existingRows[i] || [];
        const pdate = String(row[1] || '').trim();
        const studentId = String(row[2] || '').trim().toUpperCase();
        if (pdate && studentId) {
          const key = `${pdate}|${studentId}`;
          rowIndexByKey.set(key, i + 1);
          const pdfVal = String(row[14] || '').trim();
          if (pdfVal) existingPdfByKey.set(key, pdfVal);
        }
      }

      const updates: Array<{ range: string; values: string[][] }> = [];
      const appends: string[][] = [];

      for (const rec of tabRecords) {
        const key = `${rec.pdate}|${rec.studentId.toUpperCase()}`;
        const existingRowNumber = rowIndexByKey.get(key);
        const rowValues = recordToSheetRow(rec);
        const existingPdf = existingPdfByKey.get(key) || '';
        const existingDriveUrl = extractDriveUrlFromCell(existingPdf);
        if (!rec.applicationFileUrl && existingDriveUrl) {
          const linkLabel = buildSheetPdfLinkLabel(
            rec.studentId,
            rec.semesterName || DEFAULT_SEMESTER_NAME,
          );
          const safeUrl = existingDriveUrl.replace(/"/g, '%22');
          const safeLabel = linkLabel
            .replace(/[\r\n\0-\x1f\x7f]/g, ' ')
            .replace(/"/g, '""')
            .trim();
          rowValues[14] = `=HYPERLINK("${safeUrl}","${safeLabel}")`;
        }
        if (existingRowNumber) {
          updates.push({
            range: `${escapeSheetTitle(tabName)}!A${existingRowNumber}:O${existingRowNumber}`,
            values: [rowValues],
          });
        } else {
          appends.push(rowValues);
        }
      }

      if (updates.length > 0) {
        const batchResp = await googleSheetsFetch(
          googleToken,
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
          {
            method: 'POST',
            body: JSON.stringify({
              valueInputOption: 'USER_ENTERED',
              data: updates,
            }),
          },
        );
        if (!batchResp.ok) {
          res.status(batchResp.status).json({
            error: getGoogleErrorMessage(
              batchResp.data,
              `Failed to update rows in semester tab "${tabName}".`,
            ),
            googleAuthExpired: batchResp.status === 401,
          });
          return;
        }
        totalUpdated += updates.length;
      }

      if (appends.length > 0) {
        const appendRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A:O`);
        const appendResp = await googleSheetsFetch(
          googleToken,
          `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
          {
            method: 'POST',
            body: JSON.stringify({ values: appends }),
          },
        );
        if (!appendResp.ok) {
          res.status(appendResp.status).json({
            error: getGoogleErrorMessage(
              appendResp.data,
              `Failed to append rows to semester tab "${tabName}".`,
            ),
            googleAuthExpired: appendResp.status === 401,
          });
          return;
        }
        totalAppended += appends.length;
      }
    }

    const syncedAt = formatDhakaTimestamp();
    await withLock(() => {
      const store = readStore();
      for (const r of store.records) {
        r.sheetSynced = true;
      }
      store.sheetSettings = {
        ...store.sheetSettings,
        spreadsheetId,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        sheetName: activeSemTab,
        lastSyncedAt: syncedAt,
      };
      writeStore(store);
    });

    res.json({
      ok: true,
      appended: totalAppended,
      updated: totalUpdated,
      tabsSynced: [...recordsByTab.keys()],
      lastSyncedAt: syncedAt,
    });
  });

  app.post('/api/admin/sheets/import', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    if (!googleToken) {
      res.status(401).json({
        error: 'Google Sheets sign-in required.',
        googleAuthExpired: true,
      });
      return;
    }

    const snapshot = readStore();
    const spreadsheetId = parseSpreadsheetId(
      typeof req.body?.spreadsheetUrl === 'string'
        ? req.body.spreadsheetUrl
        : snapshot.sheetSettings.spreadsheetId,
    );
    const tabName =
      (typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()) ||
      snapshot.sheetSettings.sheetName ||
      DEFAULT_SHEET_NAME;

    if (!spreadsheetId) {
      res.status(400).json({ error: 'Invalid Google Sheet ID.' });
      return;
    }

    const result = await importAllTabsFromSheetsApi(googleToken, spreadsheetId, tabName);
    if (!result.ok) {
      res.status(result.status || 502).json({
        error: result.error || 'Unable to read rows from Google Sheet.',
        googleAuthExpired: Boolean(result.authExpired),
      });
      return;
    }

    res.json({
      ok: true,
      imported: result.imported,
      updated: result.updated,
      totalRecords: result.totalRecords,
      tabsRead: result.tabsRead,
      lastSyncedAt: result.lastSyncedAt,
    });
  });

  app.post('/api/admin/sheets/sync-both', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    const snapshot = readStore();
    const spreadsheetId = parseSpreadsheetId(
      snapshot.sheetSettings.spreadsheetId || DEFAULT_SHEET_ID,
    );

    let imported = 0;
    let updated = 0;
    let tabsRead: string[] = [];
    let pullSource: 'sheets-api' | 'webhook' | 'none' = 'none';
    let lastSyncedAt: string | undefined;
    let googleAuthExpired = false;

    // 1. Pull ALL rows from Google Sheet into the live system
    if (googleToken && spreadsheetId) {
      const pullRes = await importAllTabsFromSheetsApi(googleToken, spreadsheetId);
      if (pullRes.ok) {
        imported = pullRes.imported;
        updated = pullRes.updated;
        tabsRead = pullRes.tabsRead;
        lastSyncedAt = pullRes.lastSyncedAt;
        pullSource = 'sheets-api';
      } else if (pullRes.authExpired) {
        googleAuthExpired = true;
      }
    }

    if (pullSource === 'none') {
      const hookPull = await pullRecordsViaWebhook();
      if (hookPull.supported && hookPull.ok) {
        imported = hookPull.imported;
        updated = hookPull.updated;
        tabsRead = hookPull.tabsRead;
        pullSource = 'webhook';
      }
    }

    // 2. Push any unsynced system records out to Google Sheet & Drive
    const afterPull = readStore();
    const unsynced = afterPull.records.filter((r) => !r.sheetSynced);
    let pushed = 0;
    let pushError: string | undefined;

    if (unsynced.length > 0) {
      if (isValidAppsScriptWebhookUrl(afterPull.sheetSettings.webhookUrl || '')) {
        const pushRes = await syncRecordsViaWebhook(
          unsynced,
          afterPull.sheetSettings.semesterName ||
            afterPull.sheetSettings.sheetName ||
            DEFAULT_SHEET_NAME,
          { attachMissingPdfs: true },
        );
        if (pushRes.ok) {
          pushed = unsynced.length;
          if (pushRes.driveError) pushError = pushRes.driveError;
        } else {
          pushError = pushRes.error;
        }
      }
      if (pushed === 0 && googleToken && spreadsheetId) {
        const directRes = await syncRecordsDirectToSheetsApi(
          googleToken,
          spreadsheetId,
          unsynced,
          afterPull.sheetSettings.semesterName ||
            afterPull.sheetSettings.sheetName ||
            DEFAULT_SHEET_NAME,
        );
        if (directRes.ok) {
          pushed = unsynced.length;
          const syncedIds = new Set(unsynced.map((u) => u.id));
          await withLock(() => {
            const store = readStore();
            for (const r of store.records) {
              if (syncedIds.has(r.id)) r.sheetSynced = true;
            }
            store.sheetSettings.lastSyncedAt = formatDhakaTimestamp();
            writeStore(store);
          });
          pushError = undefined;
        } else if (directRes.authExpired) {
          googleAuthExpired = true;
        } else if (!pushError) {
          pushError = directRes.error;
        }
      }
    }

    const finalStore = readStore();
    res.json({
      ok: true,
      pullSource,
      imported,
      updated,
      pushed,
      totalRecords: finalStore.records.length,
      tabsRead,
      lastSyncedAt: lastSyncedAt || finalStore.sheetSettings.lastSyncedAt,
      googleAuthExpired,
      pushError,
    });
  });

  app.get('/api/admin/export.csv', requireAdmin, (_req, res) => {
    const store = readStore();
    const lines = [
      HEADERS.map(csvCell).join(','),
      ...store.records.map((r) =>
        [
          r.timestamp,
          r.pdate,
          r.studentId,
          r.dept,
          r.phone,
          r.guardian,
          r.due,
          r.dueDate,
          r.email,
          r.status,
          r.approved,
          r.pay,
          r.remind,
          r.semesterName || '',
          r.applicationFileUrl || r.applicationFileName || '',
        ]
          .map((val) => csvCell(String(val ?? '')))
          .join(','),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="FSIT_Exam_Permission_${formatDhakaIso()}.csv"`,
    );
    res.send(lines.join('\r\n'));
  });

  // Daily 9:00 AM Asia/Dhaka reminder check
  setInterval(() => {
    const parts = getDhakaParts();
    const todayIso = `${parts.year}-${parts.month}-${parts.day}`;
    if (Number(parts.hour) < 9) return;
    void (async () => {
      const updatedRecords = await withLock(() => {
        const store = readStore();
        if (store.lastAutoReminderDate === todayIso) return [] as PermissionRecord[];
        const resSummary = executeReminders(store);
        writeStore(store);
        return store.records.filter((r) => resSummary.updatedIds.includes(r.id));
      });
      if (
        updatedRecords.length > 0 &&
        isValidAppsScriptWebhookUrl(readStore().sheetSettings.webhookUrl || '')
      ) {
        await syncRecordsViaWebhook(updatedRecords);
      }
    })();
  }, 15 * 60 * 1000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // HMR is disabled in preview; provide @vite/client exports without opening a failing WebSocket.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use((req, res, next) => {
      if (req.path.toLowerCase().endsWith('.jfif')) {
        res.type('image/jpeg');
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.toLowerCase().endsWith('.jfif')) {
            res.setHeader('Content-Type', 'image/jpeg');
          }
        },
      }),
    );
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FSIT Exam Permission server listening on port ${PORT}`);
    // Attempt non-blocking restore from Google Sheet on fresh server boot (e.g. Render redeploy)
    if (readStore().records.length === 0) {
      void pullRecordsViaWebhook().then((r) => {
        if (r.supported && r.ok && r.imported > 0) {
          console.log(
            `[AutoRestore] Restored ${r.imported} record(s) from Google Sheet (${r.tabsRead.join(', ')}).`,
          );
        }
      });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
