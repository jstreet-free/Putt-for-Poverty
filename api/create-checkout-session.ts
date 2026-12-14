import Stripe from 'stripe';
import { verifyCaller } from './_lib/auth.js';
import './_lib/firebaseAdmin.js'; // ensures the admin app is initialized before verifyCaller() uses it

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const caller = await verifyCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

  if (!stripe) {
    return res.status(500).json({ error: "Stripe not configured" });
  }

  // Where Stripe sends the player back to. APP_URL if set, otherwise the
  // site the request came from, so a missing APP_URL can't send players
  // to localhost after paying.
  const siteUrl = process.env.APP_URL || req.headers?.origin || 'http://localhost:3000';

  try {
    const userId = caller.uid;
    const userEmail = caller.email;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "gbp",
            product_data: {
              name: "Putt for Poverty - Tournament Round",
              description: "Official 18-hole scoring round for the charity event.",
            },
            unit_amount: 2000, // £20.00
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${siteUrl}/register?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/register?canceled=true`,
      metadata: {
        userId,
      },
      ...(userEmail ? { customer_email: userEmail } : {}),
    });

    res.status(200).json({ id: session.id, url: session.url });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
}
