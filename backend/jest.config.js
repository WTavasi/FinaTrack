/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.spec.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  collectCoverageFrom: ['src/**/*.ts', '!src/apps/*/main.ts'],
  coverageThreshold: {
    // DESIGN.md §16: security/ and policy/ at near-full coverage.
    './src/security/': { branches: 90, functions: 95, lines: 95, statements: 95 },
  },
};
