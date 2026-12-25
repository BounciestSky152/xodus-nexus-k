import { useEffect, useState } from 'react';
import { Headphones, Trophy, UserRound } from 'lucide-react';
import type { NexusToast } from '../shared/types';
import './toast.css';

/** The pop-up window's content: one achievement, session summary, invite or friend coming online at a time. */
export function NexusToastView() {
  const [toast, setToast] = useState<NexusToast | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [iconFailed, setIconFailed] = useState(false);
  useEffect(() => window.launcher.onNexusToast(value => { setToast(value); setBusy(false); setError(''); setIconFailed(false); }), []);
  if (!toast) return null;
  const dismiss = () => void window.launcher.dismissNexusToast(toast.id);
  async function accept() {
    if (!toast?.inviteId) return;
    setBusy(true); setError('');
    try { await window.launcher.controlXboxVoice({ type: 'accept', inviteId: toast.inviteId }); dismiss(); }
    catch (reason) { setBusy(false); setError((reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  }
  const invite = toast.kind === 'invite' || toast.kind === 'game-invite';
  return <div className={`nexus-toast ${toast.kind}`} role="status" aria-live="polite">
    <div className="nexus-toast-icon">{toast.iconUrl && !iconFailed ? <img src={toast.iconUrl} alt="" referrerPolicy="no-referrer" onError={() => setIconFailed(true)} /> : invite ? <Headphones /> : toast.kind === 'friend-online' ? <UserRound /> : <Trophy />}</div>
    <div className="nexus-toast-copy">
      <small>{toast.kind === 'invite' ? 'Party invite' : toast.kind === 'game-invite' ? 'Game invite' : toast.kind === 'friend-online' ? 'Friend online' : toast.kind === 'summary' ? 'Session complete' : 'Achievement unlocked'}{toast.gamerscore ? <b> · {toast.gamerscore} G</b> : null}</small>
      <strong>{toast.title}</strong>
      {error ? <span className="error">{error}</span> : toast.detail ? <span>{toast.detail}</span> : null}
    </div>
    {invite ? <div className="nexus-toast-actions">
      {toast.inviteId ? <button className="accept" disabled={busy} onClick={() => void accept()}>{busy ? 'Joining…' : 'Accept'}</button> : null}
      <button disabled={busy} onClick={dismiss}>{toast.inviteId ? 'Ignore' : 'Dismiss'}</button>
    </div> : null}
  </div>;
}
