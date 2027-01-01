/**
 * The club's words for sport-specific things, filled into the messages.
 *
 * A message names a term as `[[venue]]`; the value comes from the `term`
 * section of the same locale file (today: Dojo, Gurt, Q-Prüfung, …). A club
 * of another sport gets other values without a single message changing
 * (docs/SPORTS.md). The glossary is small on purpose: only words that differ
 * between sports are terms, everything else stays plain text in de.json and
 * en.json.
 *
 * The replacement runs once, when a locale's messages are loaded, before
 * svelte-i18n parses them, so `[[…]]` never reaches the ICU formatter.
 */

export type Terms = Record<string, string>;

type Messages = { [key: string]: string | string[] | Messages };

const TERM = /\[\[(\w+)\]\]/g;

/** The names of the terms a text uses, in order. */
export function termsIn(text: string): string[] {
  return [...text.matchAll(TERM)].map((m) => m[1]);
}

/** A text with every known term filled in; an unknown one stays as written. */
export function fillTerms(text: string, terms: Terms): string {
  return text.replace(TERM, (token, name: string) => terms[name] ?? token);
}

/**
 * A locale's messages with the terms filled in, from `overrides` first and
 * then from the file's own `term` section. The input is not changed.
 */
export function withTerms<T extends Messages>(messages: T, overrides: Terms = {}): T {
  const own = (messages.term ?? {}) as Terms;
  const terms: Terms = { ...own, ...overrides };
  const walk = (node: Messages): Messages => {
    const out: Messages = {};
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') out[key] = fillTerms(value, terms);
      else if (Array.isArray(value)) out[key] = value.map((v) => fillTerms(v, terms));
      else out[key] = walk(value);
    }
    return out;
  };
  const filled = walk(messages);
  filled.term = terms;
  return filled as T;
}
