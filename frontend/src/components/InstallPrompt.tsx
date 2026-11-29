import type { TranslationKey } from '../i18n/translations';

type T = (key: TranslationKey) => string;
type Props = { t: T; installed: boolean; installAvailable: boolean; onInstall: () => void };

export function InstallPrompt({ t, installed, installAvailable, onInstall }: Props) {
  return <section className="install-panel" aria-labelledby="install-title">
    <div className="install-mark" aria-hidden="true">↗</div>
    <div className="install-copy"><strong id="install-title">{t('installApp')}</strong>
      <p>{installed ? t('alreadyInstalled') : installAvailable ? t('installReady') : t('installBrowserTip')}</p>
    </div>
    {installAvailable && !installed && <button className="secondary-button install-button" onClick={onInstall}>{t('installNow')}</button>}
  </section>;
}
