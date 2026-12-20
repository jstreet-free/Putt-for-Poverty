import { AlertTriangle, CheckCircle, Clock, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { ProfileLike, Verification, missingProfileFields, verificationStatus } from '../../lib/profile';

// Check the CDH number and Handicap Proof against England Golf, then verify
// or reject with a reason the player will see.
export function VerificationBox({ user, busy, rejectReason, onRejectReasonChange, onVerify, onReject }: {
  user: ProfileLike & { verification?: Verification };
  busy: boolean;
  rejectReason: string;
  onRejectReasonChange: (v: string) => void;
  onVerify: () => void;
  onReject: () => void;
}) {
  const status = verificationStatus(user);

  return (
    <div className="border-t border-slate-100 pt-6 space-y-4">
      <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
        <ShieldCheck size={12} />
        Verification
      </div>

      {status === 'incomplete' ? (
        <div className="bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 space-y-2">
          <div className="flex items-center gap-2 font-black text-slate-600 text-sm">
            <AlertTriangle size={16} />
            Profile incomplete, nothing to check yet
          </div>
          <p className="text-xs text-slate-500 font-bold">Missing: {missingProfileFields(user).join(', ')}</p>
        </div>
      ) : (
        <>
          {status === 'verified' && (
            <div className="flex items-center gap-2 bg-emerald-50 border-2 border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl font-black text-sm">
              <CheckCircle size={18} />
              VERIFIED{user.verification?.reviewedAt ? ` · ${new Date(user.verification.reviewedAt).toLocaleDateString()}` : ''}
            </div>
          )}
          {status === 'rejected' && (
            <div className="bg-rose-50 border-2 border-rose-100 text-rose-700 px-4 py-3 rounded-2xl text-sm space-y-1">
              <div className="flex items-center gap-2 font-black"><XCircle size={18} /> REJECTED</div>
              {user.verification?.reason && <p className="font-bold">"{user.verification.reason}"</p>}
            </div>
          )}
          {status === 'pending' && (
            <div className="flex items-center gap-2 bg-blue-50 border-2 border-blue-100 text-blue-700 px-4 py-3 rounded-2xl font-black text-sm">
              <Clock size={18} />
              WAITING FOR A CHECK
            </div>
          )}

          {status !== 'verified' && (
            <button
              onClick={onVerify}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 bg-emerald-600 text-white p-4 rounded-2xl font-black text-sm hover:bg-emerald-700 transition-colors disabled:opacity-60"
            >
              {busy ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle size={18} />}
              VERIFY MEMBERSHIP
            </button>
          )}

          <div className="space-y-2">
            <textarea
              value={rejectReason}
              onChange={(e) => onRejectReasonChange(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder="Reason the player will see, e.g. The screenshot doesn't show your handicap index."
              className="w-full bg-slate-50 border-2 border-slate-100 rounded-xl p-3 text-sm font-bold text-slate-900 focus:border-rose-400 outline-none transition-colors"
            />
            <button
              onClick={onReject}
              disabled={busy || !rejectReason.trim()}
              className="w-full flex items-center justify-center gap-2 bg-rose-100 text-rose-700 p-3 rounded-2xl font-black text-xs uppercase hover:bg-rose-200 transition-colors disabled:opacity-50"
            >
              <XCircle size={16} />
              {status === 'verified' ? 'Withdraw verification' : 'Reject'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
