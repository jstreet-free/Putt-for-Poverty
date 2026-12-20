// Finds a club postcode on the map, so admins can see where players' clubs
// are. UK postcodes go to postcodes.io (free, no key, exact); anything it
// doesn't know falls back to OpenStreetMap's Nominatim, which covers abroad.
// Only the club's postcode is ever sent, never anything about the player.

export interface PostcodePoint {
  lat: number;
  lng: number;
}

const TIMEOUT_MS = 8000;

async function getJson(url: string): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function point(lat: unknown, lng: unknown): PostcodePoint | null {
  const la = Number(lat), ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) ? { lat: la, lng: ln } : null;
}

// null when neither service can place it; the profile still saves, the club
// just has no pin on the admin map.
export async function geocodePostcode(postcode: string): Promise<PostcodePoint | null> {
  const p = postcode.trim();
  if (!p) return null;

  try {
    const uk = await getJson(`https://api.postcodes.io/postcodes/${encodeURIComponent(p)}`);
    const found = uk?.status === 200 ? point(uk.result?.latitude, uk.result?.longitude) : null;
    if (found) return found;
  } catch {
    // fall through to Nominatim
  }

  try {
    const osm = await getJson(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&postalcode=${encodeURIComponent(p)}`
    );
    return Array.isArray(osm) && osm[0] ? point(osm[0].lat, osm[0].lon) : null;
  } catch {
    return null;
  }
}
