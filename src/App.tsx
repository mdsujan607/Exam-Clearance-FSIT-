import { useEffect, useState } from 'react';
import { StudentFormView } from './components/StudentFormView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AppsScriptGuideView } from './components/AppsScriptGuideView';
import { SEMESTER_PRESETS } from './types';

type ActivePage = 'student' | 'admin' | 'guide';

function readPageFromUrl(): ActivePage {
  const params = new URLSearchParams(window.location.search);
  const page = params.get('page');
  if (page === 'admin') return 'admin';
  if (page === 'guide') return 'guide';
  return 'student';
}

function readStudentOnlyFromUrl(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'student' && !params.get('page');
}

export default function App() {
  const [page, setPage] = useState<ActivePage>(() => readPageFromUrl());
  const [studentOnly, setStudentOnly] = useState<boolean>(() => readStudentOnlyFromUrl());
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [meta, setMeta] = useState<{
    todayDisplay: string;
    todayIso: string;
    remindEveryDays: number;
    backupEmail: string;
    semesterName: string;
    semesterOptions: string[];
  }>({
    todayDisplay: '',
    todayIso: '',
    remindEveryDays: 3,
    backupEmail: 'deanoffice-fsit@daffodilvarsity.edu.bd',
    semesterName: 'Fall 2026 [Final Exam]',
    semesterOptions: [...SEMESTER_PRESETS],
  });

  useEffect(() => {
    const onPopState = () => {
      setPage(readPageFromUrl());
      setStudentOnly(readStudentOnlyFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/meta', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setMeta({
            todayDisplay: data.todayDisplay || '',
            todayIso: data.todayIso || '',
            remindEveryDays: Number(data.remindEveryDays) || 3,
            backupEmail: data.backupEmail || 'deanoffice-fsit@daffodilvarsity.edu.bd',
            semesterName: data.semesterName || 'Fall 2026 [Final Exam]',
            semesterOptions:
              Array.isArray(data.semesterOptions) && data.semesterOptions.length > 0
                ? data.semesterOptions
                : [...SEMESTER_PRESETS],
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/session', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.authenticated) {
          setAdminToken((prev) => prev || 'cookie');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function navigate(nextPage: ActivePage) {
    setPage(nextPage);
    setStudentOnly(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('view');
    if (nextPage === 'student') {
      url.searchParams.delete('page');
    } else {
      url.searchParams.set('page', nextPage);
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f6f9] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
          {studentOnly ? (
            <div className="flex items-center gap-3 shrink-0">
              <img
                src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
                alt="Daffodil International University"
                className="h-9 w-auto object-contain sm:h-10"
              />
              <span className="border-l border-slate-200 pl-3 text-sm font-bold tracking-tight text-[#1f4e79] whitespace-nowrap sm:text-base">
                OFFICE OF THE DEAN, FSIT, DIU
              </span>
            </div>
          ) : (
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('student');
              }}
              className="flex items-center gap-3 shrink-0"
            >
              <img
                src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
                alt="Daffodil International University"
                className="h-9 w-auto object-contain sm:h-10"
              />
              <span className="hidden border-l border-slate-200 pl-3 text-sm font-bold tracking-tight text-[#1f4e79] whitespace-nowrap sm:inline lg:text-base">
                OFFICE OF THE DEAN, FSIT, DIU
              </span>
            </a>
          )}

          {!studentOnly && (
            <>
              <nav
                aria-label="Primary"
                className="flex items-center gap-6 text-sm font-medium text-slate-600"
              >
                <button
                  type="button"
                  onClick={() => navigate('student')}
                  className={`cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 ${
                    page === 'student' ? 'text-slate-900 underline' : ''
                  }`}
                >
                  Student Form
                </button>
                <button
                  type="button"
                  onClick={() => navigate('admin')}
                  className={`cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 ${
                    page === 'admin' ? 'text-slate-900 underline' : ''
                  }`}
                >
                  Admin Console
                </button>
                <button
                  type="button"
                  onClick={() => navigate('guide')}
                  className={`hidden sm:inline-block cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 ${
                    page === 'guide' ? 'text-slate-900 underline' : ''
                  }`}
                >
                  Setup Guide
                </button>
              </nav>

              <div className="shrink-0">
                {adminToken ? (
                  <button
                    type="button"
                    onClick={() => {
                      void fetch('/api/admin/logout', {
                        method: 'POST',
                        credentials: 'same-origin',
                      }).catch(() => undefined);
                      setAdminToken(null);
                      if (page === 'admin') navigate('admin');
                    }}
                    className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('admin')}
                    className="rounded-md bg-[#1f4e79] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#163a5c] whitespace-nowrap shrink-0"
                  >
                    Admin Login
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </header>

      <main className="flex-1">
        {page === 'student' && (
          <StudentFormView
            todayDisplay={meta.todayDisplay}
            todayIso={meta.todayIso}
            backupEmail={meta.backupEmail}
            semesterName={meta.semesterName}
            studentOnly={studentOnly}
            onOpenAdmin={() => navigate('admin')}
          />
        )}
        {page === 'admin' && (
          <AdminConsoleView
            token={adminToken}
            onAuthenticated={(tok) => setAdminToken(tok)}
            onUnauthorized={() => setAdminToken(null)}
            onOpenStudentForm={() => navigate('student')}
            onSemesterUpdated={(nextName, nextOptions) =>
              setMeta((prev) => ({
                ...prev,
                semesterName: nextName,
                ...(Array.isArray(nextOptions) && nextOptions.length > 0
                  ? { semesterOptions: nextOptions }
                  : {}),
              }))
            }
          />
        )}
        {page === 'guide' && (
          <AppsScriptGuideView
            onOpenStudentForm={() => navigate('student')}
            onOpenAdmin={() => navigate('admin')}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white py-5">
        <div className="mx-auto flex max-w-[1400px] flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="space-y-1.5 text-xs text-slate-500">
            <img
              src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
              alt="Daffodil International University"
              className="h-7 w-auto object-contain"
            />
            <p className="font-medium text-slate-700">@office the Dean, FSIT, DIU.</p>
            <p>
              {studentOnly ? 'Office Support' : 'System Admin & Backup'}: {meta.backupEmail} ·
              Timezone: Asia/Dhaka
            </p>
          </div>

          <div className="flex items-center gap-3.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
            <img
              src="/assets/aistudio/Formal_Photo__Sujan__00d06a0a.jfif"
              alt="MD. SUJAN MIA"
              className="h-14 w-14 shrink-0 rounded-md border border-slate-200 bg-white object-cover object-top"
            />
            <div className="text-xs leading-snug text-slate-600">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#1f4e79]">
                System Developer
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">MD. SUJAN MIA</p>
              <p>Coordination Officer</p>
              <p>Office of the Dean, FSIT</p>
              <p className="mt-0.5 font-medium text-slate-800">
                Cell:{' '}
                <a
                  href="tel:01847334798"
                  className="font-mono-tabular text-[#1f4e79] hover:underline"
                >
                  01847334798
                </a>
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
