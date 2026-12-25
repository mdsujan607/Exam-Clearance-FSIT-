export const OUTSTANDING_DUE_THRESHOLD = 50000;

export function parseDueAmountNumber(raw: string | number | null | undefined): number {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function formatDueAmount(raw: string | number | null | undefined): string {
  const num = parseDueAmountNumber(raw);
  if (!num && !String(raw ?? '').trim()) return '0';
  if (!Number.isFinite(num)) return String(raw ?? '').trim();
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(num);
}

export function getPaymentTerminology(
  raw: string | number | null | undefined,
): 'Outstanding Due Payment' | 'Due Payment' {
  return parseDueAmountNumber(raw) > OUTSTANDING_DUE_THRESHOLD
    ? 'Outstanding Due Payment'
    : 'Due Payment';
}

export const DEFAULT_EMAIL_TEMPLATE =
  `Dear Student (ID: [Student ID]),\n\n` +
  `Assalamualaikum!\n\n` +
  `This is to inform you that your [Payment Type] of BDT [Due Amount] is to be paid by [Payment Commitment Date], as per your submitted commitment.\n\n` +
  `You are kindly requested to settle the due amount within the committed date. For any payment-related clarification, please contact the Office of the Dean, FSIT.\n\n` +
  `Your prompt attention and cooperation are highly appreciated.\n\n` +
  `Best regards,\n` +
  `Office of the Dean, FSIT\n` +
  `Daffodil International University`;

export function renderEmailTemplate(
  template: string | null | undefined,
  params: { studentId: string; due: string | number; dueDate: string },
): string {
  const source = template && template.trim() ? template.trim() : DEFAULT_EMAIL_TEMPLATE;
  const studentId = String(params.studentId || '').trim().toUpperCase();
  const formattedDue = formatDueAmount(params.due);
  const commitmentDate = String(params.dueDate || '').trim();
  const terminology = getPaymentTerminology(params.due);

  return source
    .replaceAll('[Student ID]', studentId)
    .replaceAll('[Payment Type]', terminology)
    .replaceAll('[Due Amount]', formattedDue)
    .replaceAll('[Payment Commitment Date]', commitmentDate);
}

export function convertMessageToTemplate(
  editedMessage: string,
  params: { studentId: string; due: string | number; dueDate: string },
): string {
  let out = editedMessage.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const studentId = String(params.studentId || '').trim().toUpperCase();
  const formattedDue = formatDueAmount(params.due);
  const rawDue = String(params.due ?? '').trim();
  const commitmentDate = String(params.dueDate || '').trim();
  const terminology = getPaymentTerminology(params.due);

  if (studentId) {
    out = out.replaceAll(studentId, '[Student ID]');
  }
  out = out.replaceAll(terminology, '[Payment Type]');
  out = out.replaceAll('Outstanding Due Payment', '[Payment Type]');
  out = out.replaceAll('Due Payment', '[Payment Type]');
  if (formattedDue && formattedDue !== '0') {
    out = out.replaceAll(`BDT ${formattedDue}`, 'BDT [Due Amount]');
    out = out.replaceAll(formattedDue, '[Due Amount]');
  }
  if (rawDue && rawDue !== formattedDue) {
    out = out.replaceAll(`BDT ${rawDue}`, 'BDT [Due Amount]');
    out = out.replaceAll(rawDue, '[Due Amount]');
  }
  if (commitmentDate) {
    out = out.replaceAll(commitmentDate, '[Payment Commitment Date]');
  }
  return out;
}

export function buildStudentPaymentEmailBody(params: {
  studentId: string;
  due: string | number;
  dueDate: string;
  template?: string | null;
}): string {
  return renderEmailTemplate(params.template, params);
}

export function buildStudentPaymentEmailSubject(
  kind: 'approval' | 'followup' | 'reminder',
  params: { studentId: string; due: string | number },
): string {
  const studentId = String(params.studentId || '').trim().toUpperCase();
  const formattedDue = formatDueAmount(params.due);
  const terminology = getPaymentTerminology(params.due);
  if (kind === 'approval') {
    return `Exam Permission APPROVED: ${terminology} (BDT ${formattedDue}) - ${studentId}`;
  }
  if (kind === 'reminder') {
    return `Reminder: ${terminology} (BDT ${formattedDue}) - ${studentId}`;
  }
  return `Follow-up: ${terminology} (BDT ${formattedDue}) - ${studentId}`;
}
