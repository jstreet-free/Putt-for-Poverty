import { useState } from 'react';
import { AlertTriangle, CheckCircle, Clock, ExternalLink, Image as ImageIcon, Loader2, MapPin, Wrench, XCircle } from 'lucide-react';
import { ReviewedRound } from '../../lib/eventAdmin';
import { reviewRound } from '../../lib/roundsService';
import { PinRoundButton } from './PinRoundButton';
import { formatDay, playedAt } from '../../lib/roundsMap';
import { TEE_LABEL, teePars } from '../../lib/tees';
import { isValidHandicapIndex } from '../../lib/profile';
import { RoundFix } from '../../types';

// One Round as an admin checks it (CONTEXT.md: Round, Round Flag): the Card
// Photo beside the holes, the flags with their reasons, and the decisions
// /api/rounds accepts. Used by the approval queue and the player panel.

export function RoundStatusBadge({ status }: { status: ReviewedRound['round']['status'] }) {
  if (status === 'approved') return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700"><CheckCircle size={11} /> Approved</span>;
  if (status === 'rejected') return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-red-50 text-red-700"><XCircle size={11} /> Rejected</span>;
  if (status === 'needs_fix') return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-violet-50 text-violet-800"><Wrench size={11} /> Needs a fix</span>;
  return <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-50 text-amber-700"><Clock size={11} /> Waiting</span>;
}

// With onShowOnMap, the player's name goes to where the round was played (if
// that's known) and their profile gets its own link.
export function RoundReview({ reviewed, onOpenPlayer, onShowOnMap, pinned = false, detailed = false }: {
  reviewed: ReviewedRound;
  onOpenPlayer?: (uid: string) => void;
  onShowOnMap?: (roundId: string) => void;
  pinned?: boolean;
  detailed?: boolean; // label everything the player entered, for the round history
}) {
  const { round, course, scored, flags } = reviewed;
  const showOnMap = onShowOnMap && playedAt(reviewed) ? () => onShowOnMap(round.id) : undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<'fix' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const [returnCredit, setReturnCredit] = useState(true);
  const [hcpInput, setHcpInput] = useState(round.handicapOverride?.toString() ?? '');

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setAsking(null);
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const pars = course ? teePars(course, round.tee) : [];
  const si = course?.tees?.[round.tee]?.strokeIndex ?? [];
  const hcpValue = hcpInput.trim() === '' ? null : Number(hcpInput);
  const hcpValid = hcpValue === null || isValidHandicapIndex(hcpValue);
  const hcpChanged = hcpValue !== (round.handicapOverride ?? null);

  return (
    <div className="bg-white rounded-3xl border-2 border-slate-100 shadow-sm p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {detailed ? (
          <RoundFacts reviewed={reviewed} onShowOnMap={showOnMap} canMap={!!onShowOnMap} pinned={pinned} />
        ) : (
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            {showOnMap ? (
              <button onClick={showOnMap} title="See where this round was played" className="flex items-center gap-1 font-black text-slate-900 hover:text-blue-600 underline-offset-2 hover:underline">
                <MapPin size={15} className="text-blue-600" /> {round.playerName}
              </button>
            ) : onOpenPlayer ? (
              <button onClick={() => onOpenPlayer(round.userId)} className="font-black text-slate-900 hover:text-blue-600 underline-offset-2 hover:underline">
                {round.playerName}
              </button>
            ) : (
              <span className="font-black text-slate-900">{round.playerName}</span>
            )}
            <RoundStatusBadge status={round.status} />
          </div>
          {onShowOnMap && (
            <div className="flex flex-wrap gap-x-3 text-xs font-bold">
              {showOnMap
                ? <button onClick={showOnMap} className="text-blue-600 hover:underline">Show on map</button>
                : <span className="text-slate-500">No map location for this course</span>}
              {onOpenPlayer && <button onClick={() => onOpenPlayer(round.userId)} className="text-blue-600 hover:underline">Open profile</button>}
            </div>
          )}
          <p className="text-xs font-bold text-slate-500">
            {round.courseName} · {formatDay(round.datePlayed)} · {TEE_LABEL[round.tee]}
          </p>
          <p className="text-[11px] font-medium text-slate-400">
            Marker: {round.markerName}{round.markerCdh ? ` (CDH ${round.markerCdh})` : ''} · Submitted {new Date(round.submittedAt).toLocaleString()}
          </p>
        </div>
        )}
        {!detailed && (
        <div className="text-right">
          <div className="text-3xl font-black text-slate-900 leading-none">{scored ? scored.total : '–'}</div>
          <div className="text-[10px] font-black uppercase text-slate-400">{scored ? 'points' : 'not scorable yet'}</div>
        </div>
        )}
      </div>

      {/* Flags */}
      {flags.length > 0 && (
        <ul className="space-y-1">
          {flags.map((flag) => (
            <li key={flag.code} className="flex items-start gap-2 text-xs font-bold text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {flag.message}
            </li>
          ))}
        </ul>
      )}

      {round.rejection && (
        <p className="text-xs font-bold text-red-700 bg-red-50 rounded-xl px-3 py-2">
          Rejected: {round.rejection.reason} · credit {round.rejection.creditReturned ? 'returned' : 'kept'}
        </p>
      )}

      {round.status === 'needs_fix' && round.fix && (
        <p className="text-xs font-bold text-violet-900 bg-violet-50 rounded-xl px-3 py-2">
          Sent back to the player on {new Date(round.fix.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: {round.fix.reason}
        </p>
      )}
      {round.fixes?.map((f) => <FixNote key={f.sentBackAt} fix={f} round={round} />)}

      <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-4">
        {/* Proof */}
        <div className="space-y-2">
          <a href={round.cardPhotoUrl} target="_blank" rel="noreferrer" className="block rounded-2xl overflow-hidden border-2 border-slate-100 hover:border-blue-400">
            <img src={round.cardPhotoUrl} alt={`Card for ${round.playerName}`} className="w-full h-40 object-cover" />
          </a>
          {round.igolfScreenshotUrl ? (
            <a href={round.igolfScreenshotUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-black text-blue-600 hover:underline">
              <ImageIcon size={13} /> England Golf screenshot <ExternalLink size={11} />
            </a>
          ) : (
            <p className="text-xs font-bold text-slate-400">No England Golf screenshot</p>
          )}
          {round.checkIn ? (
            <a
              href={`https://www.openstreetmap.org/?mlat=${round.checkIn.lat}&mlon=${round.checkIn.lng}#map=16/${round.checkIn.lat}/${round.checkIn.lng}`}
              target="_blank" rel="noreferrer"
              className="flex items-center gap-1 text-xs font-black text-blue-600 hover:underline"
            >
              <MapPin size={13} /> Checked in {new Date(round.checkIn.at).toLocaleString()} <ExternalLink size={11} />
            </a>
          ) : (
            <p className="text-xs font-bold text-slate-400">No check-in</p>
          )}
        </div>

        {/* Holes */}
        <div className="space-y-3 overflow-x-auto">
          {[0, 9].map((start) => (
            <table key={start} className="w-full text-center text-xs border-separate border-spacing-0">
              <tbody>
                <HoleRow label="Hole" values={Array.from({ length: 9 }, (_, i) => start + i + 1)} total={start === 0 ? 'Out' : 'In'} head />
                <HoleRow label="Par" values={pars.slice(start, start + 9)} total={sumOf(pars.slice(start, start + 9))} muted />
                <HoleRow label="SI" values={si.slice(start, start + 9)} muted />
                <HoleRow label="Strokes" values={round.strokes.slice(start, start + 9).map((s) => s ?? '–')} total={sumOf(round.strokes.slice(start, start + 9))} strong />
                {scored && <HoleRow label="Shots" values={scored.received.slice(start, start + 9).map((r) => (r > 0 ? `+${r}` : r < 0 ? String(r) : ''))} muted />}
                {scored && <HoleRow label="Points" values={scored.points.slice(start, start + 9)} total={sumOf(scored.points.slice(start, start + 9))} strong points />}
              </tbody>
            </table>
          ))}
          <p className="text-[11px] font-bold text-slate-500">
            Handicap index {round.handicapIndex}
            {round.handicapOverride !== undefined && <> → <span className="text-blue-700">{round.handicapOverride} (admin)</span></>}
            {scored && <> · course handicap {scored.courseHandicap} · playing handicap {scored.playingHandicap}</>}
            {!course && ' · course no longer in the Course List'}
          </p>
        </div>
      </div>

      {/* Decisions */}
      {round.status !== 'rejected' && (
        <div className="border-t-2 border-slate-50 pt-4 space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            {round.status === 'submitted' && (
              <button
                disabled={busy}
                onClick={() => run(() => reviewRound({ roundId: round.id, decision: 'approve' }))}
                className="flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />} Approve
              </button>
            )}
            {round.status === 'submitted' && (
              <button
                disabled={busy}
                onClick={() => setAsking((v) => (v === 'fix' ? null : 'fix'))}
                className="flex items-center gap-1.5 bg-violet-50 text-violet-800 px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-violet-100 disabled:opacity-50"
              >
                <Wrench size={14} /> Needs a fix…
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => setAsking((v) => (v === 'reject' ? null : 'reject'))}
              className="flex items-center gap-1.5 bg-red-50 text-red-700 px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-red-100 disabled:opacity-50"
            >
              <XCircle size={14} /> Reject…
            </button>
            <div className="flex items-end gap-1.5 ml-auto">
              <label className="space-y-0.5">
                <span className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Handicap for this round</span>
                <input
                  type="number" step="0.1" min={-10} max={54}
                  value={hcpInput}
                  onChange={(e) => setHcpInput(e.target.value)}
                  placeholder={String(round.handicapIndex)}
                  className={`w-28 bg-slate-50 border-2 rounded-xl px-3 py-1.5 font-bold text-sm outline-none ${hcpValid ? 'border-slate-100 focus:border-blue-500' : 'border-red-300'}`}
                />
              </label>
              <button
                disabled={busy || !hcpValid || !hcpChanged}
                onClick={() => run(() => reviewRound({ roundId: round.id, decision: 'handicap', handicapOverride: hcpValue }))}
                className="bg-slate-800 text-white px-3 py-2 rounded-xl font-black text-xs uppercase hover:bg-slate-900 disabled:opacity-40"
              >
                {hcpValue === null && round.handicapOverride !== undefined ? 'Clear' : 'Set'}
              </button>
            </div>
          </div>

          {asking === 'fix' && (
            <div className="bg-violet-50 rounded-2xl p-3 space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                rows={2}
                aria-label="What the player should fix"
                placeholder="What to fix, e.g. the card photo is blurry, please take it again"
                className="w-full bg-white border-2 border-violet-200 rounded-xl p-2 text-sm font-medium outline-none focus:border-violet-500"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">The player corrects it and sends it back. It doesn't use another credit.</p>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => run(() => reviewRound({ roundId: round.id, decision: 'fix', reason }))}
                  className="bg-violet-700 text-white px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-violet-800 disabled:opacity-50"
                >
                  Send back
                </button>
              </div>
            </div>
          )}
          {asking === 'reject' && (
            <div className="bg-red-50/60 rounded-2xl p-3 space-y-2">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder="Reason the player will see, e.g. the card photo isn't signed by the marker"
                className="w-full bg-white border-2 border-red-100 rounded-xl p-2 text-sm font-medium outline-none focus:border-red-400"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                  <input type="checkbox" checked={returnCredit} onChange={(e) => setReturnCredit(e.target.checked)} />
                  Give the player their credit back
                </label>
                <button
                  disabled={busy || reason.trim().length < 3}
                  onClick={() => run(() => reviewRound({ roundId: round.id, decision: 'reject', reason, returnCredit }))}
                  className="bg-red-600 text-white px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-red-700 disabled:opacity-50"
                >
                  Reject round
                </button>
              </div>
              <p className="text-[10px] font-medium text-slate-500">A rejection is final.</p>
            </div>
          )}
          {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
}

// What a corrected round said before, so a change of score is never missed.
function FixNote({ fix, round }: { fix: RoundFix; round: ReviewedRound['round'] }) {
  const { before } = fix;
  const changes = [
    ...before.strokes.flatMap((s, i) => (s === round.strokes[i] ? [] : [`hole ${i + 1}: ${s ?? '–'} → ${round.strokes[i] ?? '–'}`])),
    ...(before.courseName !== round.courseName ? [`course was ${before.courseName}`] : []),
    ...(before.datePlayed !== round.datePlayed ? [`date was ${before.datePlayed}`] : []),
    ...(before.markerName !== round.markerName ? [`marker was ${before.markerName}`] : []),
  ];
  return (
    <div className="text-xs font-bold text-violet-900 bg-violet-50 rounded-xl px-3 py-2 space-y-0.5">
      <p>Asked for a fix: {fix.reason}</p>
      <p>
        Compared with now: {changes.length ? changes.join(', ') : 'the scores and details are the same'}.{' '}
        {before.cardPhotoUrl !== round.cardPhotoUrl
          ? <a href={before.cardPhotoUrl} target="_blank" rel="noreferrer" className="underline">New card photo; see the old one</a>
          : 'Same card photo.'}
      </p>
    </div>
  );
}

// Everything the player entered with the round, besides the scores and photos.
function RoundFacts({ reviewed, onShowOnMap, canMap, pinned }: { reviewed: ReviewedRound; onShowOnMap?: () => void; canMap: boolean; pinned: boolean }) {
  const { round, course } = reviewed;
  const facts: [string, string][] = [
    ['Played at', course?.name ?? round.courseName],
    ['Date played', formatDay(round.datePlayed)],
    ['Tees', TEE_LABEL[round.tee]],
    ['Marked by', round.markerName],
    ["Marker's CDH number", round.markerCdh || 'Not given'],
    ['Handicap index', String(round.handicapIndex)],
    ['Submitted', new Date(round.submittedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })],
    ...(round.reviewedAt ? [['Last checked', new Date(round.reviewedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })] as [string, string]] : []),
  ];
  return (
    <div className="flex-1 min-w-[220px] space-y-4">
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs font-bold text-slate-500">{label}</dt>
            <dd className="m-0 text-sm font-bold text-slate-900 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {onShowOnMap ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onShowOnMap} className="flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-blue-700">
            <MapPin size={15} /> Show on map
          </button>
          <PinRoundButton userId={round.userId} roundId={round.id} pinned={pinned} />
        </div>
      ) : canMap && (
        <p className="text-xs font-bold text-amber-800">No map location: add the club's postcode to this course under Courses.</p>
      )}
    </div>
  );
}

function sumOf(values: (number | null)[]): number {
  return values.reduce<number>((total, v) => total + (v ?? 0), 0);
}

function HoleRow({ label, values, total, head, muted, strong, points }: {
  label: string;
  values: (number | string)[];
  total?: number | string;
  head?: boolean;
  muted?: boolean;
  strong?: boolean;
  points?: boolean;
}) {
  const cell = head
    ? 'bg-slate-800 text-white font-black'
    : points
      ? 'bg-blue-50 text-blue-800 font-black'
      : strong
        ? 'font-black text-slate-900'
        : muted
          ? 'text-slate-400 font-bold'
          : '';
  return (
    <tr>
      <th className={`text-left pr-2 py-1 text-[10px] uppercase tracking-wider ${head ? 'text-slate-800' : 'text-slate-400'} font-black whitespace-nowrap`}>{label}</th>
      {values.map((v, i) => (
        <td key={i} className={`py-1 px-1 min-w-[1.75rem] border-b border-slate-50 ${cell}`}>{v}</td>
      ))}
      <td className={`py-1 px-2 border-b border-slate-50 ${cell} bg-opacity-80`}>{total ?? ''}</td>
    </tr>
  );
}
