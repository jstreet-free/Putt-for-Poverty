import { useState } from 'react';
import { nudge, NudgeResult } from '../../lib/lobbyService';
import { formatAgo, QUIET_MS } from '../../lib/reminders';
import { AlertTriangle, Bell, BellOff, BellRing, ClipboardCheck, Loader2, PencilLine } from 'lucide-react';

// The pieces of the score reminders people see (CONTEXT.md: Nudge, Card Check).

// The host's view of whether a player will get reminders.
export function AlertBell({ on, label }: { on: boolean | undefined; label?: string }) {
  const title = on ? 'Reminders reach this player' : on === false ? "Reminders can't reach this player" : "This player hasn't turned reminders on";
  return on
    ? <span title={title} aria-label={title} className="inline-flex items-center gap-0.5 text-emerald-600 text-[10px] font-black"><Bell size={12} />{label}</span>
    : <span title={title} aria-label={title} className="inline-flex items-center gap-0.5 text-slate-300 text-[10px] font-black"><BellOff size={12} />{label}</span>;
}

// "Last score 22 min ago", amber once it's been quiet long enough for a reminder.
export function LastScore({ lastMs, now }: { lastMs: number; now: number }) {
  const quiet = now - lastMs >= QUIET_MS;
  return (
    <span className={`text-[10px] font-bold uppercase ${quiet ? 'text-amber-600' : 'text-slate-400'}`}>
      {quiet && <AlertTriangle size={9} className="inline mr-0.5 -mt-0.5" />}
      Last score {formatAgo(now - lastMs)}
    </span>
  );
}

function describe(result: NudgeResult): string {
  const parts: string[] = [];
  if (result.reminded.length) parts.push(`Reminded ${result.reminded.join(', ')}.`);
  if (result.skipped.length) parts.push(`${result.skipped.join(', ')} ${result.skipped.length === 1 ? 'was' : 'were'} reminded a moment ago.`);
  if (result.noAlerts.length) parts.push(`${result.noAlerts.join(', ')} ${result.noAlerts.length === 1 ? "doesn't" : "don't"} have alerts on: tell them in person.`);
  if (!parts.length) parts.push('Nobody is behind right now.');
  return parts.join(' ');
}

function useNudge(lobbyId: string) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const send = async (target: { unitId: string } | { behind: true }) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: describe(await nudge(lobbyId, target)) });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Could not send the reminder.', error: true });
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, send };
}

// One player (or team): the host taps it when someone's fallen behind.
export function RemindButton({ lobbyId, unitId, name }: { lobbyId: string; unitId: string; name: string }) {
  const { busy, message, send } = useNudge(lobbyId);
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={() => send({ unitId })}
        disabled={busy}
        aria-label={`Remind ${name}`}
        className="inline-flex items-center gap-1 bg-white border-2 border-slate-100 text-slate-600 px-2 py-1 rounded-lg text-[10px] font-black uppercase hover:bg-amber-50 hover:border-amber-200 hover:text-amber-700 disabled:opacity-50"
      >
        {busy ? <Loader2 size={11} className="animate-spin" /> : <BellRing size={11} />} Remind
      </button>
      {message && <span className={`text-[10px] font-bold text-right max-w-[11rem] ${message.error ? 'text-rose-600' : 'text-slate-500'}`}>{message.text}</span>}
    </span>
  );
}

export function RemindBehindButton({ lobbyId, count }: { lobbyId: string; count: number }) {
  const { busy, message, send } = useNudge(lobbyId);
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => send({ behind: true })}
        disabled={busy || count === 0}
        className="w-full flex items-center justify-center gap-1.5 bg-amber-50 border-2 border-amber-100 text-amber-800 p-2.5 rounded-xl font-black text-[10px] uppercase hover:bg-amber-100 disabled:opacity-40"
      >
        {busy ? <Loader2 size={12} className="animate-spin" /> : <BellRing size={12} />}
        {count === 0 ? 'Nobody is behind' : `Remind everyone behind (${count})`}
      </button>
      {message && <p className={`text-[11px] font-bold text-center ${message.error ? 'text-rose-600' : 'text-slate-500'}`}>{message.text}</p>}
    </div>
  );
}

// Top of the live lobby: the one thing a player should do next.
export function NextHoleCard({ hole, lastMs, now, isTeam, onEnter }: {
  hole: number;
  lastMs: number;
  now: number;
  isTeam: boolean;
  onEnter: () => void;
}) {
  const quiet = now - lastMs >= QUIET_MS;
  return (
    <button
      type="button"
      onClick={onEnter}
      className={`w-full text-left rounded-2xl p-4 border-2 flex items-center justify-between gap-3 transition-colors ${
        quiet ? 'bg-amber-50 border-amber-200 hover:bg-amber-100' : 'bg-emerald-50 border-emerald-100 hover:bg-emerald-100'
      }`}
    >
      <div className="min-w-0">
        <div className={`text-2xl font-black tracking-tight ${quiet ? 'text-amber-900' : 'text-emerald-900'}`}>
          Enter hole {hole}
        </div>
        <div className={`text-xs font-bold ${quiet ? 'text-amber-700' : 'text-emerald-700'}`}>
          {quiet
            ? `${isTeam ? "Your team's" : 'Your'} last score was ${formatAgo(now - lastMs)}. Finished a hole? Add it now.`
            : `${isTeam ? 'Any of your team can enter it.' : 'Add it as soon as you finish the hole.'}`}
        </div>
      </div>
      <PencilLine size={22} className={quiet ? 'text-amber-500 shrink-0' : 'text-emerald-500 shrink-0'} />
    </button>
  );
}

// After the host presses Finish, while cards with gaps can still be completed.
export function CardCheckBanner({ endsMs, now, missing, isTeam, onEnter }: {
  endsMs: number;
  now: number;
  missing: number[] | null; // this player's (or team's) missing holes; null for a spectator
  isTeam: boolean;
  onEnter: () => void;
}) {
  const left = Math.max(0, Math.round((endsMs - now) / 60000));
  const time = new Date(endsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const gaps = missing && missing.length > 0;
  return (
    <div className={`rounded-2xl p-4 border-2 space-y-2 ${gaps ? 'bg-amber-50 border-amber-200' : 'bg-blue-50 border-blue-100'}`}>
      <div className={`flex items-center gap-2 font-black text-xs uppercase tracking-widest ${gaps ? 'text-amber-800' : 'text-blue-700'}`}>
        <ClipboardCheck size={14} /> Card check · results final at {time} ({left} min)
      </div>
      {gaps ? (
        <>
          <p className="text-sm font-bold text-amber-900">
            {isTeam ? "Your team's card" : 'Your card'} is missing {missing!.length === 1 ? 'hole' : 'holes'} {missing!.join(', ')}.
            Add {missing!.length === 1 ? 'it' : 'them'} before the results are final, or {isTeam ? 'your team' : 'you'} won't get a place.
          </p>
          <button type="button" onClick={onEnter}
            className="w-full bg-amber-600 text-white p-2.5 rounded-xl font-black text-xs uppercase hover:bg-amber-700">
            Enter hole {missing![0]}
          </button>
        </>
      ) : (
        <p className="text-xs font-bold text-blue-800">
          The host has finished the round. Players with missing holes can still add them until then.
        </p>
      )}
    </div>
  );
}
