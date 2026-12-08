import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function readRepoFile(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}

/** Runs git with arguments as an array (never a shell string). */
export function git(args: readonly string[]): string {
  // stderr is captured, not printed: callers that expect a failure (a file new in this
  // pull request has no base version) catch the error themselves.
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function fail(problems: readonly string[], heading: string): never {
  console.error(`✗ ${heading}`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

export function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
