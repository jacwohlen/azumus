import { describe, it, expect } from 'vitest';
import presets from './presets/terms.json';
import de from './i18n/locales/de.json';
import en from './i18n/locales/en.json';
import { LADDER_PRESETS } from './gradeLadders';
import {
  CAPITALIZED,
  cleanTerm,
  expandTerms,
  parseTermOverrides,
  presetTerms,
  TERM_KEYS,
  TERM_PRESET_IDS
} from './termSettings';
import { withTerms } from './i18n/terms';

describe('cleanTerm', () => {
  it('keeps words and trims them', () => {
    expect(cleanTerm('  Turn  halle ')).toBe('Turn halle');
  });

  it('refuses what would break a message', () => {
    for (const bad of ['', '   ', '{name}', 'a<b', '[[venue]]', 'x'.repeat(61), 3, null]) {
      expect(cleanTerm(bad)).toBeNull();
    }
  });
});

describe('parseTermOverrides', () => {
  it('drops unknown locales, keys and bad values', () => {
    expect(
      parseTermOverrides({
        de: { venue: 'Halle', nope: 'x', grade: '{x}' },
        fr: { venue: 'Salle' },
        en: 'hall'
      })
    ).toEqual({ de: { venue: 'Halle' } });
    expect(parseTermOverrides(null)).toEqual({});
    expect(parseTermOverrides(['de'])).toEqual({});
  });
});

describe('expandTerms', () => {
  it('derives the capitalized twins', () => {
    expect(expandTerms({ venue: 'hall', exam: 'test' }, 'en')).toEqual({
      venue: 'hall',
      Venue: 'Hall',
      exam: 'test',
      Exam: 'Test'
    });
    expect(expandTerms(undefined, 'de')).toEqual({});
  });

  it('fills the messages over the file’s words', () => {
    const messages = withTerms(de, expandTerms({ venue: 'Halle' }, 'de'));
    expect(messages.term.venue).toBe('Halle');
    expect(messages.term.Venue).toBe('Halle');
    expect(messages.term.grade).toBe(de.term.grade);
  });
});

describe('term glossary', () => {
  it.each([
    ['de', de.term],
    ['en', en.term]
  ])('%s has every editable term and twin', (_, terms) => {
    for (const key of [...TERM_KEYS, ...Object.keys(CAPITALIZED)])
      expect(terms).toHaveProperty(key);
  });
});

describe('term presets', () => {
  it('has one per grade ladder preset', () => {
    expect([...TERM_PRESET_IDS].sort()).toEqual(LADDER_PRESETS.map((p) => p.id).sort());
  });

  it.each(TERM_PRESET_IDS)('%s only holds usable words', (id) => {
    expect(presetTerms(id)).toEqual(
      Object.fromEntries(
        Object.entries((presets.presets as Record<string, object>)[id]).filter(
          ([, terms]) => Object.keys(terms).length > 0
        )
      )
    );
  });

  it('knows no other preset', () => {
    expect(presetTerms('curling')).toBeNull();
  });
});
