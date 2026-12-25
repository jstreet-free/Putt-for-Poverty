import { FlaskConical } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useEventSettings, useNow } from '../lib/eventPromo';
import { inTestMode, testModeCountdown } from '../lib/testMode';

// Across the top of every page while the site takes no real money.
export function TestModeBar() {
  const { settings, loading } = useEventSettings();
  const now = useNow(30_000);
  const { pathname } = useLocation();
  if (loading || !inTestMode(settings)) return null;
  const countdown = testModeCountdown(settings, now);
  return (
    <div role="status" className={`-mx-4 md:mx-0 bg-amber-300 text-amber-950 ${pathname === '/' ? 'mb-4' : ''}`}>
      <p className="max-w-7xl mx-auto px-4 py-2 text-sm font-bold flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center">
        <FlaskConical size={15} className="shrink-0" />
        <span>Test mode: no real payments.</span>
        {countdown && <span>Ends {countdown.date} <span className="font-medium tabular-nums">({countdown.left} left)</span></span>}
      </p>
    </div>
  );
}
