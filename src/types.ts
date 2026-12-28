export const DEPTS = ['CSE', 'SWE', 'CIS', 'MCT', 'ITM', 'RME', 'AIDE'] as const;

export type DeptCode = (typeof DEPTS)[number];
export type DeptScope = 'ALL' | DeptCode;

export const DEPT_FULL_NAMES: Record<DeptCode, string> = {
  CSE: 'Computer Science & Engineering',
  SWE: 'Software Engineering',
  CIS: 'Computing & Information System',
  MCT: 'Multimedia & Creative Technology',
  ITM: 'Information Technology & Management',
  RME: 'Robotics & Mechatronics Engineering',
  AIDE: 'Artificial Intelligence & Data Engineering',
};

export type PortalRole = 'super_admin' | 'admin' | 'viewer';
export type PortalUserStatus = 'Active' | 'Revoked';

export interface PortalUser {
  id: string;
  email: string;
  name: string;
  department: DeptScope;
  role: PortalRole;
  status: PortalUserStatus;
  protected?: boolean;
  addedBy?: string;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string | null;
}

export interface AdminSessionUser {
  id: string;
  email: string;
  name: string;
  department: DeptScope;
  role: PortalRole;
  isSuperAdmin: boolean;
}

export type ActivityCategory =
  | 'auth'
  | 'record'
  | 'email'
  | 'access'
  | 'settings'
  | 'sync'
  | 'student';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  isoTime: string;
  actorEmail: string;
  actorName: string;
  actorRole: PortalRole | 'student' | 'system';
  actorDept: DeptScope | 'STUDENT' | 'SYSTEM';
  category: ActivityCategory;
  action: string;
  target: string;
  dept?: DeptCode;
  details: string;
}

export const SEMESTER_PRESETS = [
  'Fall 2026 [Final Exam]',
  'Spring 2027 (Registration)',
] as const;

export type PermissionStatus = 'Pending' | 'Approved' | 'Rejected';
export type PaymentStatus = 'Due' | 'Paid';
export type AdminActionType = 'approve' | 'unapprove' | 'reject' | 'paid' | 'due';

export interface CommitmentDateEntry {
  id: string;
  date: string; // YYYY-MM-DD
  amount?: string; // optional installment amount
  note?: string; // optional extension/installment note
  addedAt?: string;
  addedBy?: string;
}

export interface PermissionRecord {
  id: string;
  row: number;
  timestamp: string;
  pdate: string;
  studentId: string;
  dept: DeptCode;
  phone: string;
  guardian: string;
  due: string;
  dueDate: string;
  commitmentDates?: CommitmentDateEntry[];
  email: string;
  status: PermissionStatus;
  approved: string;
  pay: PaymentStatus;
  remind: string;
  semesterName?: string;
  applicationFileId?: string;
  applicationFileName?: string;
  applicationFileSize?: number;
  applicationFileUrl?: string;
  applicationDriveFileId?: string;
  sheetSynced?: boolean;
}

export interface EmailLogEntry {
  id: string;
  sentAt: string;
  to: string;
  subject: string;
  body: string;
  kind: 'approval' | 'reminder' | 'followup' | 'summary';
  studentId?: string;
  phone?: string;
  dept?: DeptCode;
  deliveryStatus?: 'sent' | 'logged';
  sentBy?: string;
}

export interface SheetSettings {
  backupEmail: string;
  spreadsheetUrl: string;
  spreadsheetId: string;
  sheetName: string;
  lastSyncedAt: string | null;
  webhookUrl?: string;
  lastWebhookAt?: string | null;
  lastWebhookError?: string | null;
  driveFolderId?: string;
  driveFolderUrl?: string;
  semesterName?: string;
  semesterOptions?: string[];
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount: number;
}

export interface SheetMetadataResponse {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  tabs: SheetTabInfo[];
  selectedTab: string;
  sheetRowCount: number;
  totalSheetRows?: number;
  tabDataCounts?: Record<string, number>;
}

export interface AdminAuthStatus {
  pinConfigured: boolean;
  usingEnvPin: boolean;
  locked: boolean;
  retryAfterSeconds: number;
  googleLoginRequired: boolean;
  primaryAdmins: string[];
}

export interface AdminDashboardResponse {
  todayIso: string;
  todayDisplay: string;
  remindEveryDays: number;
  semesterName: string;
  semesterOptions: string[];
  currentUser: AdminSessionUser;
  usersCount?: number;
  activityCount?: number;
  records: PermissionRecord[];
  emails: EmailLogEntry[];
  lastAutoReminderDate: string | null;
  emailTemplate?: string | null;
  sheetSettings: SheetSettings;
}
