// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Security rules here are the "Confirmation" of several ADRs. Do not relax them without
// a superseding ADR (ADR-0001).

const CRYPTO_LAYER = 'src/security/crypto/**';
const INTEGRATIONS = 'src/apps/integrations/**';

const cryptoImports = {
  // ADR-0007 / ADR-0006: primitives only inside the crypto layer.
  paths: ['crypto', 'node:crypto', 'argon2', '@node-rs/argon2', 'bcrypt', 'bcryptjs', 'tweetnacl', 'jose', 'jsonwebtoken'].map((name) => ({
    name,
    message: 'Cryptography only through src/security/crypto (ADR-0007).',
  })),
  patterns: [{ group: ['@noble/*', 'node-forge', 'crypto-js'], message: 'Cryptography only through src/security/crypto (ADR-0007).' }],
};

const httpImports = {
  // ADR-0009: outbound HTTP only from integrations, through SafeHttpClient.
  paths: ['http', 'node:http', 'https', 'node:https', 'http2', 'node:http2', 'undici', 'axios', 'node-fetch', 'got'].map((name) => ({
    name,
    message: 'Outbound HTTP only from the integrations service through SafeHttpClient (ADR-0009).',
  })),
  patterns: [],
};

const merge = (...parts) => ({
  paths: parts.flatMap((p) => p.paths),
  patterns: parts.flatMap((p) => p.patterns),
});

const bannedSyntax = [
  {
    // DESIGN.md §9.1: parameterised queries only.
    selector: 'MemberExpression[property.name=/^\\$(query|execute)RawUnsafe$/]',
    message: '$queryRawUnsafe and $executeRawUnsafe are banned (DESIGN.md §9.1). Use the tagged-template $queryRaw.',
  },
  {
    // ADR-0014: money is integer minor units (bigint), never number/float.
    selector:
      ':matches(TSPropertySignature, PropertyDefinition)[key.name=/(amount|balance|minor|price|cost)/i] > TSTypeAnnotation > TSNumberKeyword',
    message: 'Money must be integer minor units as bigint with an ISO 4217 code, never number (ADR-0014).',
  },
  {
    selector: 'CallExpression[callee.name="eval"], NewExpression[callee.name="Function"]',
    message: 'Dynamic code execution is banned.',
  },
];

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'jest.config.js', 'src/generated/**'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-console': 'error',
      'no-restricted-imports': ['error', merge(cryptoImports, httpImports)],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Outbound HTTP only from the integrations service through SafeHttpClient (ADR-0009).' },
      ],
      'no-restricted-syntax': ['error', ...bannedSyntax],
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      // Nest takes option objects typed as classes; plain literals are the documented usage.
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: [CRYPTO_LAYER],
    rules: { 'no-restricted-imports': ['error', httpImports] },
  },
  {
    // ADR-0024: the crypto layer's Vault client is the one non-integrations HTTP caller.
    // Vault is an internal Z3 service, never the internet.
    files: ['src/security/crypto/vault/**'],
    rules: { 'no-restricted-imports': ['error', httpImports], 'no-restricted-globals': 'off' },
  },
  {
    // ADR-0026: calls between services (private addresses only, service token on every call).
    files: ['src/common/internal-http/**'],
    rules: { 'no-restricted-imports': ['error', merge(cryptoImports, httpImports)], 'no-restricted-globals': 'off' },
  },
  {
    files: [INTEGRATIONS],
    rules: { 'no-restricted-imports': ['error', cryptoImports], 'no-restricted-globals': 'off' },
  },
  {
    files: ['test/**', 'scripts/**'],
    rules: {
      // Tests generate keys to exercise the crypto layer; HTTP stays restricted.
      'no-restricted-imports': ['error', httpImports],
      'no-console': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  { files: ['eslint.config.mjs'], ...tseslint.configs.disableTypeChecked },
);
