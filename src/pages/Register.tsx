import { useState, useEffect, useRef } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { doc, writeBatch, getDoc, onSnapshot, collection, query, where, orderBy, limit, deleteField } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '../lib/firebase';
import {
  UserCircle, Trophy, CreditCard, CheckCircle, Flag, Loader2, XCircle, ShieldCheck,
  Upload, FileCheck, ExternalLink, Camera, History, Users, Calendar, Clock, AlertTriangle, Minus, Plus,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { getMyLobbies } from '../lib/lobbyService';
import { LOBBIES_ENABLED } from '../lib/features';
import { HistoryEntry, Lobby } from '../types';
import { formatToPar } from '../lib/lobbyScoring';
import {
  Gender, VERIFIED_FIELDS, isCompleteProfile, missingProfileFields, normalisePostcode, verificationStatus, verifiedHandicap,
} from '../lib/profile';
import { geocodePostcode } from '../lib/geocode';
import { MAX_ROUNDS_PER_PAYMENT, ROUND_PRICE_GBP } from '../lib/eventPromo';

export function Register({ user, participant }: { user: any, participant: any }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const [isPaying, setIsPaying] = useState(false);

  // /register#buy-rounds (the "Buy another round" buttons): scroll to the
  // buy button once the profile has loaded and it exists.
  useEffect(() => {
    if (hash !== '#buy-rounds') return;
    let tries = 0;
    const id = setInterval(() => {
      const el = document.getElementById('buy-rounds');
      if (el || ++tries > 20) {
        clearInterval(id);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 250);
    return () => clearInterval(id);
  }, [hash]);
  const [isSaving, setIsSaving] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [quantity, setQuantity] = useState(1);
  // What to say about a payment: one that has just come back, or one that
  // couldn't be started.
  const [payment, setPayment] = useState<{ tone: 'good' | 'bad' | 'info'; text: string; retry?: boolean } | null>(null);

  const [membershipFile, setMembershipFile] = useState<File | null>(null);
  const [isUploadingMembership, setIsUploadingMembership] = useState(false);
  const [membershipStatus, setMembershipStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const [userDocData, setUserDocData] = useState<any>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarStatus, setAvatarStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const [myLobbies, setMyLobbies] = useState<Lobby[]>([]);
  const [myHistory, setMyHistory] = useState<HistoryEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [lobbiesError, setLobbiesError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    name: user?.displayName || '',
    golfClub: '',
    clubPostcode: '',
    gender: '' as Gender | '',
    handicap: 18,
    cdhNumber: '',
  });

  // Rounds paid for before an admin made this player a participant; they
  // move onto the participant record when that happens.
  const [pendingPaidRounds, setPendingPaidRounds] = useState(0);

  // The form is filled from the private users doc, with the public
  // participant doc as a fallback for players registered before that split.
  useEffect(() => {
    const loadDraftProfile = async () => {
      if (!user) return;
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          const d = snap.data();
          setPendingPaidRounds(d.pendingPaidRounds || 0);
          setFormData({
            name: d.name || participant?.name || user.displayName || '',
            golfClub: d.golfClub || participant?.golfClub || '',
            clubPostcode: d.clubPostcode || '',
            gender: d.gender === 'male' || d.gender === 'female' ? d.gender : '',
            handicap: d.handicap ?? participant?.handicap ?? 18,
            cdhNumber: d.cdhNumber || '',
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      }
    };
    loadDraftProfile();
  }, [user, !!participant]);

  useEffect(() => {
    if (!user) return;
    const unsub = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      setUserDocData(snap.exists() ? snap.data() : null);
    });
    return () => unsub();
  }, [user]);

  // A Complete Profile puts the player on the Players List: their public
  // participant record is made the first time the profile is complete, so
  // they can buy credits straight away (verification can come later).
  const creatingParticipant = useRef(false);
  useEffect(() => {
    if (!user || participant || !userDocData || !isCompleteProfile(userDocData)) return;
    if (creatingParticipant.current) return;
    creatingParticipant.current = true;
    (async () => {
      try {
        const partRef = doc(db, 'participants', user.uid);
        if ((await getDoc(partRef)).exists()) return;
        const batch = writeBatch(db);
        batch.set(partRef, {
          userId: user.uid,
          name: userDocData.name,
          golfClub: userDocData.golfClub,
          handicap: userDocData.handicap,
          avatarUrl: userDocData.avatarUrl || '',
          role: 'user',
          paidRounds: 0,
          usedRounds: 0,
          updatedAt: new Date().toISOString(),
        });
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `participants/${user.uid}`);
      } finally {
        creatingParticipant.current = false;
      }
    })();
  }, [user, participant, userDocData]);

  useEffect(() => {
    if (!user) return;
    setActivityLoading(true);

    const historyQuery = query(
      collection(db, 'users', user.uid, 'history'),
      orderBy('finishedAt', 'desc'),
      limit(10)
    );
    const unsubHistory = onSnapshot(historyQuery, (snap) => {
      setMyHistory(snap.docs.map(d => ({ ...d.data() } as HistoryEntry)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'history'));

    if (!LOBBIES_ENABLED) {
      setActivityLoading(false);
    } else getMyLobbies(user.uid)
      .then((lobbies) => {
        // Once a lobby is finished/expired it moves to the Match History
        // section below instead — this list is only ever the one lobby (if
        // any) a user can currently be an active member of.
        setMyLobbies(lobbies.filter(l => l.status === 'scheduled' || l.status === 'live'));
        setLobbiesError(null);
      })
      .catch((err) => {
        console.error('Failed to load lobbies:', err);
        setLobbiesError('We could not load your lobbies just now.');
      })
      .finally(() => setActivityLoading(false));

    return () => {
      unsubHistory();
    };
  }, [user]);

  // Back from Stripe. The server credits the rounds (once, however often this
  // runs); if this can't reach it, Stripe tells the server itself.
  const confirmPayment = async () => {
    const sessionId = searchParams.get('session_id');
    if (!user || !sessionId || isVerifying) return;
    setIsVerifying(true);
    setPayment({ tone: 'info', text: 'Checking your payment...' });
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/verify-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      const n = data.rounds || 1;
      setPayment({ tone: 'good', text: `Payment received. ${n} round${n === 1 ? ' is' : 's are'} on your account.` });
      navigate('/register#buy-rounds', { replace: true });
    } catch (e) {
      console.error('Verification failed', e);
      setPayment({
        tone: 'bad',
        retry: true,
        text: `We couldn't confirm your payment yet. ${(e as Error).message} If you paid, you won't be charged again, so please don't buy a second time: try checking again.`,
      });
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    if (searchParams.get('success') === 'true') confirmPayment();
    else if (searchParams.get('canceled') === 'true') {
      setPayment({ tone: 'info', text: 'The payment was cancelled. Nothing was charged.' });
      navigate('/register#buy-rounds', { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user]);

  const handlePayment = async () => {
    if (!user) return;
    setIsPaying(true);
    setPayment(null);

    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ rounds: quantity }),
      });

      const session = await response.json().catch(() => ({}));
      // Stripe.js no longer offers redirectToCheckout; Checkout is opened by
      // going to the session's own URL.
      if (!response.ok || !session.url) {
        throw new Error(session.error || 'Could not start the payment. Please try again.');
      }
      window.location.assign(session.url);
    } catch (error) {
      setPayment({ tone: 'bad', text: (error as Error).message });
      setIsPaying(false);
    }
  };

  // Saves the profile form. Changing anything an admin checked (see
  // VERIFIED_FIELDS) puts a verified or rejected player back in the queue;
  // firestore.rules insists on it.
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsSaving(true);

    try {
      const stored = userDocData || {};
      const clubPostcode = normalisePostcode(formData.clubPostcode);
      const samePostcode = clubPostcode === stored.clubPostcode && stored.clubLat != null;
      const clubPoint = samePostcode
        ? { lat: stored.clubLat, lng: stored.clubLng }
        : clubPostcode ? await geocodePostcode(clubPostcode) : null;

      const profile = {
        name: formData.name.trim(),
        golfClub: formData.golfClub.trim(),
        clubPostcode,
        handicap: Number.isFinite(formData.handicap) ? formData.handicap : 0,
        cdhNumber: formData.cdhNumber.trim(),
        ...(formData.gender ? { gender: formData.gender } : {}),
      };
      const changedChecked = VERIFIED_FIELDS.some(
        (f) => f in profile && (profile as any)[f] !== (stored[f] ?? '')
      );
      const backToQueue = changedChecked && stored.verification && stored.verification.status !== 'pending';

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), {
        ...profile,
        ...(clubPoint
          ? { clubLat: clubPoint.lat, clubLng: clubPoint.lng }
          : { clubLat: deleteField(), clubLng: deleteField() }),
        ...(backToQueue ? { verification: { status: 'pending' } } : {}),
        location: deleteField(), // home locations are no longer kept
        userId: user.uid,
        email: user.email,
        emailLower: user.email?.toLowerCase() || '',
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      batch.set(doc(db, 'users', user.uid, 'private', 'info'), {
        email: user.email,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      // Public fields only: participant docs are publicly listed.
      if (participant) {
        batch.set(doc(db, 'participants', user.uid), {
          name: profile.name,
          golfClub: profile.golfClub,
          handicap: profile.handicap,
          updatedAt: new Date().toISOString(),
        }, { merge: true });
      }

      await batch.commit();
      setSaveStatus('success');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (error) {
      console.error('Save failed:', error);
      setSaveStatus('error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadMembership = async () => {
    if (!user || !membershipFile) return;
    setIsUploadingMembership(true);
    setMembershipStatus('idle');
    try {
      const fileRef = ref(storage, `membership-proofs/${user.uid}/${membershipFile.name}`);
      await uploadBytes(fileRef, membershipFile);
      const url = await getDownloadURL(fileRef);

      // A new proof is something to check again.
      const status = userDocData?.verification?.status;
      const membershipFields = {
        userId: user.uid,
        membershipProofUrl: url,
        membershipProofFileName: membershipFile.name,
        membershipProofUploadedAt: new Date().toISOString(),
        ...(status && status !== 'pending' ? { verification: { status: 'pending' } } : {}),
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), membershipFields, { merge: true });
      await batch.commit();

      setMembershipStatus('success');
      setMembershipFile(null);
      setTimeout(() => setMembershipStatus('idle'), 3000);
    } catch (error) {
      console.error('Membership upload failed:', error);
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      setMembershipStatus('error');
    } finally {
      setIsUploadingMembership(false);
    }
  };

  const handleUploadAvatar = async (file: File) => {
    if (!user) return;
    setIsUploadingAvatar(true);
    setAvatarStatus('idle');
    try {
      const fileRef = ref(storage, `avatars/${user.uid}/${file.name}`);
      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);

      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), { avatarUrl: url, updatedAt: new Date().toISOString() }, { merge: true });
      if (participant) {
        batch.set(doc(db, 'participants', user.uid), { avatarUrl: url, updatedAt: new Date().toISOString() }, { merge: true });
      }
      await batch.commit();

      setAvatarStatus('success');
      setTimeout(() => setAvatarStatus('idle'), 3000);
    } catch (error) {
      console.error('Avatar upload failed:', error);
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      setAvatarStatus('error');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');

  // Judged on the saved profile, as the server does before taking payment.
  const profileComplete = isCompleteProfile(userDocData);

  return (
    <div className="max-w-4xl mx-auto px-4 py-12 space-y-8">
      <div className="flex flex-col md:flex-row gap-8 items-start">
        {/* Profile Form */}
        <div className="flex-1 space-y-8">
          <div className="flex items-center gap-5">
            <div className="relative shrink-0">
              <div className="w-20 h-20 rounded-full overflow-hidden bg-slate-100 border-4 border-white shadow-lg flex items-center justify-center">
                {(userDocData?.avatarUrl || user?.photoURL) ? (
                  <img src={userDocData?.avatarUrl || user.photoURL} alt="Avatar" className="w-full h-full object-cover" />
                ) : (
                  <UserCircle size={40} className="text-slate-300" />
                )}
              </div>
              <label className="absolute -bottom-1 -right-1 w-8 h-8 bg-emerald-600 rounded-full flex items-center justify-center text-white cursor-pointer hover:bg-emerald-700 transition-colors shadow-md border-2 border-white">
                {isUploadingAvatar ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={isUploadingAvatar}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleUploadAvatar(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            <div className="space-y-1">
              <h1 className="text-4xl font-black text-slate-800 tracking-tight">PLAYER <span className="text-emerald-600">PROFILE</span></h1>
              <p className="text-slate-500 font-medium">Your details for the event week. Only the organisers see your postcode, CDH number and proof.</p>
              {avatarStatus === 'error' && <p className="text-xs text-rose-600 font-bold">Photo upload failed — please try again.</p>}
            </div>
          </div>

          <VerificationPanel profile={userDocData} />

          <form onSubmit={handleSaveProfile} className="bg-white p-8 rounded-[2rem] border-2 border-slate-100 shadow-xl space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">Full Name</label>
                <input 
                  type="text"
                  required
                  maxLength={90}
                  value={formData.name}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">Home Club</label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={formData.golfClub}
                  onChange={(e) => setFormData({...formData, golfClub: e.target.value})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold"
                  placeholder="e.g. Belfry Golf Club"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">Club Postcode</label>
                <input
                  type="text"
                  required
                  maxLength={12}
                  value={formData.clubPostcode}
                  onChange={(e) => setFormData({...formData, clubPostcode: e.target.value})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold uppercase"
                  placeholder="e.g. B76 9PR"
                />
                <p className="text-[10px] font-bold text-slate-400 pl-1">Your club's postcode, not your home's.</p>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">Gender</label>
                <select
                  required
                  value={formData.gender}
                  onChange={(e) => setFormData({...formData, gender: e.target.value as Gender | ''})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold"
                >
                  <option value="" disabled>Choose…</option>
                  <option value="male">Male (plays off yellow tees)</option>
                  <option value="female">Female (plays off red tees)</option>
                </select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">Handicap Index</label>
                <input
                  type="number"
                  step="0.1"
                  min={-10}
                  max={54}
                  required
                  value={Number.isFinite(formData.handicap) ? formData.handicap : ''}
                  onChange={(e) => setFormData({...formData, handicap: parseFloat(e.target.value)})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold"
                />
              </div>
              <div className="md:col-span-2 space-y-2">
                <label className="text-sm font-black text-slate-400 uppercase tracking-widest pl-1">CDH Number</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  pattern="[A-Za-z0-9]{5,20}"
                  title="5 to 20 letters or digits, no spaces"
                  value={formData.cdhNumber}
                  onChange={(e) => setFormData({...formData, cdhNumber: e.target.value})}
                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl focus:border-emerald-500 outline-none transition-all font-bold"
                  placeholder="e.g. 1012345678"
                />
                <p className="text-[10px] font-bold text-slate-400 pl-1">
                  Your England Golf membership number, shown in the My England Golf app. Playing abroad? Use your national handicap ID.
                </p>
              </div>
            </div>

            <div className="space-y-4 pt-4">
              {saveStatus === 'success' && (
                <div className="bg-emerald-50 border-2 border-emerald-100 text-emerald-700 px-4 py-3 rounded-xl font-bold text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
                  <CheckCircle size={18} />
                  Profile updated successfully!
                </div>
              )}
              {saveStatus === 'error' && (
                <div className="bg-rose-50 border-2 border-rose-100 text-rose-700 px-4 py-3 rounded-xl font-bold text-sm flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
                  <XCircle size={18} />
                  Failed to update profile. Please try again.
                </div>
              )}
              
              <button 
                type="submit"
                disabled={isSaving}
                className={`w-full p-5 rounded-2xl font-black text-lg transition-all shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 ${
                  saveStatus === 'success' ? 'bg-emerald-500 text-white' : 'bg-slate-900 text-white hover:bg-emerald-600'
                }`}
              >
                {isSaving ? (
                  <>
                    <Loader2 className="animate-spin" size={20} />
                    SAVING...
                  </>
                ) : saveStatus === 'success' ? (
                  'PROFILE UPDATED!'
                ) : (
                  'UPDATE PROFILE'
                )}
              </button>
            </div>
          </form>

          {/* Handicap Proof */}
          <div className="bg-white p-8 rounded-[2rem] border-2 border-slate-100 shadow-xl space-y-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center">
                <ShieldCheck size={22} />
              </div>
              <div>
                <h2 className="text-xl font-black text-slate-800 tracking-tight">HANDICAP PROOF</h2>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">A screenshot from My England Golf</p>
              </div>
            </div>

            <p className="text-sm text-slate-500 font-medium leading-relaxed">
              Open the My England Golf app and take a screenshot that shows <span className="font-bold text-slate-700">your name, your club and your handicap index</span>.
              An organiser checks it against your CDH number.
            </p>

            {userDocData?.membershipProofUrl ? (
              <div className="flex items-center justify-between gap-4 bg-emerald-50 border-2 border-emerald-100 rounded-2xl p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <FileCheck size={20} className="text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-bold text-emerald-800 truncate">
                      {userDocData.membershipProofFileName || 'Handicap proof'}
                    </p>
                    <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">Uploaded</p>
                  </div>
                </div>
                <a
                  href={userDocData.membershipProofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs font-black text-emerald-700 hover:text-emerald-900 shrink-0"
                >
                  VIEW
                  <ExternalLink size={14} />
                </a>
              </div>
            ) : (
              <div className="bg-orange-50 border-2 border-orange-100 text-orange-700 px-4 py-3 rounded-xl font-bold text-sm">
                No handicap proof yet. You need one to take part.
              </div>
            )}

            <div className="space-y-4">
              {membershipStatus === 'success' && (
                <div className="bg-emerald-50 border-2 border-emerald-100 text-emerald-700 px-4 py-3 rounded-xl font-bold text-sm flex items-center gap-2">
                  <CheckCircle size={18} />
                  Handicap proof uploaded!
                </div>
              )}
              {membershipStatus === 'error' && (
                <div className="bg-rose-50 border-2 border-rose-100 text-rose-700 px-4 py-3 rounded-xl font-bold text-sm flex items-center gap-2">
                  <XCircle size={18} />
                  Upload failed. Please try again.
                </div>
              )}

              <label className="flex items-center gap-3 w-full bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-4 font-bold text-slate-500 cursor-pointer hover:border-emerald-400 hover:text-emerald-700 transition-colors">
                {membershipFile ? <FileCheck size={18} className="text-emerald-600 shrink-0" /> : <Upload size={18} className="shrink-0" />}
                <span className="truncate text-sm">
                  {membershipFile
                    ? membershipFile.name
                    : userDocData?.membershipProofUrl ? 'Replace with a new screenshot' : 'Choose your screenshot'}
                </span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => setMembershipFile(e.target.files?.[0] || null)}
                />
              </label>

              <button
                type="button"
                onClick={handleUploadMembership}
                disabled={!membershipFile || isUploadingMembership}
                className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white p-4 rounded-2xl font-black uppercase text-sm hover:bg-blue-700 transition-colors disabled:opacity-50"
              >
                {isUploadingMembership ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
                {isUploadingMembership ? 'UPLOADING...' : 'UPLOAD HANDICAP PROOF'}
              </button>
              {userDocData?.verification?.status === 'verified' && (
                <p className="text-[10px] font-bold text-slate-400 text-center">
                  Uploading a new proof means an organiser checks you again.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Status Card */}
        <div className="w-full md:w-80 space-y-6">
          <div className="bg-emerald-600 rounded-[2rem] p-8 text-white space-y-6 shadow-xl relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500 rounded-full blur-3xl -mr-16 -mt-16" />
            <div className="flex justify-between items-start relative z-10">
              <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center">
                <CreditCard size={24} />
              </div>
              <div className="bg-emerald-400 text-emerald-950 px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest">
                Round Packs
              </div>
            </div>
            
            <div className="space-y-1 relative z-10">
              <div className="text-sm font-bold uppercase tracking-widest opacity-80">Rounds Available</div>
              <div className="text-5xl font-black">
                {Math.max(0, (participant?.paidRounds || 0) - (participant?.usedRounds || 0))}
              </div>
              <p className="text-[10px] font-bold opacity-70">Total: {participant?.paidRounds || 0} · Used: {participant?.usedRounds || 0}</p>
              {pendingPaidRounds > 0 && (
                <p className="text-[10px] font-bold text-emerald-100">
                  +{pendingPaidRounds} waiting, added once an organiser verifies you
                </p>
              )}
            </div>

            <div className="space-y-4 relative z-10">
              {!LOBBIES_ENABLED ? (
                <button
                  onClick={() => navigate('/my-rounds')}
                  className="w-full bg-white text-emerald-900 p-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 hover:bg-emerald-50 transition-colors"
                >
                  MY ROUNDS
                  <Trophy size={18} />
                </button>
              ) : participant?.paidRounds > participant?.usedRounds ? (
                <button 
                  onClick={() => navigate('/lobbies')}
                  className="w-full bg-white text-emerald-900 p-4 rounded-xl font-black text-sm flex items-center justify-center gap-2 hover:bg-emerald-50 transition-colors"
                >
                  PLAY IN A LOBBY
                  <Trophy size={18} />
                </button>
              ) : (
                <div className="bg-emerald-700/30 p-4 rounded-xl text-center border border-emerald-400/20">
                   <p className="text-xs font-bold text-emerald-100">No rounds available</p>
                </div>
              )}
              
              {!profileComplete && (
                <p className="text-xs font-bold text-emerald-100 text-center">
                  Complete and save your profile to buy a round.
                </p>
              )}
              <div id="buy-rounds" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold">How many rounds?</span>
                  <div className="flex items-center gap-1 bg-emerald-700/40 rounded-xl p-1">
                    <button type="button" aria-label="One round fewer" onClick={() => setQuantity((q) => Math.max(1, q - 1))} disabled={quantity <= 1}
                      className="w-11 h-11 rounded-lg flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40"><Minus size={18} /></button>
                    <input
                      aria-label="Number of rounds"
                      inputMode="numeric"
                      value={quantity}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setQuantity(Math.min(MAX_ROUNDS_PER_PAYMENT, Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1)))}
                      className="w-12 h-11 bg-transparent text-center text-xl font-black outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg"
                    />
                    <button type="button" aria-label="One round more" onClick={() => setQuantity((q) => Math.min(MAX_ROUNDS_PER_PAYMENT, q + 1))} disabled={quantity >= MAX_ROUNDS_PER_PAYMENT}
                      className="w-11 h-11 rounded-lg flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40"><Plus size={18} /></button>
                  </div>
                </div>
                <button
                  onClick={handlePayment}
                  disabled={isPaying || isVerifying || !profileComplete}
                  className="w-full bg-orange-500 text-white p-5 rounded-xl font-black text-lg hover:bg-orange-400 transition-all shadow-xl disabled:opacity-50"
                >
                  {isPaying ? 'OPENING PAYMENT...' : `BUY ${quantity} ROUND${quantity === 1 ? '' : 'S'} · £${quantity * ROUND_PRICE_GBP}`}
                </button>
              </div>

              {payment && (
                <div role="status" className={`rounded-xl p-3 text-sm font-bold space-y-2 ${
                  payment.tone === 'good' ? 'bg-white text-emerald-800' : payment.tone === 'bad' ? 'bg-rose-50 text-rose-800' : 'bg-emerald-700/50 text-white'
                }`}>
                  <p>{payment.text}</p>
                  {payment.retry && (
                    <button type="button" onClick={confirmPayment} disabled={isVerifying} className="underline font-black disabled:opacity-50">Check again</button>
                  )}
                </div>
              )}

              <p className="text-xs text-emerald-100 font-bold text-center leading-snug">
                £{ROUND_PRICE_GBP} a round. All profits go to charity.
              </p>
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border-2 border-slate-100 space-y-4">
            <h3 className="font-black text-slate-800 uppercase tracking-tighter">Event Access</h3>
            <ul className="space-y-3 text-sm font-medium text-slate-500">
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                Play any day of the event week
              </li>
              <li className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                Every round checked by the organisers
              </li>
              <li className="flex items-center gap-2 text-emerald-600 font-bold">
                <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                All profits go to charity
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Lobby activity only; Event Week rounds live on My Rounds. */}
      {user && LOBBIES_ENABLED && (
        <MyActivity
          lobbies={myLobbies}
          history={myHistory}
          loading={activityLoading}
          lobbiesError={lobbiesError}
        />
      )}
    </div>
  );
}

// Where the player stands with the organisers: what's missing, waiting for
// a check, verified, or rejected with the reason to fix.
function VerificationPanel({ profile }: { profile: any }) {
  const status = verificationStatus(profile);

  if (status === 'incomplete') {
    const missing = missingProfileFields(profile);
    return (
      <div className="bg-orange-50 border-2 border-orange-100 rounded-[2rem] p-6 space-y-3">
        <div className="flex items-center gap-2 text-orange-700 font-black uppercase tracking-tight text-sm">
          <AlertTriangle size={18} />
          Finish your profile to take part
        </div>
        <p className="text-sm text-orange-700 font-medium">Still needed:</p>
        <ul className="flex flex-wrap gap-2">
          {missing.map((m) => (
            <li key={m} className="text-xs font-black bg-white text-orange-700 border border-orange-200 px-3 py-1.5 rounded-lg">{m}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (status === 'rejected') {
    return (
      <div className="bg-rose-50 border-2 border-rose-100 rounded-[2rem] p-6 space-y-2">
        <div className="flex items-center gap-2 text-rose-700 font-black uppercase tracking-tight text-sm">
          <XCircle size={18} />
          An organiser couldn't verify your details
        </div>
        {profile?.verification?.reason && (
          <p className="text-sm text-rose-800 font-bold bg-white border border-rose-100 rounded-xl p-3">"{profile.verification.reason}"</p>
        )}
        <p className="text-sm text-rose-700 font-medium">
          Fix your details or upload a new proof below, and we'll check again. Your rounds only count once you're verified.
        </p>
      </div>
    );
  }

  if (status === 'verified') {
    const checked = verifiedHandicap(profile);
    const newHandicap = checked !== null && checked !== profile?.handicap;
    return (
      <div className="bg-emerald-50 border-2 border-emerald-100 rounded-[2rem] p-6 flex items-center gap-3">
        <CheckCircle size={22} className="text-emerald-600 shrink-0" />
        <div>
          <div className="text-emerald-800 font-black uppercase tracking-tight text-sm">Verified</div>
          <p className="text-sm text-emerald-700 font-medium">{newHandicap
            ? `You're still verified. An organiser will check your new handicap index, ${profile.handicap}, before approving rounds played off it.`
            : "An organiser has checked your membership. You're all set."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-blue-50 border-2 border-blue-100 rounded-[2rem] p-6 flex items-center gap-3">
      <Clock size={22} className="text-blue-600 shrink-0" />
      <div>
        <div className="text-blue-800 font-black uppercase tracking-tight text-sm">Waiting for an organiser to check</div>
        <p className="text-sm text-blue-700 font-medium">
          You can already buy rounds and play. Your rounds count once an organiser has verified your membership.
        </p>
      </div>
    </div>
  );
}

function formatLobbyDate(value: any): string {
  const d = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!d || isNaN(d.getTime())) return 'Unknown date';
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function MyActivity({ lobbies, history, loading, lobbiesError }: {
  lobbies: Lobby[];
  history: HistoryEntry[];
  loading: boolean;
  lobbiesError: string | null;
}) {
  const navigate = useNavigate();

  return (
    <div className="bg-white rounded-[2rem] border-2 border-slate-100 shadow-xl p-8 space-y-8">
      <div className="flex items-center gap-2">
        <History className="text-blue-500" size={22} />
        <h2 className="text-2xl font-black text-slate-800 tracking-tight">MY ACTIVITY</h2>
      </div>

      <div className="space-y-4">
        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
          <Users size={14} />
          Lobbies You're In
        </h3>
        {loading ? (
          <div className="text-center py-6 text-slate-400"><Loader2 className="animate-spin mx-auto" size={20} /></div>
        ) : lobbiesError ? (
          <p className="text-sm text-rose-600 font-bold">{lobbiesError}</p>
        ) : lobbies.length === 0 ? (
          <p className="text-sm text-slate-400 font-medium">You're not in an active lobby right now.</p>
        ) : (
          <div className="space-y-2">
            {lobbies.map((l) => (
              <button
                key={l.id}
                onClick={() => navigate(`/lobbies?lobby=${l.id}`)}
                className="w-full flex items-center justify-between gap-3 bg-slate-50 hover:bg-slate-100 p-4 rounded-2xl border border-slate-100 transition-colors text-left"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Calendar size={14} className="text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 text-sm truncate">{l.name}</div>
                    <div className="text-xs text-slate-400 font-medium">{formatLobbyDate(l.eventDate)}</div>
                  </div>
                </div>
                <span className={`shrink-0 text-[10px] font-black px-2 py-1 rounded-lg uppercase ${
                  l.status === 'live' ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'
                }`}>
                  {l.status === 'live' ? 'Live' : 'Scheduled'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-4 pt-6 border-t border-slate-100">
        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
          <Trophy size={14} />
          Match History
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-slate-400 font-medium">No finished lobbies yet — results show up here once an event you played in wraps up.</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => {
              const isSpectator = h.myStatus === 'spectator' || (h.myStatus === undefined && h.myPosition === null);
              const isDnf = h.myStatus === 'dnf';
              return (
                <button
                  key={h.lobbyId}
                  onClick={() => navigate(`/my-rounds?round=${h.lobbyId}`)}
                  className="w-full flex items-center justify-between gap-3 bg-slate-50 hover:bg-slate-100 p-4 rounded-2xl border border-slate-100 transition-colors text-left"
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <div className={`w-11 h-9 rounded-xl flex items-center justify-center shrink-0 font-black text-xs ${
                      isSpectator || isDnf ? 'bg-slate-100 text-slate-400' : h.myPosition === 1 ? 'bg-amber-100 text-amber-700' : 'bg-blue-50 text-blue-600'
                    }`}>
                      {isSpectator ? 'Spec' : isDnf ? 'DNF' : `#${h.myPosition}`}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 text-sm truncate">{h.lobbyName}</div>
                      <div className="text-xs text-slate-400 font-medium">{formatLobbyDate(h.finishedAt)} · {h.playerCount} player{h.playerCount === 1 ? '' : 's'}</div>
                    </div>
                  </div>
                  {!isSpectator && !isDnf && (
                    <span className="text-xl font-black text-slate-900 shrink-0">
                      {h.myToPar !== undefined && h.myToPar !== null ? formatToPar(h.myToPar) : h.myTotal}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}