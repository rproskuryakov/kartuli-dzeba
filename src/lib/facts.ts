/**
 * Ticket sites write an event's facts as one run of text ("Age: 5+ Genre: Fairy Tale Language: …").
 * This puts each fact on its own line; the page shows the line breaks.
 */
const LABELS = 'Age|Genre|Language|Subtitles|Duration|Director|Author|Composer|Choreographer|Assistant Director|Set Designer|Costume Designer|Actors|Artists|Synopsis';
const BEFORE_LABEL = new RegExp(`(?<!Assistant)\\s+(?=(?:${LABELS}):)`, 'g');

/** Text with fewer than two such labels is prose and stays as written. */
export function factLines(text: string): string {
  return (text.match(BEFORE_LABEL)?.length ?? 0) < 2 ? text : text.replace(BEFORE_LABEL, '\n');
}
