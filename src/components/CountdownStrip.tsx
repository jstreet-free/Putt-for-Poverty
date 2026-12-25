import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, FlaskConical, X } from 'lucide-react';
import { useEventSettings, useNow } from '../lib/eventPromo';
import { countdownParts, eventTimeline, showTiles } from '../lib/eventStage';

// A slim line under the navbar on public pages: where the Event Week is and
// a link to act on it. Home has the full countdown instead, and admin pages
// don't need it. Closing it hides it until tomorrow.

const DISMISS_KEY = 'pfp-strip-dismissed';
const today = () => new Date().toISOString().slice(0, 10);

function short(ms: number): string {
  const p = countdownParts(ms, 0);
  if (!showTiles(p)) return `${p.days} days`;
  if (p.days > 0) return `${p.days}d ${p.hours}h ${String(p.minutes).padStart(2, '0')}m`;
  return `${p.hours}h ${String(p.minutes).padStart(2, '0')}m ${String(p.seconds).padStart(2, '0')}s`;
}

export function CountdownStrip() {
  const { pathname } = useLocation();
  const { settings, testing, loading } = useEventSettings();
  const now = useNow();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === today(); } catch { return false; }
  });

  if (loading || dismissed || pathname === '/' || pathname.startsWith('/admin')) return null;
  const t = eventTimeline(settings, now, !!settings.resultsPublishedAt);
  const left = t.target ? t.target - now : 0;

  const content = {
    unset: null,
    before: { text: <>Event Week tees off in <b className="tabular-nums">{short(left)}</b></>, cta: 'Join now', to: '/register' },
    during: { text: <>The Event Week is on: <b>{Math.max(1, Math.ceil(left / 86400000))} day{Math.ceil(left / 86400000) <= 1 ? '' : 's'}</b> left to play</>, cta: 'Buy a round', to: '/register' },
    grace: { text: <>Last chance to submit your rounds: <b className="tabular-nums">{short(left)}</b> left</>, cta: 'My Rounds', to: '/my-rounds' },
    closed: { text: <>The Event Week is over. Results coming soon.</>, cta: 'Leaderboard', to: '/leaderboard' },
    results: { text: <>The results are in!</>, cta: 'See them', to: '/leaderboard' },
  }[t.stage];
  if (!content) return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, today()); } catch { /* private mode */ }
    setDismissed(true);
  };

  return (
    <div className="-mx-4 md:mx-0 bg-gradient-to-r from-emerald-700 via-emerald-600 to-emerald-700 text-white">
      <div className="max-w-7xl mx-auto px-4 py-2 flex items-center gap-3 text-sm">
        {testing && (
          <span className="shrink-0 inline-flex items-center gap-1 bg-amber-400 text-amber-950 text-[10px] font-black uppercase px-2 py-0.5 rounded-full" title="Preview only: ?testStart= dates">
            <FlaskConical size={11} /> Test dates
          </span>
        )}
        <p className="flex-1 min-w-0 leading-snug font-medium">{content.text}</p>
        <Link to={content.to} className="shrink-0 inline-flex items-center gap-1 bg-white text-emerald-800 font-black text-xs uppercase px-3 py-1 rounded-full hover:bg-emerald-50">
          {content.cta} <ArrowRight size={13} />
        </Link>
        <button onClick={dismiss} className="shrink-0 p-1 rounded-full hover:bg-white/15" aria-label="Hide until tomorrow">
          <X size={15} />
        </button>
      </div>
    </div>
  );
}
