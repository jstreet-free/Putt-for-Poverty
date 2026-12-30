import {
  AlertTriangle, Calendar, Camera, CheckCircle, CreditCard, Eye, Flag, Heart, IdCard,
  MapPin, Scale, ShieldCheck, Trophy, UserCheck, Wrench,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useEventSettings } from '../lib/eventPromo';
import { eventWindow, GRACE_HOURS } from '../lib/roundRules';
import { PLAYING_ALLOWANCE } from '../lib/eventScoring';
import { TEE_LABEL } from '../lib/tees';

// The Event Week rules, in the words of CONTEXT.md. Figures that the code
// enforces (dates, Grace Period, allowance, Tees) are read from it, so this
// page can't drift from what the app actually does.

const POINTS = [
  { score: 'Albatross (3 under net par)', points: 5 },
  { score: 'Eagle (2 under net par)', points: 4 },
  { score: 'Birdie (1 under net par)', points: 3 },
  { score: 'Net par', points: 2 },
  { score: 'Bogey (1 over net par)', points: 1 },
  { score: 'Double bogey or worse, or picked up', points: 0 },
];

function formatDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
}

export function Rules() {
  const { settings } = useEventSettings();
  const week = eventWindow(settings);
  const allowance = Math.round(PLAYING_ALLOWANCE * 100);

  return (
    <div className="max-w-4xl mx-auto px-4 py-12 space-y-12">
      <div className="text-center space-y-4">
        <h1 className="text-5xl md:text-6xl font-black tracking-tight text-slate-900">THE <span className="text-emerald-600">RULES</span></h1>
        <p className="text-slate-500 font-medium text-lg">One charity week, played at real courses, scored fairly and checked by hand.</p>
      </div>

      {/* What decides the winner */}
      <Section icon={Trophy} tone="emerald" title="What decides the winner" kicker="The Leaderboard, not the Points Race">
        <p>The final result comes from the <b>Leaderboard</b>: your <b>single best approved round</b>. The Points Race doesn't change who wins.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-emerald-700 text-white rounded-2xl p-6 space-y-2">
            <p className="text-sm font-black text-emerald-50 flex items-center gap-1.5"><CheckCircle size={16} className="shrink-0" /> Decides the winner</p>
            <h3 className="text-2xl font-black">Leaderboard</h3>
            <p className="text-emerald-50">Ranks players by their best round. The top Verified player when the results are published wins.</p>
            <Link to="/leaderboard?show=main" className="inline-block font-bold underline">See the Leaderboard</Link>
          </div>
          <div className="bg-slate-50 border-2 border-slate-200 rounded-2xl p-6 space-y-2">
            <p className="text-sm font-black text-slate-600 flex items-center gap-1.5"><Flag size={16} className="shrink-0" /> Doesn't decide the winner</p>
            <h3 className="text-2xl font-black text-slate-800">Points Race</h3>
            <p>Adds up the points from all your rounds. Playing more moves you up here, but it doesn't count towards the final result.</p>
            <Link to="/leaderboard?show=points" className="inline-block font-bold text-slate-800 underline">See the Points Race</Link>
          </div>
        </div>
      </Section>

      {/* The Event Week */}
      <Section icon={Calendar} tone="emerald" title="The Event Week" kicker="When and how often">
        {week ? (
          <p className="bg-emerald-50 border-l-4 border-emerald-500 rounded-2xl p-5 text-slate-700">
            Rounds played from <b>{formatDay(week.startDay)}</b> to <b>{formatDay(week.endDay)}</b> count. You can submit them until{' '}
            <b>{new Date(week.deadline).toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })}</b>, {GRACE_HOURS} hours after the last day.
          </p>
        ) : (
          <p className="bg-slate-50 border-l-4 border-slate-300 rounded-2xl p-5 text-slate-600">The dates for the Event Week will be announced here soon. You can sign up now.</p>
        )}
        <Points
          items={[
            { icon: CreditCard, title: 'One credit per round', desc: 'Each round you enter costs one credit, £20, and all of it goes to the charity. Play as many rounds as you like.' },
            { icon: Trophy, title: 'Your best round counts', desc: 'Only your single best approved round goes into the results. A bad day never counts against you.' },
            { icon: MapPin, title: 'Any 18-hole course', desc: 'Play at your own club or anywhere else. Rounds must be a full 18 holes.' },
            { icon: Flag, title: 'Your tees', desc: `Men play from the ${TEE_LABEL.men.toLowerCase().replace("men's ", '')}, women from the ${TEE_LABEL.women.toLowerCase().replace("women's ", '')}.` },
          ]}
        />
      </Section>

      {/* Before you play */}
      <Section icon={UserCheck} tone="blue" title="Before you play" kicker="Your profile and verification">
        <p>
          You need a <b>complete profile</b> before you can buy credits or submit a round: your name, Home Club and its postcode, gender,
          Handicap Index, your England Golf <b>CDH number</b>, and a screenshot from the <b>My England Golf</b> app showing your handicap.
        </p>
        <Points
          items={[
            { icon: IdCard, title: 'We check your membership', desc: 'An organiser checks your CDH number and screenshot against England Golf, then marks you Verified. If something doesn\'t match, you\'ll see why and can fix it.' },
            { icon: CheckCircle, title: 'Play while you wait', desc: 'You can play and submit rounds before you\'re verified. But only Verified players appear in the published results.' },
          ]}
        />
        <p className="text-sm text-slate-500">Changing your name, club, postcode, CDH number or screenshot means you need checking again.</p>
      </Section>

      {/* Playing a round */}
      <Section icon={Camera} tone="emerald" title="Playing and submitting a round" kicker="What we need from you">
        <ol className="space-y-3 list-decimal pl-5 marker:font-black marker:text-emerald-600">
          <li><b>Play with a marker</b> who keeps your card and signs it. Your marker can't be you.</li>
          <li><b>Check in</b> on <Link to="/my-rounds" className="text-emerald-700 font-bold underline">My Rounds</Link> as you tee off, if you can. It's optional, but it helps us approve your round quickly.</li>
          <li><b>Submit your card</b> after the round: the course, the date, your strokes on all 18 holes, a photo of the signed card and your marker's name. Leave a hole empty if you picked up.</li>
          <li><b>Add your My England Golf screenshot</b> of the round if you entered it there. It's optional, but it helps too.</li>
        </ol>
        <p className="text-sm text-slate-500">Your Handicap Index is recorded when you submit, and that's the handicap used for the round. If you change it after we've verified you, an organiser checks the new one before your rounds are approved.</p>
      </Section>

      {/* Scoring */}
      <Section icon={Scale} tone="blue" title="Scoring: net Stableford" kicker="How your points are worked out">
        <p>Everyone plays off a handicap worked out for the course they played, so players of every standard compete fairly.</p>
        <ul className="space-y-2 list-disc pl-5">
          <li><b>Course Handicap</b> = Handicap Index × Slope ÷ 113, plus (Course Rating − par), rounded.</li>
          <li><b>Playing Handicap</b> = {allowance}% of your Course Handicap, rounded. This is the standard allowance for individual Stableford.</li>
          <li>Your Playing Handicap gives you extra strokes on the hardest holes first, by stroke index. A Playing Handicap of 18 is one extra stroke on every hole.</li>
        </ul>
        <div className="bg-white rounded-2xl overflow-hidden border border-slate-200">
          {POINTS.map((p) => (
            <div key={p.score} className="px-6 py-3 flex justify-between items-center border-b border-slate-100 last:border-0">
              <span className="font-bold text-slate-700">{p.score}</span>
              <span className="bg-blue-100 text-blue-700 font-black px-4 py-1 rounded-full text-sm">{p.points} PTS</span>
            </div>
          ))}
        </div>
        <p className="text-sm text-slate-500">
          <b>Ties</b> are split on countback: the most points over the last 9 holes, then the last 6, the last 3 and the last hole.
        </p>
      </Section>

      {/* Checks */}
      <Section icon={ShieldCheck} tone="emerald" title="How rounds are checked" kicker="Every card is looked at">
        <p>
          An organiser checks every round before it counts. The app points out anything worth a closer look, such as a round a long way from
          your Home Club, two rounds on the same day, no check-in, or an unusually high score. A flag isn't an accusation. It just means we look harder.
        </p>
        <Points
          items={[
            { icon: CheckCircle, title: 'Approved', desc: 'The round counts, and you can see its points on My Rounds.' },
            { icon: Wrench, title: 'Needs a fix', desc: 'Something small is wrong, like a blurry photo. You correct it on My Rounds and send it back. It doesn\'t cost another credit.' },
            { icon: AlertTriangle, title: 'Rejected', desc: 'You\'ll see the reason. The organisers decide whether your credit comes back, for example if the photo was simply unreadable. A rejection is final.' },
          ]}
        />
        <p className="text-sm text-slate-500">The organisers may adjust the handicap used for a round if it doesn't match your England Golf record.</p>
      </Section>

      {/* Standings */}
      <Section icon={Eye} tone="blue" title="Leaderboards" kicker="Who sees what">
        <p>
          The <Link to="/leaderboard" className="text-blue-700 font-bold underline">Leaderboard</Link> places players by their best approved round, and it decides the winner.
          It shows places only: nobody sees anyone's points until the results.
        </p>
        <p>
          The <Link to="/leaderboard?show=points" className="text-blue-700 font-bold underline">Points Race</Link> adds up the points from all your approved rounds.
          Others see your total from your second approved round. You always see your own.
        </p>
        <p>
          A round joins both boards once an organiser approves it. After the week, the organisers publish the results: each Verified player's place, name, club and best-round points.
        </p>
      </Section>

      {/* Covenant */}
      <section className="bg-slate-50 p-8 rounded-[2rem] border-2 border-slate-100">
        <p className="italic text-slate-600 text-lg leading-relaxed border-l-4 border-emerald-500 pl-6">
          "Every card I submit is a true record of the round I played, signed by my marker. I recognise that a score won by deceit is no score at all, and that
          this week is about the children, not the result."
        </p>
      </section>

      {/* Charity Tie-in */}
      <div className="bg-orange-500 rounded-3xl p-12 text-white relative overflow-hidden text-center md:text-left">
        <div className="absolute top-0 right-0 w-64 h-64 bg-white/20 rounded-full blur-3xl -mr-32 -mt-32" />
        <div className="relative z-10 space-y-4">
          <h3 className="text-4xl font-black flex items-center gap-3 justify-center md:justify-start"><Heart fill="currentColor" /> Playing for Nechells</h3>
          <p className="text-xl font-medium text-orange-50 italic opacity-90">
            Even a double bogey is a hole-in-one for the children of Nechells. Every round is a promise to a child.
          </p>
        </div>
      </div>
    </div>
  );
}

function Section({ icon: Icon, tone, title, kicker, children }: {
  icon: any;
  tone: 'emerald' | 'blue';
  title: string;
  kicker: string;
  children: React.ReactNode;
}) {
  const colours = tone === 'emerald' ? 'bg-emerald-100 text-emerald-600' : 'bg-blue-100 text-blue-600';
  const kickerColour = tone === 'emerald' ? 'text-emerald-600' : 'text-blue-600';
  return (
    <section className="bg-white rounded-[2rem] border-2 border-slate-100 shadow-xl p-8 md:p-12 space-y-6">
      <div className="flex items-center gap-4">
        <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${colours}`}>
          <Icon size={30} />
        </div>
        <div>
          <h2 className="text-3xl font-black text-slate-800">{title}</h2>
          <p className={`font-bold uppercase tracking-widest text-xs ${kickerColour}`}>{kicker}</p>
        </div>
      </div>
      <div className="space-y-5 text-slate-600 font-medium leading-relaxed">{children}</div>
    </section>
  );
}

function Points({ items }: { items: { icon: any; title: string; desc: string }[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      {items.map((item) => (
        <div key={item.title} className="flex gap-4">
          <item.icon className="text-emerald-500 shrink-0" size={24} />
          <div className="space-y-1">
            <div className="font-black text-slate-800 uppercase tracking-tighter text-sm">{item.title}</div>
            <p className="text-sm">{item.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
