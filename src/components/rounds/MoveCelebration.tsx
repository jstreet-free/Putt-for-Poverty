import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, X } from 'lucide-react';
import { FunRow, Move, pointsToNext, unseenMove } from '../../lib/board';
import { markMoveSeen, useBoards, useProgress } from '../../lib/leaderboards';
import { BADGES } from '../../lib/badges';
import { ordinal } from '../../lib/sharePicture';
import { PlayerAvatar } from '../PlayerAvatar';
import { BadgeIcon } from './Badges';

// After a round is approved: the next time the player opens the site they
// watch their row climb past everyone they overtook. If they didn't pass
// anyone, their Points Race total climbs instead. Shown once.

const PAGES = ['/', '/leaderboard', '/players', '/my-rounds'];

export function MoveCelebration({ uid, name, avatarUrl }: { uid: string; name: string; avatarUrl?: string }) {
  const { pathname } = useLocation();
  const move = unseenMove(useProgress(uid));
  // Kept while it's open, so marking it seen doesn't close it mid-way.
  const [showing, setShowing] = useState<Move | null>(null);
  useEffect(() => {
    if (!move || showing || !PAGES.includes(pathname)) return;
    setShowing(move);
    markMoveSeen(uid, move).catch(() => {}); // at worst they see it again
  }, [move, showing, pathname, uid]);

  return (
    <AnimatePresence>
      {showing && <MoveDialog move={showing} me={{ userId: uid, name, avatarUrl }} onClose={() => setShowing(null)} />}
    </AnimatePresence>
  );
}

function MoveDialog({ move, me, onClose }: { move: Move; me: { userId: string; name: string; avatarUrl?: string }; onClose: () => void }) {
  const { boards } = useBoards();
  return <MoveCard move={move} me={me} fun={boards.fun} onClose={onClose} />;
}

// Separate from the data, so it can be looked at on its own.
export function MoveCard({ move, me, fun, onClose }: {
  move: Move; me: { userId: string; name: string; avatarUrl?: string }; fun: FunRow[]; onClose: () => void;
}) {
  const navigate = useNavigate();
  const closeRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const passed = move.passed.length > 0;
  const climbed = passed && move.from !== null && move.from > move.to ? move.from - move.to : 0;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const all = boxRef.current?.querySelectorAll<HTMLElement>('button');
      if (!all?.length) return;
      const first = all[0], last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = climbed > 0
    ? `You climbed ${climbed} place${climbed === 1 ? '' : 's'}`
    : passed || move.first ? `You're ${ordinal(move.to)} on the leaderboard` : 'Your round counts';

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[1100] bg-emerald-950/80 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <motion.div
        ref={boxRef}
        role="dialog" aria-modal="true" aria-labelledby="move-title"
        initial={{ y: 40 }} animate={{ y: 0 }} exit={{ y: 40 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-[2rem] sm:rounded-[2rem] p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-emerald-700">Round approved</p>
            <h2 id="move-title" className="text-3xl font-black text-slate-900 tracking-tight">{title}</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="p-2 -m-1 rounded-xl text-slate-500 hover:bg-slate-100"><X size={22} /></button>
        </div>

        {passed ? <Overtake move={move} me={me} /> : <PointsClimb move={move} />}

        <FunLine move={move} uid={me.userId} fun={fun} withTotal={passed} />

        {move.badges.length > 0 && (
          <ul className="space-y-2">
            {move.badges.map((id) => (
              <li key={id} className="flex items-center gap-3 bg-orange-50 rounded-2xl p-3">
                <BadgeIcon id={id} />
                <span className="text-sm font-bold text-orange-950">New badge: <span className="font-black">{BADGES.find((b) => b.id === id)?.label}</span></span>
              </li>
            ))}
          </ul>
        )}

        <button type="button" onClick={() => { onClose(); navigate('/leaderboard'); }}
          className="w-full bg-emerald-600 text-white py-4 rounded-2xl font-black text-lg hover:bg-emerald-700">See the leaderboard</button>
      </motion.div>
    </motion.div>
  );
}

const ROW = 60;    // px, one row and its gap
const MAX_ROWS = 6;

// The player's row starts under everyone they passed and moves up one row at
// a time; each player it passes drops into the space below.
function Overtake({ move, me }: { move: Move; me: { name: string; avatarUrl?: string } }) {
  const still = useReducedMotion();
  const others = [...move.passed].sort((a, b) => a.position - b.position).slice(0, MAX_ROWS - 1);
  const [passedCount, setPassedCount] = useState(still ? others.length : 0);
  useEffect(() => {
    if (passedCount >= others.length) return;
    const id = setTimeout(() => setPassedCount((n) => n + 1), passedCount === 0 ? 900 : 620);
    return () => clearTimeout(id);
  }, [passedCount, others.length]);

  const done = passedCount >= others.length;
  const mySlot = others.length - passedCount;
  const start = move.from ?? null;
  // The number on the row counts from the old place to the new one.
  const place = done ? move.to : start !== null ? Math.max(move.to, Math.round(start - ((start - move.to) * passedCount) / others.length)) : null;
  const spring = still ? { duration: 0 } : { type: 'spring' as const, stiffness: 260, damping: 26 };

  return (
    <div className="relative" style={{ height: ROW * (others.length + 1) - 8 }}>
      {others.map((p, i) => {
        const beaten = i >= others.length - passedCount;
        return (
          <motion.div key={p.userId} initial={false} animate={{ y: (beaten ? i + 1 : i) * ROW }} transition={spring}
            className="absolute inset-x-0 h-[52px] rounded-2xl bg-slate-100 px-3 flex items-center gap-3">
            <PlayerAvatar name={p.name} url={p.avatarUrl} className="w-9 h-9 text-sm" />
            <span className="flex-1 min-w-0 truncate font-bold text-slate-700">{p.name}</span>
            {done && <span className="text-sm font-bold text-slate-500">{ordinal(p.position)}</span>}
          </motion.div>
        );
      })}
      <motion.div initial={false} animate={{ y: mySlot * ROW, scale: done ? 1 : 1.03 }} transition={spring}
        className="absolute inset-x-0 h-[52px] rounded-2xl bg-emerald-700 text-white px-3 flex items-center gap-3 shadow-lg z-10">
        <PlayerAvatar name={me.name} url={me.avatarUrl} className="w-9 h-9 text-sm" />
        <span className="flex-1 min-w-0 truncate font-black">{me.name}</span>
        <ArrowUp size={18} aria-hidden="true" className={done ? 'opacity-0' : ''} />
        <span className="text-xl font-black tabular-nums">{place === null ? '' : ordinal(place)}</span>
      </motion.div>
    </div>
  );
}

function PointsClimb({ move }: { move: Move }) {
  return (
    <div className="bg-emerald-700 text-white rounded-3xl p-6 text-center">
      <p className="text-6xl font-black"><Climb from={move.pointsFrom} to={move.pointsTo} /></p>
      <p className="font-bold text-emerald-50 mt-1">points in total over {move.rounds} round{move.rounds === 1 ? '' : 's'}</p>
      {!move.first && <p className="text-sm text-emerald-100 mt-3">You're still {ordinal(move.to)} on the leaderboard: only your best round, {move.best} points, counts there.</p>}
    </div>
  );
}

function Climb({ from, to }: { from: number; to: number }) {
  const still = useReducedMotion();
  const [value, setValue] = useState(still ? to : from);
  useEffect(() => {
    if (still) { setValue(to); return; }
    const run = animate(from, to, { duration: 1.4, delay: 0.4, ease: 'easeOut', onUpdate: (v) => setValue(Math.round(v)) });
    return () => run.stop();
  }, [from, to, still]);
  return <span className="tabular-nums" aria-label={String(to)}>{value}</span>;
}

function FunLine({ move, uid, fun, withTotal }: { move: Move; uid: string; fun: FunRow[]; withTotal: boolean }) {
  const next = pointsToNext(fun, uid, move.pointsTo);
  if (!withTotal && !next) return null;
  return (
    <p className="text-slate-600 font-medium text-center">
      {withTotal && <>Your total for the week is now <b className="text-slate-900">{move.pointsTo} points</b>. </>}
      {next && <>{next.points} more point{next.points === 1 ? '' : 's'} and you pass <b className="text-slate-900">{next.name}</b> in the Points Race.</>}
    </p>
  );
}
