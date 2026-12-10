---
applyTo: "**"
excludeAgent: "coding-agent"
---

# TeamsJS code review focus

Review for problems that break apps, hosts, releases or security. Repository rules are in `AGENTS.md`; don't repeat them back to the author.

## Flag these

1. **Breaking public API changes.** Any change to exported types, functions, enums or message shapes in `packages/teams-js/src/public`: removed or renamed exports, narrowed parameter types, widened return types, new required fields and changed defaults or documented behavior. `beachball.config.js` disallows `major` change files, so a breaking change needs maintainer sign-off in the linked issue before the PR. New or changed public symbols need a TSDoc comment (`pnpm docs:validate` fails on undocumented exports) and a `@beta` tag until a host supports them.
2. **Missing or wrong change files.** A change under `packages/teams-js` (outside the ignore patterns in `beachball.config.js`) needs exactly one file in `change/` (`pnpm changefile`). Check the type matches: `minor` for new backwards-compatible functionality, `patch` for compatible fixes, `none` only for changes that don't ship. The comment is past tense and puts API names in backticks.
3. **Capability support checks.** New or changed APIs follow the `isSupported()` pattern: `ensureInitialized(runtime, ...frameContexts)`, then throw `errorNotSupportedOnPlatform` when `isSupported()` is false, with the frame contexts the API really supports. A new capability adds its optional entry to `Runtime.supports` in `runtime.ts`; a change to the `Runtime` interface is checked against `RUNTIME.md`.
4. **Telemetry names.** Every host call has an `ApiName` entry and an API version tag (`getApiVersionTag`). Renaming or removing an existing `ApiName` value is a breaking change.
5. **Tests.** Behavior changes have unit tests that cover not-initialized, wrong frame context, not supported and success, and a bug fix has a test that fails without the fix. Flag tests that would pass without the change, and any deleted, skipped or loosened assertions, timeouts or thresholds.
6. **E2E coverage.** A change to API behavior updates the matching file in `apps/teams-test-app/e2e-test-data` and the test app component that exposes it, and the PR template's "End-to-end tests added" section says so.
7. **Bundle size and tree-shaking.** Changes in `packages/teams-js/src` that add top-level side effects, extra files to `sideEffects` in `packages/teams-js/package.json`, or a new runtime dependency. Check whether the root `size-limit` entries in `package.json` changed, and that raising a limit is explained in the PR description.
8. **Security.** Changes to origin or domain validation (`src/internal/validOrigins.ts`), authentication and token flows, `postMessage` targets and handlers, or the handling of untrusted input from hosts or apps. Look for missing validation, `*` target origins, and secrets, tokens, customer names or internal URLs in code, tests, fixtures, docs or the PR description. Vulnerability fixes belong in the process in `SECURITY.md`, not in a public PR description.
9. **Correctness.** Resource cleanup on every path (handlers, timers, message channels), unhandled promise rejections, empty `catch` blocks, races between async steps.
10. **Pipeline and release files.** Changes under `.github/workflows/`, `tools/releases/`, `tools/yaml-templates/`, `beachball.config.js` or `.github/skills/release-teamsjs/` change how every PR builds or how releases publish. Point out anything that skips a check, widens a trigger, adds a permission or credential, or uses an action that isn't pinned to a full commit SHA.

## Don't flag

- Formatting, import order, quote style or naming preferences. The repository formats with Prettier and lints with ESLint (`pnpm lint`).
- Pre-existing problems in lines the PR didn't change.
- Missing comments or docs on internal code (`src/internal`, `src/private`).
- Generated files (`pnpm-lock.yaml`, `dist/`, `docs/`) except to check they match the source change.

## How to comment

- One comment per problem, on the line that causes it, with why it matters to an app, a host or a release and a concrete fix.
- If you aren't sure something is a problem, say what you'd need to check rather than asserting it.
