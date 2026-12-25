import { verifyCaller } from './_lib/auth.js';
import './_lib/firebaseAdmin.js'; // initializes the admin app before verifyCaller() uses it
import { emailPayment } from './_lib/email.js';
import { HttpError, sendError } from './_lib/http.js';
import { creditSession, stripeFor } from './_lib/payments.js';

// Called by the player's browser when Stripe sends them back. Credits the
// payment straight away; /api/stripe-webhook does the same if they never
// come back, and whichever is second changes nothing.
export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const caller = await verifyCaller(req);
    if (!caller) throw new HttpError(401, 'Unauthorized');

    const { sessionId } = req.body || {};
    if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]{1,200}$/.test(sessionId)) {
      throw new HttpError(400, 'sessionId is required.');
    }
    const stripe = stripeFor(sessionId.startsWith('cs_live_'));
    if (!stripe) throw new HttpError(503, 'Card payments are not set up yet.');

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') throw new HttpError(400, 'Stripe has not confirmed this payment yet.');
    // metadata.userId was set from the caller's verified uid when the session
    // was created; reject a mismatch so nobody can credit another account.
    if (!session.metadata?.userId || session.metadata.userId !== caller.uid) throw new HttpError(403, 'Forbidden');

    const result = await creditSession(session);
    if (!result) throw new HttpError(409, 'This was a test payment, and test mode is over.');
    if (result.credited) await emailPayment(session.id, result);
    res.status(200).json({ success: true, credited: result.credited, rounds: result.rounds });
  } catch (err) {
    sendError(res, err);
  }
}
