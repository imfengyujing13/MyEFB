import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Download,
  LogOut,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { formatSupabaseError } from '../services/cloudSyncService';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';
import { EfbSnapshot } from '../types/efb';
import { formatUtcZulu } from '../utils/timeUtils';

export type CloudSyncStatus = 'offline' | 'syncing' | 'synced' | 'error';

export interface SyncConflictState {
  userId: string;
  email: string;
  localSnapshot: EfbSnapshot;
  cloudSnapshot: EfbSnapshot;
  cloudUpdatedAt: string;
}

interface SyncModalProps {
  userEmail: string | null;
  syncStatus: CloudSyncStatus;
  lastSyncedUtc: string | null;
  syncError: string | null;
  conflict: SyncConflictState | null;
  onClose: () => void;
  onSignedIn: (userId: string, email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onPushLocalToCloud: () => Promise<void>;
  onPullCloudToLocal: () => Promise<void>;
  onResolveConflictUseCloud: () => Promise<void>;
  onResolveConflictUseLocal: () => Promise<void>;
  onExportBackup: () => void;
}

export const SyncModal: React.FC<SyncModalProps> = ({
  userEmail,
  syncStatus,
  lastSyncedUtc,
  syncError,
  conflict,
  onClose,
  onSignedIn,
  onSignOut,
  onPushLocalToCloud,
  onPullCloudToLocal,
  onResolveConflictUseCloud,
  onResolveConflictUseLocal,
  onExportBackup,
}) => {
  const { locale, t } = useI18n();
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formInfo, setFormInfo] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;

    setBusy(true);
    setFormError(null);
    setFormInfo(null);

    try {
      if (authMode === 'signin') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.user) {
          await onSignedIn(data.user.id, data.user.email || email.trim());
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.session && data.user) {
          await onSignedIn(data.user.id, data.user.email || email.trim());
        } else {
          setFormInfo(t.sync.signUpSuccessCheckEmail);
          setAuthMode('signin');
        }
      }
    } catch (err) {
      setFormError(formatSupabaseError(err, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-700/90 shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#006564]/40 via-[#111827] to-[#111827] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#006564]/40 border border-[#38BDF8]/30 text-[#38BDF8]">
              <Cloud className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">{t.sync.modalTitle}</h2>
              <p className="text-xs text-slate-400">{t.sync.modalSubtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Case 1: Env Not Configured -> Guest Local Mode */}
          {!isSupabaseConfigured ? (
            <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                <CloudOff className="w-4 h-4 text-slate-400" />
                <span>{t.sync.notConfiguredTitle}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t.sync.notConfiguredDesc}
              </p>
            </div>
          ) : conflict ? (
            /* Case 2: First-Login Conflict Resolution */
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                  <span>{t.sync.conflictTitle}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {t.sync.conflictDesc}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 space-y-1">
                  <div className="text-slate-400 font-semibold">{t.sync.localSummary}</div>
                  <div className="font-mono text-white">
                    {conflict.localSnapshot.dispatches.length} dispatches ·{' '}
                    {conflict.localSnapshot.logs.length} logs
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {conflict.localSnapshot.fleet.length} aircraft ·{' '}
                    {conflict.localSnapshot.routes.length} routes
                  </div>
                </div>
                <div className="rounded-xl bg-[#0B0F19] border border-[#38BDF8]/40 p-3.5 space-y-1">
                  <div className="text-[#38BDF8] font-semibold">{t.sync.cloudSummary}</div>
                  <div className="font-mono text-white">
                    {conflict.cloudSnapshot.dispatches.length} dispatches ·{' '}
                    {conflict.cloudSnapshot.logs.length} logs
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {formatUtcZulu(conflict.cloudUpdatedAt)}
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onResolveConflictUseCloud();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition disabled:opacity-50"
                >
                  <CloudDownload className="w-4 h-4" />
                  <span>{t.sync.useCloudBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onResolveConflictUseLocal();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 border border-slate-700 transition disabled:opacity-50"
                >
                  <CloudUpload className="w-4 h-4 text-amber-300" />
                  <span>{t.sync.useLocalBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={onExportBackup}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#0B0F19] hover:bg-slate-800 text-xs text-slate-300 border border-slate-800 transition"
                >
                  <Download className="w-4 h-4 text-[#38BDF8]" />
                  <span>{t.sync.exportFirstBtn}</span>
                </button>
              </div>
            </div>
          ) : userEmail ? (
            /* Case 3: Logged In Account View */
            <div className="space-y-4">
              <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{t.sync.signedInAs}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-[11px] px-2.5 py-0.5 rounded-full border ${
                      syncStatus === 'synced'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : syncStatus === 'syncing'
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30'
                        : syncStatus === 'error'
                        ? 'bg-red-500/15 text-red-300 border-red-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {syncStatus === 'syncing' && (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    )}
                    {syncStatus === 'synced' && <CheckCircle2 className="w-3 h-3" />}
                    {syncStatus === 'error' && <AlertTriangle className="w-3 h-3" />}
                    <span>
                      {syncStatus === 'synced'
                        ? t.sync.statusSynced
                        : syncStatus === 'syncing'
                        ? t.sync.statusSyncing
                        : syncStatus === 'error'
                        ? t.sync.statusError
                        : t.sync.statusOffline}
                    </span>
                  </span>
                </div>

                <div className="font-mono text-sm font-bold text-white break-all">
                  {userEmail}
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-800/80">
                  <span className="text-slate-400">{t.sync.lastSyncUtc}</span>
                  <span className="font-mono text-[#38BDF8]">
                    {lastSyncedUtc ? formatUtcZulu(lastSyncedUtc) : t.sync.neverSynced}
                  </span>
                </div>
              </div>

              {syncError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/40 p-3 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{syncError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy || syncStatus === 'syncing'}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onPushLocalToCloud();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition disabled:opacity-50"
                >
                  <CloudUpload className="w-4 h-4" />
                  <span>{t.sync.pushNowBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={busy || syncStatus === 'syncing'}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onPullCloudToLocal();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 border border-slate-700 transition disabled:opacity-50"
                >
                  <CloudDownload className="w-4 h-4 text-[#38BDF8]" />
                  <span>{t.sync.pullNowBtn}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                {t.sync.autoSyncNote}
              </p>

              <div className="pt-2 border-t border-slate-800 flex justify-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onSignOut();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg hover:bg-red-500/10 text-xs text-red-400 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.sync.signOutBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Case 4: Sign In / Sign Up Form */
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0B0F19] border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setFormError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    authMode === 'signin'
                      ? 'bg-[#006564] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.sync.tabSignIn}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setFormError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold transition ${
                    authMode === 'signup'
                      ? 'bg-[#006564] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.sync.tabSignUp}
                </button>
              </div>

              {formError && (
                <div className="rounded-xl bg-red-500/10 border border-red-500/40 p-3 text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {formInfo && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3 text-xs text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formInfo}</span>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">
                  {t.sync.emailLabel}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="captain@example.com"
                  className="w-full rounded-xl bg-[#0B0F19] border border-slate-700 px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">
                  {t.sync.passwordLabel}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full rounded-xl bg-[#0B0F19] border border-slate-700 px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 shadow-lg shadow-[#006564]/20 transition disabled:opacity-50"
              >
                {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{authMode === 'signin' ? t.sync.signInBtn : t.sync.signUpBtn}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
