interface AppsScriptGuideViewProps {
  onOpenStudentForm: () => void;
  onOpenAdmin: () => void;
}

export function AppsScriptGuideView({
  onOpenStudentForm,
  onOpenAdmin,
}: AppsScriptGuideViewProps) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-sm font-medium text-[#1f4e79]">Deployment &amp; Operations Reference</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          FSIT Portal, Google Sheets &amp; Render.com Guide
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Share the Student Form link for submissions, manage approvals and overdue
          SMS-via-email follow-ups in the Admin Console, and deploy from GitHub to Render.com.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">
            01. Daily Portal &amp; Google Sheets Workflow
          </h2>
          <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
            <li>
              <strong className="text-slate-900">1. Share Student URL:</strong> Students open
              the portal root URL (<span className="font-mono-tabular text-xs">/</span>) to
              submit their permission commitment. Use <strong>Copy Student Link</strong> in
              Admin Console.
            </li>
            <li>
              <strong className="text-slate-900">2. Sync with Google Sheets:</strong> Open{' '}
              <span className="font-mono-tabular text-xs">?page=admin</span> →{' '}
              <strong>Google Sheets</strong>, sign in with Google, verify{' '}
              <span className="font-mono-tabular text-xs">
                deanoffice-fsit@daffodilvarsity.edu.bd
              </span>
              , paste your Sheet link, and sync form records.
            </li>
            <li>
              <strong className="text-slate-900">3. Approve &amp; Track Payment:</strong>{' '}
              Confirm in-person approvals and mark Paid/Due. Paid records stop reminders.
            </li>
            <li>
              <strong className="text-slate-900">4. Send Follow-up SMS via Email:</strong> For
              any overdue or unpaid student, click <strong>Follow-up</strong> to customize and
              send a concise SMS-style notice to their email (and optional SMS email gateway).
            </li>
          </ol>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onOpenStudentForm}
              className="rounded-md bg-[#1f4e79] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a5c]"
            >
              Open Student Form
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Open Admin Console
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">
            02. Hosting on Render.com via GitHub
          </h2>
          <ul className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
            <li>
              <strong className="text-slate-900">1. Push to GitHub:</strong> Use the GitHub
              button in AI Studio to push this repository (includes{' '}
              <span className="font-mono-tabular text-xs">render.yaml</span> and{' '}
              <span className="font-mono-tabular text-xs">.node-version</span>).
            </li>
            <li>
              <strong className="text-slate-900">2. Create Render Web Service:</strong> Connect
              your GitHub repository on Render.com (Build:{' '}
              <span className="font-mono-tabular text-xs">npm install &amp;&amp; npm run build</span>,
              Start: <span className="font-mono-tabular text-xs">npm start</span>).
            </li>
            <li>
              <strong className="text-slate-900">3. Environment Variables:</strong> Set{' '}
              <span className="font-mono-tabular text-xs">ADMIN_PIN</span>,{' '}
              <span className="font-mono-tabular text-xs">
                ADMIN_EMAIL=deanoffice-fsit@daffodilvarsity.edu.bd
              </span>
              , and for live email/SMS-via-email delivery set{' '}
              <span className="font-mono-tabular text-xs">SMTP_HOST</span>,{' '}
              <span className="font-mono-tabular text-xs">SMTP_PORT</span>,{' '}
              <span className="font-mono-tabular text-xs">SMTP_USER</span>, and{' '}
              <span className="font-mono-tabular text-xs">SMTP_PASS</span>.
            </li>
            <li>
              <strong className="text-slate-900">4. Google Sign-In Domain:</strong> Add your
              Render URL (e.g.{' '}
              <span className="font-mono-tabular text-xs">https://your-app.onrender.com</span>)
              to Firebase Authentication → Authorized Domains so Google Sheets sign-in works on
              your live Render domain.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
