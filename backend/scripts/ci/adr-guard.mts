// ADR-0001 confirmation: a pull request that changes a file carrying `ADR-NNNN` markers must
// name every one of those ADRs in its description. ADR-0017: such changes are also
// security-sensitive and wait 24 hours, so this script reports them for the workflow.
//
// Usage: PR_BODY="..." node scripts/ci/adr-guard.mts --base <base-sha> [--github-output <file>]

import { appendFileSync } from 'node:fs';
import { argValue, fail, git } from './lib.mts';

const MARKER = /ADR-(\d{4})/g;

// Paths that are security-sensitive whether or not they carry markers (ADR-0017).
const SENSITIVE_PATHS = [
  /^backend\/src\/security\//,
  /^backend\/config\//,
  /^backend\/prisma\//,
  /^infra\//,
  /^ios\/FinaTrack\/Security\//,
  /^\.github\//,
  /^backend\/eslint\.config\.mjs$/,
  /^ios\/\.swiftlint\.yml$/,
  /^docs\/adr\//,
];

export function markersIn(text: string): Set<string> {
  return new Set([...text.matchAll(MARKER)].map((m) => `ADR-${m[1] ?? ''}`));
}

export function missingFromBody(required: Iterable<string>, body: string): string[] {
  const mentioned = markersIn(body);
  return [...required].filter((adr) => !mentioned.has(adr)).sort();
}

function fileAt(ref: string, path: string): string {
  try {
    return git(['show', `${ref}:${path}`]);
  } catch {
    return '';
  }
}

function main(): void {
  const base = argValue('--base');
  if (!base || !/^[0-9a-f]{7,40}$/.test(base)) fail(['--base must be a commit SHA'], 'ADR guard');
  const body = process.env.PR_BODY ?? '';

  const changed = git(['diff', '--name-only', '--no-renames', `${base}...HEAD`]).split('\n').filter(Boolean);
  const required = new Map<string, Set<string>>();
  const sensitive: string[] = [];

  for (const path of changed) {
    // ADR documents cross-reference each other; the guard is for code that implements them.
    const isDoc = path.endsWith('.md');
    const markers = isDoc ? new Set<string>() : new Set([...markersIn(fileAt(base, path)), ...markersIn(fileAt('HEAD', path))]);
    for (const adr of markers) {
      const files = required.get(adr) ?? new Set<string>();
      files.add(path);
      required.set(adr, files);
    }
    if (markers.size > 0 || SENSITIVE_PATHS.some((re) => re.test(path))) sensitive.push(path);
  }

  const outputFile = argValue('--github-output');
  if (outputFile) appendFileSync(outputFile, `security_sensitive=${sensitive.length > 0 ? 'true' : 'false'}\n`);

  const missing = missingFromBody(required.keys(), body);
  if (missing.length > 0) {
    fail(
      missing.map((adr) => `${adr} (touched in ${[...(required.get(adr) ?? [])].join(', ')})`),
      'This pull request changes ADR-protected code. Name each ADR in the description and explain why the change keeps its control:',
    );
  }
  console.log(`✓ ADR guard: ${required.size} ADR(s) touched, all named. Security-sensitive files: ${sensitive.length}.`);
}

if (import.meta.main) main();
