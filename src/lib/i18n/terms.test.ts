import { describe, it, expect } from 'vitest';
import de from './locales/de.json';
import en from './locales/en.json';
import { fillTerms, termsIn, withTerms } from './terms';

type Node = { [key: string]: string | string[] | Node };

function texts(node: Node, prefix = ''): [string, string][] {
  return Object.entries(node).flatMap(([key, value]): [string, string][] => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') return [[path, value]];
    if (Array.isArray(value)) return value.map((v, i): [string, string] => [`${path}.${i}`, v]);
    return texts(value, path);
  });
}

describe('fillTerms', () => {
  it('fills known terms and leaves unknown ones', () => {
    expect(fillTerms('[[venueClosed]]: alle fallen aus', { venueClosed: 'Halle zu' })).toBe(
      'Halle zu: alle fallen aus'
    );
    expect(fillTerms('[[nope]] bleibt', {})).toBe('[[nope]] bleibt');
  });

  it('does not touch ICU arguments', () => {
    expect(fillTerms('{name}: [[grade]]', { grade: 'Stufe' })).toBe('{name}: Stufe');
  });
});

describe('withTerms', () => {
  it('uses the file’s own terms, overridden by the club’s', () => {
    const messages = { term: { grade: 'Gurt' }, a: { b: 'Neuer [[grade]]' } };
    expect(withTerms(messages).a).toEqual({ b: 'Neuer Gurt' });
    expect(withTerms(messages, { grade: 'Stufe' }).a).toEqual({ b: 'Neuer Stufe' });
    expect(withTerms(messages, { grade: 'Stufe' }).term).toEqual({ grade: 'Stufe' });
    expect(messages.a.b).toBe('Neuer [[grade]]');
  });
});

describe.each([
  ['de', de],
  ['en', en]
])('%s terms', (_, messages) => {
  const terms = (messages as Node).term as Record<string, string>;

  it('names only terms the glossary has', () => {
    const unknown = texts(messages as Node).flatMap(([path, text]) =>
      termsIn(text)
        .filter((name) => !(name in terms))
        .map((name) => `${path}: ${name}`)
    );
    expect(unknown).toEqual([]);
  });

  it('leaves no term unfilled', () => {
    const left = texts(withTerms(messages as Node)).filter(([, text]) => termsIn(text).length);
    expect(left).toEqual([]);
  });

  it('has terms without tokens or ICU syntax of their own', () => {
    for (const value of Object.values(terms)) expect(value).not.toMatch(/[[\]{}]/);
  });
});
