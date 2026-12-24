import { useEffect, useState } from 'react';
import { CheckCircle, CreditCard, ExternalLink, FileCheck, IdCard, Loader2, Mail, MapPin, Save, StickyNote, X } from 'lucide-react';
import { motion } from 'motion/react';
import { EventAdminData, saveAdminNote, useAdminNote } from '../../lib/eventAdmin';
import { AppUser } from '../../types';
import { rejectPlayer, verifyPlayer } from '../../lib/verification';
import { VerificationBox } from './VerificationBox';
import { AdjustRounds } from './AdjustRounds';
import { RoundReview } from './RoundReview';
import { ClubMap, clubPins } from './ClubMap';

// Everything an admin needs about one Player, opened from their avatar or
// name in the Participants or Event Week tab. Data is live, so a verify or a round
// decision shows here straight away.

export function PlayerPanel({ uid, data, onClose, onOpenPlayer }: {
  uid: string;
  data: EventAdminData;
  onClose: () => void;
  onOpenPlayer: (uid: string) => void;
}) {
  const participant = data.participants.get(uid);
  // A participant record can outlive its account; show what there is.
  const user: AppUser | undefined = data.users.get(uid)
    ?? (participant && { id: uid, name: participant.name, golfClub: participant.golfClub, handicap: participant.handicap, avatarUrl: participant.avatarUrl });
  const rounds = data.byUser.get(uid) ?? [];
  const [busy, setBusy] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!user) return null;

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setRejectReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const paid = (participant?.paidRounds ?? 0) + (user.pendingPaidRounds ?? 0);
  const used = participant?.usedRounds ?? 0;
  const pins = clubPins([user]);

  return (
    <div className="fixed inset-0 z-[1000] flex justify-end bg-slate-900/40" onClick={onClose}>
      <motion.aside
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        className="w-full max-w-3xl h-full overflow-y-auto bg-slate-50 p-6 space-y-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`Player ${user.name || ''}`}
      >
        {/* Header */}
        <div className="flex items-start gap-4">
          <Avatar name={user.name} url={user.avatarUrl} size={64} />
          <div className="flex-1 min-w-0">
            <h3 className="text-2xl font-black text-slate-900 truncate">{user.name || 'No name yet'}</h3>
            {user.email && (
              <a href={`mailto:${user.email}`} className="flex items-center gap-1 text-sm font-bold text-blue-600 hover:underline">
                <Mail size={14} /> {user.email}
              </a>
            )}
            {user.status === 'suspended' && <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-red-100 text-red-700">Suspended</span>}
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-200" aria-label="Close"><X size={20} /></button>
        </div>

        {/* Profile */}
        <section className="bg-white rounded-3xl border-2 border-slate-100 p-5 grid grid-cols-2 md:grid-cols-3 gap-4">
          <Field label="Home Club" value={user.golfClub} />
          <Field label="Club Postcode" value={user.clubPostcode} />
          <Field label="Gender" value={user.gender === 'male' ? 'Male (yellow tees)' : user.gender === 'female' ? 'Female (red tees)' : undefined} />
          <Field label="Handicap Index" value={user.handicap?.toString()} />
          <Field label="CDH Number" value={user.cdhNumber} icon={<IdCard size={12} />} />
          <Field label="Joined" value={user.createdAt ? new Date(user.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined} />
          <Field label="Account" value={user.role === 'admin' || participant?.role === 'admin' ? 'Admin' : 'Player'} />
          <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Handicap Proof</p>
            {user.membershipProofUrl ? (
              <a href={user.membershipProofUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-black text-blue-600 hover:underline">
                <FileCheck size={14} /> Open <ExternalLink size={11} />
              </a>
            ) : <p className="text-sm font-bold text-slate-300">Not uploaded</p>}
          </div>
        </section>

        {/* Credits */}
        <section className="bg-white rounded-3xl border-2 border-slate-100 p-5 flex flex-wrap items-center gap-6">
          <CreditCard size={22} className="text-blue-600" />
          <Field label="Credits" value={String(paid)} />
          <Field label="Used" value={String(used)} />
          <Field label="Left" value={String(Math.max(0, paid - used))} />
          {!participant && (user.pendingPaidRounds ?? 0) > 0 && (
            <p className="text-[11px] font-bold text-slate-500">Added before their profile was complete; moved across when verified.</p>
          )}
          <div className="w-full border-t border-slate-100 pt-4">
            <AdjustRounds
              key={uid}
              uid={uid}
              name={user.name || user.email}
              unused={participant ? (participant.paidRounds ?? 0) - used : user.pendingPaidRounds ?? 0}
            />
          </div>
        </section>

        {pins.length > 0 ? (
          <ClubMap pins={pins} height={220} />
        ) : (
          <p className="flex items-center gap-1 text-xs font-bold text-slate-400"><MapPin size={13} /> No map pin: the Club Postcode hasn't been placed.</p>
        )}

        {/* Verification */}
        <section className="bg-white rounded-3xl border-2 border-slate-100 p-5 -mt-2">
          <VerificationBox
            user={user}
            busy={busy}
            rejectReason={rejectReason}
            onRejectReasonChange={setRejectReason}
            onVerify={() => act(() => verifyPlayer(user))}
            onReject={() => rejectReason.trim() && act(() => rejectPlayer(uid, rejectReason))}
          />
          {error && <p className="text-xs font-bold text-red-600 mt-2">{error}</p>}
        </section>

        <AdminNote uid={uid} />

        {/* Rounds */}
        <section className="space-y-3">
          <h4 className="text-xs font-black text-slate-500 uppercase tracking-widest">Rounds ({rounds.length})</h4>
          {rounds.length === 0 && <p className="text-sm font-bold text-slate-400">No rounds submitted.</p>}
          {rounds.map((r) => <RoundReview key={r.round.id} reviewed={r} onOpenPlayer={(id) => id !== uid && onOpenPlayer(id)} />)}
        </section>
      </motion.aside>
    </div>
  );
}

function AdminNote({ uid }: { uid: string }) {
  const saved = useAdminNote(uid);
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const value = text ?? saved ?? '';
  const dirty = text !== null && text !== (saved ?? '');

  const save = async () => {
    setSaving(true);
    try {
      await saveAdminNote(uid, value);
      setText(null);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-amber-50/60 rounded-3xl border-2 border-amber-100 p-5 space-y-2">
      <p className="text-[10px] font-black text-amber-700 uppercase tracking-widest flex items-center gap-1"><StickyNote size={12} /> Admin notes (only admins see these)</p>
      <textarea
        value={value}
        disabled={saved === null}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={5000}
        placeholder="e.g. Spoke to the club secretary, membership confirmed"
        className="w-full bg-white border-2 border-amber-100 rounded-xl p-3 text-sm font-medium outline-none focus:border-amber-400"
      />
      <button
        onClick={save}
        disabled={!dirty || saving}
        className="flex items-center gap-1.5 bg-amber-500 text-white px-4 py-2 rounded-xl font-black text-xs uppercase hover:bg-amber-600 disabled:opacity-40"
      >
        {saving ? <Loader2 size={14} className="animate-spin" /> : done ? <CheckCircle size={14} /> : <Save size={14} />}
        {done ? 'Saved' : 'Save note'}
      </button>
    </section>
  );
}

function Field({ label, value, icon }: { label: string; value?: string; icon?: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">{icon}{label}</p>
      <p className={`text-sm font-bold ${value ? 'text-slate-900' : 'text-slate-300'}`}>{value || 'Not given'}</p>
    </div>
  );
}

export function Avatar({ name, url, size = 36 }: { name?: string; url?: string; size?: number }) {
  return url ? (
    <img src={url} alt="" className="rounded-full object-cover border-2 border-white shadow shrink-0" style={{ width: size, height: size }} />
  ) : (
    <div className="rounded-full bg-blue-600 text-white font-black flex items-center justify-center border-2 border-white shadow shrink-0" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {(name?.[0] || '?').toUpperCase()}
    </div>
  );
}
