// The picture a player can post: their name, place, best points and course,
// the charity, and where to join. Drawn here in the browser, so nothing is
// sent anywhere until they choose to share it.

export interface ShareDetails {
  name: string;
  place: number | null;
  points: number;
  courseName: string;
  link: string;      // shown as text, without https://
}

const W = 1080, H = 1350;
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

// Breaks text into at most `max` lines that fit; the last ends in "…" if
// there's more.
export function wrapLines(text: string, fits: (line: string) => boolean, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  const words = text.trim().split(/\s+/);
  for (const [i, word] of words.entries()) {
    const longer = line ? `${line} ${word}` : word;
    if (!line || fits(longer)) { line = longer; continue; }
    if (lines.length === max - 1) { line = `${line} ${words.slice(i).join(' ')}`; break; }
    lines.push(line);
    line = word;
  }
  if (!fits(line)) {
    while (line.length > 1 && !fits(`${line}…`)) line = line.slice(0, -1);
    line = `${line.trimEnd()}…`;
  }
  return [...lines, line];
}

export async function drawSharePicture(d: ShareDetails): Promise<Blob> {
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) throw new Error("This browser can't make the picture.");
  const font = (weight: number, size: number) => { c.font = `${weight} ${size}px ${FONT}`; };
  const text = (value: string, x: number, y: number, colour: string) => { c.fillStyle = colour; c.fillText(value, x, y); };
  const fits = (max: number) => (line: string) => c.measureText(line).width <= max;

  // The course: sky-dark green, a fairway sweeping up to the flag.
  c.fillStyle = '#064e3b';
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#047857';
  c.beginPath();
  c.moveTo(0, 930); c.bezierCurveTo(320, 800, 640, 990, W, 820); c.lineTo(W, H); c.lineTo(0, H);
  c.fill();
  c.fillStyle = '#059669';
  c.beginPath();
  c.moveTo(0, 1100); c.bezierCurveTo(380, 960, 700, 1130, W, 990); c.lineTo(W, H); c.lineTo(0, H);
  c.fill();
  c.strokeStyle = '#ffffff'; c.lineWidth = 8;
  c.beginPath(); c.moveTo(900, 880); c.lineTo(900, 610); c.stroke();
  c.fillStyle = '#f97316';
  c.beginPath(); c.moveTo(904, 612); c.lineTo(1010, 655); c.lineTo(904, 698); c.fill();

  c.textBaseline = 'alphabetic';
  font(900, 54); text('PUTT FOR POVERTY', 80, 130, '#ffffff');
  font(600, 36); text('Golf for free@last, Nechells', 80, 182, '#a7f3d0');

  font(900, 92);
  let y = 330;
  for (const line of wrapLines(d.name, fits(W - 160), 2)) { text(line, 80, y, '#ffffff'); y += 100; }

  if (d.place !== null) {
    font(900, 230); text(ordinal(d.place), 72, y + 170, '#fdba74');
    font(700, 44); text('on the leaderboard', 80, y + 240, '#ffffff');
  } else {
    font(900, 120); text('I played', 72, y + 130, '#fdba74');
  }

  font(900, 110); text(String(d.points), 80, 1130, '#ffffff');
  const after = 80 + c.measureText(String(d.points)).width + 24;
  font(700, 44); text(d.points === 1 ? 'point' : 'points', after, 1130, '#ffffff');
  font(700, 44);
  let cy = 1190;
  for (const line of wrapLines(`at ${d.courseName}`, fits(W - 160), 1)) { text(line, 80, cy, '#d1fae5'); cy += 52; }
  font(800, 44); text(`Join in: ${d.link}`, 80, 1284, '#ffffff');

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture couldn't be made."))), 'image/png'));
}

// Opens the phone's share sheet with the picture, or downloads it where
// there isn't one.
export async function sharePicture(d: ShareDetails): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([await drawSharePicture(d)], 'putt-for-poverty.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: `I'm playing Putt for Poverty for free@last. Join in: https://${d.link}` });
      return 'shared';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
