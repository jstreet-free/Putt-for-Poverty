import { useState } from 'react';

// A player's picture, or their initial when there isn't one or it won't load.
export function PlayerAvatar({ name, url, className = 'w-11 h-11' }: { name: string; url?: string; className?: string }) {
  const [broken, setBroken] = useState<string | undefined>();
  return (
    <span className={`${className} rounded-full shrink-0 overflow-hidden bg-emerald-100 text-emerald-800 font-black flex items-center justify-center`}>
      {url && broken !== url
        ? <img src={url} alt="" className="w-full h-full object-cover" onError={() => setBroken(url)} />
        : (name.trim()[0] || '?').toUpperCase()}
    </span>
  );
}
