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

export function buildStudentPaymentEmailBody(params: {
  studentId: string;
  due: string | number;
  dueDate: string;
}): string {
  const studentId = String(params.studentId || '').trim().toUpperCase();
  const formattedDue = formatDueAmount(params.due);
  const commitmentDate = String(params.dueDate || '').trim();
  const terminology = getPaymentTerminology(params.due);

  return (
    `Dear Student (ID: ${studentId}),\n\n` +
    `Assalamualaikum!\n\n` +
    `This is to inform you that your ${terminology} of BDT ${formattedDue} is to be paid by ${commitmentDate}, as per your submitted commitment.\n\n` +
    `You are kindly requested to settle the due amount within the committed date. For any payment-related clarification, please contact the Office of the Dean, FSIT.\n\n` +
    `Your prompt attention and cooperation are highly appreciated.\n\n` +
    `Best regards,\n` +
    `Office of the Dean, FSIT\n` +
    `Daffodil International University`
  );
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
