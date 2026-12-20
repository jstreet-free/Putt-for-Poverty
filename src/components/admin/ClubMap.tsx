import { useMemo } from 'react';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AppUser } from '../../types';
import { escapeHtml } from '../../lib/mapIcons';

// Admin-only map of Home Clubs (CONTEXT.md), plotted from each player's Club
// Postcode. Players' own locations are never collected; only admins see this.

export interface ClubPin {
  key: string;
  club: string;
  postcode: string;
  lat: number;
  lng: number;
  players: AppUser[];
}

export function clubPins(users: Iterable<AppUser>): ClubPin[] {
  const pins = new Map<string, ClubPin>();
  for (const u of users) {
    if (typeof u.clubLat !== 'number' || typeof u.clubLng !== 'number') continue;
    const key = `${(u.clubPostcode || '').replace(/\s+/g, '').toUpperCase()}|${(u.golfClub || '').trim().toLowerCase()}`;
    const pin = pins.get(key) ?? { key, club: u.golfClub || 'Unnamed club', postcode: u.clubPostcode || '', lat: u.clubLat, lng: u.clubLng, players: [] };
    pin.players.push(u);
    pins.set(key, pin);
  }
  return [...pins.values()];
}

function clubIcon(count: number, highlight = false) {
  const colour = highlight ? '#f59e0b' : '#2563eb';
  return L.divIcon({
    className: '',
    html: `<div style="width:34px;height:34px;border-radius:9999px;background:${colour};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:800 13px system-ui,sans-serif;">${escapeHtml(String(count))}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -17],
  });
}

const UK_CENTRE: [number, number] = [53.5, -2.5];

export function ClubMap({ pins, onOpenPlayer, height = 480, highlightKey }: {
  pins: ClubPin[];
  onOpenPlayer?: (uid: string) => void;
  height?: number;
  highlightKey?: string;
}) {
  const bounds = useMemo(
    () => (pins.length > 1 ? L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])).pad(0.2) : null),
    [pins],
  );

  return (
    <div className="rounded-3xl overflow-hidden border-2 border-slate-100 relative z-0" style={{ height }}>
      <MapContainer
        {...(bounds ? { bounds } : { center: pins[0] ? [pins[0].lat, pins[0].lng] as [number, number] : UK_CENTRE, zoom: pins[0] ? 11 : 6 })}
        scrollWheelZoom={false}
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {pins.map((pin) => (
          <Marker key={pin.key} position={[pin.lat, pin.lng]} icon={clubIcon(pin.players.length, pin.key === highlightKey)}>
            <Popup>
              <div className="space-y-1 min-w-[160px]">
                <p className="font-black text-slate-900 m-0">{pin.club}</p>
                <p className="text-xs text-slate-500 m-0">{pin.postcode}</p>
                <ul className="m-0 p-0 list-none space-y-0.5">
                  {pin.players.map((u) => (
                    <li key={u.id}>
                      {onOpenPlayer ? (
                        <button onClick={() => onOpenPlayer(u.id)} className="text-xs font-bold text-blue-600 hover:underline">{u.name || u.email || u.id}</button>
                      ) : (
                        <span className="text-xs font-bold">{u.name || u.email || u.id}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
