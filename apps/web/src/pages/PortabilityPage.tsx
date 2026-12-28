import { useMemo, useState } from 'react';
import {
  BACKUP_SCHEMA_VERSION,
  BackupPayloadSchema,
  EncryptedBackupEnvelopeSchema,
  filterTransactions,
  getPeriodDateRange,
  transactionsToCsv,
  type AnalyticsPeriodPreset,
  type BackupPayload,
  type EncryptedBackupEnvelope,
  type RestoreMode,
  type RestoreReport,
} from '@finmanager/shared';
import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Lock,
  ShieldCheck,
  Table,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/useAuth';
import { db } from '../db/database';
import { useBudgets } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { useTransactionsInRange } from '../hooks/useTransactions';
import { API_BASE_URL, ApiError, apiFetch } from '../lib/apiClient';
import { decryptBackupJson, encryptBackupJson } from '../lib/backupCrypto';
import { runSync } from '../sync/syncEngine';

type ExportPeriod = AnalyticsPeriodPreset | 'all_time';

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
  const { user } = useAuth();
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
  const [isBusy, setIsBusy] = useState(false);

  const bounds = useMemo(() => {
    if (period === 'all_time') return null;
    return getPeriodDateRange(period, new Date(), 'Asia/Kolkata', {
      fromDate: customFrom || undefined,
      toDate: customTo || undefined,
    });
  }, [period, customFrom, customTo]);

  const fromIso = bounds ? `${bounds.fromDate}T00:00:00.000Z` : undefined;
  const toIso = bounds ? `${bounds.toDate}T23:59:59.999Z` : undefined;

  const { data: categories = [] } = useCategories();
  const { data: budgets = [] } = useBudgets();
  const { data: transactions } = useTransactionsInRange(fromIso, toIso);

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
        recurringRules: [],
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
    if (fromIso) params.set('from', fromIso);
    if (toIso) params.set('to', toIso);
    const qs = params.toString() ? `?${params.toString()}` : '';

    try {
      const res = await fetch(`${API_BASE_URL}/api/export/${format}${qs}`, {
        credentials: 'include',
      });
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

    try {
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
    } catch {
      toast.error('Could not parse JSON backup file');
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

  const handleConfirmRestore = async () => {
    if (!parsedBackup) return;
    if (restoreMode === 'overwrite' && confirmOverwriteText !== 'RESTORE') {
      toast.error('Type RESTORE to confirm overwrite');
      return;
    }

    setIsBusy(true);
    try {
      const report = await apiFetch<RestoreReport>('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify({ mode: restoreMode, dryRun: false, backup: parsedBackup }),
      });
      setPreviewReport(report);
      await runSync();
      toast.success(
        `Restored ${report.added.transactions} transactions & ${report.added.categories} categories`,
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Restore failed');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section aria-labelledby="portability-heading" className="space-y-6">
      <div>
        <h1 id="portability-heading" className="text-2xl font-semibold tracking-tight">
          Data Portability
        </h1>
        <p className="mt-1 text-sm text-muted">
          Export reports, download encrypted backups, or restore from a JSON archive.
        </p>
      </div>

      {/* Export Card */}
      <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-foreground">Export Transactions</h2>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'this_month', label: 'This Month' },
                { id: 'last_3_months', label: 'Last 3 Months' },
                { id: 'financial_year', label: 'Financial Year' },
                { id: 'custom', label: 'Custom' },
                { id: 'all_time', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  period === opt.id
                    ? 'border-indigo-500 bg-indigo-500 text-white'
                    : 'border-subtle bg-surface/50 text-muted hover:text-foreground'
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => void handleExportFormat('csv')}
            className="flex flex-col items-start gap-2 rounded-2xl border border-subtle bg-surface/50 p-4 text-left transition-colors hover:bg-surface"
          >
            <Table className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">CSV</p>
              <p className="text-[11px] text-muted">Works offline</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleExportFormat('xlsx')}
            className="flex flex-col items-start gap-2 rounded-2xl border border-subtle bg-surface/50 p-4 text-left transition-colors hover:bg-surface"
          >
            <FileSpreadsheet className="h-5 w-5 text-indigo-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">Excel (.xlsx)</p>
              <p className="text-[11px] text-muted">Server export</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleExportFormat('pdf')}
            className="flex flex-col items-start gap-2 rounded-2xl border border-subtle bg-surface/50 p-4 text-left transition-colors hover:bg-surface"
          >
            <FileText className="h-5 w-5 text-rose-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">PDF Report</p>
              <p className="text-[11px] text-muted">Charts + table</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleExportFormat('json')}
            className="flex flex-col items-start gap-2 rounded-2xl border border-subtle bg-surface/50 p-4 text-left transition-colors hover:bg-surface"
          >
            <FileJson className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-foreground">JSON</p>
              <p className="text-[11px] text-muted">Works offline</p>
            </div>
          </button>
        </div>
      </div>

      {/* Full Encrypted Backup + Restore Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Full Backup */}
        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-indigo-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Full JSON Backup</h2>
          </div>
          <p className="text-xs text-muted">
            Downloads all categories, transactions, budgets, and recurring rules in a versioned
            schema (v{BACKUP_SCHEMA_VERSION}).
          </p>

          <div>
            <label htmlFor="backup-passphrase" className="block text-xs font-medium text-muted">
              Optional Passphrase (AES-GCM 256-bit)
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="backup-passphrase"
                type="password"
                value={backupPassphrase}
                onChange={(e) => setBackupPassphrase(e.target.value)}
                placeholder="Leave blank for unencrypted JSON"
                className="w-full rounded-xl border border-subtle bg-surface/60 py-2 pl-9 pr-3 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleFullBackup()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-glow-brand"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download Full Backup
          </button>
        </div>

        {/* Restore */}
        <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Restore Backup</h2>
          </div>

          <div className="flex gap-2">
            {(['merge', 'overwrite'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setRestoreMode(mode);
                  if (parsedBackup) void runDryRunPreview(parsedBackup, mode);
                }}
                className={`flex-1 rounded-xl border py-2 text-xs font-medium capitalize transition-colors ${
                  restoreMode === mode
                    ? mode === 'overwrite'
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                      : 'border-indigo-500/40 bg-indigo-500/15 text-foreground'
                    : 'border-subtle bg-surface/50 text-muted'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <input
            type="file"
            accept=".json,application/json"
            aria-label="Select backup JSON file"
            onChange={(e) => void handleFileSelected(e)}
            className="block w-full text-xs text-muted file:mr-3 file:rounded-xl file:border-0 file:bg-surface file:px-3 file:py-2 file:text-xs file:font-medium file:text-foreground"
          />

          {encryptedEnvelope && (
            <div className="flex gap-2">
              <input
                type="password"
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

          {rawFileText && previewReport && (
            <div className="rounded-xl border border-subtle bg-surface/50 p-3 text-xs space-y-1.5">
              <p className="font-semibold text-foreground">
                {previewReport.dryRun ? 'Dry-Run Preview' : 'Restore Complete'} ({previewReport.mode})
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
              onClick={() => void handleConfirmRestore()}
              className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:bg-emerald-500 disabled:opacity-50"
            >
              {isBusy ? 'Processing...' : `Confirm ${restoreMode === 'overwrite' ? 'Overwrite' : 'Merge'} Restore`}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
