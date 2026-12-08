// ADR-0003 / DESIGN.md §11.4 confirmation: every installed package that has an install
// script or ships native code is listed in docs/security/dependencies.md.
//
// Usage (after pnpm install): node scripts/ci/dependency-register.mts

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, readRepoFile, repoRoot } from './lib.mts';

const REGISTER = 'docs/security/dependencies.md';
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'] as const;

interface Finding {
  readonly name: string;
  readonly reasons: readonly string[];
}

function hasNativeFile(dir: string, depth = 0): boolean {
  if (depth > 4) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    if (entry.isFile() && (entry.name.endsWith('.node') || entry.name === 'binding.gyp')) return true;
    if (entry.isDirectory() && hasNativeFile(join(dir, entry.name), depth + 1)) return true;
  }
  return false;
}

function packageDirs(store: string): string[] {
  const dirs: string[] = [];
  for (const entry of readdirSync(store)) {
    const nm = join(store, entry, 'node_modules');
    if (!existsSync(nm)) continue;
    for (const name of readdirSync(nm)) {
      if (name.startsWith('@')) {
        for (const scoped of readdirSync(join(nm, name))) dirs.push(join(nm, name, scoped));
      } else {
        dirs.push(join(nm, name));
      }
    }
  }
  return dirs;
}

export function findRiskyPackages(store: string): Finding[] {
  const findings = new Map<string, Set<string>>();
  for (const dir of packageDirs(store)) {
    const manifestPath = join(dir, 'package.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: string; scripts?: Record<string, string> };
    if (!manifest.name) continue;
    const reasons = new Set<string>();
    for (const script of INSTALL_SCRIPTS) if (manifest.scripts?.[script]) reasons.add(`${script} script`);
    if (hasNativeFile(dir)) reasons.add('native code');
    if (reasons.size > 0) findings.set(manifest.name, new Set([...(findings.get(manifest.name) ?? []), ...reasons]));
  }
  return [...findings].map(([name, reasons]) => ({ name, reasons: [...reasons] })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Register rows look like: | `name` | … . A trailing * matches platform variants. */
export function registeredPatterns(markdown: string): RegExp[] {
  return [...markdown.matchAll(/^\| `([@a-z0-9._/*-]+)` \|/gm)].map((m) => {
    const escaped = (m[1] ?? '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`);
  });
}

function main(): void {
  const store = join(repoRoot, 'backend/node_modules/.pnpm');
  if (!existsSync(store)) fail(['backend/node_modules/.pnpm not found; run pnpm install first'], 'Dependency register:');
  const patterns = registeredPatterns(readRepoFile(REGISTER));
  const unregistered = findRiskyPackages(store).filter((f) => !patterns.some((p) => p.test(f.name)));
  if (unregistered.length > 0) {
    fail(
      unregistered.map((f) => `${f.name}: ${f.reasons.join(', ')}`),
      `Packages with install scripts or native code missing from ${REGISTER} (ADR-0003):`,
    );
  }
  console.log('✓ dependency register: every package with install scripts or native code is listed.');
}

if (import.meta.main) main();
