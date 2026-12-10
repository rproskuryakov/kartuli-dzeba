/** The "Try" buttons under the search bar. */
import type { TbilisiEvent } from '../data/events.ts';
import { parseQuery, searchEvents } from './search.ts';

/** Written for the invented fixtures. */
export const FIXTURE_EXAMPLES = [
  'free things this weekend',
  'techno friday night',
  'jazz in Sololaki under 30 lari',
  'something for kids on saturday',
  'ღვინო',
  'балет в субботу',
  'hamlett',
];

/** For real listings, which change daily: only those that find enough events are shown. */
export const LIVE_CANDIDATES = [
  'this weekend',
  'theatre tomorrow',
  'concert after 9pm',
  'kids this weekend',
  'ჯაზი',
  'театр',
  'cheap tomorrow',
  'tonight',
  'concert saturday',
  'джаз',
  'puppet',
  'christmas',
  'masterclass',
];

const MIN_MATCHES = 5;

/** The first `count` candidates that match at least `MIN_MATCHES` events at `now`. */
export function pickExamples(candidates: readonly string[], events: TbilisiEvent[], now: Date, count = 7): string[] {
  return candidates
    .filter((q) => {
      const { results, relaxed } = searchEvents(events, parseQuery(q, now), now);
      return !relaxed && results.length >= MIN_MATCHES;
    })
    .slice(0, count);
}
