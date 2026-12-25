import { emailPayment } from './_lib/email.js';
import { creditSession, stripeFor } from './_lib/payments.js';

// Stripe calls this when a payment completes, so a player gets their rounds
// even if they closed the tab before coming back. In Stripe, point a webhook
// at /api/stripe-webhook for checkout.session.completed.
//
// Nothing in the request is trusted except the session's id: the payment is
// looked up in Stripe with our own key, so a made-up call can't credit
// anyone. That is why no signing secret is needed.
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { type, data } = req.body || {};
  if (!EVENTS.includes(type)) return res.status(200).json({ received: true }); // nothing to do
  const id = data?.object?.id;
  if (typeof id !== 'string' || !/^cs_[A-Za-z0-9_]{1,200}$/.test(id)) return res.status(400).json({ error: 'No session.' });

  const stripe = stripeFor(id.startsWith('cs_live_'));
  if (!stripe) return res.status(503).json({ error: 'Card payments are not set up yet.' });
  try {
    const session = await stripe.checkout.sessions.retrieve(id);
    const result = await creditSession(session);
    if (result?.credited) await emailPayment(id, result);
    res.status(200).json({ received: true });
  } catch (err: any) {
    if (err?.code === 'resource_missing') return res.status(400).json({ error: 'No such session.' });
    // A 500 makes Stripe send it again later.
    console.error('Stripe webhook failed', err);
    res.status(500).json({ error: 'Could not record the payment.' });
  }
}
