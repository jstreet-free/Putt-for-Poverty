// Asking OpenStreetMap's Overpass servers, for the scripts that build the
// static UK course files. The app itself never uses this.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
// No web address in it: the main Overpass server answers 406 to one that has.
export const USER_AGENT = 'PuttForPoverty/1.0 (charity golf course list build)';
export const UK = 'area["ISO3166-1"="GB"][admin_level=2]->.uk;';

export interface OsmElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  geometry?: ({ lat: number; lon: number } | null)[];
  members?: { type: string; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
}

export async function overpass(query: string): Promise<OsmElement[]> {
  for (const endpoint of OVERPASS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(300_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json?.elements) || /error|timed out/i.test(json.remark || '')) throw new Error(json?.remark || 'no elements');
      return json.elements;
    } catch (err) {
      console.warn(`Overpass ${endpoint} failed:`, (err as Error).message);
    }
  }
  throw new Error('Every Overpass server failed. Try again in a few minutes.');
}
