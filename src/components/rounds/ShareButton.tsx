import { useState } from 'react';
import { Loader2, Share2 } from 'lucide-react';
import { ShareDetails, sharePicture } from '../../lib/sharePicture';

export function ShareButton({ details, className }: { details: Omit<ShareDetails, 'link'>; className: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const share = async () => {
    setBusy(true);
    setNote(null);
    try {
      const how = await sharePicture({ ...details, link: window.location.host });
      if (how === 'downloaded') setNote('Picture downloaded. Post it wherever you like.');
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={share} disabled={busy} className={className}>
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />} Share a picture
      </button>
      {note && <p role="status" className="text-sm font-bold">{note}</p>}
    </>
  );
}
