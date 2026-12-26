// Mirror of api/_lib/courseNames.ts: test/courseApi.test.ts checks they match.

// Comparing the names of golf courses and clubs, however they're written.

// Words a player may or may not type: "Belfry golf club" should still find
// "The Belfry". They count only when the query has nothing else.
export const FILLER = new Set(['golf', 'club', 'course', 'gc', 'the', 'and', 'of', 'links', 'clwb', 'golff', 'cwrs']);

// Words that say what kind of place it is, not which one.
const KIND = new Set(['centre', 'center', 'country', 'hotel', 'health', 'spa', 'leisure', 'resort', 'ltd', 'limited', 'hole', 'holes', 'courses', 'clubs']);

export function normalise(text: string): string {
  return text
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function words(text: string): string[] {
  return normalise(text).split(' ').filter(Boolean);
}

// The words that tell one course from another: "The Abbey Hotel" and "Abbey
// Hotel Golf, Health Club And Spa" are both just "abbey".
export function distinctive(name: string): string[] {
  return [...new Set(words(name).filter((w) => !FILLER.has(w) && !KIND.has(w) && !/^\d+$/.test(w)))].sort();
}

export function sameName(a: string, b: string): boolean {
  const x = distinctive(a), y = distinctive(b);
  return x.length > 0 && x.join(' ') === y.join(' ');
}
