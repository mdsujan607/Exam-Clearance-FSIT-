import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Trash2,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import {
  DEPTS,
  type AdminSessionUser,
  type DeptScope,
  type PortalRole,
  type PortalUser,
} from '../types';

interface AccessControlPanelProps {
  adminToken: string;
  currentUser: AdminSessionUser;
  onUnauthorized: () => void;
  onUsersChanged?: () => void;
}

function formatDeptLabel(dept: DeptScope, isSuper?: boolean): string {
  if (isSuper) return 'FSIT Dean Office';
  if (dept === 'ALL') return 'All Departments';
  return `${dept} Only`;
}

export function AccessControlPanel({
  adminToken,
  currentUser,
  onUnauthorized,
  onUsersChanged,
}: AccessControlPanelProps) {
  const isAllDeptAdmin =
    currentUser.isSuperAdmin || (currentUser.role === 'admin' && currentUser.department === 'ALL');

  const [users, setUsers] = useState<PortalUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [deptInput, setDeptInput] = useState<DeptScope>(
    isAllDeptAdmin ? 'ALL' : currentUser.department,
  );
  const [roleInput, setRoleInput] = useState<'viewer' | 'admin'>('viewer');
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteUser, setConfirmDeleteUser] = useState<PortalUser | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users', {
        headers: { Authorization: `Bearer ${adminToken}` },
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; users?: PortalUser[]; error?: string };
      if (!res.ok || !data.ok) {
        setNotice({ text: data.error || 'Unable to load authorized users.', tone: 'err' });
        return;
      }
      setUsers(data.users || []);
    } catch {
      setNotice({ text: 'Network error loading authorized users.', tone: 'err' });
    } finally {
      setLoading(false);
    }
  }, [adminToken, onUnauthorized]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  async function handleGrant(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const email = emailInput.trim().toLowerCase();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setNotice({ text: 'Enter a valid Google email address.', tone: 'err' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          email,
          name: nameInput.trim(),
          department: isAllDeptAdmin ? deptInput : currentUser.department,
          role: roleInput,
        }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string; user?: PortalUser };
      if (!res.ok || !data.ok) {
        setNotice({ text: data.error || 'Could not grant access.', tone: 'err' });
        return;
      }
      setEmailInput('');
      setNameInput('');
      setRoleInput('viewer');
      setNotice({
        text: `Authorized ${email} (${roleInput === 'admin' ? 'Admin' : 'Viewer'}, ${
          isAllDeptAdmin ? formatDeptLabel(deptInput) : `${currentUser.department} Only`
        }).`,
        tone: 'ok',
      });
      await fetchUsers();
      onUsersChanged?.();
    } catch {
      setNotice({ text: 'Network error granting access.', tone: 'err' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateUser(
    user: PortalUser,
    patch: { department?: DeptScope; role?: PortalRole; status?: 'Active' | 'Revoked' },
    successText: string,
  ) {
    setBusyId(user.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        credentials: 'same-origin',
        body: JSON.stringify(patch),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setNotice({ text: data.error || 'Unable to update user access.', tone: 'err' });
        return;
      }
      setNotice({ text: successText, tone: 'ok' });
      await fetchUsers();
      onUsersChanged?.();
    } catch {
      setNotice({ text: 'Network error updating user access.', tone: 'err' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteUser(user: PortalUser) {
    setBusyId(user.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setNotice({ text: data.error || 'Unable to remove user.', tone: 'err' });
        return;
      }
      setConfirmDeleteUser(null);
      setNotice({ text: `Removed portal access for ${user.email}.`, tone: 'ok' });
      await fetchUsers();
      onUsersChanged?.();
    } catch {
      setNotice({ text: 'Network error removing user.', tone: 'err' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Authorize Email Address Card — matching reference layout */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4.5 w-4.5 text-indigo-600 dark:text-sky-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Authorize Email Address
            </h2>
          </div>
          {!isAllDeptAdmin && (
            <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-sky-300">
              Scoped to {currentUser.department} Only
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => void handleGrant(e)}
          className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end"
        >
          <div className="md:col-span-4">
            <label
              htmlFor="grant-email"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Email Address
            </label>
            <input
              id="grant-email"
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="name@gmail.com or user@daffodilvarsity.edu.bd"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="grant-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Full Name (optional)
            </label>
            <input
              id="grant-name"
              type="text"
              maxLength={100}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Faculty / Staff Name"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="grant-dept"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Department Access
            </label>
            <select
              id="grant-dept"
              value={isAllDeptAdmin ? deptInput : currentUser.department}
              disabled={!isAllDeptAdmin}
              onChange={(e) => setDeptInput(e.target.value as DeptScope)}
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:disabled:bg-slate-800/50"
            >
              {isAllDeptAdmin && <option value="ALL">All Departments (Full Portal)</option>}
              {DEPTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept} Only
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="grant-role"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Assigned Role
            </label>
            <select
              id="grant-role"
              value={roleInput}
              onChange={(e) => setRoleInput(e.target.value as 'viewer' | 'admin')}
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="viewer">Viewer (Read-Only)</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="md:col-span-1">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? 'Saving…' : 'Grant'}
            </button>
          </div>
        </form>

        <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Choose a department (like CSE, SWE, or All Departments) so the assigned email can only
          access that department&apos;s records. Assigning Admin with a department lets them manage
          users within that department only.
        </p>

        {notice && (
          <div
            role="status"
            className={`mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              notice.tone === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'border-red-200 bg-red-50 text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200'
            }`}
          >
            {notice.tone === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      {/* Authorized Portal Users Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-indigo-600 dark:text-sky-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Authorized Portal Users
            </h2>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold font-mono-tabular text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {users.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="px-5 py-3 whitespace-nowrap">Email &amp; Name</th>
                <th className="px-4 py-3 whitespace-nowrap">Department</th>
                <th className="px-4 py-3 whitespace-nowrap">Role</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
                <th className="px-5 py-3 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && users.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={5} className="px-5 py-4">
                      <div className="h-5 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No delegated users have been added yet. Use the form above to authorize an email
                    address.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const busy = busyId === u.id;
                  const isProtected = Boolean(u.protected || u.role === 'super_admin');
                  return (
                    <tr
                      key={u.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-mono-tabular text-[13px] font-bold text-slate-900 dark:text-white break-all">
                          {u.email}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {u.name || (isProtected ? 'Primary Institutional Administrator' : 'Authorized Staff')}
                          {u.lastLoginAt && (
                            <span className="ml-2 text-[11px] text-slate-400">
                              · Last login: {u.lastLoginAt}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isProtected ? (
                          <span className="text-[13px] font-medium text-slate-700 dark:text-slate-200">
                            FSIT Dean Office
                          </span>
                        ) : (
                          <select
                            aria-label={`Department access for ${u.email}`}
                            value={u.department}
                            disabled={busy || !isAllDeptAdmin}
                            onChange={(e) => {
                              const nextDept = e.target.value as DeptScope;
                              void handleUpdateUser(
                                u,
                                { department: nextDept },
                                `Updated department access for ${u.email} to ${formatDeptLabel(nextDept)}.`,
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            {isAllDeptAdmin && <option value="ALL">All Departments</option>}
                            {DEPTS.map((dept) => (
                              <option key={dept} value={dept}>
                                {dept} Only
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {isProtected ? (
                          <span className="text-[13px] font-bold text-indigo-700 dark:text-sky-400">
                            Admin (System)
                          </span>
                        ) : (
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            disabled={busy}
                            onChange={(e) => {
                              const nextRole = e.target.value as 'viewer' | 'admin';
                              void handleUpdateUser(
                                u,
                                { role: nextRole },
                                `Updated role for ${u.email} to ${nextRole === 'admin' ? 'Admin' : 'Viewer'}.`,
                              );
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-2 focus:outline-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            <option value="viewer">Viewer</option>
                            <option value="admin">Admin</option>
                          </select>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`text-xs font-bold ${
                            u.status === 'Active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {isProtected ? (
                          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
                            Protected
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            {u.status === 'Active' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdateUser(
                                    u,
                                    { status: 'Revoked' },
                                    `Revoked access for ${u.email}. They can no longer sign in.`,
                                  )
                                }
                                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline disabled:opacity-50 dark:text-sky-400 dark:hover:text-sky-300"
                              >
                                Revoke
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleUpdateUser(
                                    u,
                                    { status: 'Active' },
                                    `Restored access for ${u.email}.`,
                                  )
                                }
                                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Restore
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={busy}
                              title={`Remove ${u.email}`}
                              aria-label={`Delete ${u.email}`}
                              onClick={() => setConfirmDeleteUser(u)}
                              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirm Delete User Modal */}
      {confirmDeleteUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-user-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <h3
              id="delete-user-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Remove Authorized Email?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Permanently remove{' '}
              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                {confirmDeleteUser.email}
              </span>{' '}
              ({formatDeptLabel(confirmDeleteUser.department)} ·{' '}
              {confirmDeleteUser.role === 'admin' ? 'Admin' : 'Viewer'}) from the FSIT Admin Console?
              They will immediately lose access.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyId === confirmDeleteUser.id}
                onClick={() => setConfirmDeleteUser(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteUser.id}
                onClick={() => void handleDeleteUser(confirmDeleteUser)}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {busyId === confirmDeleteUser.id ? 'Removing…' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
