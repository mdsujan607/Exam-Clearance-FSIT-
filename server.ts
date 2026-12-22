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

const PORT = Number(process.env.PORT) || 3000;
const TZ = 'Asia/Dhaka';
const REMIND_EVERY_DAYS = 3;
const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

const DEFAULT_BACKUP_EMAIL =
  process.env.ADMIN_EMAIL?.trim() || 'deanoffice-fsit@daffodilvarsity.edu.bd';
const ADMIN_GOOGLE_EMAIL = DEFAULT_BACKUP_EMAIL.toLowerCase();
const DEFAULT_SHEET_ID = '1yXHqBalriycyyW6Ow3WSj-4pWKz0N72ZtbWX6BwWI0k';
const DEFAULT_SHEET_NAME = 'Exam Permission';
const DEFAULT_WEBHOOK_URL = process.env.GOOGLE_SHEET_WEBHOOK_URL?.trim() || '';
const DEFAULT_SEMESTER_NAME = process.env.SEMESTER_NAME?.trim() || 'Fall Registration';

function getFirebaseApiKey(): string {
  const fromEnv = process.env.FIREBASE_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: unknown };
      if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
        return parsed.apiKey.trim();
      }
    }
  } catch {
    // ignore read error
  }
  return '';
}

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
    .replace(/[^a-zA-Z0-9._\- ()]/g, '_')
    .trim();
  const safeBase = cleaned || 'application.pdf';
  const withExt = safeBase.toLowerCase().endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  return withExt.length > 100 ? `${withExt.slice(0, 96)}.pdf` : withExt;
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
          typeof s?.webhookUrl === 'string' && s.webhookUrl.trim()
            ? s.webhookUrl.trim()
            : defaults.webhookUrl,
        lastWebhookAt: typeof s?.lastWebhookAt === 'string' ? s.lastWebhookAt : null,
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

function verifyToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualsText(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || !verifyToken(token)) {
    res.status(401).json({ error: 'Unauthorized. Please log in with your Admin PIN.' });
    return;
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

async function callAppsScriptWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string; appended?: number; updated?: number }> {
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
      signal: AbortSignal.timeout(12000),
    });
    const text = await resp.text();
    if (!resp.ok) {
      return { ok: false, error: `Google Apps Script returned HTTP ${resp.status}.` };
    }
    try {
      const parsed = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        appended?: number;
        updated?: number;
      };
      if (parsed.ok === false) {
        return { ok: false, error: parsed.error || 'Apps Script rejected the backup request.' };
      }
      return { ok: true, appended: parsed.appended, updated: parsed.updated };
    } catch {
      if (/accounts\.google\.com/i.test(text) || /<html/i.test(text)) {
        return {
          ok: false,
          error:
            'Apps Script returned a login page. Set Web App access to "Anyone" and redeploy a new version.',
        };
      }
      return { ok: true };
    }
  } catch (err) {
    console.error('Apps Script webhook error:', err);
    return { ok: false, error: 'Could not reach the Google Apps Script Web App URL.' };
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
  const headers = [
    `To: ${cleanTo}`,
    ...(cleanReplyTo ? [`Reply-To: ${cleanReplyTo}`] : []),
    ...(cleanBcc && cleanBcc.toLowerCase() !== cleanTo.toLowerCase() ? [`Bcc: ${cleanBcc}`] : []),
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
  ];
  const mime = headers.join('\r\n');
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

function executeReminders(store: StoreData): { sent: number; overdue: string[] } {
  const todayIso = formatDhakaIso();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  let sent = 0;
  const overdue: string[] = [];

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
      subject: `Reminder: Due payment date missed - ${rec.studentId}`,
      body:
        `Dear Student (${rec.studentId}),\n\n` +
        `You committed to pay your due amount of ${rec.due} BDT by ${rec.dueDate}, ` +
        `but our records show it is still unpaid.\n\n` +
        `Please clear the due amount immediately and contact the FSIT office. ` +
        `Further one day exam permission may not be granted until the payment is made.\n\n` +
        `Faculty of Science and Information Technology (FSIT)`,
      kind: 'reminder',
      studentId: rec.studentId,
    });

    rec.remind = todayIso;
    rec.sheetSynced = false;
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
  return { sent, overdue };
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
    r.applicationFileName || '',
  ];
}

async function startServer() {
  const app = express();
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
        const duplicate = store.records.some(
          (r) => r.pdate === today && r.studentId.toUpperCase() === studentId,
        );
        if (duplicate) {
          throw new Error(`Student ID ${studentId} has already submitted a request today.`);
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
                applicationFileName: savedPdf.fileName,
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
        const hookRes = await callAppsScriptWebhook(result.webhookUrl, {
          action: 'upsert',
          spreadsheetId: result.spreadsheetId,
          sheetName: result.sheetName,
          semesterTabMode: true,
          headers: HEADERS,
          records: [result.record],
        });
        if (hookRes.ok) {
          backedUpToSheet = true;
          const syncedAt = formatDhakaTimestamp();
          await withLock(() => {
            const store = readStore();
            const found = store.records.find((r) => r.id === result.record.id);
            if (found) found.sheetSynced = true;
            store.sheetSettings.lastWebhookAt = syncedAt;
            store.sheetSettings.lastSyncedAt = syncedAt;
            writeStore(store);
          });
        }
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
      adminEmail: ADMIN_GOOGLE_EMAIL,
    });
  });

  app.post('/api/admin/google-login', async (req, res) => {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (idToken.length < 20 || idToken.length > 8192) {
      res.status(400).json({ error: 'Missing or invalid Google verification token.' });
      return;
    }

    const firebaseApiKey = getFirebaseApiKey();
    if (!firebaseApiKey) {
      res.status(503).json({
        error: 'Google verification is not configured on the server.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: controller.signal,
        },
      );

      if (!lookupRes.ok) {
        res.status(401).json({
          error: 'Google verification failed or expired. Please sign in again.',
        });
        return;
      }

      const data = (await lookupRes.json()) as {
        users?: Array<{
          email?: string;
          emailVerified?: boolean;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const user = data.users?.[0];
      if (!user) {
        res.status(401).json({
          error: 'Unable to verify Google account. Please sign in again.',
        });
        return;
      }

      const isGoogleProvider =
        Array.isArray(user.providerUserInfo) &&
        user.providerUserInfo.some((p) => p?.providerId === 'google.com');
      const email = String(user.email || '').trim().toLowerCase();

      if (!isGoogleProvider || !user.emailVerified) {
        res.status(403).json({
          error: 'Please sign in with a verified Google account.',
        });
        return;
      }

      if (email !== ADMIN_GOOGLE_EMAIL) {
        res.status(403).json({
          error: `Access denied. Only ${ADMIN_GOOGLE_EMAIL} is authorized to log in as Admin.`,
        });
        return;
      }

      pinFailCount = 0;
      pinLockedUntil = 0;
      res.json({ ...signToken(), email });
    } catch {
      res.status(502).json({
        error: 'Unable to reach Google verification service. Please try again.',
      });
    } finally {
      clearTimeout(timer);
    }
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
    res.json(signToken());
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
      sheetSettings: {
        ...store.sheetSettings,
        semesterName: activeSemester,
        semesterOptions,
      },
    });
  });

  app.post('/api/admin/action', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId : '';
    const action = req.body?.action as AdminActionType;
    if (!recordId || !['approve', 'unapprove', 'paid', 'due'].includes(action)) {
      res.status(400).json({ error: 'Invalid action request.' });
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
          createdEmail = recordEmail(store, {
            to: rec.email,
            subject: `Exam Permission APPROVED - ${rec.studentId}`,
            body:
              `Dear Student (${rec.studentId}),\n\n` +
              `Your Exam Permission request (${rec.semesterName || store.sheetSettings.semesterName || DEFAULT_SEMESTER_NAME}) dated ${rec.pdate} has been APPROVED by FSIT.\n\n` +
              `Due amount: ${rec.due} BDT\n` +
              `Payment commitment date: ${rec.dueDate}\n\n` +
              `Please pay the due amount by the committed date.\n\n` +
              `Office of the Dean, FSIT, DIU`,
            kind: 'approval',
            studentId: rec.studentId,
          });
        } else if (action === 'unapprove') {
          rec.status = 'Pending';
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
      let emailDelivery: 'sent' | 'logged' = 'logged';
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
      if (isValidAppsScriptWebhookUrl(snapshotAfter.sheetSettings.webhookUrl || '')) {
        const hookRes = await callAppsScriptWebhook(
          snapshotAfter.sheetSettings.webhookUrl || '',
          {
            action: 'upsert',
            spreadsheetId: snapshotAfter.sheetSettings.spreadsheetId,
            sheetName: sanitizeSheetTabName(
              updated.semesterName,
              snapshotAfter.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
            ),
            semesterTabMode: true,
            headers: HEADERS,
            records: [updated],
          },
        );
        if (hookRes.ok) {
          const syncedAt = formatDhakaTimestamp();
          updated.sheetSynced = true;
          await withLock(() => {
            const store = readStore();
            const found = store.records.find((r) => r.id === updated.id);
            if (found) found.sheetSynced = true;
            store.sheetSettings.lastWebhookAt = syncedAt;
            store.sheetSettings.lastSyncedAt = syncedAt;
            writeStore(store);
          });
        }
      }

      res.json({ ok: true, record: updated, emailDelivery, googleAuthExpired });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed.';
      res.status(404).json({ error: msg });
    }
  });

  app.post('/api/admin/run-reminders', requireAdmin, async (req, res) => {
    const googleToken = getGoogleToken(req);
    const { summary, toSend, adminEmail } = await withLock(() => {
      const store = readStore();
      const beforeIds = new Set(store.emails.map((e) => e.id));
      const resSummary = executeReminders(store);
      const newEmails = store.emails.filter((e) => !beforeIds.has(e.id));
      writeStore(store);
      return {
        summary: resSummary,
        toSend: newEmails,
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

    res.json({ ...summary, gmailSentCount, googleAuthExpired });
  });

  app.post('/api/admin/followup', requireAdmin, async (req, res) => {
    const recordId = typeof req.body?.recordId === 'string' ? req.body.recordId : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const targetEmailRaw =
      typeof req.body?.targetEmail === 'string' ? req.body.targetEmail.trim().toLowerCase() : '';

    if (!recordId || !message || message.length > 1000) {
      res.status(400).json({ error: 'Provide a valid follow-up message (1–1000 characters).' });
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

    const subject = `SMS Follow-up: Due Payment (${rec.due} BDT) - ${rec.studentId}`;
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

    if (isValidAppsScriptWebhookUrl(webhookUrl)) {
      const hookRes = await callAppsScriptWebhook(webhookUrl, {
        action: 'upsert',
        spreadsheetId,
        sheetName: sanitizeSheetTabName(updatedRecord.semesterName, sheetName),
        semesterTabMode: true,
        headers: HEADERS,
        records: [updatedRecord],
      });
      if (hookRes.ok) {
        const syncedAt = formatDhakaTimestamp();
        await withLock(() => {
          const store = readStore();
          const found = store.records.find((r) => r.id === updatedRecord.id);
          if (found) found.sheetSynced = true;
          store.sheetSettings.lastWebhookAt = syncedAt;
          store.sheetSettings.lastSyncedAt = syncedAt;
          writeStore(store);
        });
      }
    }

    res.json({ ok: true, deliveryStatus, googleAuthExpired, gmailError, entry: logged });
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

    const saved = await withLock(() => {
      const store = readStore();
      const canonicalUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      store.sheetSettings = {
        ...store.sheetSettings,
        backupEmail,
        spreadsheetId,
        spreadsheetUrl: canonicalUrl,
        sheetName: sheetName || store.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
      };
      writeStore(store);
      return store.sheetSettings;
    });
    res.json({ ok: true, sheetSettings: saved });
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
      };
    });

    let sheetTabCreated = false;
    const semesterTabName = sanitizeSheetTabName(saved.semesterName, DEFAULT_SHEET_NAME);
    if (isValidAppsScriptWebhookUrl(saved.webhookUrl)) {
      const hookRes = await callAppsScriptWebhook(saved.webhookUrl, {
        action: 'ensureTab',
        spreadsheetId: saved.spreadsheetId,
        sheetName: semesterTabName,
        headers: HEADERS,
      });
      sheetTabCreated = hookRes.ok;
    }

    res.json({
      ok: true,
      semesterName: saved.semesterName,
      semesterOptions: saved.semesterOptions,
      sheetTabName: semesterTabName,
      sheetTabCreated,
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
        rec.sheetSynced = false;
        writeStore(store);
        return rec;
      });
      const snapshot = readStore();
      if (isValidAppsScriptWebhookUrl(snapshot.sheetSettings.webhookUrl || '')) {
        const hookRes = await callAppsScriptWebhook(snapshot.sheetSettings.webhookUrl || '', {
          action: 'upsert',
          spreadsheetId: snapshot.sheetSettings.spreadsheetId,
          sheetName: sanitizeSheetTabName(
            updated.semesterName,
            snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
          ),
          semesterTabMode: true,
          headers: HEADERS,
          records: [updated],
        });
        if (hookRes.ok) {
          const syncedAt = formatDhakaTimestamp();
          updated.sheetSynced = true;
          await withLock(() => {
            const store = readStore();
            const found = store.records.find((r) => r.id === updated.id);
            if (found) found.sheetSynced = true;
            store.sheetSettings.lastWebhookAt = syncedAt;
            store.sheetSettings.lastSyncedAt = syncedAt;
            writeStore(store);
          });
        }
      }
      res.json({ ok: true, record: updated });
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
    const saved = await withLock(() => {
      const store = readStore();
      store.sheetSettings = {
        ...store.sheetSettings,
        webhookUrl: rawUrl,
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
    const hookRes = await callAppsScriptWebhook(rawUrl, {
      action: 'ping',
      spreadsheetId: snapshot.sheetSettings.spreadsheetId,
      sheetName: snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
      headers: HEADERS,
    });
    if (!hookRes.ok) {
      res.status(502).json({ error: hookRes.error || 'Webhook test failed.' });
      return;
    }
    const checkedAt = formatDhakaTimestamp();
    await withLock(() => {
      const store = readStore();
      store.sheetSettings.webhookUrl = rawUrl;
      store.sheetSettings.lastWebhookAt = checkedAt;
      writeStore(store);
    });
    res.json({ ok: true, checkedAt });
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
    const hookRes = await callAppsScriptWebhook(rawUrl, {
      action: 'upsert',
      spreadsheetId: snapshot.sheetSettings.spreadsheetId,
      sheetName: sanitizeSheetTabName(
        snapshot.sheetSettings.semesterName,
        snapshot.sheetSettings.sheetName || DEFAULT_SHEET_NAME,
      ),
      semesterTabMode: true,
      headers: HEADERS,
      records: snapshot.records,
    });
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
      for (const r of store.records) r.sheetSynced = true;
      writeStore(store);
    });
    res.json({
      ok: true,
      total: snapshot.records.length,
      appended: hookRes.appended ?? 0,
      updated: hookRes.updated ?? 0,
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
    if (selectedTab) {
      const range = encodeURIComponent(`${escapeSheetTitle(selectedTab)}!A2:A`);
      const rowsResp = await googleSheetsFetch(
        googleToken,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
      );
      if (rowsResp.ok && Array.isArray(rowsResp.data.values)) {
        sheetRowCount = rowsResp.data.values.length;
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
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}`,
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
      for (let i = 1; i < existingRows.length; i++) {
        const row = existingRows[i] || [];
        const pdate = String(row[1] || '').trim();
        const studentId = String(row[2] || '').trim().toUpperCase();
        if (pdate && studentId) {
          rowIndexByKey.set(`${pdate}|${studentId}`, i + 1);
        }
      }

      const updates: Array<{ range: string; values: string[][] }> = [];
      const appends: string[][] = [];

      for (const rec of tabRecords) {
        const key = `${rec.pdate}|${rec.studentId.toUpperCase()}`;
        const existingRowNumber = rowIndexByKey.get(key);
        const rowValues = recordToSheetRow(rec);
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

    const readRange = encodeURIComponent(`${escapeSheetTitle(tabName)}!A2:O`);
    const readResp = await googleSheetsFetch(
      googleToken,
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${readRange}`,
    );

    if (!readResp.ok) {
      res.status(readResp.status).json({
        error: getGoogleErrorMessage(readResp.data, 'Unable to read rows from Google Sheet.'),
        googleAuthExpired: readResp.status === 401,
      });
      return;
    }

    const rows = Array.isArray(readResp.data.values)
      ? (readResp.data.values as string[][])
      : [];

    const summary = await withLock(() => {
      const store = readStore();
      let imported = 0;
      let updated = 0;

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] || [];
        const pdate = String(row[1] || '').trim();
        const studentId = String(row[2] || '').trim().toUpperCase();
        if (!pdate || !studentId) continue;

        const deptRaw = String(row[3] || '').trim() as DeptCode;
        const dept: DeptCode = DEPTS.includes(deptRaw) ? deptRaw : 'CSE';
        const statusRaw = String(row[9] || '').trim();
        const payRaw = String(row[11] || '').trim();

        const existing = store.records.find(
          (r) => r.pdate === pdate && r.studentId.toUpperCase() === studentId,
        );

        if (existing) {
          existing.timestamp = String(row[0] || existing.timestamp).trim();
          existing.dept = dept;
          existing.phone = String(row[4] || existing.phone).trim();
          existing.guardian = String(row[5] || existing.guardian).trim();
          existing.due = String(row[6] || existing.due).trim();
          existing.dueDate = String(row[7] || existing.dueDate).trim();
          existing.email = String(row[8] || existing.email).trim().toLowerCase();
          existing.status = statusRaw === 'Approved' ? 'Approved' : 'Pending';
          existing.approved = String(row[10] || '').trim();
          existing.pay = payRaw === 'Paid' ? 'Paid' : 'Due';
          existing.remind = String(row[12] || '').trim();
          existing.semesterName = String(row[13] || existing.semesterName || '').trim();
          if (row[14]) {
            existing.applicationFileName = sanitizePdfFilename(String(row[14]).trim());
          }
          existing.sheetSynced = true;
          updated += 1;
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
            status: statusRaw === 'Approved' ? 'Approved' : 'Pending',
            approved: String(row[10] || '').trim(),
            pay: payRaw === 'Paid' ? 'Paid' : 'Due',
            remind: String(row[12] || '').trim(),
            semesterName: String(row[13] || '').trim(),
            ...(row[14] ? { applicationFileName: sanitizePdfFilename(String(row[14]).trim()) } : {}),
            sheetSynced: true,
          });
          imported += 1;
        }
      }

      const syncedAt = formatDhakaTimestamp();
      store.sheetSettings = {
        ...store.sheetSettings,
        spreadsheetId,
        spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        sheetName: tabName,
        lastSyncedAt: syncedAt,
      };
      writeStore(store);
      return { imported, updated, lastSyncedAt: syncedAt };
    });

    res.json({ ok: true, ...summary });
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
          r.applicationFileName || '',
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
    void withLock(() => {
      const store = readStore();
      if (store.lastAutoReminderDate === todayIso) return;
      executeReminders(store);
      writeStore(store);
    });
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
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FSIT Exam Permission server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
