import { Award, CalendarCheck, Compass, Crown, Flag, Medal, PenLine, Star, TrendingUp, Trophy } from 'lucide-react';
import { BADGES, BadgeId } from '../../lib/badges';

const ICONS: Record<BadgeId, typeof Award> = {
  'first-round': Flag, 'rounds-3': CalendarCheck, 'rounds-5': Medal, 'rounds-10': Trophy,
  'personal-best': TrendingUp, 'points-36': Star, 'courses-3': Compass, top10: Crown, marker: PenLine,
};

export function BadgeIcon({ id, earned = true, size = 22 }: { id: BadgeId; earned?: boolean; size?: number }) {
  const Icon = ICONS[id] ?? Award;
  return (
    <span className={`inline-flex items-center justify-center w-12 h-12 rounded-full shrink-0 ${earned ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-400'}`}>
      <Icon size={size} />
    </span>
  );
}

export function BadgeCase({ earned }: { earned: Partial<Record<BadgeId, string>> }) {
  const count = BADGES.filter((b) => earned[b.id]).length;
  return (
    <section className="bg-white border-2 border-slate-100 rounded-3xl p-5 space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-black text-slate-900">Badges</h2>
        <p className="text-sm font-bold text-slate-500">{count} of {BADGES.length}</p>
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3">
        {BADGES.map((b) => {
          const has = !!earned[b.id];
          return (
            <li key={b.id} className="flex items-center gap-3">
              <BadgeIcon id={b.id} earned={has} />
              <span className="min-w-0">
                <span className={`block text-sm font-black ${has ? 'text-slate-900' : 'text-slate-600'}`}>{b.label}</span>
                <span className="block text-xs font-medium text-slate-500">{has ? 'Earned' : b.how}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
