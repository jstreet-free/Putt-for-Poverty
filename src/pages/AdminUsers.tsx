import { useState } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  collection, query, orderBy, limit,
  startAfter, getDocs, documentId,
  doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch,
  QueryDocumentSnapshot, DocumentData,
} from 'firebase/firestore';
import { setUserRole } from '../lib/adminRoles';
import { Verification, missingProfileFields, verificationStatus, normalisePostcode } from '../lib/profile';
import {
  Search, Users, X, Mail, MapPin, Trophy, FileCheck,
  FileX, ExternalLink, Loader2, ChevronDown, Calendar, CheckCircle,
  Pencil, Save, Ban, ShieldCheck, ShieldOff, Trash2, XCircle, Clock, AlertTriangle, IdCard,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

const PAGE_SIZE = 50;

type StatusFilter = 'all' | 'pending' | 'rejected' | 'verified' | 'incomplete';

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'pending', label: 'Waiting for check' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'verified', label: 'Verified' },
  { id: 'incomplete', label: 'Profile incomplete' },
  { id: 'all', label: 'Everyone' },
];

const STATUS_BADGE: Record<Exclude<StatusFilter, 'all'>, { label: string; className: string }> = {
  pending: { label: 'Check', className: 'bg-blue-100 text-blue-700' },
  rejected: { label: 'Rejected', className: 'bg-rose-100 text-rose-700' },
  verified: { label: 'Verified', className: 'bg-emerald-100 text-emerald-700' },
  incomplete: { label: 'Incomplete', className: 'bg-slate-100 text-slate-500' },
};

interface AdminParticipant {
  id: string;
  name?: string;
  email?: string;
  emailLower?: string;
  golfClub?: string;
  course?: string;
  handicap?: number;
  role?: string;
  createdAt?: string;
  clubPostcode?: string;
  gender?: string;
  cdhNumber?: string;
  verification?: Verification;
  pendingPaidRounds?: number;
  membershipProofUrl?: string;
  membershipProofFileName?: string;
  paidRounds?: number;
  usedRounds?: number;
  isParticipant?: boolean;
  [key: string]: any;
}

export function AdminUsers() {
  const [users, setUsers] = useState<AdminParticipant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedUser, setSelectedUser] = useState<AdminParticipant | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState<Record<string, boolean>>({});
  const [rejectReason, setRejectReason] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<Partial<AdminParticipant>>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});

  const runQuery = async (opts: { cursor?: QueryDocumentSnapshot<DocumentData> | null }) => {
    const base = collection(db, 'users');
    const q = opts.cursor
      ? query(base, orderBy(documentId()), startAfter(opts.cursor), limit(PAGE_SIZE))
      : query(base, orderBy(documentId()), limit(PAGE_SIZE));

    const snap = await getDocs(q);
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as AdminParticipant));
    return { docs, lastVisible: snap.docs[snap.docs.length - 1] || null, count: snap.docs.length };
  };

  const enrichWithParticipantStatus = async (docs: AdminParticipant[]): Promise<AdminParticipant[]> => {
    await Promise.all(docs.map(async (u) => {
      try {
        const snap = await getDoc(doc(db, 'participants', u.id));
        u.isParticipant = snap.exists();
        // Credits live on the participant record, not the users doc.
        u.paidRounds = snap.data()?.paidRounds ?? 0;
        u.usedRounds = snap.data()?.usedRounds ?? 0;
      } catch {
        u.isParticipant = false;
      }
    }));
    return docs;
  };

  const loadFirstPage = async () => {
    setLoading(true);
    setError(null);
    try {
      const { docs, lastVisible, count } = await runQuery({});
      await enrichWithParticipantStatus(docs);
      setUsers(docs);
      setLastDoc(lastVisible);
      setHasMore(count === PAGE_SIZE);
    } catch (err) {
      console.error(err);
      setError('Failed to load users. You may need Firestore rules that allow an admin to list all participants \u2014 check the browser console for details.');
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const { docs, lastVisible, count } = await runQuery({ cursor: lastDoc });
      await enrichWithParticipantStatus(docs);
      setUsers(prev => [...prev, ...docs]);
      setLastDoc(lastVisible);
      setHasMore(count === PAGE_SIZE);
    } catch (err) {
      console.error(err);
      setError('Failed to load more users.');
    } finally {
      setLoadingMore(false);
    }
  };

  useState(() => {
    loadFirstPage();
  });

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
  };

  const applyLocally = (id: string, patch: Partial<AdminParticipant>) => {
    setUsers(prev => prev.map(x => x.id === id ? { ...x, ...patch } : x));
    setSelectedUser(prev => prev && prev.id === id ? { ...prev, ...patch } : prev);
  };

  // Verifying also makes sure the player is on the Players List, and moves
  // any rounds they paid for before they had a participant record
  // (pendingPaidRounds, set by /api/verify-payment) onto it.
  const handleVerify = async (u: AdminParticipant) => {
    setVerifying(prev => ({ ...prev, [u.id]: true }));
    try {
      const userRef = doc(db, 'users', u.id);
      const partRef = doc(db, 'participants', u.id);
      const [userSnap, partSnap] = await Promise.all([getDoc(userRef), getDoc(partRef)]);
      const pending = userSnap.data()?.pendingPaidRounds || 0;
      const verification: Verification = {
        status: 'verified',
        reviewedBy: auth.currentUser?.uid || '',
        reviewedAt: new Date().toISOString(),
      };

      const batch = writeBatch(db);
      batch.update(userRef, { verification, ...(pending ? { pendingPaidRounds: 0 } : {}) });
      if (!partSnap.exists()) {
        // Public fields only: participant docs are publicly listed.
        batch.set(partRef, {
          userId: u.id,
          name: u.name || '',
          golfClub: u.golfClub || '',
          handicap: u.handicap ?? 0,
          avatarUrl: u.avatarUrl || '',
          role: u.role === 'admin' ? 'admin' : 'user',
          paidRounds: pending,
          usedRounds: 0,
          updatedAt: new Date().toISOString(),
        });
      } else if (pending) {
        batch.update(partRef, { paidRounds: (partSnap.data()?.paidRounds || 0) + pending, updatedAt: new Date().toISOString() });
      }
      await batch.commit();

      applyLocally(u.id, {
        verification,
        isParticipant: true,
        pendingPaidRounds: 0,
        paidRounds: (partSnap.data()?.paidRounds || 0) + pending,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
    } finally {
      setVerifying(prev => ({ ...prev, [u.id]: false }));
    }
  };

  const handleReject = async (u: AdminParticipant) => {
    const reason = rejectReason.trim();
    if (!reason) return;
    setVerifying(prev => ({ ...prev, [u.id]: true }));
    try {
      const verification: Verification = {
        status: 'rejected',
        reason,
        reviewedBy: auth.currentUser?.uid || '',
        reviewedAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, 'users', u.id), { verification });
      applyLocally(u.id, { verification });
      setRejectReason('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
    } finally {
      setVerifying(prev => ({ ...prev, [u.id]: false }));
    }
  };

  const startEdit = (u: AdminParticipant) => {
    setEditForm({
      name: u.name || '',
      email: u.email || '',
      golfClub: u.golfClub || '',
      clubPostcode: u.clubPostcode || '',
      cdhNumber: u.cdhNumber || '',
      handicap: u.handicap ?? 0,
    });
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!selectedUser) return;
    setSavingEdit(true);
    try {
      const updates = {
        name: editForm.name,
        email: editForm.email,
        emailLower: (editForm.email || '').toLowerCase(),
        golfClub: editForm.golfClub,
        clubPostcode: normalisePostcode(editForm.clubPostcode || ''),
        cdhNumber: (editForm.cdhNumber || '').trim(),
        handicap: Number(editForm.handicap) || 0,
        updatedAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, 'users', selectedUser.id), updates);
      if (selectedUser.isParticipant) {
        const { email, emailLower, clubPostcode, cdhNumber, ...publicUpdates } = updates;
        await updateDoc(doc(db, 'participants', selectedUser.id), publicUpdates);
      }
      const merged = { ...selectedUser, ...updates };
      setUsers((prev) => prev.map((x) => (x.id === selectedUser.id ? merged : x)));
      setSelectedUser(merged);
      setIsEditing(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.id}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleRole = async (u: AdminParticipant) => {
    const newRole = u.role === 'admin' ? 'user' : 'admin';
    if (!confirm(`Make ${u.name || u.email} ${newRole === 'admin' ? 'an admin' : 'a regular user'}?`)) return;
    setRowBusy((prev) => ({ ...prev, [u.id]: true }));
    try {
      await setUserRole(u.id, newRole);
      const merged = { ...u, role: newRole };
      setUsers((prev) => prev.map((x) => (x.id === u.id ? merged : x)));
      if (selectedUser?.id === u.id) setSelectedUser(merged);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
    } finally {
      setRowBusy((prev) => ({ ...prev, [u.id]: false }));
    }
  };

  const handleToggleSuspend = async (u: AdminParticipant) => {
    const newStatus = u.status === 'suspended' ? 'active' : 'suspended';
    if (!confirm(`${newStatus === 'suspended' ? 'Suspend' : 'Reactivate'} ${u.name || u.email}?`)) return;
    setRowBusy((prev) => ({ ...prev, [u.id]: true }));
    try {
      await setDoc(doc(db, 'users', u.id), { status: newStatus }, { merge: true });
      const merged = { ...u, status: newStatus };
      setUsers((prev) => prev.map((x) => (x.id === u.id ? merged : x)));
      if (selectedUser?.id === u.id) setSelectedUser(merged);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.id}`);
    } finally {
      setRowBusy((prev) => ({ ...prev, [u.id]: false }));
    }
  };

  const handleDeleteUser = async (u: AdminParticipant) => {
    if (!confirm(`Permanently delete ${u.name || u.email}? This removes their user record and participant entry.`)) return;
    setRowBusy((prev) => ({ ...prev, [u.id]: true }));
    try {
      await deleteDoc(doc(db, 'users', u.id));
      if (u.isParticipant) {
        await deleteDoc(doc(db, 'participants', u.id));
      }
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      if (selectedUser?.id === u.id) setSelectedUser(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${u.id}`);
    } finally {
      setRowBusy((prev) => ({ ...prev, [u.id]: false }));
    }
  };

  const term = searchTerm.trim().toLowerCase();
  const filteredUsers = users.filter(u =>
    (statusFilter === 'all' || verificationStatus(u) === statusFilter) &&
    (!term || (u.email || '').toLowerCase().includes(term) || (u.name || '').toLowerCase().includes(term))
  );
  const countByStatus = (f: StatusFilter) => f === 'all' ? users.length : users.filter(u => verificationStatus(u) === f).length;

  const formatDate = (iso?: string) => {
    if (!iso) return 'Unknown';
    try {
      return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return 'Unknown';
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-12 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight">USER <span className="text-blue-600">DIRECTORY</span></h1>
          <p className="text-slate-500 font-medium">Search and review all registered participants.</p>
        </div>
        <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-2xl border border-slate-100 shadow-sm">
          <Users size={18} className="text-blue-500" />
          <span className="font-black text-slate-700">{users.length}{hasMore ? '+' : ''} loaded</span>
        </div>
      </div>

      <div className="relative">
        <Search size={20} className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-300" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder="Search by name or email (loaded users only)..."
          className="w-full bg-white border-2 border-slate-100 rounded-2xl p-4 pl-14 font-bold text-slate-900 focus:border-blue-500 outline-none transition-colors shadow-sm"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setStatusFilter(f.id)}
            className={`text-xs font-black uppercase tracking-tight px-4 py-2 rounded-xl transition-colors ${
              statusFilter === f.id ? 'bg-slate-900 text-white' : 'bg-white text-slate-500 border border-slate-100 hover:bg-slate-50'
            }`}
          >
            {f.label} <span className="opacity-60">{countByStatus(f.id)}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-rose-50 border-2 border-rose-100 text-rose-700 px-4 py-3 rounded-xl font-bold text-sm">
          {error}
        </div>
      )}

      <div className="bg-white rounded-[2rem] border-2 border-slate-100 shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-24 text-center text-slate-400 font-bold flex flex-col items-center gap-3">
            <Loader2 size={32} className="animate-spin" />
            Loading users...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-24 text-center text-slate-400 font-bold">
            No users found{searchTerm ? ` for "${searchTerm}"` : ''}{statusFilter !== 'all' ? ' with this status' : ''}.
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {filteredUsers.map((u) => (
              <button
                key={u.id}
                onClick={() => { setSelectedUser(u); setRejectReason(''); }}
                className="w-full flex items-center justify-between gap-4 p-5 hover:bg-slate-50 transition-colors text-left"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-400 font-black uppercase">
                    {u.name?.[0] || u.email?.[0] || '?'}
                  </div>
                  <div className="min-w-0">
                    <div className="font-black text-slate-900 truncate">{u.name || 'Unnamed'}</div>
                    <div className="text-sm text-slate-400 font-medium truncate flex items-center gap-1">
                      <Mail size={12} />
                      {u.email || 'No email on file'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {u.membershipProofUrl && (
                    <span className="text-emerald-600" title="Membership proof uploaded">
                      <FileCheck size={18} />
                    </span>
                  )}
                  {(() => {
                    const badge = STATUS_BADGE[verificationStatus(u)];
                    return <span className={`text-[10px] font-black px-2 py-1 rounded-lg uppercase ${badge.className}`}>{badge.label}</span>;
                  })()}
                  {u.role === 'admin' && (
                    <span className="text-[10px] font-black bg-blue-100 text-blue-700 px-2 py-1 rounded-lg uppercase">Admin</span>
                  )}
                  {u.status === 'suspended' && (
                    <span className="text-[10px] font-black bg-rose-100 text-rose-700 px-2 py-1 rounded-lg uppercase">Suspended</span>
                  )}
                  <span className="text-xs font-bold text-slate-400">{formatDate(u.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {!loading && hasMore && (
          <div className="p-4 border-t border-slate-50">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="w-full flex items-center justify-center gap-2 text-blue-600 font-black text-sm p-3 rounded-xl hover:bg-blue-50 transition-colors disabled:opacity-50"
            >
              {loadingMore ? <Loader2 size={16} className="animate-spin" /> : <ChevronDown size={16} />}
              {loadingMore ? 'LOADING...' : 'LOAD 50 MORE'}
            </button>
          </div>
        )}
      </div>

      <AnimatePresence>
        {selectedUser && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setSelectedUser(null)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-lg bg-white rounded-[2.5rem] p-8 shadow-2xl space-y-6 max-h-[85vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 font-black text-xl uppercase">
                    {selectedUser.name?.[0] || selectedUser.email?.[0] || '?'}
                  </div>
                  <div>
                    <h3 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                      {selectedUser.name || 'Unnamed'}
                      {selectedUser.status === 'suspended' && (
                        <span className="text-[9px] font-black uppercase tracking-widest bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full">
                          Suspended
                        </span>
                      )}
                    </h3>
                    <p className="text-sm text-slate-400 font-medium flex items-center gap-1">
                      <Mail size={12} />
                      {selectedUser.email || 'No email on file'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!isEditing && (
                    <button onClick={() => startEdit(selectedUser)} className="text-slate-400 hover:text-blue-600 transition-colors">
                      <Pencil size={20} />
                    </button>
                  )}
                  <button onClick={() => { setSelectedUser(null); setIsEditing(false); }} className="text-slate-300 hover:text-slate-600 transition-colors">
                    <X size={24} />
                  </button>
                </div>
              </div>

              {/* Admin management actions */}
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleToggleRole(selectedUser)}
                  disabled={rowBusy[selectedUser.id]}
                  className={`flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-xl uppercase transition-colors disabled:opacity-50 ${
                    selectedUser.role === 'admin' ? 'bg-blue-100 text-blue-700 hover:bg-blue-200' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {selectedUser.role === 'admin' ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
                  {selectedUser.role === 'admin' ? 'Revoke Admin' : 'Make Admin'}
                </button>
                <button
                  onClick={() => handleToggleSuspend(selectedUser)}
                  disabled={rowBusy[selectedUser.id]}
                  className={`flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-xl uppercase transition-colors disabled:opacity-50 ${
                    selectedUser.status === 'suspended' ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                  }`}
                >
                  <Ban size={14} />
                  {selectedUser.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                </button>
                <button
                  onClick={() => handleDeleteUser(selectedUser)}
                  disabled={rowBusy[selectedUser.id]}
                  className="flex items-center gap-1.5 text-xs font-black px-3 py-2 rounded-xl uppercase bg-rose-100 text-rose-700 hover:bg-rose-200 transition-colors disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              </div>

              {isEditing ? (
                <div className="bg-slate-50 p-5 rounded-2xl border-2 border-slate-100 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <EditField label="Name" value={editForm.name || ''} onChange={(v) => setEditForm({ ...editForm, name: v })} />
                    <EditField label="Email" value={editForm.email || ''} onChange={(v) => setEditForm({ ...editForm, email: v })} />
                    <EditField label="Home Club" value={editForm.golfClub || ''} onChange={(v) => setEditForm({ ...editForm, golfClub: v })} />
                    <EditField label="Club Postcode" value={editForm.clubPostcode || ''} onChange={(v) => setEditForm({ ...editForm, clubPostcode: v })} />
                    <EditField label="CDH Number" value={editForm.cdhNumber || ''} onChange={(v) => setEditForm({ ...editForm, cdhNumber: v })} />
                    <EditField
                      label="Handicap"
                      value={String(editForm.handicap ?? '')}
                      onChange={(v) => setEditForm({ ...editForm, handicap: parseFloat(v) || 0 })}
                      type="number"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      onClick={() => setIsEditing(false)}
                      className="flex-1 bg-white border-2 border-slate-200 text-slate-600 p-3 rounded-xl font-black uppercase text-xs hover:bg-slate-100 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSaveEdit}
                      disabled={savingEdit}
                      className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white p-3 rounded-xl font-black uppercase text-xs hover:bg-blue-700 transition-colors disabled:opacity-50"
                    >
                      {savingEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                      Save Changes
                    </button>
                  </div>
                </div>
              ) : (
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                    <Calendar size={12} /> Joined
                  </div>
                  <div className="font-bold text-slate-800">{formatDate(selectedUser.createdAt)}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                    <Trophy size={12} /> Handicap
                  </div>
                  <div className="font-bold text-slate-800">{selectedUser.handicap ?? 'Not set'}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1 col-span-2">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Home Club</div>
                  <div className="font-bold text-slate-800">{selectedUser.golfClub || 'Not set'}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                    <MapPin size={12} /> Club Postcode
                  </div>
                  <div className="font-bold text-slate-800">{selectedUser.clubPostcode || 'Not set'}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Gender / Tees</div>
                  <div className="font-bold text-slate-800">
                    {selectedUser.gender === 'male' ? 'Male · yellow' : selectedUser.gender === 'female' ? 'Female · red' : 'Not set'}
                  </div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1 col-span-2">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                    <IdCard size={12} /> CDH Number
                  </div>
                  <div className="font-bold text-slate-800 font-mono">{selectedUser.cdhNumber || 'Not set'}</div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Rounds Paid</div>
                  <div className="font-bold text-slate-800">
                    {selectedUser.paidRounds ?? 0}
                    {(selectedUser.pendingPaidRounds || 0) > 0 && (
                      <span className="text-xs text-blue-600"> (+{selectedUser.pendingPaidRounds} moved over on verify)</span>
                    )}
                  </div>
                </div>
                <div className="bg-slate-50 p-4 rounded-2xl space-y-1">
                  <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Rounds Used</div>
                  <div className="font-bold text-slate-800">{selectedUser.usedRounds ?? 0}</div>
                </div>
              </div>
              )}

              <div className="space-y-2">
                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <FileCheck size={12} />
                  Handicap Proof
                </div>
                {selectedUser.membershipProofUrl ? (
                  <div className="space-y-3">
                    {/\.(jpe?g|png|gif|webp)$/i.test(selectedUser.membershipProofFileName || '') ? (
                      <img
                        src={selectedUser.membershipProofUrl}
                        alt="Membership proof"
                        className="w-full max-h-64 object-contain rounded-2xl border-2 border-slate-100 bg-slate-50"
                      />
                    ) : (
                      <div className="flex items-center gap-3 bg-emerald-50 border-2 border-emerald-100 rounded-2xl p-4">
                        <FileCheck size={20} className="text-emerald-600 shrink-0" />
                        <span className="font-bold text-emerald-800 truncate">{selectedUser.membershipProofFileName || 'Document'}</span>
                      </div>
                    )}
                    <a
                      href={selectedUser.membershipProofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-black text-blue-600 hover:text-blue-800"
                    >
                      OPEN FULL FILE
                      <ExternalLink size={14} />
                    </a>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 bg-orange-50 border-2 border-orange-100 text-orange-700 px-4 py-3 rounded-xl font-bold text-sm">
                    <FileX size={18} />
                    No handicap proof uploaded
                  </div>
                )}
              </div>

              <VerificationBox
                user={selectedUser}
                busy={!!verifying[selectedUser.id]}
                rejectReason={rejectReason}
                onRejectReasonChange={setRejectReason}
                onVerify={() => handleVerify(selectedUser)}
                onReject={() => handleReject(selectedUser)}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

// Check the CDH number and Handicap Proof against England Golf, then verify
// or reject with a reason the player will see.
function VerificationBox({ user, busy, rejectReason, onRejectReasonChange, onVerify, onReject }: {
  user: AdminParticipant;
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

function EditField({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest pl-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-white border-2 border-slate-100 rounded-xl p-3 font-bold text-slate-900 focus:border-blue-500 outline-none transition-colors"
      />
    </div>
  );
}