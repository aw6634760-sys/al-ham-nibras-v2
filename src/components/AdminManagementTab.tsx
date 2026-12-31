import React, {useCallback, useEffect, useState} from 'react';
import {
  Ban,
  CheckCircle2,
  KeyRound,
  Landmark,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  AlertCircle,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import type {AppUser, SessionInfo} from '@/src/types/app';
import {
  adminActivateProPlan,
  adminListUsersWithExactCounts,
  createTeacherAccount,
  deleteTeacherUser,
  fetchPaymentSettingsLive,
  getAdminOwnCheckedCount,
  getSubscriptionRemainingDays,
  isExpired,
  isSubscriptionActive,
  isVerifiedSuperAdmin,
  loadPaymentSettings,
  resetTeacherPassword,
  savePaymentSettingsLive,
  updateTeacherAccount,
  waitForFirebaseAuthReady,
} from '@/src/lib/storage';
import {getSyncMode} from '@/src/lib/storage';

interface AdminManagementTabProps {
  session: SessionInfo;
  refreshSignal: number;
}

type AdminUserRow = AppUser & {exactCheckedPapers: number};

export const AdminManagementTab: React.FC<AdminManagementTabProps> = ({
  session,
  refreshSignal,
}) => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [adminOwnCount, setAdminOwnCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [creating, setCreating] = useState(false);

  // Inline delete confirm & reset password modal state (never window.confirm/prompt)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [previewScreenshot, setPreviewScreenshot] = useState<{name: string; src: string} | null>(null);

  // Payment Settings (Meezan Raast Account Title, Account Number, WhatsApp Support)
  const [payTitle, setPayTitle] = useState(() => loadPaymentSettings().accountTitle);
  const [payNumber, setPayNumber] = useState(() => loadPaymentSettings().accountNumber);
  const [payWhatsapp, setPayWhatsapp] = useState(() => loadPaymentSettings().whatsappNumber);
  const [paySavedMsg, setPaySavedMsg] = useState<string | null>(null);

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const {syncedToCloud} = await savePaymentSettingsLive(session, {
        accountTitle: payTitle,
        accountNumber: payNumber,
        whatsappNumber: payWhatsapp,
      });
      setPaySavedMsg(
        syncedToCloud
          ? 'Payment & WhatsApp settings synced to Cloud Firestore.'
          : 'Saved locally (check Firestore rules/internet to sync).',
      );
      window.setTimeout(() => setPaySavedMsg(null), 3200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save payment settings.');
    }
  };

  const handleActivatePro = async (row: AdminUserRow) => {
    setError(null);
    setNotice(null);
    try {
      await adminActivateProPlan(session, row.id);
      setNotice(`Payment verified — Pro plan activated for 30 days for ${row.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate Pro plan.');
    }
  };

  const isAuthorizedAdmin = isVerifiedSuperAdmin(session);

  const loadData = useCallback(async () => {
    if (!isAuthorizedAdmin) return;
    setLoading(true);
    setError(null);
    try {
      await waitForFirebaseAuthReady();
      const [rows, ownCount] = await Promise.all([
        adminListUsersWithExactCounts(session),
        getAdminOwnCheckedCount(session),
      ]);
      setUsers(rows);
      setAdminOwnCount(ownCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load accounts.');
    } finally {
      setLoading(false);
    }
  }, [session, isAuthorizedAdmin]);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    void loadData();
    void waitForFirebaseAuthReady()
      .then(() => fetchPaymentSettingsLive())
      .then((live) => {
        setPayTitle(live.accountTitle);
        setPayNumber(live.accountNumber);
        setPayWhatsapp(live.whatsappNumber);
      });
  }, [loadData, refreshSignal, isAuthorizedAdmin]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);
    try {
      const created = await createTeacherAccount(session, {
        name,
        schoolName,
        email,
        password,
        expiresAt,
      });
      setName('');
      setSchoolName('');
      setEmail('');
      setPassword('');
      setExpiresAt('');
      setNotice(`Account created for ${created.name} (${created.email}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleBlock = async (row: AdminUserRow) => {
    setError(null);
    setNotice(null);
    const nextStatus = row.status === 'blocked' ? 'active' : 'blocked';
    await updateTeacherAccount(session, row.id, {status: nextStatus});
    setNotice(`${row.name} is now ${nextStatus}.`);
    await loadData();
  };

  const handleExpiryChange = async (row: AdminUserRow, dateStr: string) => {
    setError(null);
    await updateTeacherAccount(session, row.id, {expiresAt: dateStr});
    setNotice(`Updated validity date for ${row.name}.`);
    await loadData();
  };

  const handleDelete = async (row: AdminUserRow) => {
    setError(null);
    await deleteTeacherUser(session, row.id);
    setConfirmDeleteId(null);
    setNotice(`Deleted account ${row.name} and its isolated data.`);
    await loadData();
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    try {
      await resetTeacherPassword(session, resetTarget.id, newPassword);
      setNotice(`Password reset for ${resetTarget.name}.`);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password.');
    }
  };

  const totalCheckedAcrossTeachers = users.reduce((sum, u) => sum + u.exactCheckedPapers, 0);
  const activeCount = users.filter((u) => u.status === 'active' && !isExpired(u.expiresAt)).length;
  const blockedOrExpired = users.length - activeCount;

  if (!isAuthorizedAdmin) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm font-semibold text-red-700">
        Access Restricted: Admin Management is strictly reserved for the Super Admin account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Admin Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Registered Schools / Teachers</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {users.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Active Accounts</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {activeCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Blocked / Expired</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {blockedOrExpired}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Total Checked Papers</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {totalCheckedAcrossTeachers + adminOwnCount}
          </div>
        </div>
      </div>

      {/* Payment Settings (Editable Meezan Bank Raast Account Title, Account Number & WhatsApp Support) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Payment Settings (Meezan Bank Raast)</h2>
              <p className="text-[11px] text-slate-500">
                Shown on the 1 Month Pro Plan (PKR 50/mo) screen. Update anytime.
              </p>
            </div>
          </div>
          {paySavedMsg && (
            <span className="text-xs font-semibold text-emerald-700">{paySavedMsg}</span>
          )}
        </div>

        <form onSubmit={(e) => void handleSavePaymentSettings(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="adm-pay-title" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Meezan Account Title
            </label>
            <input
              id="adm-pay-title"
              type="text"
              value={payTitle}
              onChange={(e) => setPayTitle(e.target.value)}
              placeholder="Official Payment Account"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-pay-number" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Meezan Raast Account Number
            </label>
            <input
              id="adm-pay-number"
              type="text"
              value={payNumber}
              onChange={(e) => setPayNumber(e.target.value)}
              placeholder="03064275045"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-pay-wa" className="block text-[11px] font-semibold text-slate-600 mb-1">
              WhatsApp Support Number
            </label>
            <input
              id="adm-pay-wa"
              type="text"
              value={payWhatsapp}
              onChange={(e) => setPayWhatsapp(e.target.value)}
              placeholder="03034715413"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <button
            type="submit"
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer min-h-[36px]"
          >
            Save Payment Settings
          </button>
        </form>
      </section>

      {/* Create School / Teacher Account Form */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-emerald-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Create Teacher / School Account</h2>
              <p className="text-xs text-slate-500">
                Storage mode: {getSyncMode() === 'firebase' ? 'Live Firebase Cloud Sync (al-ham-nibras)' : 'Local IndexedDB + localStorage Sync'} · Strict per-account data isolation
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreate(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="adm-name" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Teacher Name
            </label>
            <input
              id="adm-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ayesha Khan"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-school" className="block text-[11px] font-semibold text-slate-600 mb-1">
              School Name
            </label>
            <input
              id="adm-school"
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="e.g. Al-Noor High School"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-email" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Email / Username
            </label>
            <input
              id="adm-email"
              type="text"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teacher@school.edu"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-pass" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Password
            </label>
            <input
              id="adm-pass"
              type="password"
              required
              minLength={4}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 4 characters"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div>
            <label htmlFor="adm-exp" className="block text-[11px] font-semibold text-slate-600 mb-1">
              Expiry Date (Optional)
            </label>
            <input
              id="adm-exp"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-5 flex justify-end pt-1">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer min-h-[42px]"
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? 'Creating...' : 'Create Account'}</span>
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Live Accounts Table */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Registered Accounts &amp; Paper Counts</h3>
            <p className="text-xs text-slate-500">
              Live numeric counts only — individual teacher papers and student results remain strictly private.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loading && users.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading accounts...</div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No teacher or school accounts created yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Use the form above to add schools or teachers. Each account gets isolated data and tracks exact checked papers here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Teacher / School</th>
                  <th className="py-2.5 px-3">Email / Login</th>
                  <th className="py-2.5 px-3">Plan Status</th>
                  <th className="py-2.5 px-3">Payment Screenshot &amp; Verify</th>
                  <th className="py-2.5 px-3">Validity / Expiry</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Checked Papers</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {users.map((row) => {
                  const expired = isExpired(row.expiresAt);
                  const sub = row.subscription;
                  const subActive = isSubscriptionActive(sub);
                  const remDays = getSubscriptionRemainingDays(sub);

                  let planLabel = 'No Plan';
                  let planClass = 'text-slate-500 font-medium';
                  if (row.status === 'blocked') {
                    planLabel = 'Blocked';
                    planClass = 'text-red-700 font-semibold';
                  } else if (sub?.status === 'pending_verification') {
                    planLabel = 'Pending Verification';
                    planClass = 'text-amber-700 font-semibold';
                  } else if (sub?.status === 'pro_active' && subActive) {
                    planLabel = `Pro Active (${remDays}d left)`;
                    planClass = 'text-emerald-700 font-semibold';
                  } else if (sub?.status === 'trial' && subActive) {
                    planLabel = `Trial (${remDays}d left)`;
                    planClass = 'text-emerald-700 font-medium';
                  } else if (sub?.status === 'expired' || expired) {
                    planLabel = 'Expired';
                    planClass = 'text-red-600 font-semibold';
                  } else {
                    planLabel = row.authProvider === 'google' ? 'No Plan' : 'Active';
                    planClass = row.authProvider === 'google' ? 'text-slate-500 font-medium' : 'text-emerald-700 font-semibold';
                  }

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{row.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.schoolName}
                          {row.authProvider === 'google' ? ' · Google' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-700">
                        {row.email}
                      </td>
                      <td className={`py-3 px-3 whitespace-nowrap ${planClass}`}>{planLabel}</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          {sub?.paymentScreenshot ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewScreenshot({
                                  name: `${row.name} (${row.email})`,
                                  src: sub.paymentScreenshot!,
                                })
                              }
                              className="group relative h-10 w-10 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 cursor-pointer shrink-0"
                              title="Click to enlarge payment screenshot"
                            >
                              <img
                                src={sub.paymentScreenshot}
                                alt={`Payment screenshot from ${row.name}`}
                                className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                              />
                            </button>
                          ) : (
                            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-dashed border-slate-200 text-slate-300 shrink-0" title="No screenshot uploaded">
                              <ImageIcon className="h-3.5 w-3.5" />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleActivatePro(row)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                            title="Mark payment verified and activate Pro plan for 30 days"
                          >
                            Active
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="date"
                          value={row.expiresAt || ''}
                          onChange={(e) => void handleExpiryChange(row, e.target.value)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700 focus:border-emerald-500 focus:outline-none"
                          aria-label={`Expiry date for ${row.name}`}
                        />
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-sm font-bold tabular-nums text-slate-900">
                        {row.exactCheckedPapers}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {confirmDeleteId === row.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleDelete(row)}
                              className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleToggleBlock(row)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 cursor-pointer"
                              title={row.status === 'blocked' ? 'Unblock account' : 'Block account'}
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(row);
                                setNewPassword('');
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
                              title="Reset password"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(row.id)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              title="Delete account"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <form
            onSubmit={(e) => void handleResetPassword(e)}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reset Password</h3>
                <p className="text-xs text-slate-500">{resetTarget.name} ({resetTarget.email})</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="password"
              required
              minLength={4}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password (min 4 chars)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 mb-4"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="flex-1 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Screenshot Enlarge Modal */}
      {previewScreenshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Payment screenshot preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewScreenshot(null);
          }}
        >
          <div className="relative max-w-2xl w-full rounded-2xl bg-white p-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
              <div className="text-sm font-bold text-slate-900 truncate">
                Payment Screenshot — {previewScreenshot.name}
              </div>
              <button
                type="button"
                onClick={() => setPreviewScreenshot(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={previewScreenshot.src}
              alt={previewScreenshot.name}
              className="max-h-[75vh] w-full rounded-xl object-contain bg-slate-50 border border-slate-200"
            />
          </div>
        </div>
      )}
    </div>
  );
};
