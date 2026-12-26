import { useState, useEffect } from 'react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { doc, onSnapshot, DocumentData } from 'firebase/firestore';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { CountdownStrip } from './components/CountdownStrip';
import { TestModeBar } from './components/TestModeBar';
import { ScrollToTop } from './components/ScrollToTop';
import { Home } from './pages/Home';
import { Register } from './pages/Register';
import { Leaderboard } from './pages/Leaderboard';
import { MoveCelebration } from './components/rounds/MoveCelebration';
import { Lobbies } from './pages/Lobbies';
import { MyRounds } from './pages/MyRounds';
import { EventRounds } from './pages/EventRounds';
import { MapPage } from './pages/MapPage';
import { Rules } from './pages/Rules';
import { Admin } from './pages/Admin';
import { motion, AnimatePresence } from 'motion/react';
import { Login } from './pages/Login';
import { AdminUsers } from './pages/AdminUsers';

import { useRealtimeLocation } from './hooks/useRealtimeLocation';
import { logVisit } from './lib/analyticsService';
import { LOBBIES_ENABLED } from './lib/features';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [userDoc, setUserDoc] = useState<DocumentData | null>(null);
  const [userDocLoaded, setUserDocLoaded] = useState(false);
  const [participant, setParticipant] = useState<DocumentData | null>(null);
  const [loading, setLoading] = useState(true);

  // Shares a player's position with their live lobby; nothing to share while
  // lobbies are switched off, so it never asks for location.
  useRealtimeLocation(LOBBIES_ENABLED ? user : null);

  // Log a single visit per session/role for the admin analytics dashboard.
  // Waits for the `users` doc listener to actually resolve (not just the
  // participants listener) before logging, so a signed-in admin's role is
  // known up front — otherwise this could log once as 'user' and again as
  // 'admin' a moment later as userDoc catches up, double-counting the visit.
  useEffect(() => {
    if (loading) return;
    if (user && !userDocLoaded) return;
    const role: 'user' | 'admin' | 'public' = !user ? 'public' : userDoc?.role === 'admin' ? 'admin' : 'user';
    const page = window.location.pathname.replace(/^\//, '') || 'home';
    logVisit(role, page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user, userDocLoaded, userDoc?.role]);

  useEffect(() => {
  let unsubUser: (() => void) | null = null;
  let unsubPart: (() => void) | null = null;

  const unsubscribeAuth = onAuthStateChanged(auth, (u) => {
    if (unsubUser) unsubUser();
    if (unsubPart) unsubPart();
    setUser(u);

    if (u) {
      unsubUser = onSnapshot(doc(db, 'users', u.uid), (snap) => {
        setUserDoc(snap.exists() ? snap.data() : null);
        setUserDocLoaded(true);
      }, () => {
        // Even on error, don't block visit logging forever
        setUserDocLoaded(true);
      });
      unsubPart = onSnapshot(doc(db, 'participants', u.uid), (snap) => {
        setParticipant(snap.exists() ? snap.data() : null);
        setLoading(false);
      }, (error) => {
        handleFirestoreError(error, OperationType.GET, `participants/${u.uid}`);
        setLoading(false);
      });
    } else {
      setUserDoc(null);
      setUserDocLoaded(false);
      setParticipant(null);
      setLoading(false);
    }
  });

  return () => {
    unsubscribeAuth();
    if (unsubUser) unsubUser();
    if (unsubPart) unsubPart();
  };
}, []);

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-emerald-50">
        <motion.div 
          animate={{ scale: [1, 1.2, 1], rotate: [0, 180, 360] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="w-12 h-12 border-4 border-emerald-500 border-t-transparent rounded-full"
        />
      </div>
    );
  }

  const content = (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      <Navbar user={user} userDoc={userDoc} participant={participant} />
      <main className="flex-1 pt-16 pb-20 px-4 md:px-0">
        <ScrollToTop />
        <TestModeBar />
        <CountdownStrip />
        <AnimatePresence mode="wait">
          <Routes>
            <Route path="/" element={<Home participant={participant} />} />
            <Route path="/leaderboard" element={<Leaderboard user={user} />} />
            <Route path="/players" element={<Leaderboard user={user} start="players" />} />
            {LOBBIES_ENABLED ? (
              <>
                <Route path="/map" element={<MapPage user={user} />} />
                <Route
                  path="/lobbies"
                  element={<Lobbies user={user} participant={participant} isAdmin={!!user && (userDoc?.role === 'admin')} />}
                />
                <Route
                  path="/my-rounds"
                  element={user ? <MyRounds user={user} /> : <Navigate to="/login" state={{ from: '/my-rounds' }} />}
                />
              </>
            ) : (
              <>
                <Route path="/map" element={<Navigate to="/" replace />} />
                <Route path="/lobbies" element={<Navigate to="/" replace />} />
                <Route
                  path="/my-rounds"
                  element={user
                    ? <EventRounds user={user} userDoc={userDoc} participant={participant} />
                    : <Navigate to="/login" state={{ from: '/my-rounds' }} />}
                />
              </>
            )}
            <Route path="/rules" element={<Rules />} />
            <Route 
              path="/register" 
              element={user ? <Register user={user} participant={participant} /> : <Navigate to="/login" state={{ from: '/register' }} />} 
            />
            <Route path="/admin/users" element={(user && (userDoc?.role === 'admin')) ? <AdminUsers /> : <Navigate to="/" />} />
            <Route path="/admin" element={(user && (userDoc?.role === 'admin')) ? <Admin user={user} participant={participant} /> : <Navigate to="/" />} />
            <Route path="/login" element={<Login user={user} />} />
            <Route path="/upload" element={<Navigate to={LOBBIES_ENABLED ? '/lobbies' : '/'} replace />} />
          </Routes>
        </AnimatePresence>
      </main>
      <Footer />
      {user && (userDoc?.name || participant?.name) && (
        <MoveCelebration uid={user.uid} name={userDoc?.name || participant?.name} avatarUrl={userDoc?.avatarUrl || participant?.avatarUrl} />
      )}
    </div>
  );

  return (
    <BrowserRouter>
      {content}
    </BrowserRouter>
  );
}