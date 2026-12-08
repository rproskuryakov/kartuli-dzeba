/**
 * The record every source adapter returns (see "Adapter contract" in docs/system-design.md).
 * The merge step works only with this shape, so it never needs to know which site an event
 * came from.
 */

export interface LocalizedText {
  en?: string;
  ka?: string;
  ru?: string;
}

export type EventStatus = 'scheduled' | 'cancelled' | 'postponed' | 'rescheduled';

export interface SourceEvent {
  /** The site the record came from, such as `biletebi.ge`. */
  source: string;
  /** Unique within the source and stable between crawls. One record per session (showtime). */
  sourceId: string;
  /** The event page, in English when the source has one. */
  url: string;
  title: LocalizedText;
  /** The source's own category slug, such as `concerts`; the merge step maps it to ours. */
  sourceCategory?: string;
  /** ISO 8601 in Tbilisi time, with its offset: `2026-12-08T22:00:00+04:00`. */
  start: string;
  /** Left out when the source gives no end, or gives the start again. */
  end?: string;
  /** The venue name exactly as the source writes it; matching it to our venue list happens later. */
  venue: LocalizedText;
  /** The venue's street address, when the source gives one; it tells Tbilisi from other cities. */
  venueAddress?: LocalizedText;
  /** The venue's coordinates, when the source gives them. */
  geo?: { lat: number; lng: number };
  priceMinGel?: number;
  priceMaxGel?: number;
  soldOut: boolean;
  status: EventStatus;
  imageUrl?: string;
}
