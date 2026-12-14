# Test baseline

## Resolved

- `test/extension-cities.test.ts` — `keeps the verified city across routes that omit it`.
  Recognized route cities are compared with the requested city. Unrecognized route
  slugs fall back to the existing home-route/title signals and then prior verification.
