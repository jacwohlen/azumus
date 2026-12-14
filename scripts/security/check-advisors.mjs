#!/usr/bin/env node
// Fails when the Supabase security advisors report a WARN or ERROR finding
// that supabase/checks/advisors_accepted.json does not accept.
//
// Usage: supabase db advisors --type security --level info --output-format json \
//          | node scripts/security/check-advisors.mjs
// See docs/SECURITY_CHECKS.md.

import { readFileSync } from 'node:fs';

const acceptedPath = new URL('../../supabase/checks/advisors_accepted.json', import.meta.url);
const accepted = JSON.parse(readFileSync(acceptedPath, 'utf8')).accepted;

const raw = readFileSync(0, 'utf8');

/** The CLI prints the lints as an array, possibly wrapped in an object. */
function findLints(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    for (const key of ['results', 'lints', 'advisors', 'issues', 'data']) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  return null;
}

let lints;
try {
  lints = findLints(JSON.parse(raw.slice(Math.max(0, raw.search(/[[{]/)))));
} catch {
  lints = null;
}
if (!lints) {
  console.error('Could not read the advisor output as JSON. Raw output:\n' + raw);
  process.exit(2);
}

/** schema.name of the object a lint is about, as in the accepted list. */
function objectOf(lint) {
  const meta = lint.metadata ?? {};
  if (meta.schema && meta.name) return `${meta.schema}.${meta.name}`;
  return meta.name ?? meta.entity ?? '';
}

function isAccepted(lint) {
  const object = objectOf(lint);
  return accepted.some((a) => a.lint === lint.name && (a.object === '*' || a.object === object));
}

const level = (lint) => String(lint.level ?? '').toUpperCase();
const failing = lints.filter((l) => ['WARN', 'ERROR'].includes(level(l)) && !isAccepted(l));

const summary = new Map();
for (const lint of lints) {
  const key = `${level(lint)} ${lint.name}`;
  summary.set(key, (summary.get(key) ?? 0) + 1);
}
console.log(`Security advisors: ${lints.length} findings`);
for (const [key, count] of [...summary].sort()) console.log(`  ${key}: ${count}`);

const unused = accepted.filter(
  (a) => a.object !== '*' && !lints.some((l) => l.name === a.lint && objectOf(l) === a.object)
);
if (unused.length) {
  // The local CLI does not run every lint the hosted advisors do (e.g. the
  // SECURITY DEFINER exposure lints), so an unused entry is not an error.
  console.log(`(${unused.length} accepted entries did not occur in this run.)`);
}

if (failing.length) {
  console.error(`\n${failing.length} finding(s) not accepted:`);
  for (const lint of failing) {
    console.error(`- [${level(lint)}] ${lint.name} on ${objectOf(lint) || '(no object)'}`);
    if (lint.detail) console.error(`  ${lint.detail}`);
    if (lint.remediation) console.error(`  ${lint.remediation}`);
  }
  console.error(
    '\nFix the migration, or, if it is by design, add the finding with a reason to ' +
      'supabase/checks/advisors_accepted.json.'
  );
  process.exit(1);
}
console.log('No unaccepted security findings.');
