// Self-tests for the CI checks, so a broken check cannot silently pass everything.
// Run: node --test scripts/ci/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markersIn, missingFromBody } from './adr-guard.mts';
import { registeredPatterns } from './dependency-register.mts';
import { generateAcl, parseAllowlist, registerIds } from './egress-acl.mts';
import { findUntaggedFields } from './purpose-tags.mts';

void test('adr-guard finds markers and missing mentions', () => {
  const required = markersIn('// ADR-0006: dummy hash\n// ADR-0010: fail closed');
  assert.deepEqual([...required].sort(), ['ADR-0006', 'ADR-0010']);
  assert.deepEqual(missingFromBody(required, 'Touches ADR-0006 only'), ['ADR-0010']);
  assert.deepEqual(missingFromBody(required, 'ADR-0006 and ADR-0010 still hold'), []);
});

void test('purpose-tags flags fields without both tags', () => {
  const schema = `
model User {
  /// @purpose sign-in @retention until deletion
  id String @id
  /// @purpose greeting
  name String
  email String
  @@map("users")
}`;
  assert.deepEqual(findUntaggedFields(schema), [
    'User.name (line 6) is missing @retention',
    'User.email (line 7) is missing @purpose and @retention',
  ]);
});

void test('purpose-tags passes a fully tagged schema', () => {
  assert.deepEqual(
    findUntaggedFields('model A {\n  /// @purpose x @retention y\n  id String @id\n  @@map("a")\n}'),
    [],
  );
});

void test('egress allowlist rejects wildcards, IPs and missing fields', () => {
  const entry = { host: 'api.example.com', connector: 'demo', reason: 'Market prices only', transferRegisterId: 'demo' };
  assert.doesNotThrow(() => parseAllowlist(JSON.stringify({ version: 1, hosts: [entry] })));
  for (const host of ['*.example.com', '10.0.0.1', 'example.com:443', 'https://example.com', 'localhost']) {
    assert.throws(() => parseAllowlist(JSON.stringify({ version: 1, hosts: [{ ...entry, host }] })), host);
  }
  assert.throws(() => parseAllowlist(JSON.stringify({ version: 1, hosts: [{ ...entry, reason: undefined }] })));
});

void test('egress ACL is deny-by-default and sorted', () => {
  const acl = generateAcl({
    version: 1,
    hosts: [
      { host: 'b.example.com', connector: 'b', reason: 'reason long enough', transferRegisterId: 'b' },
      { host: 'a.example.com', connector: 'a', reason: 'reason long enough', transferRegisterId: 'a' },
    ],
  });
  assert.match(acl, /action: enforce/);
  assert.ok(acl.indexOf('a.example.com') < acl.indexOf('b.example.com'));
});

void test('register parsers read table rows', () => {
  assert.deepEqual([...registerIds('| Id |\n| `equity-jenga` | Equity |')], ['equity-jenga']);
  const patterns = registeredPatterns('| `@parcel/watcher*` | dev |');
  assert.ok(patterns.some((p) => p.test('@parcel/watcher-linux-x64-glibc')));
  assert.ok(!patterns.some((p) => p.test('@parcel/other')));
});
