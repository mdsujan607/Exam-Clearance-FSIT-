import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { CheckCircle2, AlertCircle, ArrowRight, FileUp, FileText, X, Plus, Trash2 } from 'lucide-react';
import { DEPTS, type CommitmentDateEntry, type DeptCode } from '../types';
import { StudentQrCodeCard } from './StudentQrCode';

const MAX_PDF_BYTES = 2 * 1024 * 1024;

interface StudentFormViewProps {
  todayDisplay: string;
  todayIso: string;
  backupEmail: string;
  semesterName: string;
  studentOnly?: boolean;
  onOpenAdmin: () => void;
}

interface SubmittedReceipt {
  id: string;
  date: string;
  dept: string;
  due: string;
  dueDate: string;
  commitmentDates?: CommitmentDateEntry[];
  email: string;
  semesterName?: string;
  applicationFileName?: string;
  backedUpToSheet?: boolean;
}

export function StudentFormView({
  todayDisplay,
  todayIso,
  backupEmail,
  semesterName,
  studentOnly = false,
  onOpenAdmin,
}: StudentFormViewProps) {
  const [studentId, setStudentId] = useState('');
  const [email, setEmail] = useState('');
  const [dept, setDept] = useState<DeptCode | ''>('');
  const [phone, setPhone] = useState('');
  const [guardian, setGuardian] = useState('');
  const [due, setDue] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [extraCommitments, setExtraCommitments] = useState<
    Array<{ id: string; date: string; amount: string; note: string }>
  >([]);
  const [agree, setAgree] = useState(false);

  const [pdfFile, setPdfFile] = useState<{ name: string; size: number; base64: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);

  function handlePdfChange(e: ChangeEvent<HTMLInputElement>) {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) {
      setPdfFile(null);
      return;
    }
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setErrorMsg('Please select a PDF file (.pdf) for your Student Application.');
      e.target.value = '';
      setPdfFile(null);
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setErrorMsg('Approved Student Application PDF must be 2 MB or smaller.');
      e.target.value = '';
      setPdfFile(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
      if (!base64) {
        setErrorMsg('Could not read the selected PDF file.');
        setPdfFile(null);
        return;
      }
      setPdfFile({ name: file.name, size: file.size, base64 });
    };
    reader.onerror = () => {
      setErrorMsg('Failed to read the selected PDF file.');
      setPdfFile(null);
    };
    reader.readAsDataURL(file);
  }

  function clearPdf() {
    setPdfFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function resetForm() {
    setStudentId('');
    setEmail('');
    setDept('');
    setPhone('');
    setGuardian('');
    setDue('');
    setDueDate('');
    setExtraCommitments([]);
    setAgree(false);
    clearPdf();
    setErrorMsg('');
    setReceipt(null);
  }

  function addExtraCommitment() {
    if (extraCommitments.length >= 9) {
      setErrorMsg('You can add up to 10 commitment dates in total.');
      return;
    }
    setExtraCommitments((prev) => [
      ...prev,
      { id: `extra_${Date.now()}_${prev.length}`, date: '', amount: '', note: '' },
    ]);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanId = studentId.trim().toUpperCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = phone.trim();
    const cleanGuardian = guardian.trim();
    const cleanDue = due.trim();

    if (!cleanId || !dept || !cleanPhone || !cleanGuardian || !cleanDue || !dueDate || !cleanEmail) {
      setErrorMsg('Please fill in all required fields.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }
    if (!/^[0-9+\- ]{10,16}$/.test(cleanPhone) || !/^[0-9+\- ]{10,16}$/.test(cleanGuardian)) {
      setErrorMsg('Enter valid 10–16 character phone numbers.');
      return;
    }
    if (Number.isNaN(Number(cleanDue)) || Number(cleanDue) < 0) {
      setErrorMsg('Due amount must be a valid non-negative number.');
      return;
    }
    for (let i = 0; i < extraCommitments.length; i += 1) {
      const row = extraCommitments[i];
      if (!row.date.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.date.trim())) {
        setErrorMsg(`Please select a valid date for Additional Payment Date #${i + 2}.`);
        return;
      }
      if (row.amount.trim()) {
        const parsed = Number(row.amount.replace(/,/g, '').trim());
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000000) {
          setErrorMsg(`Enter a valid amount for Additional Payment Date #${i + 2}.`);
          return;
        }
      }
    }
    if (!pdfFile) {
      setErrorMsg('Please upload your Approved Student Application (.pdf, max 2 MB).');
      return;
    }
    if (!agree) {
      setErrorMsg('Please tick the commitment confirmation box.');
      return;
    }

    const builtCommitments =
      extraCommitments.length > 0
        ? [
            { date: dueDate, note: '1st commitment' },
            ...extraCommitments.map((row, idx) => ({
              date: row.date.trim(),
              ...(row.amount.trim() ? { amount: row.amount.replace(/,/g, '').trim() } : {}),
              note: row.note.trim() || `Installment #${idx + 2}`,
            })),
          ].sort((a, b) => a.date.localeCompare(b.date))
        : undefined;
    const latestDueDate =
      builtCommitments && builtCommitments.length > 0
        ? builtCommitments[builtCommitments.length - 1].date
        : dueDate;

    setSubmitting(true);
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: cleanId,
          email: cleanEmail,
          dept,
          phone: cleanPhone,
          guardian: cleanGuardian,
          due: cleanDue,
          dueDate: latestDueDate,
          ...(builtCommitments ? { commitmentDates: builtCommitments } : {}),
          semesterName,
          agree,
          ...(pdfFile
            ? {
                applicationPdfBase64: pdfFile.base64,
                applicationPdfName: pdfFile.name,
              }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        id?: string;
        date?: string;
        dueDate?: string;
        commitmentDates?: CommitmentDateEntry[];
        semesterName?: string;
        applicationFileName?: string;
        backedUpToSheet?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Submission failed. Please verify your details.');
        return;
      }
      setReceipt({
        id: data.id || cleanId,
        date: data.date || todayDisplay,
        dept,
        due: cleanDue,
        dueDate: data.dueDate || latestDueDate,
        commitmentDates: data.commitmentDates,
        email: cleanEmail,
        semesterName: data.semesterName || semesterName,
        applicationFileName: data.applicationFileName || pdfFile?.name,
        backedUpToSheet: data.backedUpToSheet,
      });
    } catch {
      setErrorMsg('Network error while submitting request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-8 border-b border-slate-200 pb-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#1f4e79]">
              Faculty of Science and Information Technology (FSIT) · DIU
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Exam Permission and Commitment on Outstanding Dues and Followup
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Semester:{' '}
              <span className="font-semibold text-slate-900">{semesterName}</span>
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-slate-600 font-mono-tabular">
            <span>Permission Date:</span>
            <span className="font-semibold text-slate-900">{todayDisplay || '...'}</span>
            <span aria-hidden="true">·</span>
            <span>Asia/Dhaka</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-7">
          <div className="rounded-lg border border-slate-200 border-t-4 border-t-[#1f4e79] bg-white p-6 sm:p-8">
            {receipt ? (
              <div className="py-4">
                <div className="flex items-center gap-3 text-emerald-700">
                  <CheckCircle2 className="h-7 w-7 shrink-0" />
                  <h2 className="text-xl font-bold text-slate-900">
                    Permission Request Recorded
                  </h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  Your one day exam permission request has been saved with{' '}
                  <span className="font-semibold text-amber-700">Pending</span> approval
                  status. Please confirm in person at the FSIT Exam Office to receive your
                  approval email.
                </p>

                <dl className="mt-6 grid grid-cols-1 gap-4 border-y border-slate-200 py-5 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Student ID</dt>
                    <dd className="mt-1 text-base font-semibold text-slate-900 font-mono-tabular">
                      {receipt.id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Permission Date</dt>
                    <dd className="mt-1 text-base font-semibold text-slate-900 font-mono-tabular">
                      {receipt.date}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Semester</dt>
                    <dd className="mt-1 text-sm font-medium text-slate-900">
                      {receipt.semesterName || semesterName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Department</dt>
                    <dd className="mt-1 text-sm font-medium text-slate-900">
                      {receipt.dept}
                    </dd>
                  </div>
                  <div className={receipt.commitmentDates && receipt.commitmentDates.length > 1 ? 'sm:col-span-2' : ''}>
                    <dt className="text-xs font-medium text-slate-500">
                      Committed Payment{receipt.commitmentDates && receipt.commitmentDates.length > 1 ? ` (${receipt.commitmentDates.length} dates)` : ''}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-slate-900 font-mono-tabular">
                      {receipt.due} BDT (active deadline: {receipt.dueDate})
                    </dd>
                    {receipt.commitmentDates && receipt.commitmentDates.length > 1 && (
                      <ul className="mt-2 space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
                        {receipt.commitmentDates.map((c, idx) => (
                          <li key={c.id || idx} className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono-tabular font-semibold">
                              #{idx + 1}: {c.date}
                              {c.amount ? ` · ${c.amount} BDT` : ''}
                            </span>
                            {c.note && <span className="text-slate-500">{c.note}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium text-slate-500">
                      Notification Email
                    </dt>
                    <dd className="mt-1 text-sm text-slate-900">{receipt.email}</dd>
                  </div>
                  {receipt.applicationFileName && (
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-medium text-slate-500">
                        Student Application (PDF)
                      </dt>
                      <dd className="mt-1 inline-flex items-center gap-1.5 text-sm text-slate-900">
                        <FileText className="h-4 w-4 text-[#1f4e79]" />
                        <span>{receipt.applicationFileName}</span>
                      </dd>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium text-slate-500">
                      FSIT System Admin &amp; Office Support
                    </dt>
                    <dd className="mt-1 text-sm text-slate-900">
                      {backupEmail}
                      {receipt.backedUpToSheet && (
                        <span className="ml-2 text-xs font-medium text-emerald-700">
                          · Backed up to Google Sheet
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-md bg-[#1f4e79] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#163a5c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f4e79] whitespace-nowrap shrink-0"
                  >
                    Submit another response
                  </button>
                  {!studentOnly && (
                    <button
                      type="button"
                      onClick={onOpenAdmin}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f4e79] whitespace-nowrap shrink-0"
                    >
                      Review in Admin Console
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="space-y-5">
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="student-id"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Student ID <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="student-id"
                      name="id"
                      type="text"
                      required
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                      placeholder="e.g. 241-15-1234"
                      autoComplete="off"
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono-tabular placeholder:font-sans placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dept"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Department <span className="text-red-700">*</span>
                    </label>
                    <select
                      id="dept"
                      name="dept"
                      required
                      value={dept}
                      onChange={(e) => setDept(e.target.value as DeptCode | '')}
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    >
                      <option value="">Select department</option>
                      {DEPTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <span className="block text-sm font-semibold text-slate-800">
                    Semester Name
                  </span>
                  <div className="mt-1.5 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-[#1f4e79]">
                    <span>{semesterName}</span>
                    <span className="text-xs font-normal text-slate-500">
                      Current active semester
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="email"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Email ID <span className="text-red-700">*</span>
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    autoComplete="off"
                    className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                  />
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="phone"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Contact Number (Student) <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      autoComplete="off"
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono-tabular placeholder:font-sans placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="guardian"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Contact Number (Guardian) <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="guardian"
                      name="guardian"
                      type="tel"
                      required
                      value={guardian}
                      onChange={(e) => setGuardian(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      autoComplete="off"
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono-tabular placeholder:font-sans placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="due"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Due Amount (BDT) <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="due"
                      name="due"
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      required
                      value={due}
                      onChange={(e) => setDue(e.target.value)}
                      placeholder="0"
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono-tabular placeholder:font-sans placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dueDate"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      Due Payment Date <span className="text-red-700">*</span>
                    </label>
                    <input
                      id="dueDate"
                      name="dueDate"
                      type="date"
                      required
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 font-mono-tabular focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20"
                    />
                    {todayIso && dueDate && dueDate < todayIso && (
                      <p className="mt-1 text-xs text-amber-700">
                        Note: Selected date is earlier than today ({todayIso}).
                      </p>
                    )}
                  </div>
                </div>

                {/* Optional Multiple Commitment Payment Dates */}
                <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        Multiple Payment Dates (Optional)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Add extra installment dates if you plan to pay in multiple parts. Admins can
                        adjust these dates if needed.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={addExtraCommitment}
                      className="inline-flex items-center gap-1 rounded-md border border-[#1f4e79]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1f4e79] transition-colors hover:bg-blue-50 whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Date
                    </button>
                  </div>

                  {extraCommitments.length > 0 && (
                    <div className="mt-3 space-y-2.5">
                      {extraCommitments.map((row, idx) => (
                        <div
                          key={row.id}
                          className="rounded-md border border-slate-200 bg-white p-2.5"
                        >
                          <div className="mb-1.5 flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-700">
                              Additional Payment Date #{idx + 2}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove payment date #${idx + 2}`}
                              onClick={() =>
                                setExtraCommitments((prev) =>
                                  prev.filter((item) => item.id !== row.id),
                                )
                              }
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              type="date"
                              required
                              aria-label={`Payment date #${idx + 2}`}
                              value={row.date}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExtraCommitments((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id ? { ...item, date: val } : item,
                                  ),
                                );
                              }}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20 sm:col-span-4"
                            />
                            <input
                              type="number"
                              min="0"
                              max="100000000"
                              step="any"
                              placeholder="Amount (opt.)"
                              aria-label={`Payment amount #${idx + 2}`}
                              value={row.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExtraCommitments((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id ? { ...item, amount: val } : item,
                                  ),
                                );
                              }}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20 sm:col-span-3"
                            />
                            <input
                              type="text"
                              maxLength={160}
                              placeholder="Note (e.g. 2nd installment)"
                              aria-label={`Payment note #${idx + 2}`}
                              value={row.note}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExtraCommitments((prev) =>
                                  prev.map((item) =>
                                    item.id === row.id ? { ...item, note: val } : item,
                                  ),
                                );
                              }}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1f4e79] focus:outline-2 focus:outline-[#1f4e79]/20 sm:col-span-5"
                            />
                          </div>
                        </div>
                      ))}
                      {(() => {
                        const allDates = [dueDate, ...extraCommitments.map((r) => r.date)]
                          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
                          .sort();
                        if (allDates.length > 0) {
                          return (
                            <p className="text-[11px] font-medium text-[#1f4e79]">
                              Active final deadline:{' '}
                              <span className="font-mono-tabular font-bold">
                                {allDates[allDates.length - 1]}
                              </span>
                            </p>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="application-pdf"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Student Application (PDF){' '}
                    <span className="text-xs font-normal text-slate-500">
                      (required · max 2 MB)
                    </span>{' '}
                    <span className="text-red-700">*</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="application-pdf"
                    name="applicationPdf"
                    type="file"
                    required
                    accept="application/pdf,.pdf"
                    onChange={handlePdfChange}
                    className="sr-only"
                  />
                  {pdfFile ? (
                    <div className="mt-1.5 flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span className="truncate font-medium">{pdfFile.name}</span>
                        <span className="shrink-0 text-xs text-emerald-700 font-mono-tabular">
                          ({(pdfFile.size / 1024).toFixed(0)} KB)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={clearPdf}
                        aria-label="Remove PDF"
                        className="shrink-0 rounded p-1 text-emerald-800 hover:bg-emerald-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <label
                      htmlFor="application-pdf"
                      className="mt-1.5 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-700 transition-colors hover:border-[#1f4e79] hover:bg-slate-100"
                    >
                      <FileUp className="h-4 w-4 shrink-0 text-[#1f4e79]" />
                      <span>Upload Approved Student Application (.pdf)</span>
                    </label>
                  )}
                </div>

                <div className="flex items-start gap-3 pt-2">
                  <input
                    id="agree"
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-[#1f4e79] focus:ring-[#1f4e79]"
                  />
                  <label
                    htmlFor="agree"
                    className="text-sm leading-relaxed text-slate-700 cursor-pointer"
                  >
                    I commit to pay the due amount by the date mentioned above and
                    confirm that the information given is correct.
                  </label>
                </div>

                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-md bg-[#1f4e79] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#163a5c] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f4e79]"
                >
                  {submitting ? 'Submitting…' : 'Submit Permission Request'}
                </button>
              </form>
            )}
          </div>
        </div>

        <aside className="space-y-6 lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8">
            <h2 className="text-base font-bold text-slate-900">
              Dues Application Process
            </h2>
            <ol className="mt-4 space-y-3 border-t border-slate-200 pt-4 text-sm leading-relaxed text-slate-700">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono-tabular text-xs font-semibold text-[#1f4e79]">
                  01.
                </span>
                <span>
                  Write a student application addressed to the Registrar, routed
                  through the Head of the Department and the Dean, FSIT.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono-tabular text-xs font-semibold text-[#1f4e79]">
                  02.
                </span>
                <span>
                  Visit the Accounts Office to verify and collect your current
                  dues status.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono-tabular text-xs font-semibold text-[#1f4e79]">
                  03.
                </span>
                <span>
                  Visit the Department Office to get a recommendation from
                  departmental officials.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono-tabular text-xs font-semibold text-[#1f4e79]">
                  04.
                </span>
                <span>
                  Finally, visit the Dean&apos;s Office (FSIT) for approval.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 shrink-0 font-mono-tabular text-xs font-semibold text-[#1f4e79]">
                  05.
                </span>
                <span>
                  Upload Approved Student Application by Scanning QR Code.
                </span>
              </li>
            </ol>
          </div>

          {!studentOnly && <StudentQrCodeCard semesterName={semesterName} />}
        </aside>
      </div>
    </div>
  );
}
