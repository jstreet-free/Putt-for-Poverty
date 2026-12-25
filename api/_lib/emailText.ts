// What each email says. Pure, so tests can read them; email.ts sends them.

export type EmailKind =
  | { kind: 'payment'; rounds: number; amountPence: number; live: boolean }
  | { kind: 'verified' }
  | { kind: 'not-verified'; reason: string }
  | { kind: 'round-approved'; courseName: string }
  | { kind: 'round-fix'; courseName: string; reason: string }
  | { kind: 'round-rejected'; courseName: string; reason: string; creditReturned: boolean }
  | { kind: 'results' };

export interface EmailText {
  subject: string;
  paragraphs: string[];
  button: { label: string; path: string };
}

export function emailText(e: EmailKind): EmailText {
  switch (e.kind) {
    case 'payment': {
      const rounds = `${e.rounds} round${e.rounds === 1 ? '' : 's'}`;
      return {
        subject: e.live ? `Thank you: ${rounds} added` : `Test payment: ${rounds} added`,
        paragraphs: [
          `Your payment of £${(e.amountPence / 100).toFixed(2)} went through, and ${rounds} ${e.rounds === 1 ? 'is' : 'are'} ready on your account.`,
          e.live
            ? 'All profits go to charity, supporting children and young people in Nechells. Thank you.'
            : 'The site is in test mode, so no real money was taken.',
        ],
        button: { label: 'Go to My Rounds', path: '/my-rounds' },
      };
    }
    case 'verified':
      return {
        subject: "You're verified",
        paragraphs: ['An organiser has checked your membership. Your rounds can now count towards the final results.'],
        button: { label: 'Go to My Rounds', path: '/my-rounds' },
      };
    case 'not-verified':
      return {
        subject: "We couldn't verify your details",
        paragraphs: [
          `An organiser looked at your profile and left this note: "${e.reason}"`,
          "Fix your details or upload a new screenshot, and we'll check again.",
        ],
        button: { label: 'Fix my profile', path: '/register' },
      };
    case 'round-approved':
      return {
        subject: 'Your round is approved. See how far you moved',
        paragraphs: [
          `Your round at ${e.courseName} has been checked and it counts.`,
          'Open the leaderboard to see who you passed.',
        ],
        button: { label: 'See my move', path: '/leaderboard' },
      };
    case 'round-fix':
      return {
        subject: 'Your round needs a small fix',
        paragraphs: [
          `An organiser looked at your round at ${e.courseName} and left this note: "${e.reason}"`,
          "Correct it and send it back. It won't cost another credit.",
        ],
        button: { label: 'Fix my round', path: '/my-rounds' },
      };
    case 'round-rejected':
      return {
        subject: "Your round wasn't accepted",
        paragraphs: [
          `An organiser couldn't accept your round at ${e.courseName}. The reason: "${e.reason}"`,
          e.creditReturned ? 'Your credit is back on your account.' : "The credit for this round wasn't returned.",
        ],
        button: { label: 'Go to My Rounds', path: '/my-rounds' },
      };
    case 'results':
      return {
        subject: 'The results are in',
        paragraphs: ['The organisers have published the final results. Thank you for playing.'],
        button: { label: 'See the results', path: '/leaderboard' },
      };
  }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export function renderEmail(e: EmailKind, name: string, siteUrl: string): { subject: string; html: string; text: string } {
  const { subject, paragraphs, button } = emailText(e);
  const url = `${siteUrl.replace(/\/$/, '')}${button.path}`;
  const lines = [`Hi ${name},`, ...paragraphs];
  return {
    subject,
    text: `${lines.join('\n\n')}\n\n${button.label}: ${url}\n\nPutt for Poverty`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;font-size:16px;line-height:1.5">
<p style="font-weight:800;color:#047857;margin:0 0 20px">PUTT FOR POVERTY</p>
${lines.map((l) => `<p style="margin:0 0 16px">${escapeHtml(l)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#059669;color:#ffffff;padding:14px 22px;border-radius:12px;text-decoration:none;font-weight:700;display:inline-block">${escapeHtml(button.label)}</a></p>
</div>`,
  };
}
