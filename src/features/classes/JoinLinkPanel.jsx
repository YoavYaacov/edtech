import { useState } from 'react';
import { Copy } from 'lucide-react';
import TextField from '../../components/ui/TextField';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import { showToast } from '../../components/ui/Toast';
import { copyText } from '../content/topicsExport';
import { useAsync } from '../../lib/useAsync';
import RosterPanel from './RosterPanel';
import { createJoinLink, fetchActiveJoinLink, joinUrl, revokeJoinLink } from './classesApi';
import { errors, formatDate, joinLink as t } from '../../i18n/he';
import styles from './joinPanel.module.css';

// Join link controls of ONE class (teacher). The token is shown only here, to the class owner (RLS), and every
// action is re-checked in the database.
export default function JoinLinkPanel({ classId }) {
  const link = useAsync(() => fetchActiveJoinLink(classId), [classId]);
  const [days, setDays] = useState(14);
  const [max, setMax] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(fn, after) {
    setBusy(true); setError('');
    const { error: err } = await fn();
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    await after?.();
  }

  const active = link.data;
  const expired = active && new Date(active.expires_at) <= new Date();
  const daysNum = Number(days);
  const maxNum = max === '' ? null : Number(max);
  const valid = Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 90 && (maxNum === null || (Number.isInteger(maxNum) && maxNum >= 1 && maxNum <= 1000));

  async function copy() {
    const ok = await copyText(joinUrl(active.token));
    showToast(ok === false ? errors.generic : t.copied, { kind: ok === false ? 'error' : 'success' });
  }

  return (
    <div className={styles.wrap} data-testid={`joinlink-${classId}`}>
      <section className={styles.block}>
        <h3 className={styles.title}>{t.title}</h3>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {active ? (
          <>
            <div className={styles.linkRow}>
              <input className={styles.url} readOnly dir="ltr" value={joinUrl(active.token)} aria-label={t.title}
                onFocus={(e) => e.target.select()} />
              <IconButton icon={Copy} label={t.copy} variant="secondary" onClick={copy} disabled={expired} />
            </div>
            <p className={styles.text}>
              {expired ? t.expired : t.expiresOn(formatDate(active.expires_at))} · {t.usage(active.uses, active.max_uses)}
            </p>
            <div className={styles.actions}>
              <Button variant="ghost" disabled={busy} onClick={() => run(() => revokeJoinLink(classId), link.reload)}>{t.revoke}</Button>
            </div>
          </>
        ) : <p className={styles.text}>{t.none}</p>}
        <div className={styles.settings}>
          <TextField label={t.expiry} type="number" inputMode="numeric" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} />
          <TextField label={t.maxUses} hint={t.maxUsesHint} type="number" inputMode="numeric" min={1} max={1000} value={max} onChange={(e) => setMax(e.target.value)} />
          <Button variant="outline" loading={busy} disabled={!valid}
            onClick={() => run(() => createJoinLink(classId, daysNum, maxNum), link.reload)}>
            {active ? t.renew : t.create}
          </Button>
        </div>
      </section>
      <hr className={styles.divider} />
      <RosterPanel classId={classId} />
    </div>
  );
}
