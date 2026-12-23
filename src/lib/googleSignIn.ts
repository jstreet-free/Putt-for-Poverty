import { GoogleAuthProvider, signInWithPopup, type UserCredential } from 'firebase/auth';
import { auth } from './firebase';

// Google sign-in opens a pop-up window. Browsers only allow a pop-up that
// opens straight after a click, but Firebase first loads a hidden helper
// frame from the auth domain, and on desktop browsers it only starts that
// after the click. On a slow connection, or with an ad blocker, the window
// opens too late and the browser blocks it (auth/popup-blocked): the second
// click then works, because the frame is ready.
//
// prepareGoogleSignIn() loads the frame as soon as a page with a Google
// button is shown, so the click opens the window at once. It uses Firebase's
// own resolver (an internal but long-standing part of firebase/auth); if
// that ever goes away, sign-in still works as before, just without the head
// start.
let prepared = false;

export function prepareGoogleSignIn(): void {
  if (prepared) return;
  prepared = true;
  const resolver = (auth as any)._popupRedirectResolver;
  if (typeof resolver?._initialize !== 'function') return;
  auth.authStateReady()
    .then(() => resolver._initialize(auth))
    .catch((err: unknown) => {
      prepared = false;
      console.warn('Could not prepare Google sign-in early:', err);
    });
}

export function signInWithGoogle(): Promise<UserCredential> {
  return signInWithPopup(auth, new GoogleAuthProvider());
}

// What to tell the player when Google sign-in fails, or null when there is
// nothing to say (they closed the window themselves).
export function googleSignInError(err: unknown): string | null {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return null;
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in window. Press Continue with Google again. If it still doesn\'t open, allow pop-ups for this site (the icon at the right of the address bar) or sign in with email below.';
    case 'auth/network-request-failed':
      return 'Couldn\'t reach Google. Check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'Google sign-in isn\'t switched on for this web address. Use email to sign in, or open the site from its main address.';
    case 'auth/web-storage-unsupported':
      return 'Your browser is blocking the storage Google sign-in needs (often private browsing or blocked cookies). Allow cookies for this site, or sign in with email below.';
    default:
      return err instanceof Error ? `Sign-in failed: ${err.message}` : 'Sign-in failed. Please try again.';
  }
}
