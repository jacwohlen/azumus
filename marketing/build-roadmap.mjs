// Build step of the marketing site (see netlify.toml): fills the roadmap
// pages (public/roadmap/, public/en/roadmap/) with the ideas on GitHub that
// are planned, in progress or shipped (docs/IDEAS.md). Only the public
// fields of the issue form are used, and only from issues the maintainers
// wrote, since anyone can open an issue. If GitHub cannot be reached, the
// pages stay as committed and the build goes on.
//
//   node marketing/build-roadmap.mjs          (GITHUB_TOKEN optional)

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const REPO = 'jacwohlen/azumus';

export const PAGES = { de: 'roadmap/index.html', en: 'en/roadmap/index.html' };

/** Roadmap groups in page order, by their GitHub label. */
export const GROUPS = [
  { label: 'status: in progress', de: 'In Arbeit', en: 'In progress' },
  { label: 'status: planned', de: 'Geplant', en: 'Planned' },
  { label: 'status: shipped', de: 'Neu ausgeliefert', en: 'Recently shipped' }
];

/** Shipped ideas stay on the page this long after their issue was closed. */
const SHIPPED_DAYS = 365;

/**
 * The GitHub accounts whose idea issues count. Not author_association: for a
 * private organisation member, GitHub reports CONTRIBUTOR or NONE to
 * anonymous requests and in workflow events. Keep in step with
 * .github/workflows/roadmap.yml (a test compares them).
 */
export const ROADMAP_AUTHORS = ['kraeki'];

const START = '<!-- roadmap:start -->';
const END = '<!-- roadmap:end -->';

/** The answers of an issue form body, by the field's label. */
export function formFields(body) {
  const fields = {};
  for (const part of (body ?? '').split(/^### /m).slice(1)) {
    const newline = part.indexOf('\n');
    const label = (newline < 0 ? part : part.slice(0, newline)).trim();
    const value = newline < 0 ? '' : part.slice(newline + 1).trim();
    fields[label] = value === '_No response_' ? '' : value;
  }
  return fields;
}

/**
 * The roadmap entry for an issue, or null when it does not belong on the page.
 * @param {any} issue a GitHub issue as the REST API returns it
 * @param {Date} now
 */
export function roadmapItem(issue, now = new Date()) {
  if (issue.pull_request || !ROADMAP_AUTHORS.includes(issue.user?.login)) return null;
  const labels = (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));
  if (!labels.includes('idea')) return null;
  const group = GROUPS.find((g) => labels.includes(g.label));
  if (!group) return null;
  const shipped = group.label === 'status: shipped';
  // A closed issue is shipped or dropped: only shipped ones stay, for a year
  if (issue.state === 'closed' && !shipped) return null;
  if (shipped) {
    const closed = issue.closed_at ? new Date(issue.closed_at) : null;
    if (!closed || now.getTime() - closed.getTime() > SHIPPED_DAYS * 86_400_000) return null;
  }
  const f = formFields(issue.body);
  const title = { de: f['Public title (German)'] ?? '', en: f['Public title (English)'] ?? '' };
  if (!title.de || !title.en) return null;
  const clubs = Number.parseInt(f['Clubs asking'] ?? '', 10);
  return {
    number: issue.number,
    group: group.label,
    title,
    summary: {
      de: f['Public description (German)'] ?? '',
      en: f['Public description (English)'] ?? ''
    },
    clubs: Number.isFinite(clubs) && clubs > 0 ? clubs : 1,
    shippedAt: shipped ? issue.closed_at : null
  };
}

/** @param {string} text */
function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const TEXT = {
  de: {
    empty: 'Gerade nichts.',
    clubs: (n) => `${n} Vereine wünschen sich das`,
    shipped: (d) => `Ausgeliefert im ${d}`,
    asOf: (d) => `Stand: ${d}`,
    locale: 'de-CH'
  },
  en: {
    empty: 'Nothing right now.',
    clubs: (n) => `Asked for by ${n} clubs`,
    shipped: (d) => `Shipped in ${d}`,
    asOf: (d) => `As of ${d}`,
    locale: 'en-GB'
  }
};

/**
 * The HTML between the roadmap markers for one language.
 * @param {ReturnType<typeof roadmapItem>[]} items
 * @param {'de' | 'en'} lang
 * @param {Date} now
 */
export function renderRoadmap(items, lang, now = new Date()) {
  const t = TEXT[lang];
  const month = (iso) =>
    new Date(iso).toLocaleDateString(t.locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/Zurich'
    });
  const day = now.toLocaleDateString(t.locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Zurich'
  });
  const sections = GROUPS.map((group) => {
    const id = group.en.toLowerCase().replaceAll(' ', '-');
    const inGroup = items
      .filter((i) => i && i.group === group.label)
      .sort((a, b) =>
        a.shippedAt && b.shippedAt
          ? b.shippedAt.localeCompare(a.shippedAt)
          : b.clubs - a.clubs || a.number - b.number
      );
    const list = inGroup.length
      ? `<ul class="roadmap-list">\n${inGroup
          .map((i) => {
            const meta = [
              i.clubs > 1 ? t.clubs(i.clubs) : '',
              i.shippedAt ? t.shipped(month(i.shippedAt)) : ''
            ].filter(Boolean);
            return [
              '          <li class="card">',
              `            <h3>${escape(i.title[lang])}</h3>`,
              i.summary[lang] ? `            <p>${escape(i.summary[lang])}</p>` : '',
              meta.length
                ? `            <p class="muted small">${escape(meta.join(' · '))}</p>`
                : '',
              '          </li>'
            ]
              .filter(Boolean)
              .join('\n');
          })
          .join('\n')}\n        </ul>`
      : `<p class="muted">${t.empty}</p>`;
    return `      <section aria-labelledby="${id}">\n        <h2 id="${id}">${group[lang]}</h2>\n        ${list}\n      </section>`;
  });
  return `\n${sections.join('\n')}\n      <p class="muted small">${t.asOf(day)}</p>\n      `;
}

/** The page with the region between the markers replaced. */
export function fillPage(html, region) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start < 0 || end < start) throw new Error('roadmap markers missing');
  return html.slice(0, start + START.length) + region + html.slice(end);
}

/** Every issue labelled idea, open and closed, page by page. */
async function fetchIssues() {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'azumus-roadmap' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const issues = [];
  for (let page = 1; page <= 10; page++) {
    const url = `https://api.github.com/repos/${REPO}/issues?labels=idea&state=all&per_page=100&page=${page}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    issues.push(...batch);
    if (batch.length < 100) break;
  }
  return issues;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const now = new Date();
    const items = (await fetchIssues()).map((issue) => roadmapItem(issue, now)).filter(Boolean);
    for (const [lang, file] of Object.entries(PAGES)) {
      const full = path.join(root, file);
      writeFileSync(full, fillPage(readFileSync(full, 'utf8'), renderRoadmap(items, lang, now)));
    }
    console.log(`Roadmap: ${items.length} idea(s).`);
  } catch (error) {
    // Never block a deploy over the roadmap: the committed pages stay
    console.warn(`Roadmap not updated, keeping the committed pages: ${error.message}`);
  }
}
