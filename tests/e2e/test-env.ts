// Shared constants for the isolated Playwright test environment (Day 7
// test-isolation hardening). A fixed, non-default port - distinct from
// the port a developer's own `npm run dev`/`npm run start` would use -
// so e2e tests can never accidentally attach to a real local server.
export const TEST_PORT = 3100;
export const TEST_BASE_URL = `http://localhost:${TEST_PORT}`;
