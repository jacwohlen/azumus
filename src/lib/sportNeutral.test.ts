import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * No sport is built into the app (docs/SPORTS.md): sections, grade ladders,
 * the club's words (i18n terms) and its settings say which sport a club does.
 * This test fails for a string literal in the app's code that names a
 * martial art or its vocabulary. Comments are fine, and so are the files
 * below, each for the reason given.
 */
const ALLOWED: Record<string, string> = {
  'src/lib/openApi.ts': 'examples in the API description',
  'src/lib/assistant/grades.ts': 'reads kyu/dan notation on passes onto a ladder that uses it',
  'src/lib/server/assistant/prompts.ts': 'examples for the model',
  'src/lib/server/assistant/schemas.ts': 'examples for the model',
  'src/lib/trainerIcon.ts': 'the current pictogram, one place to change it'
};

const WORDS = /\b(judo\w*|aikido|kyu|dan|dojo|tori|uke|budo)\b/i;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'i18n' || e.name === 'test' ? [] : files(path);
    return /\.(ts|svelte)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [path] : [];
  });
}

/** The code without comments (line, block and HTML comments). */
function code(text: string): string {
  // Repeated until nothing changes, so a removed comment cannot leave a new one
  let previous;
  let current = text;
  do {
    previous = current;
    current = current
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  } while (current !== previous);
  return current;
}

/** String literals: single, double and template quotes on one line. */
const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;

describe('sport-neutral code', () => {
  it('names no sport in a string literal outside the allowed files', () => {
    const root = process.cwd();
    const found = files(join(root, 'src'))
      .map((path) => relative(root, path).split('\\').join('/'))
      .filter((path) => !(path in ALLOWED))
      .flatMap((path) =>
        (code(readFileSync(join(root, path), 'utf8')).match(LITERAL) ?? [])
          .filter((literal) => WORDS.test(literal))
          .map((literal) => `${path}: ${literal.slice(0, 80)}`)
      );
    expect(found).toEqual([]);
  });
});
