# Agent Instructions

> Canonical instructions for AI coding agents working in this repository.
> `.github/copilot-instructions.md` points here. Humans should read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Repository overview

This is the **microsoft-teams-library-js** monorepo: a pnpm workspace managed with Lerna (`pnpm-workspace.yaml`, `lerna.json`). It publishes one package, `@microsoft/teams-js`, the client library apps use to talk to Microsoft Teams, Outlook and Office hosts.

| Path                             | What it is                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `packages/teams-js`              | The published library (`@microsoft/teams-js`): `src/`, `test/`, build configs |
| `apps/teams-test-app`            | React test app that exercises every API; also holds the E2E test data         |
| `apps/ssr-test-app`              | Checks the library still works in server-side rendering                       |
| `apps/teams-perf-test-app`       | Measures library load time                                                    |
| `apps/tree-shaking-test-app`     | Checks tree-shaking                                                           |
| `apps/typed-dependency-tester`   | Checks consumers' TypeScript typings                                          |
| `apps/blazor-test-app`           | Blazor test app (needs the .NET SDK; skip it unless you change it)            |
| `tools/`                         | Bundle-size tools, CLI scripts, release pipeline YAML and scripts             |
| `.github/skills/release-teamsjs` | Release skill and its checker (see [Releases](#releases))                     |

Inside `packages/teams-js/src`: `public/` (supported API surface), `private/` (Microsoft-internal APIs), `internal/` (helpers, never exported), `index.ts` (re-exports `private/index` and `public/index`).

## Documentation

- This repo is the source of truth for contributor docs: `README.md`, `CONTRIBUTING.md`, `RUNTIME.md`, `SECURITY.md`, this file and `.github/skills/release-teamsjs/`.
- When a doc and the code disagree, the code is right: fix the doc in the same PR, or say in the PR that it is out of date.
- A PR that changes behavior, a command, a config key or a release step updates the doc that describes it in the same PR.

## Commands

Run everything from the repository root unless noted. Node `>=18` and pnpm `>=9.15.9` (`engines` in `package.json`; CI pins pnpm 9.15.9 and tests Node 18.x and 20.x, see `.github/workflows/main.yml`). The repo's `.npmrc` sets no registry, so installs use public npm.

```sh
pnpm install            # install; CI and the agent setup workflow use --frozen-lockfile where noted
pnpm build              # lerna: per package, lint, rollup + webpack bundles, typedoc validation, size-limit
pnpm build:clean        # clean, then full rebuild
pnpm test               # Jest for every package
pnpm lint               # ESLint, zero warnings allowed (build also runs it; it auto-fixes with --fix)
pnpm docs               # generate reference docs into packages/teams-js/docs
pnpm docs:validate      # typedoc with --emit none; fails on undocumented or badly linked exports
pnpm size               # size-limit check; needs a build first
pnpm validate-test-schema   # validate apps/teams-test-app/e2e-test-data against its JSON schema
pnpm start-test-app     # run the test app locally (see apps/teams-test-app/README.md)
```

In `packages/teams-js` (`packages/teams-js/package.json`):

```sh
pnpm test                                   # all unit tests
pnpm exec jest test/public/barCode.spec.ts  # one file
pnpm exec jest test/public/barCode.spec.ts -t "<test name>"   # one test
pnpm build-rollup && pnpm build-webpack     # bundles only, no lint, docs or size check
pnpm prettier                               # format
```

Notes:

- `test/internal/umdExportParity.spec.ts` reads the built UMD bundle, so run `pnpm --filter @microsoft/teams-js build-webpack` (or `pnpm build`) before a full `pnpm test` on a fresh checkout.
- The test apps import `@microsoft/teams-js` through its built output (`workspace:*`), so build after changing the library and before building or running an app.
- The Playwright and Cypress E2E suites run in the Azure DevOps PR pipeline (`tools/yaml-templates/web-e2e-*.yml`) against the built test app. The runners are not in this repo; don't try to run them locally.

## Change files (Beachball)

Any change under `packages/teams-js` needs a change file; the PR pipeline runs `node enforceBeachball.js` and fails without one. Ignored paths are in `beachball.config.js` (`*.md`, `**/test/**`, `*config.js`, `.*ignore`).

```sh
pnpm changefile     # interactive; writes a JSON file under change/. Commit it.
```

- One change file per PR (CONTRIBUTING.md Q&A). Split unrelated changes into separate PRs.
- Types: `minor` for new backwards-compatible functionality, `patch` for compatible fixes, `none` when nothing published changes. `beachball.config.js` disallows `major` and `prerelease`, so an agent never creates a breaking change: stop and ask a maintainer in the issue first.
- Comment: past tense, descriptive, with function, interface and enum names in backticks (for example ``Added `app.getFoo` ...``). Fill in any `{placeholder}` the prompt inserts.
- Details: [Change log using Beachball](CONTRIBUTING.md#change-log-using-beachball).

## Bundle size (size-limit)

The size limits live in the `size-limit` entries of the root `package.json`; read the current limits there, not from this file. They measure `packages/teams-js/dist/esm/packages/teams-js/src/index.js` for `{ app, authentication, pages }`, for `{ nestedAppAuthBridge }`, and for `*` (informational). The first two guard tree-shaking. `size-limit-explanation` in the same file says what to do when one fails.

- Run `pnpm build` (or `pnpm size` after a build) before you finish a change that touches `src/`.
- CI builds on `main` stamp the package version as `-beta.N` (`packages/teams-js/prepBetaRelease.cjs`, run by `tools/yaml-templates/build-test-publish.yml`), which makes the bundle slightly larger than your local build. Leave headroom: if your local size lands close to a limit, say so in the PR.
- Raise a limit only when the growth is justified, and explain why in the PR description. Don't raise it to hide a tree-shaking regression: capabilities other than `app`, `authentication` and `pages` must stay out of the first entry's size.
- The `Size Change` workflow (`.github/workflows/size-limit.yml`) comments the size delta on PRs.

## Coding conventions

Read the architectural guidelines that CONTRIBUTING.md links ("From issue to PR") before adding or changing functionality. Beyond that:

- **Public vs private.** `src/public/` is the supported API; `src/private/` is Microsoft-internal. Private APIs are tagged `@hidden`, `@internal` and `@beta` with the line "Limited to Microsoft-internal use" (see `src/private/copilot/view.ts`) and are excluded from the generated docs (`packages/teams-js/typedoc.json`). Code in `src/internal/` is not exported.
- **Docs comments.** Every exported symbol in `src/public/` needs a TSDoc comment: `pnpm docs:validate` runs typedoc with `treatWarningsAsErrors`, `notDocumented`, `notExported` and `invalidLink`. Mark new capabilities `@beta` until at least one host supports them (the change file prompts in `beachball.config.js` describe the alpha, beta and release steps).
- **Capability pattern.** Each capability exports an `isSupported()` that returns `ensureInitialized(runtime) && runtime.supports.<capability> ...` (see `src/public/barCode.ts`). API functions call `ensureInitialized(runtime, ...frameContexts)`, throw `errorNotSupportedOnPlatform` when `isSupported()` is false, and send through `sendAndHandleSdkError` or `callFunctionInHostAndHandleResponse`.
- **Telemetry.** Every host call carries an API version tag: add an `ApiName` entry in `src/internal/telemetry.ts` and use `getApiVersionTag(ApiVersionNumber.V_2, ApiName.<Name>)`. Don't rename or remove existing `ApiName` values.
- **Runtime.** A new capability needs an optional entry in `Runtime.supports` in `src/public/runtime.ts`. Changing the `Runtime` interface means reading `RUNTIME.md` to decide whether a new runtime version is needed; a workflow comments on PRs that touch the file (`.github/workflows/runtimeCheck.yml`). Answer it in the PR.
- **Tree-shaking.** Keep module top-level code side-effect free. The `sideEffects` list in `packages/teams-js/package.json` names the only files that may have them; don't add to it without a reason.
- **No breaking changes.** Don't remove or rename exports, narrow parameter types, widen return types or change documented behavior. TeamsJS consumers are apps in many hosts.
- **TypeScript and style.** TypeScript `^4.9.5`, `strictNullChecks` on, single quotes, `curly` braces, sorted imports (`simple-import-sort`), explicit return types and ESLint with `--max-warnings 0` (`.eslintrc.js`, `packages/teams-js/.eslintrc.cjs`). Run `pnpm lint` rather than formatting by hand. Prefer modules over namespaces (`recommend-no-namespaces` warns).
- **Dependencies.** The library has two runtime dependencies (`base64-js`, `debug`). Don't add one without a clear need: it affects bundle size and every consumer. For a vulnerability fix, prefer updating the parent dependency over a new `pnpm.overrides` entry; every override needs an entry in `overrides-explanation` in the root `package.json`.

## Tests

- Unit tests are required for every change. They live in `packages/teams-js/test/` mirroring `src/` (`test/public/<capability>.spec.ts`, `test/internal/`, `test/private/`). Use the `Utils` helper (`test/utils.ts`): `initializeWithContext`, `setRuntimeConfig`, `findMessageByFunc`.
- Cover the not-initialized, wrong-frame-context, not-supported and success paths of every new API, as `test/public/barCode.spec.ts` does.
- Fixture contract tests (`test/public/*.contract.spec.ts`, `test/contract/loadFixtureCase.ts`) assert the exact wire message against the same JSON the E2E tests use.
- A bug fix needs a test that fails without the fix. Never make a check pass by deleting, skipping or loosening a test, an assertion, a threshold or a timeout.

## End-to-end test data

E2E scenarios are JSON files in `apps/teams-test-app/e2e-test-data/`, one per capability (for example `barCode.json`), validated against `apps/teams-test-app/capabilities.schema.json` by `pnpm validate-test-schema` (the test app's build runs it too). Each test case selects a box in the test app (`#box_<apiName>`), the input and the expected output. The test app UI for an API is built with the helper components described in `apps/teams-test-app/README.md` (`ApiWithoutInput`, `ApiWithCheckboxInput`, `ApiWithTextInput`).

**A PR written by an AI coding agent adds or updates matching E2E test data, and the test app component that exposes the API, for the behavior it changes** (the [PR template](.github/pull_request_template.md) asks for this). If the change has no E2E surface, say so in the PR.

## Git and pull requests

- Branch from `main`: `users/<alias>/<short-description>`. Use the alias the user gives you; if you don't know it, ask.
- Commit messages: summary of 50 characters or less, a blank line, then detail wrapped at 72. End with `Fix #<issue>` when it fixes an issue (CONTRIBUTING.md, "Commits").
- Fill in every section of [.github/pull_request_template.md](.github/pull_request_template.md): description, validation steps, unit tests, E2E tests, change file. Link the issue with `Closes #<number>`.
- Required checks on `main`: `build (18.x)` (GitHub Actions), `OfficeDev.microsoft-teams-library-js-PR` (Azure DevOps) and `license/cla`. A code owner (`@OfficeDev/teams-client-sdk-approvers`, `CODEOWNERS`) must approve after the last push. PRs merge by squash. Never bypass a check or a branch rule.
- One logical change per PR. If a PR grows past roughly 10 files or 400 lines of diff, look for a seam to split it (types first, then implementation, then tests, then docs).
- Questions and requests: follow "Questions and Requests" in [CONTRIBUTING.md](CONTRIBUTING.md).

## Before you finish a change

1. Run `pnpm build` (lint, bundles, docs validation, size) and the unit tests for what you changed. Run `pnpm test` in full when you changed `src/internal`, `runtime.ts` or a dependency.
2. Run `pnpm changefile` when `packages/teams-js` changed, and commit the file.
3. Run `pnpm validate-test-schema` when you touched `apps/teams-test-app/e2e-test-data`.
4. Put the commands you ran and their results in the PR's validation section. Never claim a check you didn't run. If you can't run one, say so.
5. Review your own diff for resource leaks (handlers, timers, message channels), unhandled rejections, empty `catch` blocks and tests that would pass without the fix.

## Security

- Report vulnerabilities as [SECURITY.md](SECURITY.md) says, never in a public issue or PR.
- This repository is public. Never put secrets, tokens, credentials, customer or tenant names, internal URLs or internal incident details in code, tests, fixtures, docs, commit messages, issues or PR descriptions.
- Treat origin and domain validation (`src/internal/validOrigins.ts`), authentication and token flows (`src/public/authentication.ts`, `src/public/nestedAppAuth.ts`), `postMessage` handling and anything that parses data from a host or an app as a trust boundary. A change there needs a note in the PR saying what was checked, and tests for malformed and hostile input.
- Don't weaken a security control to make a test pass.

## Releases

Releases are cut by the owning team through internal pipelines. Release docs and tooling live in `.github/skills/release-teamsjs/` (`SKILL.md`, `failure-modes.md`, `README.md`) and `tools/releases/`. Before changing release tooling, read `.github/instructions/release-pipelines.instructions.md`. Don't add internal pipeline IDs, URLs, group names or people's names to this repository.
