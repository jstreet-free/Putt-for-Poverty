import { FieldValue } from 'firebase-admin/firestore';
import Stripe from 'stripe';
import { verifyCaller } from './_lib/auth.js';
import { db } from './_lib/firebaseAdmin.js';

// Credits a paid Stripe Checkout session, exactly once.
//
// Every paid session gets a payments/{sessionId} record, written in the same
// transaction as the credit, so a reload of the success page (or two tabs)
// can never credit twice. A player who paid before an admin made them a
// participant has no participants doc yet: their round is kept as
// users/{uid}.pendingPaidRounds and moved over when they're made one.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
  if (!stripe) return res.status(500).json({ error: 'Stripe not configured' });

  const { sessionId } = req.body || {};
  if (typeof sessionId !== 'string' || !sessionId.startsWith('cs_')) {
    return res.status(400).json({ error: 'sessionId is required.' });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return res.status(400).json({ error: 'Payment not completed' });
    }

    // metadata.userId was set from the caller's verified uid when the session
    // was created; reject a mismatch so nobody can credit another account.
    const userId = session.metadata?.userId;
    if (!userId || userId !== caller.uid) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const paymentRef = db.collection('payments').doc(sessionId);
    const participantRef = db.collection('participants').doc(userId);
    const userRef = db.collection('users').doc(userId);
    // Running total of real card payments, for the homepage's "£ raised"
    // (publicly readable, like the rest of settings/). Credits an admin
    // gives by hand never pass through here, so they don't count as money.
    const totalsRef = db.collection('settings').doc('eventTotals');

    const credited = await db.runTransaction(async (tx) => {
      const [paymentSnap, participantSnap] = await Promise.all([tx.get(paymentRef), tx.get(participantRef)]);
      if (paymentSnap.exists) return false;
      // Sessions credited before payments/ existed are listed here.
      const legacy: string[] = participantSnap.get('processedSessions') || [];
      if (legacy.includes(sessionId)) return false;

      const now = new Date().toISOString();
      tx.set(paymentRef, {
        userId,
        amount: session.amount_total ?? null,
        currency: session.currency ?? null,
        creditedTo: participantSnap.exists ? 'participant' : 'pending',
        createdAt: now,
      });
      tx.set(totalsRef, {
        payments: FieldValue.increment(1),
        ...(session.currency === 'gbp' && typeof session.amount_total === 'number'
          ? { raisedPence: FieldValue.increment(session.amount_total) }
          : {}),
        updatedAt: now,
      }, { merge: true });
      if (participantSnap.exists) {
        tx.update(participantRef, {
          paidRounds: FieldValue.increment(1),
          processedSessions: FieldValue.arrayUnion(sessionId),
          updatedAt: now,
        });
      } else {
        tx.set(userRef, { pendingPaidRounds: FieldValue.increment(1), updatedAt: now }, { merge: true });
      }
      return true;
    });

    res.status(200).json({ success: true, credited });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
}
