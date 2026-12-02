import { useEffect, useState } from 'react';
import { BellRing, Share, PlusSquare } from 'lucide-react';
import { Button, Notice } from './ui';
import { pushStatus, enablePush, disablePush } from '../api/push';

// "Turn on notifications" card for the account page and dashboard.
export function PushCard({ compact = false }) {
  const [status, setStatus] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    pushStatus().then(setStatus).catch(() => setStatus('unavailable'));
  }, []);
  if (status === 'loading' || status === 'unavailable' || (compact && ['on', 'unsupported'].includes(status))) return null;
  const run = async (fn, next) => {
    setBusy(true); setError(null);
    try { await fn(); setStatus(next); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div className={'push-card' + (compact ? ' compact' : '')}>
      <span className="push-card-icon"><BellRing size={20} /></span>
      <div className="push-card-body">
        <strong>{status === 'on' ? 'Notifications are on' : 'Get notified on your phone'}</strong>
        {status === 'install-first' ? (
          <p>
            On iPhone, first add SkillLink to your Home Screen: tap <Share size={13} aria-label="Share" /> then
            {' '}<PlusSquare size={13} aria-hidden /> <b>Add to Home Screen</b>, open SkillLink from the new icon and come back here.
          </p>
        ) : status === 'blocked' ? (
          <p>Notifications are blocked. Allow them for SkillLink in your phone or browser settings, then reload.</p>
        ) : status === 'unsupported' ? (
          <p>This browser cannot show notifications. Try Chrome on Android or a computer.</p>
        ) : status === 'on' ? (
          <p>You will get alerts for new jobs, offers, bookings and messages on this device.</p>
        ) : (
          <p>Hear about new jobs, offers and bookings straight away, even when SkillLink is closed.</p>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      {status === 'off' && (
        <Button onClick={() => run(enablePush, 'on')} disabled={busy}>{busy ? 'Turning on…' : 'Turn on notifications'}</Button>
      )}
      {status === 'on' && !compact && (
        <Button variant="outline" onClick={() => run(disablePush, 'off')} disabled={busy}>Turn off</Button>
      )}
    </div>
  );
}
