import { FieldValue } from 'firebase-admin/firestore';
import Stripe from 'stripe';
import { db } from './firebaseAdmin.js';

// Card payments for Credits (CONTEXT.md). Two callers finish a payment: the
// player's browser when it comes back from Stripe (/api/verify-payment), and
// Stripe itself (/api/stripe-webhook), which works even if they closed the
// tab. Both go through creditSession(), which credits a session once.

export const ROUND_PRICE_PENCE = 2000; // ROUND_PRICE_GBP in src/lib/eventPromo.ts: keep in step
export const MAX_ROUNDS_PER_PAYMENT = 50;

const isTestKey = (key: string) => /^(sk|rk)_test_/.test(key);
const isLiveKey = (key: string) => /^(sk|rk)_live_/.test(key);

// The Stripe key for test or real payments, or null if it isn't set up.
// Test Mode only ever gets a test key, so it can't take real money whatever
// the keys in the environment are.
export function stripeKey(live: boolean, env: Record<string, string | undefined> = process.env): string | null {
  const main = env.STRIPE_SECRET_KEY?.trim() || '';
  const test = env.STRIPE_TEST_SECRET_KEY?.trim() || '';
  if (live) return isLiveKey(main) ? main : null;
  if (isTestKey(test)) return test;
  return isTestKey(main) ? main : null;
}

export function stripeFor(live: boolean): Stripe | null {
  const key = stripeKey(live);
  return key ? new Stripe(key) : null;
}

// Real payments are on only once an admin has switched them on.
export async function realPaymentsOn(): Promise<boolean> {
  return (await db.doc('settings/event').get()).get('realPayments') === true;
}

// How many rounds a buyer asked for; null if it isn't a sensible number.
export function parseQuantity(value: unknown): number | null {
  const n = value === undefined ? 1 : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_ROUNDS_PER_PAYMENT ? n : null;
}

export interface PaidSession {
  id: string;
  livemode: boolean;
  payment_status: string;
  amount_total?: number | null;
  currency?: string | null;
  metadata?: Record<string, string> | null;
}

export interface CreditResult {
  credited: boolean;  // false: this session had been credited already
  rounds: number;
  userId: string;
  amountPence: number;
  live: boolean;
}

// Credits a paid Checkout session, exactly once.
//
// Every paid session gets a payments/{sessionId} record, written in the same
// transaction as the credit, so the browser and the webhook (or two tabs)
// can never credit it twice. A player who paid before they had a participant
// record has their rounds kept as users/{uid}.pendingPaidRounds.
//
// Returns null for a session that isn't ours to credit: not paid, no player,
// or a test payment finished after real payments were switched on.
export async function creditSession(session: PaidSession): Promise<CreditResult | null> {
  const userId = session.metadata?.userId;
  if (session.payment_status !== 'paid' || !userId) return null;
  const rounds = parseQuantity(Number(session.metadata?.rounds ?? 1));
  if (rounds === null) return null;

  const paymentRef = db.collection('payments').doc(session.id);
  const participantRef = db.collection('participants').doc(userId);
  const userRef = db.collection('users').doc(userId);
  const settingsRef = db.doc('settings/event');
  // Running totals of card payments, for the homepage's "£ raised" (publicly
  // readable, like the rest of settings/). Test payments are kept apart from
  // real money. Credits an admin gives by hand never pass through here.
  const totalsRef = db.doc('settings/eventTotals');
  const pence = session.currency === 'gbp' && typeof session.amount_total === 'number' ? session.amount_total : 0;

  return db.runTransaction(async (tx) => {
    const [paymentSnap, participantSnap, settingsSnap] = await Promise.all([
      tx.get(paymentRef), tx.get(participantRef), tx.get(settingsRef),
    ]);
    const result: CreditResult = { credited: false, rounds, userId, amountPence: pence, live: session.livemode };
    if (paymentSnap.exists) return result;
    // Sessions credited before payments/ existed are listed here.
    const legacy: string[] = participantSnap.get('processedSessions') || [];
    if (legacy.includes(session.id)) return result;
    if (!session.livemode && settingsSnap.get('realPayments') === true) return null;

    const now = new Date().toISOString();
    tx.set(paymentRef, {
      userId,
      rounds,
      amount: session.amount_total ?? null,
      currency: session.currency ?? null,
      live: session.livemode,
      creditedTo: participantSnap.exists ? 'participant' : 'pending',
      createdAt: now,
    });
    tx.set(totalsRef, {
      ...(session.livemode
        ? { payments: FieldValue.increment(1), raisedPence: FieldValue.increment(pence) }
        : { testPayments: FieldValue.increment(1), testRaisedPence: FieldValue.increment(pence) }),
      updatedAt: now,
    }, { merge: true });
    if (participantSnap.exists) {
      tx.update(participantRef, { paidRounds: FieldValue.increment(rounds), updatedAt: now });
    } else {
      tx.set(userRef, { pendingPaidRounds: FieldValue.increment(rounds), updatedAt: now }, { merge: true });
    }
    return { ...result, credited: true };
  });
}
