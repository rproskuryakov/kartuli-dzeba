/**
 * Fixture data for the events mockup. Everything here is invented: venues are
 * real Tbilisi places or made-up ones, but the events, lineups and prices are not real.
 *
 * Times are ISO strings in Tbilisi time (UTC+4, no daylight saving).
 */

export const CATEGORIES = {
  nightlife: { label: 'Nightlife' },
  music: { label: 'Music' },
  theatre: { label: 'Theatre' },
  art: { label: 'Art' },
  drinks: { label: 'Wine & drinks' },
  food: { label: 'Food' },
  market: { label: 'Markets' },
  outdoors: { label: 'Outdoors' },
  family: { label: 'Family' },
  film: { label: 'Film' },
  comedy: { label: 'Comedy' },
  talks: { label: 'Talks & tours' },
} as const;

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
] as const;

export type District = (typeof DISTRICTS)[number];

export interface TbilisiEvent {
  id: string;
  title: string;
  /** Georgian title, when the event has one. */
  titleKa?: string;
  /** The first category is the primary one, used for the card's colour. */
  categories: [Category, ...Category[]];
  tags: string[];
  venue: string;
  district: District;
  start: string;
  /** Omitted for ordinary events; they are taken to last three hours. */
  end?: string;
  /** Lowest ticket price in lari; 0 means free. */
  priceGel: number;
  description: string;
}

/**
 * The mockup's clock. Searches such as "tonight" or "this weekend" are resolved
 * against this moment so that the fixtures always have something to show.
 */
export const MOCK_NOW = '2026-12-08T18:00:00+04:00';

export const EVENTS: TbilisiEvent[] = [
  {
    id: 'saperavi-after-dark',
    title: 'Saperavi After Dark: natural wine night',
    titleKa: 'საფერავი ღამით',
    categories: ['drinks', 'food'],
    tags: ['wine', 'natural wine', 'qvevri', 'tasting', 'kakheti'],
    venue: 'Wine Factory N1',
    district: 'Vera',
    start: '2026-12-08T19:30:00+04:00',
    priceGel: 35,
    description:
      'Six small producers pour amber and red qvevri wines in the old factory courtyard, with cheese from Tusheti.',
  },
  {
    id: 'trio-mtkvari',
    title: 'Late jazz with Trio Mtkvari',
    categories: ['music', 'nightlife'],
    tags: ['jazz', 'live', 'piano', 'bar'],
    venue: 'Kvarts Bar',
    district: 'Sololaki',
    start: '2026-12-08T21:00:00+04:00',
    priceGel: 25,
    description:
      'Piano, double bass and drums in a candle-lit Sololaki basement. Standards first, Georgian folk tunes after midnight.',
  },
  {
    id: 'standup-english',
    title: 'Stand-up in English: Open Mic',
    categories: ['comedy'],
    tags: ['standup', 'english', 'open mic', 'expats'],
    venue: 'Fabrika',
    district: 'Chugureti',
    start: '2026-12-09T20:30:00+04:00',
    priceGel: 15,
    description:
      'Locals and newcomers try out ten-minute sets about marshrutkas, supras and learning the Georgian alphabet.',
  },
  {
    id: 'khinkali-masterclass',
    title: 'Khinkali masterclass',
    titleKa: 'ხინკლის მასტერკლასი',
    categories: ['food'],
    tags: ['khinkali', 'cooking', 'workshop', 'dinner'],
    venue: 'Supra Kitchen Studio',
    district: 'Vake',
    start: '2026-12-09T18:00:00+04:00',
    priceGel: 60,
    description:
      'Learn to pleat eighteen folds, then eat what you made with a glass of rkatsiteli. Ingredients included.',
  },
  {
    id: 'polyphony-night',
    title: 'Polyphony Night: Georgian choir',
    titleKa: 'მრავალხმიანობის საღამო',
    categories: ['music'],
    tags: ['polyphony', 'choir', 'folk', 'concert', 'unesco'],
    venue: 'Tbilisi State Conservatoire',
    district: 'Mtatsminda',
    start: '2026-12-10T19:00:00+04:00',
    priceGel: 20,
    description:
      'A twelve-voice men’s choir sings table songs and work songs from Guria, Svaneti and Kakheti.',
  },
  {
    id: 'pirosmani-screening',
    title: 'Soviet Georgian classics: Pirosmani (1969)',
    categories: ['film', 'art'],
    tags: ['cinema', 'classic', 'subtitles', 'english'],
    venue: 'Amirani Cinema',
    district: 'Vera',
    start: '2026-12-10T20:00:00+04:00',
    priceGel: 12,
    description:
      'Giorgi Shengelaia’s portrait of the self-taught painter, restored print with English subtitles and a short introduction.',
  },
  {
    id: 'chacha-cheese',
    title: 'Chacha and cheese tasting',
    categories: ['drinks', 'food'],
    tags: ['chacha', 'cheese', 'tasting', 'spirits'],
    venue: 'Avlabari Cellar',
    district: 'Avlabari',
    start: '2026-12-11T19:00:00+04:00',
    priceGel: 40,
    description:
      'Five grape brandies from family distilleries, paired with sulguni, guda and smoked Svan cheese.',
  },
  {
    id: 'bassiani-friday',
    title: 'Bassiani: Friday resident night',
    categories: ['nightlife', 'music'],
    tags: ['techno', 'club', 'rave', 'electronic', 'dj'],
    venue: 'Bassiani',
    district: 'Didube',
    start: '2026-12-11T23:59:00+04:00',
    end: '2026-12-12T10:00:00+04:00',
    priceGel: 50,
    description:
      'All-night techno in the drained pool under Dinamo Arena. Residents play until late morning. Door policy applies.',
  },
  {
    id: 'dry-bridge-flea',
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
    title: 'Walking talk: Sololaki’s art nouveau entrances',
    categories: ['talks', 'art', 'outdoors'],
    tags: ['walking tour', 'architecture', 'history', 'english', 'outdoor'],
    venue: 'Meeting point: Gudiashvili Square',
    district: 'Sololaki',
    start: '2026-12-12T11:00:00+04:00',
    priceGel: 0,
    description:
      'An architectural historian opens the painted entrance halls of 19th-century merchant houses. Two hours, free, in English.',
  },
  {
    id: 'little-prince-puppets',
    title: 'Puppet show: The Little Prince',
    titleKa: 'პატარა უფლისწული',
    categories: ['theatre', 'family'],
    tags: ['puppets', 'kids', 'children', 'marionettes'],
    venue: 'Gabriadze Marionette Theatre',
    district: 'Old Tbilisi',
    start: '2026-12-12T12:00:00+04:00',
    priceGel: 10,
    description:
      'A one-hour marionette show for children aged five and up, with almost no words, so no Georgian needed.',
  },
  {
    id: 'swan-lake',
    title: 'Swan Lake',
    titleKa: 'გედების ტბა',
    categories: ['theatre', 'music'],
    tags: ['ballet', 'tchaikovsky', 'classical', 'orchestra'],
    venue: 'Tbilisi Opera and Ballet Theatre',
    district: 'Mtatsminda',
    start: '2026-12-12T19:00:00+04:00',
    priceGel: 30,
    description:
      'The State Ballet’s winter run of Tchaikovsky’s classic, with a live orchestra on Rustaveli Avenue.',
  },
  {
    id: 'lisi-winter-run',
    title: 'Lisi Lake winter 5K',
    categories: ['outdoors', 'family'],
    tags: ['running', 'sport', 'race', 'kids', 'outdoor'],
    venue: 'Lisi Lake',
    district: 'Saburtalo',
    start: '2026-12-13T09:00:00+04:00',
    priceGel: 0,
    description:
      'One lap of the lake for runners and walkers, with a 1K for children and hot tea at the finish.',
  },
  {
    id: 'fabrika-winter-market',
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
    title: 'Sunset hike up Mtatsminda',
    categories: ['outdoors'],
    tags: ['hiking', 'views', 'sunset', 'outdoor', 'nature'],
    venue: 'Trailhead: Pantheon steps',
    district: 'Mtatsminda',
    start: '2026-12-13T15:00:00+04:00',
    priceGel: 0,
    description:
      'A steady ninety-minute climb past the Pantheon to the TV tower, timed for sunset over the old town.',
  },
  {
    id: 'hamlet-rustaveli',
    title: 'Hamlet',
    titleKa: 'ჰამლეტი',
    categories: ['theatre'],
    tags: ['shakespeare', 'drama', 'surtitles', 'english'],
    venue: 'Rustaveli Theatre',
    district: 'Mtatsminda',
    start: '2026-12-15T19:00:00+04:00',
    priceGel: 25,
    description:
      'A stark, modern-dress staging in Georgian with English surtitles. Three hours with one interval.',
  },
  {
    id: 'new-year-bazaar',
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
    title: 'Basement session: industrial and noise',
    categories: ['nightlife', 'music'],
    tags: ['techno', 'industrial', 'experimental', 'electronic', 'club'],
    venue: 'Mtkvari Basement',
    district: 'Chugureti',
    start: '2026-12-19T23:00:00+04:00',
    end: '2026-12-20T08:00:00+04:00',
    priceGel: 30,
    description:
      'Hard, loud and dark: three live acts and two DJs in a former printing house basement by the river.',
  },
  {
    id: 'contemporary-painting',
    title: 'Exhibition: New Georgian painting',
    categories: ['art'],
    tags: ['exhibition', 'gallery', 'painting', 'museum', 'contemporary'],
    venue: 'National Gallery',
    district: 'Mtatsminda',
    start: '2026-11-20T11:00:00+04:00',
    end: '2027-01-10T19:00:00+04:00',
    priceGel: 15,
    description:
      'Forty painters born after 1985, from large canvases to small icons-turned-pop. Open daily except Monday.',
  },
];
