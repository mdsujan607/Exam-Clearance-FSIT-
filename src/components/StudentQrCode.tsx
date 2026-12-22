import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode, X } from 'lucide-react';

interface StudentQrCodeCardProps {
  semesterName: string;
  compact?: boolean;
}

export function useStudentFormQr(url: string) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1f4e79',
        light: '#ffffff',
      },
    })
      .then((res) => {
        if (active) {
          setDataUrl(res);
          setError('');
        }
      })
      .catch(() => {
        if (active) {
          setError('Unable to generate QR code.');
        }
      });
    return () => {
      active = false;
    };
  }, [url]);

  return { dataUrl, error };
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function downloadPosterPng(
  qrDataUrl: string,
  formUrl: string,
  semesterName: string,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    downloadDataUrl(qrDataUrl, 'FSIT_Student_Form_QR.png');
    return;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#1f4e79';
  ctx.fillRect(0, 0, canvas.width, 18);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#1f4e79';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('Faculty of Science and Information Technology (FSIT) · DIU', 450, 88);

  ctx.fillStyle = '#0f172a';
  ctx.font = '700 34px system-ui, -apple-system, sans-serif';
  const lines = wrapText(
    ctx,
    'Exam Permission and Commitment on Outstanding Dues and Followup',
    760,
  );
  lines.forEach((line, idx) => {
    ctx.fillText(line, 450, 146 + idx * 44);
  });

  const afterTitleY = 146 + lines.length * 44 + 14;
  ctx.fillStyle = '#475569';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Semester: ${semesterName}`, 450, afterTitleY);

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('QR load failed'));
    img.src = qrDataUrl;
  });

  const qrSize = 520;
  const qrX = (canvas.width - qrSize) / 2;
  const qrY = afterTitleY + 46;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);
  ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

  ctx.fillStyle = '#0f172a';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Scan to Open Student Form', 450, qrY + qrSize + 68);

  ctx.fillStyle = '#1f4e79';
  ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  const urlLines = wrapText(ctx, formUrl, 780);
  urlLines.forEach((line, idx) => {
    ctx.fillText(line, 450, qrY + qrSize + 106 + idx * 28);
  });

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(80, 1020);
  ctx.lineTo(820, 1020);
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('@office the Dean, FSIT, DIU.', 450, 1066);

  downloadDataUrl(canvas.toDataURL('image/png'), 'FSIT_Student_Form_QR_Poster.png');
}

export function StudentQrCodeCard({ semesterName }: StudentQrCodeCardProps) {
  const formUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?view=student` : '';
  const { dataUrl, error } = useStudentFormQr(formUrl);
  const [copied, setCopied] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6">
      <div className="flex items-center gap-2 text-[#1f4e79]">
        <QrCode className="h-4 w-4 shrink-0" />
        <h2 className="text-base font-bold text-slate-900">Student Form QR Code</h2>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
        Scan with a phone camera to open this form directly.
      </p>

      <div className="mt-4 flex flex-col items-center gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:gap-5">
        <div className="shrink-0 rounded-md border border-slate-200 bg-white p-2">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="QR code for FSIT Student Form"
              className="h-32 w-32"
            />
          ) : (
            <div className="flex h-32 w-32 items-center justify-center bg-slate-50 text-xs text-slate-500">
              {error || 'Loading…'}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <p className="text-xs font-medium text-slate-500">Semester: {semesterName}</p>
          <p className="mt-1 break-all font-mono-tabular text-[11px] text-slate-700">
            {formUrl}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
            <button
              type="button"
              disabled={!dataUrl}
              onClick={() => dataUrl && downloadDataUrl(dataUrl, 'FSIT_Student_Form_QR.png')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Save QR
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(formUrl).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface StudentQrCodeModalProps {
  semesterName: string;
  onClose: () => void;
}

export function StudentQrCodeModal({ semesterName, onClose }: StudentQrCodeModalProps) {
  const formUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?view=student` : '';
  const { dataUrl, error } = useStudentFormQr(formUrl);
  const [copied, setCopied] = useState(false);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="qr-dialog-title" className="text-lg font-bold text-slate-900">
              Student Form QR Code
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Semester: <span className="font-semibold text-slate-900">{semesterName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-md border border-slate-200 bg-slate-50 p-5">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="QR code linking to the FSIT Student Form"
              className="h-56 w-56 rounded bg-white p-2 border border-slate-200"
            />
          ) : (
            <div className="flex h-56 w-56 items-center justify-center bg-white text-sm text-slate-500 border border-slate-200">
              {error || 'Generating QR code…'}
            </div>
          )}
          <p className="mt-3 break-all text-center font-mono-tabular text-xs text-slate-700">
            {formUrl}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!dataUrl}
              onClick={() => dataUrl && downloadDataUrl(dataUrl, 'FSIT_Student_Form_QR.png')}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1f4e79] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a5c] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download QR
            </button>
            <button
              type="button"
              disabled={!dataUrl}
              onClick={() => dataUrl && void downloadPosterPng(dataUrl, formUrl, semesterName)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download Poster
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(formUrl).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? 'Copied' : 'Copy Link'}
          </button>
        </div>
      </div>
    </div>
  );
}
