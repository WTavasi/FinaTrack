// ADR-0009 / ADR-0013 confirmation:
//  - every egress allowlist entry names its connector, a reason and a transfer-register entry
//  - every such transfer-register id exists in docs/compliance/transfer-register.md
//  - infra/egress/smokescreen-acl.yaml is exactly what this script generates
//
// Usage: node scripts/ci/egress-acl.mts           # check (CI)
//        node scripts/ci/egress-acl.mts --write   # regenerate the Smokescreen ACL

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { fail, readRepoFile, repoRoot } from './lib.mts';

const ALLOWLIST = 'infra/egress/allowlist.yaml';
const ACL = 'infra/egress/smokescreen-acl.yaml';
const REGISTER = 'docs/compliance/transfer-register.md';

const hostname = z
  .string()
  .max(253)
  // Exact hostnames only: no wildcards, IP literals, ports or schemes.
  .regex(/^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);

const allowlistSchema = z.strictObject({
  version: z.literal(1),
  hosts: z.array(
    z.strictObject({
      host: hostname,
      connector: z.string().regex(/^[a-z0-9-]{2,50}$/),
      reason: z.string().min(10).max(300),
      transferRegisterId: z.string().regex(/^[a-z0-9-]{2,50}$/),
    }),
  ),
});

export type Allowlist = z.infer<typeof allowlistSchema>;

export function parseAllowlist(text: string): Allowlist {
  return allowlistSchema.parse(parse(text));
}

export function registerIds(markdown: string): Set<string> {
  return new Set([...markdown.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1] ?? ''));
}

export function generateAcl(allowlist: Allowlist): string {
  const hosts = [...new Set(allowlist.hosts.map((h) => h.host))].sort();
  const header =
    '# GENERATED from infra/egress/allowlist.yaml by backend/scripts/ci/egress-acl.mts. Do not edit.\n' +
    '# ADR-0009: deny by default. Private, loopback, link-local and metadata ranges are always refused.\n';
  const body = stringify({
    version: 'v1',
    services: [],
    default: { name: 'finatrack-default', project: 'finatrack', action: 'enforce', allowed_domains: hosts },
  });
  return header + body;
}

function main(): void {
  let allowlist: Allowlist;
  try {
    allowlist = parseAllowlist(readRepoFile(ALLOWLIST));
  } catch (error) {
    fail([error instanceof Error ? error.message : String(error)], `${ALLOWLIST} is invalid:`);
  }

  const ids = registerIds(readRepoFile(REGISTER));
  const problems = allowlist.hosts
    .filter((h) => !ids.has(h.transferRegisterId))
    .map((h) => `${h.host}: transfer register has no entry \`${h.transferRegisterId}\` in ${REGISTER} (ADR-0013)`);
  if (problems.length > 0) fail(problems, 'Egress allowlist entries without a transfer-register entry:');

  const generated = generateAcl(allowlist);
  if (process.argv.includes('--write')) {
    writeFileSync(join(repoRoot, ACL), generated);
    console.log(`✓ wrote ${ACL}`);
    return;
  }
  if (readRepoFile(ACL) !== generated) {
    fail([`${ACL} is out of date. Run: cd backend && node scripts/ci/egress-acl.mts --write`], 'Egress ACL drift:');
  }
  console.log(`✓ egress allowlist: ${allowlist.hosts.length} host(s), ACL and transfer register in step.`);
}

if (import.meta.main) main();
