import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import {
  BACKUP_SCHEMA_VERSION,
  BackupPayloadSchema,
  ChangePasswordSchema,
  EncryptedBackupEnvelopeSchema,
  filterTransactions,
  getPeriodDateRange,
  parseCsvToBackupPayload,
  transactionsToCsv,
  type AnalyticsPeriodPreset,
  type BackupPayload,
  type EncryptedBackupEnvelope,
  type RestoreMode,
  type RestoreReport,
} from '@finmanager/shared';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FileText,
  Info,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  Table,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { UserAvatar } from '../components/ui/UserAvatar';
import { useAuth } from '../contexts/useAuth';
import { usePrivacy } from '../contexts/usePrivacy';
import { clearLocalDatabase, db } from '../db/database';
import { useBudgets } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { useTransactionsInRange } from '../hooks/useTransactions';
import { API_BASE_URL, ApiError, apiFetch } from '../lib/apiClient';
import { decryptBackupJson, encryptBackupJson } from '../lib/backupCrypto';
import { runSync, startSyncEngine, stopSyncEngine } from '../sync/syncEngine';

type ExportPeriod = AnalyticsPeriodPreset | 'all_time';
type AccountTab = 'portability' | 'account' | 'danger';

const ACCOUNT_TABS: Array<{ id: AccountTab; label: string }> = [
  { id: 'portability', label: 'Data Portability' },
  { id: 'account', label: 'Account Security' },
  { id: 'danger', label: 'Account Deletion' },
];

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PortabilityPage() {
  const { user, logout, deleteAccount } = useAuth();
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: AccountTab =
    rawTab === 'account' || rawTab === 'danger' ? rawTab : 'portability';

  const setActiveTab = (tab: AccountTab) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const [period, setPeriod] = useState<ExportPeriod>('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [confirmOverwriteText, setConfirmOverwriteText] = useState('');

  const [rawFileText, setRawFileText] = useState<string | null>(null);
  const [encryptedEnvelope, setEncryptedEnvelope] =
    useState<EncryptedBackupEnvelope | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [parsedBackup, setParsedBackup] = useState<BackupPayload | null>(null);
  const [previewReport, setPreviewReport] = useState<RestoreReport | null>(null);
  const [showFormatGuide, setShowFormatGuide] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [logoutAllDevices, setLogoutAllDevices] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [restoreStage, setRestoreStage] = useState<'idle' | 'uploading' | 'syncing' | 'done'>(
    'idle',
  );
  const [showRestoreConfirmModal, setShowRestoreConfirmModal] = useState(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const bounds = useMemo(() => {
    if (period === 'all_time') return null;
    return getPeriodDateRange(period, new Date(), 'Asia/Kolkata', {
      fromDate: customFrom || undefined,
      toDate: customTo || undefined,
    });
  }, [period, customFrom, customTo]);

  const dexieFromIso = useMemo(() => {
    if (!bounds) return undefined;
    const d = new Date(`${bounds.fromDate}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString();
  }, [bounds]);

  const dexieToIso = useMemo(() => {
    if (!bounds) return undefined;
    const d = new Date(`${bounds.toDate}T23:59:59.999Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString();
  }, [bounds]);

  const serverFromIso = bounds ? `${bounds.fromDate}T00:00:00+05:30` : undefined;
  const serverToIso = bounds ? `${bounds.toDate}T23:59:59.999+05:30` : undefined;

  const { data: categories = [] } = useCategories();
  const { data: budgets = [] } = useBudgets();
  const { data: transactions } = useTransactionsInRange(dexieFromIso, dexieToIso);

  const filteredTxs = useMemo(
    () =>
      filterTransactions(transactions, {
        fromDate: bounds?.fromDate,
        toDate: bounds?.toDate,
      }),
    [transactions, bounds],
  );

  const handleExportFormat = async (format: 'csv' | 'xlsx' | 'pdf' | 'json') => {
    if (format === 'csv') {
      const csv = transactionsToCsv(filteredTxs, categories);
      triggerDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        `finmanager-${period}.csv`,
      );
      toast.success('CSV exported from local ledger');
      return;
    }

    if (format === 'json') {
      const allRules = await db.recurringRules.filter((r) => r.deletedAt === null).toArray();
      const payload: BackupPayload = {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        user: {
          name: user?.name ?? 'User',
          email: user?.email,
          defaultCurrency: user?.defaultCurrency ?? 'INR',
        },
        categories,
        transactions: filteredTxs,
        budgets,
        recurringRules: allRules as unknown as Array<Record<string, unknown>>,
      };
      triggerDownload(
        new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
        `finmanager-${period}.json`,
      );
      toast.success('JSON exported from local ledger');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('Excel and PDF exports require an internet connection; CSV and JSON work offline.');
      return;
    }

    const params = new URLSearchParams();
    if (serverFromIso) params.set('from', serverFromIso);
    if (serverToIso) params.set('to', serverToIso);
    const qs = params.toString() ? `?${params.toString()}` : '';

    try {
      let res = await fetch(`${API_BASE_URL}/api/export/${format}${qs}`, {
        credentials: 'include',
      });
      if (res.status === 401) {
        const refreshed = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'FinManager' },
        });
        if (refreshed.ok) {
          res = await fetch(`${API_BASE_URL}/api/export/${format}${qs}`, {
            credentials: 'include',
          });
        }
      }
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      triggerDownload(blob, format === 'xlsx' ? 'finmanager-export.xlsx' : 'finmanager-report.pdf');
      toast.success(`${format.toUpperCase()} downloaded`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleFullBackup = async () => {
    try {
      const [allCats, allTxs, allBudgets, allRules] = await Promise.all([
        db.categories.filter((c) => c.deletedAt === null).toArray(),
        db.transactions.filter((t) => t.deletedAt === null).toArray(),
        db.budgets.filter((b) => b.deletedAt === null).toArray(),
        db.recurringRules.filter((r) => r.deletedAt === null).toArray(),
      ]);

      const payload: BackupPayload = {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        user: {
          name: user?.name ?? 'User',
          email: user?.email,
          defaultCurrency: user?.defaultCurrency ?? 'INR',
        },
        categories: allCats,
        transactions: allTxs,
        budgets: allBudgets,
        recurringRules: allRules as unknown as Array<Record<string, unknown>>,
      };

      const json = JSON.stringify(payload, null, 2);
      if (backupPassphrase.trim()) {
        const envelope = await encryptBackupJson(json, backupPassphrase.trim());
        triggerDownload(
          new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }),
          `finmanager-backup-encrypted-${new Date().toISOString().slice(0, 10)}.json`,
        );
        toast.success('Encrypted backup downloaded');
      } else {
        triggerDownload(
          new Blob([json], { type: 'application/json' }),
          `finmanager-backup-${new Date().toISOString().slice(0, 10)}.json`,
        );
        toast.success('Full JSON backup downloaded');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Backup failed');
    }
  };

  const runDryRunPreview = async (payload: BackupPayload, mode: RestoreMode) => {
    setIsBusy(true);
    try {
      const report = await apiFetch<RestoreReport>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({ mode, dryRun: true, backup: payload }),
      });
      setPreviewReport(report);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Preview failed');
      setPreviewReport(null);
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPreviewReport(null);
    setParsedBackup(null);
    setEncryptedEnvelope(null);
    setConfirmOverwriteText('');
    setRestoreStage('idle');

    try {
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith('.csv')) {
        const text = await file.text();
        setRawFileText(text);
        const payload = parseCsvToBackupPayload(text, {
          userName: user?.name ?? 'User',
          defaultCurrency: user?.defaultCurrency ?? 'INR',
        });
        if (payload.transactions.length === 0) {
          toast.error('No valid transactions found in CSV (check Date & Amount columns)');
          return;
        }
        setParsedBackup(payload);
        await runDryRunPreview(payload, restoreMode);
        return;
      }

      if (lowerName.endsWith('.xlsx')) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          toast.error('Excel (.xlsx) import requires an internet connection; CSV and JSON work offline.');
          return;
        }
        setIsBusy(true);
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i] ?? 0);
        }
        const base64 = btoa(binary);
        const res = await apiFetch<{ backup: BackupPayload }>('/api/backup/parse-xlsx', {
          method: 'POST',
          body: JSON.stringify({ base64 }),
        });
        setRawFileText('xlsx');
        setParsedBackup(res.backup);
        await runDryRunPreview(res.backup, restoreMode);
        return;
      }

      const text = await file.text();
      setRawFileText(text);
      const json: unknown = JSON.parse(text);

      const encParsed = EncryptedBackupEnvelopeSchema.safeParse(json);
      if (encParsed.success) {
        setEncryptedEnvelope(encParsed.data);
        toast.info('Encrypted backup detected. Enter passphrase to decrypt.');
        return;
      }

      const plainParsed = BackupPayloadSchema.safeParse(json);
      if (!plainParsed.success) {
        toast.error(plainParsed.error.issues[0]?.message ?? 'Invalid backup file');
        return;
      }

      setParsedBackup(plainParsed.data);
      await runDryRunPreview(plainParsed.data, restoreMode);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not parse backup/import file',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleDecrypt = async () => {
    if (!encryptedEnvelope || !decryptPassphrase) return;
    try {
      const plainJson = await decryptBackupJson(encryptedEnvelope, decryptPassphrase);
      const parsed = BackupPayloadSchema.safeParse(JSON.parse(plainJson));
      if (!parsed.success) {
        toast.error('Decrypted file has an invalid schema');
        return;
      }
      setParsedBackup(parsed.data);
      setEncryptedEnvelope(null);
      await runDryRunPreview(parsed.data, restoreMode);
    } catch {
      toast.error('Wrong passphrase or corrupted encrypted backup');
    }
  };

  const handleRequestRestore = () => {
    if (!parsedBackup) return;
    if (restoreMode === 'overwrite' && confirmOverwriteText !== 'RESTORE') {
      toast.error('Type RESTORE to confirm overwrite');
      return;
    }
    setShowRestoreConfirmModal(true);
  };

  const handleConfirmRestore = async () => {
    if (!parsedBackup) return;
    if (restoreMode === 'overwrite' && confirmOverwriteText !== 'RESTORE') {
      toast.error('Type RESTORE to confirm overwrite');
      return;
    }

    setShowRestoreConfirmModal(false);
    setIsBusy(true);
    setRestoreStage('uploading');
    try {
      const report = await apiFetch<RestoreReport>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({ mode: restoreMode, dryRun: false, backup: parsedBackup }),
      });
      setPreviewReport(report);
      setRestoreStage('syncing');
      await runSync();
      setRestoreStage('done');
      toast.success(
        `Uploaded & synced: ${report.added.transactions} added, ${report.updated.transactions} updated (${report.skippedDuplicates.transactions} duplicates skipped)`,
      );
    } catch (err) {
      setRestoreStage('idle');
      toast.error(err instanceof ApiError ? err.message : 'Restore failed');
    } finally {
      setIsBusy(false);
    }
  };

  const handlePurgeData = async () => {
    if (purgeConfirmText !== 'PURGE') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('Purging server data requires an internet connection');
      return;
    }

    setIsBusy(true);
    try {
      stopSyncEngine();
      await apiFetch<{ ok: true }>('/api/account/purge-data', { method: 'POST' });
      await clearLocalDatabase();
      if (user?.id) {
        startSyncEngine(user.id);
      }
      setPurgeConfirmText('');
      toast.success('All data purged — starting fresh with default categories');
    } catch (err) {
      if (user?.id) {
        startSyncEngine(user.id);
      }
      toast.error(err instanceof ApiError ? err.message : 'Failed to purge data');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRequestDeleteAccount = () => {
    if (deleteConfirmText !== 'DELETE') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('Deleting your account requires an internet connection');
      return;
    }
    setShowDeleteConfirmModal(true);
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('Deleting your account requires an internet connection');
      setShowDeleteConfirmModal(false);
      return;
    }

    setIsBusy(true);
    try {
      await deleteAccount();
      setShowDeleteConfirmModal(false);
      toast.success('Your account and all data have been permanently deleted');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to delete account');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section aria-labelledby="account-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="account-heading" className="text-title text-foreground">
            Settings
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Account, preferences, data portability, and security.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Account sections"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-control border border-subtle bg-card p-1"
        >
          {ACCOUNT_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${active
                  ? tab.id === 'danger'
                    ? 'text-expense'
                    : 'text-foreground'
                  : 'text-muted hover:text-foreground'
                  }`}
              >
                {active && (
                  <motion.span
                    layoutId="account-tab-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-surface"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'portability' && (
        <div className="space-y-5">
          {/* Export Card */}
          <div className="fm-card space-y-4 p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-heading text-foreground">Export transactions</h2>
              <div className="inline-flex max-w-full gap-1 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: 'this_month', label: 'This Month' },
                    { id: 'last_3_months', label: '3 Months' },
                    { id: 'financial_year', label: 'FY' },
                    { id: 'custom', label: 'Custom' },
                    { id: 'all_time', label: 'All Time' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${period === opt.id
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'bg-surface text-muted hover:bg-surface-hover hover:text-foreground'
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {period === 'custom' && (
              <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                <input
                  type="date"
                  aria-label="From date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground"
                />
                <input
                  type="date"
                  aria-label="To date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => void handleExportFormat('csv')}
                className="flex flex-col items-start gap-2 rounded-xl bg-surface p-3.5 text-left transition-colors hover:bg-surface-hover"
              >
                <Table className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <p className="text-[13px] font-medium text-foreground">CSV</p>
                  <p className="text-[11px] text-muted">Works offline</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleExportFormat('xlsx')}
                className="flex flex-col items-start gap-2 rounded-xl bg-surface p-3.5 text-left transition-colors hover:bg-surface-hover"
              >
                <FileSpreadsheet className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <div>
                  <p className="text-[13px] font-medium text-foreground">Excel (.xlsx)</p>
                  <p className="text-[11px] text-muted">Server export</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleExportFormat('pdf')}
                className="flex flex-col items-start gap-2 rounded-xl bg-surface p-3.5 text-left transition-colors hover:bg-surface-hover"
              >
                <FileText className="h-4 w-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                <div>
                  <p className="text-[13px] font-medium text-foreground">PDF Report</p>
                  <p className="text-[11px] text-muted">Charts + table</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleExportFormat('json')}
                className="flex flex-col items-start gap-2 rounded-xl bg-surface p-3.5 text-left transition-colors hover:bg-surface-hover"
              >
                <FileJson className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <div>
                  <p className="text-[13px] font-medium text-foreground">JSON</p>
                  <p className="text-[11px] text-muted">Works offline</p>
                </div>
              </button>
            </div>
          </div>

          {/* Full Encrypted Backup + Restore Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Full Backup */}
            <div className="fm-card space-y-4 p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <h2 className="text-heading text-foreground">Full JSON backup</h2>
              </div>
              <p className="text-xs text-muted">
                Downloads all categories, transactions, budgets, and recurring rules in a versioned
                schema (v{BACKUP_SCHEMA_VERSION}).
              </p>

              <div>
                <label htmlFor="backup-passphrase" className="block text-xs font-medium text-muted">
                  Optional passphrase (AES-GCM 256-bit)
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    aria-hidden="true"
                  />
                  <input
                    id="backup-passphrase"
                    type="password"
                    autoComplete="off"
                    value={backupPassphrase}
                    onChange={(e) => setBackupPassphrase(e.target.value)}
                    placeholder="Leave blank for unencrypted JSON"
                    className="fm-input pl-9 text-xs"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleFullBackup()}
                className="fm-btn-primary w-full py-2.5 text-xs"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download full backup
              </button>
            </div>

            {/* Restore */}
            <div className="fm-card space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Upload className="h-5 w-5 text-emerald-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    Import / Restore (JSON, CSV, Excel)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFormatGuide((prev) => !prev)}
                  aria-expanded={showFormatGuide}
                  className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface/60 px-2.5 py-1 text-[11px] font-medium text-muted hover:text-foreground"
                >
                  <Info className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                  <span>Format Guide</span>
                  {showFormatGuide ? (
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showFormatGuide && (
                <div className="rounded-xl border border-subtle bg-surface/50 p-3.5 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">CSV / Excel (.xlsx) Column Guide</p>
                    <button
                      type="button"
                      onClick={() => {
                        const sampleCsv = [
                          'Date,Type,Category,Amount,Currency,Payment Mode,Description,Tags',
                          '2026-12-28,expense,Food,450.50,INR,UPI,Lunch at Cafe,work; lunch',
                          '2026-12-01,income,Salary,85000.00,INR,NetBanking,Monthly Salary,payroll',
                        ].join('\n');
                        triggerDownload(
                          new Blob([sampleCsv], { type: 'text/csv;charset=utf-8' }),
                          'finmanager-import-template.csv',
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-400 hover:bg-indigo-500/25"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      Sample CSV
                    </button>
                  </div>

                  <ul className="space-y-1 text-[11px] text-muted">
                    <li>
                      <strong className="text-foreground">Required:</strong>{' '}
                      <code className="font-mono text-foreground">Date</code> (
                      <code className="font-mono">YYYY-MM-DD</code> or ISO; aliases:{' '}
                      <em>Transaction Date</em>, <em>Occurred At</em>) &amp;{' '}
                      <code className="font-mono text-foreground">Amount</code> (e.g.{' '}
                      <code className="font-mono">450.50</code> or{' '}
                      <code className="font-mono">-450.50</code>; negative auto-sets expense).
                    </li>
                    <li>
                      <strong className="text-foreground">Optional:</strong>{' '}
                      <code className="font-mono">Type</code> (
                      <code className="font-mono">expense</code> / <code className="font-mono">income</code>{' '}
                      / <code className="font-mono">debit</code> / <code className="font-mono">credit</code>),{' '}
                      <code className="font-mono">Category</code> (auto-created if new),{' '}
                      <code className="font-mono">Payment Mode</code> (
                      <code className="font-mono">UPI</code>, <code className="font-mono">Cash</code>,{' '}
                      <code className="font-mono">Card</code>, <code className="font-mono">NetBanking</code>
                      ), <code className="font-mono">Currency</code> (defaults to{' '}
                      <code className="font-mono">{user?.defaultCurrency ?? 'INR'}</code>),{' '}
                      <code className="font-mono">Description</code> (aliases: <em>Note</em>,{' '}
                      <em>Merchant</em>, <em>Narration</em>), <code className="font-mono">Tags</code>{' '}
                      (semicolon-separated).
                    </li>
                    <li>
                      <strong className="text-foreground">Excel (.xlsx):</strong> Reads the{' '}
                      <code className="font-mono">Transactions</code> sheet (or the first sheet) with
                      row 1 as headers.
                    </li>
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex gap-2">
                  {(['merge', 'overwrite'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setRestoreMode(mode);
                        if (parsedBackup) void runDryRunPreview(parsedBackup, mode);
                      }}
                      className={`flex-1 rounded-control border py-2 text-xs font-medium capitalize transition-colors ${restoreMode === mode
                        ? mode === 'overwrite'
                          ? 'border-rose-500/40 bg-rose-500/12 text-rose-600 dark:text-rose-400'
                          : 'border-indigo-500/40 bg-indigo-500/12 text-foreground'
                        : 'border-subtle bg-surface text-muted hover:text-foreground'
                        }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted">
                  {restoreMode === 'merge'
                    ? 'Merge adds new records and skips duplicates without removing existing data.'
                    : 'Overwrite replaces existing data by soft-deleting current records first.'}
                </p>
              </div>

              <input
                type="file"
                accept=".json,.csv,.xlsx,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                aria-label="Select JSON, CSV, or Excel file to import"
                onChange={(e) => void handleFileSelected(e)}
                className="block w-full text-xs text-muted file:mr-3 file:rounded-xl file:border-0 file:bg-surface file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
              />

              {encryptedEnvelope && (
                <div className="flex gap-2">
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label="Enter backup passphrase"
                    placeholder="Enter backup passphrase"
                    value={decryptPassphrase}
                    onChange={(e) => setDecryptPassphrase(e.target.value)}
                    className="flex-1 rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDecrypt()}
                    className="rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white"
                  >
                    Decrypt
                  </button>
                </div>
              )}

              {parsedBackup && (restoreStage === 'uploading' || restoreStage === 'syncing') && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs space-y-1"
                >
                  <p className="font-semibold text-foreground">
                    {restoreStage === 'uploading'
                      ? `Uploading ${parsedBackup.transactions.length} transactions, ${parsedBackup.categories.length} categories, and ${parsedBackup.budgets.length} budgets to database...`
                      : `Saved on server (${previewReport?.added.transactions ?? 0} added, ${previewReport?.updated.transactions ?? 0} updated, ${previewReport?.skippedDuplicates.transactions ?? 0} skipped). Syncing to local database...`}
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className={`h-full rounded-full bg-indigo-500 transition-all duration-300 ${restoreStage === 'uploading' ? 'w-1/2 animate-pulse' : 'w-5/6 animate-pulse'
                        }`}
                    />
                  </div>
                </div>
              )}

              {rawFileText && previewReport && restoreStage !== 'uploading' && restoreStage !== 'syncing' && (
                <div
                  className={`rounded-xl border p-3 text-xs space-y-1.5 ${previewReport.dryRun
                    ? 'border-subtle bg-surface/50'
                    : 'border-emerald-500/30 bg-emerald-500/10'
                    }`}
                >
                  <p className="font-semibold text-foreground">
                    {previewReport.dryRun
                      ? `Dry-Run Preview (${previewReport.mode})`
                      : `Restore Complete & Synced (${previewReport.mode})`}
                  </p>
                  <p className="text-muted">
                    Added: {previewReport.added.categories} cats, {previewReport.added.transactions} txs,{' '}
                    {previewReport.added.budgets} budgets
                  </p>
                  <p className="text-muted">
                    Skipped duplicates: {previewReport.skippedDuplicates.transactions} txs · Updated:{' '}
                    {previewReport.updated.transactions} txs
                  </p>
                </div>
              )}

              {parsedBackup && restoreMode === 'overwrite' && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Overwrite soft-deletes existing data. Type RESTORE to confirm.
                  </p>
                  <input
                    type="text"
                    value={confirmOverwriteText}
                    onChange={(e) => setConfirmOverwriteText(e.target.value)}
                    placeholder="Type RESTORE"
                    className="w-full rounded-lg border border-rose-500/30 bg-card px-2.5 py-1.5 font-mono text-xs text-foreground"
                  />
                </div>
              )}

              {parsedBackup && (
                <button
                  type="button"
                  disabled={
                    isBusy || (restoreMode === 'overwrite' && confirmOverwriteText !== 'RESTORE')
                  }
                  onClick={handleRequestRestore}
                  className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:bg-emerald-500 disabled:opacity-50"
                >
                  {restoreStage === 'uploading'
                    ? `Uploading ${parsedBackup.transactions.length} transactions to DB...`
                    : restoreStage === 'syncing'
                      ? 'Syncing to local device...'
                      : isBusy
                        ? 'Processing...'
                        : `Confirm ${restoreMode === 'overwrite' ? 'Overwrite' : 'Merge'} Restore (${parsedBackup.transactions.length} txs)`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Account, Preferences & Security */}
      {activeTab === 'account' && user && (
        <div className="space-y-4">
          {/* Profile & Preferences */}
          <div className="fm-card divide-y divide-subtle overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex min-w-0 items-center gap-3.5">
                <UserAvatar user={user} sizeClass="h-11 w-11 text-sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
                  <p className="truncate text-xs text-muted">{user.email}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-subtle">
                    Currency: {user.defaultCurrency}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="fm-btn-secondary h-8 px-3 text-xs text-expense hover:bg-rose-500/10"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
              <div>
                <p className="text-[13px] font-medium text-foreground">Privacy mode</p>
                <p className="text-xs text-muted">Blur monetary amounts across screens and charts.</p>
              </div>
              <button
                type="button"
                onClick={togglePrivacyBlur}
                className="fm-btn-secondary h-8 px-3 text-xs"
              >
                {privacyBlur ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Hidden
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Visible
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Security / Password */}
          <div className="fm-card space-y-4 p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <div>
                <h2 className="text-heading text-foreground">Security</h2>
                <p className="text-xs text-muted">
                  Manage password for <span className="font-medium text-foreground">{user.email}</span>
                </p>
              </div>
            </div>

            {user.hasPassword ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPasswordError(null);

                  if (newPassword !== confirmNewPassword) {
                    setPasswordError('New passwords do not match');
                    return;
                  }

                  const parsed = ChangePasswordSchema.safeParse({
                    currentPassword,
                    newPassword,
                    logoutAllDevices,
                  });
                  if (!parsed.success) {
                    const firstIssue = parsed.error.issues[0];
                    setPasswordError(firstIssue?.message ?? 'Invalid password input');
                    return;
                  }

                  setIsUpdatingPassword(true);
                  try {
                    const res = await apiFetch<{ ok: true; loggedOut: boolean }>(
                      '/api/auth/change-password',
                      {
                        method: 'POST',
                        body: JSON.stringify(parsed.data),
                      },
                    );
                    setCurrentPassword('');
                    setNewPassword('');
                    setConfirmNewPassword('');
                    setLogoutAllDevices(false);
                    if (res.loggedOut) {
                      await logout();
                      toast.success('Password updated. Signed out of all devices.');
                    } else {
                      toast.success('Password updated successfully');
                    }
                  } catch (err) {
                    setPasswordError(
                      err instanceof ApiError
                        ? err.message
                        : 'Unable to update password. Please try again.',
                    );
                  } finally {
                    setIsUpdatingPassword(false);
                  }
                }}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                noValidate
              >
                <div>
                  <label
                    htmlFor="account-current-password"
                    className="block text-xs font-medium text-muted"
                  >
                    Current Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="account-current-password"
                      type={showCurrentPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Current password"
                      className="w-full rounded-xl border border-subtle bg-surface/60 py-2 pl-3 pr-9 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted hover:text-foreground"
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="account-new-password"
                    className="block text-xs font-medium text-muted"
                  >
                    New Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="account-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-xl border border-subtle bg-surface/60 py-2 pl-3 pr-9 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted hover:text-foreground"
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="account-confirm-password"
                    className="block text-xs font-medium text-muted"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="account-confirm-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="mt-1 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>

                {passwordError && (
                  <div
                    role="alert"
                    className="sm:col-span-3 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
                  >
                    {passwordError}
                  </div>
                )}

                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted select-none">
                    <input
                      type="checkbox"
                      checked={logoutAllDevices}
                      onChange={(e) => setLogoutAllDevices(e.target.checked)}
                      className="h-4 w-4 rounded border-subtle bg-surface text-indigo-500 focus:ring-indigo-500"
                    />
                    <span>Log out of all devices after updating password</span>
                  </label>

                  <button
                    type="submit"
                    disabled={isUpdatingPassword || !currentPassword || !newPassword || !confirmNewPassword}
                    className="fm-btn-primary px-4 py-2 text-xs"
                  >
                    {isUpdatingPassword ? 'Updating...' : 'Update password'}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-muted">
                You signed in with Google. Password management is handled through your Google account.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Danger Zone: Purge All Data or Delete Account */}
      {activeTab === 'danger' && (
        <div className="fm-card space-y-4 border-rose-500/25 p-5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-expense" aria-hidden="true" />
            <h2 className="text-heading text-expense">Account Deletion</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Purge All Data */}
            <div className="space-y-3 rounded-xl border border-subtle bg-surface/50 p-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Purge all data &amp; start fresh
                </h3>
                <p className="mt-1 text-xs text-muted">
                  Deletes all transactions, budgets, recurring rules, and custom categories while
                  keeping your account. Default categories will be recreated.
                </p>
              </div>
              <input
                type="text"
                value={purgeConfirmText}
                onChange={(e) => setPurgeConfirmText(e.target.value)}
                placeholder="Type PURGE to confirm"
                aria-label="Type PURGE to confirm data purge"
                className="fm-input font-mono text-xs"
              />
              <button
                type="button"
                disabled={isBusy || purgeConfirmText !== 'PURGE'}
                onClick={() => void handlePurgeData()}
                className="w-full rounded-control border border-rose-500/35 bg-rose-500/12 px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-500/20 disabled:opacity-40 dark:text-rose-400"
              >
                Purge all data
              </button>
            </div>

            {/* Delete Account */}
            <div className="space-y-3 rounded-xl border border-rose-500/25 bg-rose-500/5 p-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Delete account permanently
                </h3>
                <p className="mt-1 text-xs text-muted">
                  Permanently removes your account, login sessions, and all financial records from
                  the server and this device. This cannot be undone.
                </p>
              </div>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Type DELETE to confirm"
                aria-label="Type DELETE to confirm account deletion"
                className="fm-input font-mono text-xs"
              />
              <button
                type="button"
                disabled={isBusy || deleteConfirmText !== 'DELETE'}
                onClick={handleRequestDeleteAccount}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-control bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete my account
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={showRestoreConfirmModal && Boolean(parsedBackup)}
        title={
          restoreMode === 'overwrite'
            ? 'Final warning: Overwrite all existing data?'
            : 'Confirm data restore?'
        }
        description={
          restoreMode === 'overwrite'
            ? 'This will soft-delete all existing transactions, categories, and budgets in your account and replace them with the selected backup.'
            : 'This will merge the selected backup into your existing account data and sync changes to your devices.'
        }
        details={
          parsedBackup
            ? [
                `Mode: ${restoreMode === 'overwrite' ? 'Overwrite (replaces current records)' : 'Merge (keeps existing records, skips duplicates)'}`,
                `Backup contents: ${parsedBackup.transactions.length} transactions, ${parsedBackup.categories.length} categories, ${parsedBackup.budgets.length} budgets`,
                ...(restoreMode === 'overwrite'
                  ? ['Existing data not present in this backup will be removed from active views.']
                  : []),
              ]
            : undefined
        }
        confirmLabel={
          restoreMode === 'overwrite' ? 'Yes, overwrite & restore' : 'Yes, merge & restore'
        }
        tone={restoreMode === 'overwrite' ? 'danger' : 'warning'}
        isBusy={isBusy}
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => setShowRestoreConfirmModal(false)}
      />

      <ConfirmDialog
        open={showDeleteConfirmModal}
        title="Final warning: Permanently delete account?"
        description="You are about to permanently delete your FinManager account. This action is immediate and irreversible."
        details={[
          `Account: ${user?.email ?? 'Current account'}`,
          'All transactions, budgets, recurring rules, and custom categories will be permanently erased.',
          'All active sessions and local offline data on this device will be removed.',
        ]}
        confirmLabel="Yes, permanently delete account"
        tone="danger"
        isBusy={isBusy}
        onConfirm={() => void handleDeleteAccount()}
        onCancel={() => setShowDeleteConfirmModal(false)}
      />
    </section>
  );
}
