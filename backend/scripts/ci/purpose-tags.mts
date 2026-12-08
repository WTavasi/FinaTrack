// ADR-0012 confirmation: every Prisma model field carries `/// @purpose … @retention …`.
// A field with no stated purpose is not created.
//
// Usage: node scripts/ci/purpose-tags.mts [path/to/schema.prisma]

import { argValue, fail, readRepoFile } from './lib.mts';

export function findUntaggedFields(schema: string): string[] {
  const problems: string[] = [];
  let model: string | undefined;
  let docs: string[] = [];

  schema.split('\n').forEach((raw, index) => {
    const line = raw.trim();
    const start = /^model\s+(\w+)\s*\{/.exec(line);
    if (start) {
      model = start[1];
      docs = [];
      return;
    }
    if (!model) return;
    if (line === '}') {
      model = undefined;
      return;
    }
    if (line.startsWith('///')) {
      docs.push(line);
      return;
    }
    if (line === '' || line.startsWith('//') || line.startsWith('@@')) {
      if (!line.startsWith('//')) docs = [];
      return;
    }
    const field = /^(\w+)\s+\S+/.exec(line)?.[1];
    if (field) {
      const doc = docs.join(' ');
      const missing = ['@purpose', '@retention'].filter((tag) => !new RegExp(`${tag}\\s+\\S`).test(doc));
      if (missing.length > 0) problems.push(`${model}.${field} (line ${index + 1}) is missing ${missing.join(' and ')}`);
    }
    docs = [];
  });
  return problems;
}

function main(): void {
  const path = argValue('--schema') ?? 'backend/prisma/schema.prisma';
  const problems = findUntaggedFields(readRepoFile(path));
  if (problems.length > 0) fail(problems, `Fields without @purpose/@retention in ${path} (ADR-0012):`);
  console.log(`✓ purpose tags: every field in ${path} has @purpose and @retention.`);
}

if (import.meta.main) main();
