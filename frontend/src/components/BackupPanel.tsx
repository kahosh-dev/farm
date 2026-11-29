import { useState, type ChangeEvent } from 'react';
import { BackupError, restoreFarmBackup, serializeFarmBackup } from '../db/backup';
import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;

export function BackupPanel({ t, onRestored }: { t: T; onRestored?: () => void }) {
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const exportBackup = async () => {
    setBusy(true); setMessage('');
    try {
      const contents = await serializeFarmBackup();
      const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `shamba-ledger-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setMessage(t('backupExported'));
    } catch { setMessage(t('backupFailed')); }
    finally { setBusy(false); }
  };

  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0]);
    setMessage('');
  };
  const importBackup = async () => {
    if (!file) return;
    setBusy(true); setMessage('');
    try {
      await restoreFarmBackup(await file.text());
      setMessage(t('backupRestored'));
      onRestored?.();
      setFile(undefined);
      const input = document.getElementById('backup-file') as HTMLInputElement | null;
      if (input) input.value = '';
    } catch (error) {
      setMessage(error instanceof BackupError && error.code === 'different_farm' ? t('backupDifferentFarm') :
        error instanceof BackupError && error.code === 'invalid_relationships' ? t('backupRecordsMismatch') : t('backupInvalid'));
    } finally { setBusy(false); }
  };

  return <section className="backup-panel" aria-labelledby="backup-title">
    <div><p className="section-kicker">{t('dataSafety')}</p><h2 id="backup-title">{t('localBackup')}</h2><p>{t('backupExplanation')}</p></div>
    <button className="secondary-button" onClick={() => void exportBackup()} disabled={busy}>{busy ? t('saving') : t('downloadBackup')}</button>
    <label className="field-label" htmlFor="backup-file">{t('chooseBackupFile')}</label>
    <input id="backup-file" className="backup-file-input" type="file" accept=".json,application/json" onChange={pickFile} />
    <button className="primary-button" onClick={() => void importBackup()} disabled={!file || busy}>{busy ? t('saving') : t('restoreBackup')}</button>
    {message && <p className="backup-message" role="status">{message}</p>}
  </section>;
}
