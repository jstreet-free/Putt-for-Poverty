import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPinOff } from 'lucide-react';
import { EventAdminData } from '../../lib/eventAdmin';
import { distanceM, formatDistance } from '../../lib/courseMath';
import { escapeHtml } from '../../lib/mapIcons';
import { RoundPin, formatDay, pinOffset, roundPins, roundsToShow } from '../../lib/roundsMap';
import { Round } from '../../types';
import { PinRoundButton } from './PinRoundButton';
import { RoundStatusBadge } from './RoundReview';

// Admin > Event Week > Rounds map: each player's Best Round, on the course it
// was played at, as their picture and name, plus any round an admin pinned.
// Rounds stay here after a decision. Only admins see it.

const COLOUR: Record<Round['status'], string> = { submitted: '#f59e0b', needs_fix: '#7c3aed', approved: '#059669', rejected: '#dc2626' };
const FILTERS: { id: Round['status'] | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'submitted', label: 'Waiting' },
  { id: 'needs_fix', label: 'Needs a fix' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
];
const UK_CENTRE: [number, number] = [53.5, -2.5];

function playerIcon(name: string, avatarUrl: string | undefined, pin: RoundPin, pinned: boolean) {
  const [dx, dy] = pinOffset(pin.slot, pin.slots);
  const picture = avatarUrl && /^https:\/\//.test(avatarUrl)
    ? `<img src="${escapeHtml(avatarUrl)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">` : '';
  const badge = pinned
    ? `<span style="position:absolute;top:-6px;left:58px;width:20px;height:20px;border-radius:999px;background:#6d28d9;border:2px solid #fff;box-sizing:border-box;display:flex;align-items:center;justify-content:center"><svg width="10" height="10" viewBox="0 0 24 24" fill="#fff" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V4H9z"/></svg></span>` : '';
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:96px;text-align:center">
      <div style="position:relative;margin:0 auto;width:44px;height:44px;box-sizing:border-box;border-radius:999px;overflow:hidden;background:#2563eb;border:4px solid ${COLOUR[pin.reviewed.round.status]};box-shadow:0 2px 6px rgba(0,0,0,.4);color:#fff;font:800 16px/36px system-ui,sans-serif">${escapeHtml((name[0] || '?').toUpperCase())}${picture}</div>${badge}
      <div style="display:inline-block;max-width:96px;box-sizing:border-box;margin-top:2px;padding:1px 6px;border-radius:6px;background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(0,0,0,.35);font:700 11px/16px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(name)}</div>
    </div>`,
    iconSize: [96, 64],
    iconAnchor: [48 - dx, 22 - dy],
    popupAnchor: [dx, dy - 24],
  });
}

// Moves the map to one round's pin and opens it.
function GoTo({ pin, open }: { pin?: RoundPin; open: (key: string) => void }) {
  const map = useMap();
  useEffect(() => {
    if (!pin) return;
    map.setView([pin.lat, pin.lng], 15, { animate: false });
    open(pin.reviewed.round.id);
    // Once for each round asked for, not whenever live data refreshes the pin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin?.reviewed.round.id]);
  return null;
}

export function RoundsMap({ data, focusRoundId, onOpenPlayer }: {
  data: EventAdminData;
  focusRoundId?: string | null;
  onOpenPlayer: (uid: string, roundId: string) => void;
}) {
  const [filter, setFilter] = useState<Round['status'] | 'all'>('all');
  const markers = useRef(new Map<string, L.Marker>());
  const matching = (id: Round['status'] | 'all') =>
    roundsToShow(data.rounds.filter((r) => id === 'all' || r.round.status === id), data.pinnedRounds, focusRoundId);
  const { pins, unplaced } = useMemo(() => roundPins(matching(filter)), [data.rounds, data.pinnedRounds, filter, focusRoundId]);
  const focus = focusRoundId ? pins.find((p) => p.reviewed.round.id === focusRoundId) : undefined;
  const bestIds = useMemo(() => new Set(data.ranking.rows.map((row) => row.bestRoundId)), [data.ranking]);
  const [bounds] = useState(() => (pins.length ? L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number])).pad(0.3) : null));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-500">Each player's best round, at the course it was played on, plus any round you pin. Click a player for details.</p>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${filter === f.id ? 'bg-slate-900 text-white' : 'bg-white border-2 border-slate-100 text-slate-600 hover:bg-slate-50'}`}
            >
              {f.id !== 'all' && <span className="w-2.5 h-2.5 rounded-full" style={{ background: COLOUR[f.id] }} />}
              {f.label} {matching(f.id).length}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-3xl overflow-hidden border-2 border-slate-100 relative z-0 h-[60vh] min-h-[420px]">
        <MapContainer
          {...(bounds ? { bounds, boundsOptions: { maxZoom: 13 } } : { center: UK_CENTRE, zoom: 6 })}
          scrollWheelZoom={false}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {pins.map((pin) => {
            const { round, course, scored } = pin.reviewed;
            const user = data.users.get(round.userId);
            const name = user?.name || round.playerName;
            const pinned = data.pinnedRounds.has(round.id);
            const others = (data.byUser.get(round.userId)?.length ?? 1) - 1;
            return (
              <Marker
                key={round.id}
                position={[pin.lat, pin.lng]}
                icon={playerIcon(name, user?.avatarUrl, pin, pinned)}
                title={`${name}, ${course?.name ?? round.courseName}`}
                ref={(m) => { if (m) markers.current.set(round.id, m); else markers.current.delete(round.id); }}
              >
                <Popup minWidth={210}>
                  <div className="space-y-2">
                    <div>
                      <div className="font-black text-sm text-slate-900">{name}</div>
                      <div className="text-xs font-bold text-slate-600">Played at {course?.name ?? round.courseName}</div>
                    </div>
                    <div className="text-xs text-slate-600 border-t border-slate-100 pt-1.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{formatDay(round.datePlayed)}</span>
                        <RoundStatusBadge status={round.status} />
                      </div>
                      <div>{scored ? `${scored.total} points` : 'No points yet'}{bestIds.has(round.id) && <strong className="text-emerald-700">, best round</strong>}</div>
                      <div>{checkInText(round, course)}</div>
                      {others > 0 && <div>{others} other {others === 1 ? 'round' : 'rounds'} in their profile</div>}
                    </div>
                    <button type="button" onClick={() => onOpenPlayer(round.userId, round.id)} className="w-full bg-blue-600 text-white rounded-xl py-2 text-xs font-bold hover:bg-blue-700">
                      {round.status === 'submitted' ? 'Open profile and check round' : 'Open profile'}
                    </button>
                    <PinRoundButton userId={round.userId} roundId={round.id} pinned={pinned} wide />
                  </div>
                </Popup>
              </Marker>
            );
          })}
          {focus?.reviewed.round.checkIn && (
            <CircleMarker center={[focus.reviewed.round.checkIn.lat, focus.reviewed.round.checkIn.lng]} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: '#7c3aed', fillOpacity: 1 }}>
              <Tooltip>{focus.reviewed.round.playerName} checked in here</Tooltip>
            </CircleMarker>
          )}
          <GoTo pin={focus} open={(key) => markers.current.get(key)?.openPopup()} />
        </MapContainer>
      </div>

      {pins.length === 0 && unplaced.length === 0 && <p className="text-sm font-bold text-slate-500">No rounds to show.</p>}
      {unplaced.length > 0 && (
        <div className="bg-amber-50 border-2 border-amber-100 rounded-2xl p-4 space-y-2">
          <p className="flex items-start gap-2 text-sm font-bold text-amber-900">
            <MapPinOff size={16} className="shrink-0 mt-0.5" />
            Not on the map, because the course has no location and the player didn't check in. Add the club's postcode under Courses to place them.
          </p>
          <ul className="text-sm text-amber-900 space-y-1">
            {unplaced.map(({ round }) => (
              <li key={round.id}>
                <button type="button" onClick={() => onOpenPlayer(round.userId, round.id)} className="font-bold underline underline-offset-2">{round.playerName}</button>, {round.courseName}, {formatDay(round.datePlayed)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function checkInText(round: Round, course?: { lat?: number; lng?: number }): string {
  if (!round.checkIn) return 'No check-in';
  if (course?.lat === undefined || course?.lng === undefined) return 'Shown where they checked in';
  return `Checked in ${formatDistance(distanceM(round.checkIn, { lat: course.lat, lng: course.lng }))} from the course`;
}
