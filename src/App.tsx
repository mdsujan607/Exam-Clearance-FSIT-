import { useEffect, useState } from 'react';
import { StudentFormView } from './components/StudentFormView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AppsScriptGuideView } from './components/AppsScriptGuideView';
import { SEMESTER_PRESETS, type AdminSessionUser } from './types';
import { signOutGoogleSheets } from './lib/googleWorkspace';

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
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('fsit-theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem('fsit-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);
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
        if (active && data?.authenticated && data?.user) {
          setAdminToken((prev) => prev || 'cookie');
          setAdminUser(data.user as AdminSessionUser);
        } else if (active && data && !data.authenticated) {
          setAdminToken(null);
          setAdminUser(null);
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
    <div className="min-h-screen flex flex-col bg-[#f4f6fb] text-slate-900 transition-colors duration-200 dark:bg-[#0b1120] dark:text-slate-100">
      <header className="border-b border-slate-200/90 bg-white/95 backdrop-blur-xs transition-colors duration-200 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex w-full items-center justify-between gap-8 px-4 py-3 sm:px-6 lg:px-8">
          {studentOnly ? (
            <div className="flex items-center gap-3 shrink-0">
              <div className="rounded-md bg-white px-1.5 py-0.5">
                <img
                  src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
                  alt="Daffodil International University"
                  className="h-9 w-auto object-contain sm:h-10"
                />
              </div>
              <span className="border-l border-slate-200 pl-3 text-sm font-bold tracking-tight text-[#1f4e79] whitespace-nowrap sm:text-base dark:border-slate-700 dark:text-sky-300">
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
              <div className="rounded-md bg-white px-1.5 py-0.5">
                <img
                  src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
                  alt="Daffodil International University"
                  className="h-9 w-auto object-contain sm:h-10"
                />
              </div>
              <span className="hidden border-l border-slate-200 pl-3 text-sm font-bold tracking-tight text-[#1f4e79] whitespace-nowrap sm:inline lg:text-base dark:border-slate-700 dark:text-sky-300">
                OFFICE OF THE DEAN, FSIT, DIU
              </span>
            </a>
          )}

          {!studentOnly && (
            <>
              <nav
                aria-label="Primary"
                className="flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
              >
                <button
                  type="button"
                  onClick={() => navigate('student')}
                  className={`cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 dark:hover:text-white ${
                    page === 'student' ? 'text-slate-900 underline dark:text-white' : ''
                  }`}
                >
                  Student Form
                </button>
                <button
                  type="button"
                  onClick={() => navigate('admin')}
                  className={`cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 dark:hover:text-white ${
                    page === 'admin' ? 'text-slate-900 underline dark:text-white' : ''
                  }`}
                >
                  Admin Console
                </button>
                <button
                  type="button"
                  onClick={() => navigate('guide')}
                  className={`hidden sm:inline-block cursor-pointer transition-colors hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 dark:hover:text-white ${
                    page === 'guide' ? 'text-slate-900 underline dark:text-white' : ''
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
                        ...(adminToken && adminToken !== 'cookie'
                          ? { headers: { Authorization: `Bearer ${adminToken}` } }
                          : {}),
                      }).catch(() => undefined);
                      void signOutGoogleSheets().catch(() => undefined);
                      setAdminToken(null);
                      setAdminUser(null);
                      if (page === 'admin') navigate('admin');
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Sign Out
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('admin')}
                    className="rounded-lg bg-gradient-to-r from-[#1f4e79] to-indigo-700 px-4 py-2 text-xs font-semibold text-white transition-all hover:opacity-95 whitespace-nowrap shrink-0"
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
            currentUser={adminUser}
            isDark={isDark}
            onToggleTheme={() => setIsDark((prev) => !prev)}
            onAuthenticated={(tok, user) => {
              setAdminToken(tok);
              setAdminUser(user);
            }}
            onUnauthorized={() => {
              setAdminToken(null);
              setAdminUser(null);
            }}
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

      <footer className="border-t border-slate-200 bg-white py-5 transition-colors duration-200 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex w-full flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
            <div className="inline-block rounded-md bg-white px-1.5 py-0.5">
              <img
                src="/assets/aistudio/DIU-Logo__1__78fb71d8.png"
                alt="Daffodil International University"
                className="h-7 w-auto object-contain"
              />
            </div>
            <p className="font-medium text-slate-700 dark:text-slate-200">@office the Dean, FSIT, DIU.</p>
            <p>
              {studentOnly ? 'Office Support' : 'System Admin & Backup'}: {meta.backupEmail} ·
              Timezone: Asia/Dhaka
            </p>
          </div>

          <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-700/80 dark:bg-slate-800/70">
            <img
              src="/assets/aistudio/Formal_Photo__Sujan__00d06a0a.jfif"
              alt="MD. SUJAN MIA"
              className="h-14 w-14 shrink-0 rounded-md border border-slate-200 bg-white object-cover object-top dark:border-slate-600"
            />
            <div className="text-xs leading-snug text-slate-600 dark:text-slate-300">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#1f4e79] dark:text-sky-400">
                System Developer
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">MD. SUJAN MIA</p>
              <p>Coordination Officer</p>
              <p>Office of the Dean, FSIT</p>
              <p className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">
                Cell:{' '}
                <a
                  href="tel:01847334798"
                  className="font-mono-tabular text-[#1f4e79] hover:underline dark:text-sky-400"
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
