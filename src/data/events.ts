/**
 * Fixture data for the events mockup. Everything here is invented: venues are
 * real Tbilisi places or made-up ones, but the events, lineups and prices are not real.
 *
 * Times are ISO strings in Tbilisi time (UTC+4, no daylight saving).
 */
import { categoryLabel, t } from '../lib/i18n.ts';

// `label` follows the interface language (i18n.ts); English unless the browser switched it.
const category = (slug: string) => ({
  get label(): string {
    return categoryLabel(slug);
  },
});

export const CATEGORIES = {
  nightlife: category('nightlife'),
  music: category('music'),
  theatre: category('theatre'),
  art: category('art'),
  drinks: category('drinks'),
  food: category('food'),
  market: category('market'),
  outdoors: category('outdoors'),
  family: category('family'),
  film: category('film'),
  comedy: category('comedy'),
  talks: category('talks'),
  lecture: category('lecture'),
  tour: category('tour'),
};

export type Category = keyof typeof CATEGORIES;

export const DISTRICTS = [
  'Old Tbilisi',
  'Sololaki',
  'Mtatsminda',
  'Vera',
  'Vake',
  'Saburtalo',
  'Chugureti',
  'Didube',
  'Avlabari',
  'Samgori',
] as const;

export type District = (typeof DISTRICTS)[number];

export interface TbilisiEvent {
  id: string;
  title: string;
  /** Georgian title, when the event has one. */
  titleKa?: string;
  /** May be empty for crawled events whose source category we don't map. */
  categories: Category[];
  tags: string[];
  venue: string;
  /** Left out when the venue is not matched to a district yet; such events never match a district filter. */
  district?: District;
  start: string;
  /** Omitted for ordinary events; they are taken to last three hours. */
  end?: string;
  /**
   * The event has dates but no clock time (a festival, a market, an exhibition). By convention
   * `start` is 05:00 Tbilisi time on the first day, where the site's day begins, and `end` is
   * 23:59 on the last day, so day grouping and date filters need no special case. Cards show
   * "All day" or the last day instead of a time.
   */
  allDay?: boolean;
  /** Lowest ticket price in lari; 0 means free, null means the source gave no price. */
  priceGel: number | null;
  /** May be empty: crawled events carry no description, only a link to the source. */
  description: string;
  /** Shown in the "Featured" carousel under the search bar. */
  featured?: boolean;
  /**
   * Either a file in `src/assets/events/`, kept as a name rather than an import so this module
   * stays plain TypeScript that Node can run in tests, or the source's own picture by URL (crawled
   * events). `alt` is empty for decorative placeholder art; a real photo needs a description.
   */
  image?: { file: string; alt: string } | { url: string; alt: string };
  /** Who puts the event on, when the source says (crawled events from biletebi.ge). */
  organizer?: string;
  /** End of the session at `start`, when there are several (`end` is then unset). For structured data. */
  nextEnd?: string;
  /** Tickets are gone. The event stays listed, with its link. */
  soldOut?: boolean;
  /**
   * Start times of the event's other sessions. An event with several showtimes is one card: `start`
   * is the next session, and a date filter matches if any session falls in it.
   */
  moreStarts?: string[];
  /** Booking pages of the sessions that have their own, by start time; the rest use `booking`. */
  sessionUrls?: Record<string, string>;
  /** Ids of other listings of this event, some of them over; their pages still exist and name this one as canonical. */
  aliases?: string[];
  /**
   * Where to buy tickets, book or register. Leave it out for walk-in events: the card then says
   * "No booking needed" (free) or "Pay at the door" (paid).
   */
  booking?: Booking;
}

export type BookingKind = 'tickets' | 'booking' | 'registration';

export interface Booking {
  kind: BookingKind;
  /** The organiser's or ticket seller's page. Must be https. */
  url: string;
}

export const BOOKING_LABELS: Record<BookingKind, string> = {
  get tickets() { return t('book.tickets'); },
  get booking() { return t('book.booking'); },
  get registration() { return t('book.registration'); },
};

/**
 * Fixture links point at the reserved example.com domain: the events are invented, so there is
 * no real page to sell them. Real links come from the event sources (see docs/system-design.md).
 */
const fixtureLink = (kind: BookingKind, id: string): Booking => ({ kind, url: `https://example.com/${kind}/${id}` });

export const DEFAULT_DURATION_MS = 3 * 3_600_000;

/** When the event ends: its `end`, or three hours after the start if it has none. */
export function eventEnd(e: TbilisiEvent): Date {
  return new Date(e.end ? Date.parse(e.end) : Date.parse(e.start) + DEFAULT_DURATION_MS);
}

/**
 * The mockup's clock. Searches such as "tonight" or "this weekend" are resolved
 * against this moment so that the fixtures always have something to show.
 */
export const MOCK_NOW = '2026-12-08T18:00:00+04:00';

export const EVENTS: TbilisiEvent[] = [
  {
    id: 'saperavi-after-dark',
    featured: true,
    image: { file: 'saperavi-after-dark.jpg', alt: '' },
    title: 'Saperavi After Dark: natural wine night',
    titleKa: 'საფერავი ღამით',
    categories: ['drinks', 'food'],
    tags: ['wine', 'natural wine', 'qvevri', 'tasting', 'kakheti'],
    venue: 'Wine Factory N1',
    district: 'Vera',
    start: '2026-12-08T19:30:00+04:00',
    priceGel: 35,
    booking: fixtureLink('tickets', 'saperavi-after-dark'),
    description:
      'Six small producers pour amber and red qvevri wines in the old factory courtyard, with cheese from Tusheti.',
  },
  {
    id: 'trio-mtkvari',
    image: { file: 'trio-mtkvari.jpg', alt: '' },
    title: 'Late jazz with Trio Mtkvari',
    categories: ['music', 'nightlife'],
    tags: ['jazz', 'live', 'piano', 'bar'],
    venue: 'Kvarts Bar',
    district: 'Sololaki',
    start: '2026-12-08T21:00:00+04:00',
    priceGel: 25,
    booking: fixtureLink('tickets', 'trio-mtkvari'),
    description:
      'Piano, double bass and drums in a candle-lit Sololaki basement. Standards first, Georgian folk tunes after midnight.',
  },
  {
    id: 'standup-english',
    image: { file: 'standup-english.jpg', alt: '' },
    title: 'Stand-up in English: Open Mic',
    categories: ['comedy'],
    tags: ['standup', 'english', 'open mic', 'expats'],
    venue: 'Fabrika',
    district: 'Chugureti',
    start: '2026-12-09T20:30:00+04:00',
    priceGel: 15,
    booking: fixtureLink('tickets', 'standup-english'),
    description:
      'Locals and newcomers try out ten-minute sets about marshrutkas, supras and learning the Georgian alphabet.',
  },
  {
    id: 'khinkali-masterclass',
    image: { file: 'khinkali-masterclass.jpg', alt: '' },
    title: 'Khinkali masterclass',
    titleKa: 'ხინკლის მასტერკლასი',
    categories: ['food'],
    tags: ['khinkali', 'cooking', 'workshop', 'dinner'],
    venue: 'Supra Kitchen Studio',
    district: 'Vake',
    start: '2026-12-09T18:00:00+04:00',
    priceGel: 60,
    booking: fixtureLink('booking', 'khinkali-masterclass'),
    description:
      'Learn to pleat eighteen folds, then eat what you made with a glass of rkatsiteli. Ingredients included.',
  },
  {
    id: 'polyphony-night',
    featured: true,
    image: { file: 'polyphony-night.jpg', alt: '' },
    title: 'Polyphony Night: Georgian choir',
    titleKa: 'მრავალხმიანობის საღამო',
    categories: ['music'],
    tags: ['polyphony', 'choir', 'folk', 'concert', 'unesco'],
    venue: 'Tbilisi State Conservatoire',
    district: 'Mtatsminda',
    start: '2026-12-10T19:00:00+04:00',
    priceGel: 20,
    booking: fixtureLink('tickets', 'polyphony-night'),
    description:
      'A twelve-voice men’s choir sings table songs and work songs from Guria, Svaneti and Kakheti.',
  },
  {
    id: 'pirosmani-screening',
    image: { file: 'pirosmani-screening.jpg', alt: '' },
    title: 'Soviet Georgian classics: Pirosmani (1969)',
    categories: ['film', 'art'],
    tags: ['cinema', 'classic', 'subtitles', 'english'],
    venue: 'Amirani Cinema',
    district: 'Vera',
    start: '2026-12-10T20:00:00+04:00',
    priceGel: 12,
    booking: fixtureLink('tickets', 'pirosmani-screening'),
    description:
      'Giorgi Shengelaia’s portrait of the self-taught painter, restored print with English subtitles and a short introduction.',
  },
  {
    id: 'chacha-cheese',
    image: { file: 'chacha-cheese.jpg', alt: '' },
    title: 'Chacha and cheese tasting',
    categories: ['drinks', 'food'],
    tags: ['chacha', 'cheese', 'tasting', 'spirits'],
    venue: 'Avlabari Cellar',
    district: 'Avlabari',
    start: '2026-12-11T19:00:00+04:00',
    priceGel: 40,
    booking: fixtureLink('booking', 'chacha-cheese'),
    description:
      'Five grape brandies from family distilleries, paired with sulguni, guda and smoked Svan cheese.',
  },
  {
    id: 'bassiani-friday',
    image: { file: 'bassiani-friday.jpg', alt: '' },
    title: 'Bassiani: Friday resident night',
    categories: ['nightlife', 'music'],
    tags: ['techno', 'club', 'rave', 'electronic', 'dj'],
    venue: 'Bassiani',
    district: 'Didube',
    start: '2026-12-11T23:59:00+04:00',
    end: '2026-12-12T10:00:00+04:00',
    priceGel: 50,
    booking: fixtureLink('tickets', 'bassiani-friday'),
    description:
      'All-night techno in the drained pool under Dinamo Arena. Residents play until late morning. Door policy applies.',
  },
  {
    id: 'dry-bridge-flea',
    featured: true,
    image: { file: 'dry-bridge-flea.jpg', alt: '' },
    title: 'Dry Bridge flea market',
    titleKa: 'მშრალი ხიდის ბაზრობა',
    categories: ['market'],
    tags: ['flea', 'vintage', 'soviet', 'antiques', 'outdoor'],
    venue: 'Dry Bridge',
    district: 'Old Tbilisi',
    start: '2026-12-12T10:00:00+04:00',
    end: '2026-12-12T17:00:00+04:00',
    priceGel: 0,
    description:
      'Soviet cameras, enamel pins, old maps, horns and carpets laid out along the river. Bring cash and bargain.',
  },
  {
    id: 'art-nouveau-walk',
    image: { file: 'art-nouveau-walk.jpg', alt: '' },
    title: 'Walking talk: Sololaki’s art nouveau entrances',
    categories: ['talks', 'art', 'outdoors'],
    tags: ['walking tour', 'architecture', 'history', 'english', 'outdoor'],
    venue: 'Meeting point: Gudiashvili Square',
    district: 'Sololaki',
    start: '2026-12-12T11:00:00+04:00',
    priceGel: 0,
    booking: fixtureLink('registration', 'art-nouveau-walk'),
    description:
      'An architectural historian opens the painted entrance halls of 19th-century merchant houses. Two hours, free, in English.',
  },
  {
    id: 'little-prince-puppets',
    image: { file: 'little-prince-puppets.jpg', alt: '' },
    title: 'Puppet show: The Little Prince',
    titleKa: 'პატარა უფლისწული',
    categories: ['theatre', 'family'],
    tags: ['puppets', 'kids', 'children', 'marionettes'],
    venue: 'Gabriadze Marionette Theatre',
    district: 'Old Tbilisi',
    start: '2026-12-12T12:00:00+04:00',
    priceGel: 10,
    booking: fixtureLink('tickets', 'little-prince-puppets'),
    description:
      'A one-hour marionette show for children aged five and up, with almost no words, so no Georgian needed.',
  },
  {
    id: 'swan-lake',
    featured: true,
    image: { file: 'swan-lake.jpg', alt: '' },
    title: 'Swan Lake',
    titleKa: 'გედების ტბა',
    categories: ['theatre', 'music'],
    tags: ['ballet', 'tchaikovsky', 'classical', 'orchestra'],
    venue: 'Tbilisi Opera and Ballet Theatre',
    district: 'Mtatsminda',
    start: '2026-12-12T19:00:00+04:00',
    priceGel: 30,
    booking: fixtureLink('tickets', 'swan-lake'),
    description:
      'The State Ballet’s winter run of Tchaikovsky’s classic, with a live orchestra on Rustaveli Avenue.',
  },
  {
    id: 'lisi-winter-run',
    image: { file: 'lisi-winter-run.jpg', alt: '' },
    title: 'Lisi Lake winter 5K',
    categories: ['outdoors', 'family'],
    tags: ['running', 'sport', 'race', 'kids', 'outdoor'],
    venue: 'Lisi Lake',
    district: 'Saburtalo',
    start: '2026-12-13T09:00:00+04:00',
    priceGel: 0,
    booking: fixtureLink('registration', 'lisi-winter-run'),
    description:
      'One lap of the lake for runners and walkers, with a 1K for children and hot tea at the finish.',
  },
  {
    id: 'fabrika-winter-market',
    image: { file: 'fabrika-winter-market.jpg', alt: '' },
    title: 'Fabrika winter courtyard market',
    categories: ['market', 'food', 'family'],
    tags: ['design', 'gifts', 'street food', 'mulled wine', 'kids'],
    venue: 'Fabrika',
    district: 'Chugureti',
    start: '2026-12-13T12:00:00+04:00',
    end: '2026-12-13T20:00:00+04:00',
    priceGel: 0,
    description:
      'Local designers, ceramics and prints, with churchkhela, mulled wine and a craft corner for children.',
  },
  {
    id: 'mtatsminda-sunset-hike',
    image: { file: 'mtatsminda-sunset-hike.jpg', alt: '' },
    title: 'Sunset hike up Mtatsminda',
    categories: ['outdoors'],
    tags: ['hiking', 'views', 'sunset', 'outdoor', 'nature'],
    venue: 'Trailhead: Pantheon steps',
    district: 'Mtatsminda',
    start: '2026-12-13T15:00:00+04:00',
    priceGel: 0,
    booking: fixtureLink('registration', 'mtatsminda-sunset-hike'),
    description:
      'A steady ninety-minute climb past the Pantheon to the TV tower, timed for sunset over the old town.',
  },
  {
    id: 'hamlet-rustaveli',
    image: { file: 'hamlet-rustaveli.jpg', alt: '' },
    title: 'Hamlet',
    titleKa: 'ჰამლეტი',
    categories: ['theatre'],
    tags: ['shakespeare', 'drama', 'surtitles', 'english'],
    venue: 'Rustaveli Theatre',
    district: 'Mtatsminda',
    start: '2026-12-15T19:00:00+04:00',
    priceGel: 25,
    booking: fixtureLink('tickets', 'hamlet-rustaveli'),
    description:
      'A stark, modern-dress staging in Georgian with English surtitles. Three hours with one interval.',
  },
  {
    id: 'new-year-bazaar',
    featured: true,
    image: { file: 'new-year-bazaar.jpg', alt: '' },
    title: 'New Year bazaar on Rustaveli',
    titleKa: 'საახალწლო ბაზრობა',
    categories: ['market', 'food', 'family'],
    tags: ['christmas', 'new year', 'gifts', 'churchkhela', 'outdoor'],
    venue: 'Rustaveli Avenue',
    district: 'Mtatsminda',
    start: '2026-12-18T17:00:00+04:00',
    end: '2026-12-18T23:00:00+04:00',
    priceGel: 0,
    description:
      'Wooden stalls with gozinaki, churchkhela, toys and lights, a skating rink and carols in front of Parliament.',
  },
  {
    id: 'basement-noise',
    image: { file: 'basement-noise.jpg', alt: '' },
    title: 'Basement session: industrial and noise',
    categories: ['nightlife', 'music'],
    tags: ['techno', 'industrial', 'experimental', 'electronic', 'club'],
    venue: 'Mtkvari Basement',
    district: 'Chugureti',
    start: '2026-12-19T23:00:00+04:00',
    end: '2026-12-20T08:00:00+04:00',
    priceGel: 30,
    booking: fixtureLink('tickets', 'basement-noise'),
    description:
      'Hard, loud and dark: three live acts and two DJs in a former printing house basement by the river.',
  },
  {
    id: 'contemporary-painting',
    image: { file: 'contemporary-painting.jpg', alt: '' },
    title: 'Exhibition: New Georgian painting',
    categories: ['art'],
    tags: ['exhibition', 'gallery', 'painting', 'museum', 'contemporary'],
    venue: 'National Gallery',
    district: 'Mtatsminda',
    start: '2026-11-20T11:00:00+04:00',
    end: '2027-01-10T19:00:00+04:00',
    priceGel: 15,
    booking: fixtureLink('tickets', 'contemporary-painting'),
    description:
      'Forty painters born after 1985, from large canvases to small icons-turned-pop. Open daily except Monday.',
  },
];
