import { HttpError } from './http.js';
import { isValidCdhNumber } from './profile.js';
import { validateMarkerName, validateStrokes } from './roundRules.js';
import { TeeData } from './tees.js';

// Reading a Round submission from the request. Pure, so tests can load it;
// api/rounds.ts does everything that needs the database.

export interface RoundSubmission {
  courseId: string;
  datePlayed: string;
  strokes: (number | null)[];
  cardPhotoUrl: string;
  markerName: string;
  markerCdh?: string;
  igolfScreenshotUrl?: string;
  checkInId?: string;
  // Made up once per round by the form, so sending the same round twice (a
  // reply lost to bad signal) takes one credit, not two.
  submissionId?: string;
  // Slope, course rating and stroke index as printed on the scorecard, when
  // the course doesn't have them yet. Never blocks a round.
  courseDetails?: TeeData;
}

// Folders in Firebase Storage a player uploads round pictures to; see
// storage.rules. Only a picture in the caller's own folder is accepted.
export const CARD_FOLDER = 'round-cards';
export const IGOLF_FOLDER = 'round-igolf';

// A Firebase Storage download URL for a file in folder/uid/.
export function isOwnUpload(url: unknown, folder: string, uid: string): url is string {
  if (typeof url !== 'string' || url.length > 2000) return false;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  return parsed.protocol === 'https:' &&
    parsed.hostname === 'firebasestorage.googleapis.com' &&
    parsed.pathname.includes(`/o/${encodeURIComponent(`${folder}/${uid}/`)}`);
}

function shortId(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new HttpError(400, `${what} is missing.`);
  return value;
}

export function parseRoundSubmission(body: any, uid: string): RoundSubmission {
  const courseId = shortId(body?.courseId, 'The course');

  const datePlayed = body?.datePlayed;
  if (typeof datePlayed !== 'string') throw new HttpError(400, 'Choose the date you played.');

  const strokesError = validateStrokes(body?.strokes);
  if (strokesError) throw new HttpError(400, strokesError);

  if (!isOwnUpload(body?.cardPhotoUrl, CARD_FOLDER, uid)) {
    throw new HttpError(400, 'Add a photo of your signed scorecard.');
  }

  const markerError = validateMarkerName(body?.markerName);
  if (markerError) throw new HttpError(400, markerError);

  let markerCdh: string | undefined;
  if (body?.markerCdh !== undefined && body.markerCdh !== '') {
    if (!isValidCdhNumber(body.markerCdh)) throw new HttpError(400, "The marker's CDH number doesn't look right.");
    markerCdh = String(body.markerCdh).trim();
  }

  let igolfScreenshotUrl: string | undefined;
  if (body?.igolfScreenshotUrl !== undefined && body.igolfScreenshotUrl !== '') {
    if (!isOwnUpload(body.igolfScreenshotUrl, IGOLF_FOLDER, uid)) throw new HttpError(400, 'The England Golf screenshot did not upload properly.');
    igolfScreenshotUrl = body.igolfScreenshotUrl;
  }

  const submissionId = body?.submissionId ? shortId(body.submissionId, 'The submission') : undefined;

  // Only the shape is read here; api/rounds.ts checks it against the course's
  // pars and drops it if it doesn't fit, because it's optional.
  const d = body?.courseDetails;
  const courseDetails = d && typeof d === 'object' && Array.isArray(d.strokeIndex) && d.strokeIndex.length === 18
    ? { strokeIndex: d.strokeIndex, slope: d.slope, courseRating: d.courseRating } as TeeData
    : undefined;

  const checkInId = body?.checkInId ? shortId(body.checkInId, 'The check-in') : undefined;

  return {
    courseId,
    datePlayed,
    strokes: body.strokes,
    cardPhotoUrl: body.cardPhotoUrl,
    markerName: body.markerName.trim(),
    ...(markerCdh ? { markerCdh } : {}),
    ...(igolfScreenshotUrl ? { igolfScreenshotUrl } : {}),
    ...(checkInId ? { checkInId } : {}),
    ...(courseDetails ? { courseDetails } : {}),
    ...(submissionId ? { submissionId } : {}),
  };
}
