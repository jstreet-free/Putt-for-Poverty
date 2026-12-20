import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2, Share } from 'lucide-react';
import { enablePush, getPushStatus, PushStatus, registerDevice } from '../../lib/pushNotifications';
import { syncAlerts } from '../../lib/lobbyService';

const FAILED = "Couldn't turn on reminders. Check your connection and try again.";

// Part of joining a lobby: score reminders are what stop people forgetting
// to enter their scores, so this asks firmly (but can't be required: some
// phones can't get pushes). Whatever happens, the lobby is told whether
// pushes reach this player, which is the bell the host sees next to them.
export function PushPrompt({ uid, lobbyId }: { uid: string; lobbyId: string }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const tellLobby = () => syncAlerts(lobbyId).catch((err) => console.warn('Could not update your reminder bell:', err));

  useEffect(() => {
    let active = true;
    getPushStatus()
      .then(async (next) => {
        if (active) setStatus(next);
        if (next === 'enabled') await registerDevice(uid);
      })
      .catch((err) => {
        console.warn('Could not register for notifications:', err);
        if (active) setError(FAILED);
      })
      .finally(tellLobby);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, lobbyId]);

  const handleEnable = async () => {
    setBusy(true);
    setError('');
    try {
      setStatus(await enablePush(uid));
    } catch (err) {
      console.warn('Could not turn on notifications:', err);
      setError(FAILED);
    } finally {
      setBusy(false);
      tellLobby();
    }
  };

  if (status === null || status === 'unsupported') return null;

  if (status === 'enabled' && !error) {
    return (
      <p className="text-xs text-slate-400 font-medium flex items-center gap-1.5 justify-center">
        <Bell size={12} />
        Score reminders are on for this device
      </p>
    );
  }

  return (
    <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-4 space-y-3">
      <div className="flex gap-3">
        {status === 'blocked'
          ? <BellOff size={20} className="shrink-0 mt-0.5 text-amber-600" />
          : <Bell size={20} className="shrink-0 mt-0.5 text-amber-600" />}
        <div className="space-y-1">
          <p className="text-sm font-black text-amber-900">Turn on score reminders</p>
          <p className="text-xs text-amber-800 font-medium">
            If you forget to enter a score, we'll remind you, and the host can too. The host can see who has them on.
          </p>
        </div>
      </div>

      {status === 'needs-install' && (
        <ol className="text-xs text-amber-900 font-bold space-y-1.5 pl-1">
          <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-amber-200 flex items-center justify-center shrink-0">1</span>
            <span>In Safari, tap <Share size={12} className="inline -mt-0.5" /> Share.</span></li>
          <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-amber-200 flex items-center justify-center shrink-0">2</span>
            <span>Choose <em>Add to Home Screen</em>.</span></li>
          <li className="flex gap-2"><span className="w-5 h-5 rounded-full bg-amber-200 flex items-center justify-center shrink-0">3</span>
            <span>Open Putt for Poverty from your Home Screen, sign in, open this lobby and tap <em>Turn on reminders</em>.</span></li>
        </ol>
      )}

      {status === 'blocked' && (
        <p className="text-xs text-amber-900 font-bold">
          Reminders are blocked for this site. Allow notifications for it in your phone or browser settings, then come back here.
        </p>
      )}

      {(status === 'available' || (status === 'enabled' && error)) && (
        <button
          onClick={handleEnable}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 bg-amber-600 text-white p-3 rounded-xl font-black text-xs uppercase hover:bg-amber-700 transition-colors disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Bell size={14} />}
          Turn on reminders
        </button>
      )}
      {error && <p className="text-xs text-rose-600 font-bold text-center">{error}</p>}
    </div>
  );
}
