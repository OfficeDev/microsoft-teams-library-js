# TeamsJS release failure modes

Each entry gives the symptom you see, the cause, and the fix. Recovery steps that write anything are still
[⛔ gates](./SKILL.md#-confirmation-gates).

## Diagnosis loop

1. **Is it published?** Run the Prod step 9 checks (or the step 2 "is the version free" checks) before anything else.
   The registry and the CDN are the truth; a run status is not.
2. **Which task failed?** Open the run's timeline and read per-task results, not the run status.
3. **Why?** Read the failing task's log. Describe the symptom in your own words; never paste raw pipeline logs into a
   public PR or issue, because they carry tokens, request IDs and internal identities.

## Pipeline outcomes

### A successful Prod or SDF run ends "failed" at "View Published Package URLs"

- **Symptom:** since March 2026 every Prod run ends failed (one was canceled at the same step), even though the npm
  publish and the CDN upload succeeded; earlier runs ended succeeded or partially succeeded. SDF runs have failed at
  the same step too. "View Published Package URLs" is the only red task.
- **Cause:** the script that step runs reads a stale artifact path.
- **Fix:** none needed for the release. Check that the ESRP npm publish and the 1CDN upload
  succeeded, verify as in Prod step 9 (or SDF step 5), and carry on. Any other red task is a real failure. Fixed by
  [#3187](https://github.com/OfficeDev/microsoft-teams-library-js/pull/3187) in CI builds made after it merged: the
  step runs the script from the selected CI build's `scripts` artifact, not from the queued branch. For Prod that is
  the build of a release branch cut after the fix; for SDF, a `main` build after it. With an older build the step
  also prints an SDF CDN link on Prod runs, so do not mistake it for the Prod URL.
- **Not to confuse with:** a successful DDL run, which normally ends "partially succeeded".

### Prod published with the wrong npm tag

- **Symptom:** after a Prod run, `latest` still points at the previous version and the new version carries `beta`.
- **Cause:** a typo in the release YAML once named the Prod publish task "tag beta" and published with that tag.
- **Fix:** before queuing, `check pipeline-config` on the release branch confirms the npm task in
  `tools/releases/prod-release.yml` says `tag latest` with `productstate: 'Latest'`. If it already happened, raise it
  with the maintainers; moving a dist-tag is a separate, approved npm operation, never a republish.

### The Prod run used the wrong CI build

- **Symptom:** the pipeline published the previous release's content, or the CDN folder has an unexpected version.
- **Cause:** the pipeline artifact defaulted to an older CI run of the same branch. Every release branch has a run
  from the branch push and one from the prep PR merge, and a reused branch can carry a run with old content.
- **Fix:** always set the artifact explicitly to the run from the prep PR merge, and check its `CDNFeed` folder name
  equals the version before queuing (Prod step 6; `check artifact` fails on any other folder).

### The Prod validation stage fails

- **Symptom:** the Prod run fails in its first stage, "Validate the pinned CI build", and no Lockbox request is
  raised. The stage log's error line says which check failed.
- **Cause:** one of these:
  - The wrong CI build is pinned: it was built from another branch or commit than the run was queued from, its
    `CDNFeed` version folder differs from the branch's `packages/teams-js/package.json`, it holds more than one
    version folder, its `NPMFeed` package is another name or version, or its bundle does not hash to the branch's
    SRI.
  - The run was not queued from `release/<x.y.z>` for the build's version.
  - The branch's version carriers disagree on the version or the SRI.
  - The release YAML on the branch failed its checks, or the branch predates `check-release.js`.
- **Fix:** nothing was published and no approval was asked for. For a wrong build or branch, queue again from
  `release/<x.y.z>` with the artifact set explicitly to the CI run from the prep PR merge (Prod step 6). For
  disagreeing carriers, fix the release branch through a PR into it, wait for its CI run, and queue again with that
  run. For a missing script or failing YAML, update the release branch from `main`, with any fix merged there first.
  Do not skip the stage to get past it.

### The SDL scan fails before the Prod Lockbox request

- **Symptom:** the Prod run fails in its "SDLSources" stage, which runs alongside "Validate the pinned CI build", and
  no Lockbox request is raised.
- **Cause:** the validation job checks out the release branch, so the pipeline template scans that source (CredScan,
  PoliCheck, ESLint and others) and blocks on a finding. The release branch's own CI run scans the same commit, so a
  finding here usually means a scanner or rule changed since that run.
- **Fix:** nothing was published and no approval was asked for. Compare with the SDL result of the release branch's
  CI run, fix the finding through a PR into `main` and the release branch, and queue again. Do not skip or suppress
  the scan to get past it.

### The Lockbox request cannot be approved by the release approvers

- **Symptom:** approvers say the request is not theirs, or it never appears for them.
- **Cause:** the request targets another service team.
- **Fix:** check the target in the request before asking. Fix the pipeline configuration through a reviewed PR
  rather than asking another team to approve.

### Expected noise

- Runs from branches that still use `EsrpRelease@10` warn that the ESRP release task runs on an end-of-life Node
  version or "will be blocked in future releases". Those branches can fail as in the next entry.

### The SDF artifact retention (ARROW) task fails on an end-of-life Node runtime

- **Symptom:** the SDF "Publish to npm" stage fails at the artifact retention task, before publishing, because the agent
  refuses end-of-life Node 16 task runtimes.
- **Cause:** `AssetRetention` versions 3-5 run on Node 16. SDF runs the task itself because non-production release jobs
  get no template-injected ARROW step. Queue-time variable overrides are not allowed, so the agent setting cannot be
  switched off for one run.
- **Fix:** `main` uses `AssetRetention@6`, which runs on Node 20. If you see this failure, the queued branch predates that
  change: carry it into the release branch through a reviewed PR.

### The ESRP npm publish fails on an end-of-life Node runtime

- **Symptom:** the "Publish to npm" stage fails at the ESRP release task, before anything publishes, with "No compatible
  Node.js version available for host execution" for a Node 16 handler.
- **Cause:** `EsrpRelease` versions up to 10 run on Node 16, and the pipeline's pool agents no longer carry a Node 16
  runner. The npm publish moved to that pool in
  [#3219](https://github.com/OfficeDev/microsoft-teams-library-js/pull/3219); it used to run in a job that had one.
  The error suggests setting `AGENT_RESTRICT_EOL_NODE_VERSIONS=false`, but that is already the agent's default and does
  not add the missing runner.
- **Fix:** `main` uses `EsrpRelease@13`, which runs on Node 20 and takes the same inputs. If you see this failure, the
  queued branch predates that change: carry it into the release branch through a reviewed PR. Nothing was published,
  but the 1CDN upload in the Lockbox stage may already have run; check the CDN (Prod step 9) before queuing again.

### A pipeline fix merged to `main` is not in effect for the release

- **Cause:** the release pipelines read their YAML from the branch you queue, `release/<x.y.z>`.
- **Fix:** cut the release branch after the fix merges, or bring the fix into the release branch through a reviewed
  PR. Do not edit a release branch that has already deployed.
- **Timing:** even a YAML-only PR takes about an hour to go green, because the PR pipeline's web Playwright shards and
  Android end-to-end plans are the long poles. Merging to `main` and then carrying the fix into the release branch
  pushes Prod back by at least an hour and a half, so land pipeline fixes before release day.

### The Lockbox request waits for hours

- **Cause:** approval needs a second eligible person; the requester cannot approve their own request. Most Prod waits
  are under 10 minutes, but some have taken 6 to 8 hours and one more than a day, usually when the ask went to a
  channel nobody was watching.
- **Fix:** queue Prod by early afternoon, name an approver and a backup from the owning team beforehand, and post the
  request ID and run link in the owning team's chat, pinging them directly. Once the first manual approval is given,
  later Lockbox requests in the same run are approved automatically.

### The run fails at "Lockbox Approval Request" because the requester is not eligible

- **Symptom:** the Lockbox stage fails with `IneligibleDeploymentUserException` ("requestor is not eligible to deploy"),
  followed by `FailureInWaitForLockboxTaskException` in deployment preparation. This is the most common first-run
  failure in the release history, for Prod and DDL alike.
- **Cause:** the person who queued the run has no active deploy eligibility; it lapses after about 30 days unused.
- **Fix:** nothing was published, so it is safe to queue again once someone with active eligibility does it. Prevent
  it by confirming, or re-requesting, eligibility at least one business day before the release.

### You cannot request or approve Lockbox

- **Symptom:** you are missing from the Lockbox request's recipients, or the approval tool says you are not eligible.
- **Cause:** eligibility lapses after about 30 days without use (a warning arrives a few days before). Owning-team
  members also need to be in the release approver group the runbook names.
- **Fix:** renew eligibility through the access portal the internal runbook names before release day, from a managed
  device if the runbook requires it. Ask an eligible owning-team member to queue or approve meanwhile.

### The scheduled SDF beta was skipped, failed its check, or ran when you expected a skip

- **Symptom:** a Wednesday run of the SDF pipeline ended without a Lockbox request and with a "Skipping the weekly
  beta" warning, or its first stage failed, or it raised a Lockbox request in a week you expected a skip.
- **Cause:** scheduled runs decide in their first stage with `tools/releases/sdf-beta-schedule.js`, taken from the CI
  build's `scripts` artifact. They skip in a Prod week (the Monday-Sunday UTC week with the first Wednesday of the
  month), for a build that is a beta of a released version (its README links a Prod CDN version at least as new, which
  is normal after a Prod release until a change file bumps the version), for the same or an older CI build than the
  one behind the last published beta, for a beta version that is not newer than the highest beta published in the last 50 runs, and while another run of the pipeline is in progress. The warning names the
  reason. The stage fails rather than guess when the build is not from `main`, has no beta version, has no released
  version in its README, lacks its CI run ID or commit or its own build ID, or predates the script; when Azure DevOps does not answer
  within 30 seconds; when a published run's npm pack log does not name its version; or when, with no other reason to skip, there is no published beta in the last 50 runs. The
  Prod-week rule follows the calendar, not the actual release date.
- **Fix:** a correct skip needs nothing more; re-running it gives the same answer. If a beta is needed anyway, or the
  check failed, queue the pipeline manually with the intended build (SKILL.md, SDF beta); manual runs are never
  skipped. If a run reached Lockbox in a week that should have been skipped, reject the request; nothing publishes
  before approval. A scheduled run that is due to publish fails its own Lockbox request; see the next entry.

### A scheduled SDF run fails its Lockbox request

- **Symptom:** a Wednesday run of the SDF pipeline passes its first stage and then fails at "Lockbox Approval
  Request" after several retries. The error names M365 gating's answer for the CI build: no policy ran because the
  repository is a GitHub repository, and the task could not find its `metadata`. Nothing was published.
- **Cause:** M365 release gating runs extra auto-trigger policies on a run that a schedule or a trigger started, and
  one of them (`autotrigger-artifacts-pr-validation`) needs pull request evidence for the CI build. M365 gating
  doesn't collect that evidence for repositories on github.com, so the policy fails and Lockbox refuses the request
  ("Auto-trigger policy autotrigger-artifacts-pr-validation failed ... GithubRepoFound_AssociatedBuild"). The 1ES
  release gating docs say these policies run only for auto-triggered runs.
- **Fix:** first do SDF steps 2 and 3 for the run's CI build: a stage rerun reuses the run's earlier skip decision, so
  the live `beta-version` check must pass before either recovery path. Then rerun the failed "Lockbox
  Approval/Deployment" stage of the same run, as someone with active deploy eligibility. The 1ES docs give that as the
  mitigation: a stage rerun by a person isn't auto-triggered, so the auto-trigger policies don't run, and the person
  who reran it becomes the requester. Queuing a manual run with the same build also works; it did for the Nov 25 and
  Dec 16 betas.

### The SDF build fails in EV2 configuration or packaging

- **Cause:** required protected deployment settings are absent or inconsistent, the approved package feed cannot
  restore the pinned upload runtime, the runtime/dependency archives are incomplete, or the shell ZIP exceeds the
  supported size. A pre-migration CI build also lacks `_expressv2` and `SdfEv2Inputs`.
- **Fix:** follow SKILL.md's SDF EV2 setup and cutover section and the internal runbook. Confirm the service-owned
  deployment subscription, existing UAMI, delegated subnet/NAT, EV2 registration, and approved feed access. Do not
  substitute the CDN storage subscription, enable `continueOnError`, remove the size/dependency checks, or restore
  custom credential extraction. Select a fresh successful official `main` build after the fix.
  The runtime pin is exactly `1.2.1`; restore it from a partner feed in the build's organization using
  `npmAuthenticate@0`, not a direct cross-organization registry. For a first-use `E404`, have the feed owner confirm
  the approved upstream and source-view sharing, and Collaborator-or-higher access for the actual build identity.
  Feed Reader can consume saved versions but cannot fetch a new version from upstream. An `ETARGET` needs confirmation
  that the exact pin is available, not a fallback to `latest`. Keep private feed configuration in the internal runbook.
  The asset ZIP must have the named `payload/` root matching `sourcePath: "payload"`; otherwise uploaded URLs can
  gain or lose a directory. Reject build credentials in assets rather than filtering them silently.

### The SDF package is valid but manual EV2 migration acceptance is incomplete

- **Cause:** JSON schemas and synthetic packaging tests do not verify deployed NAT, regional-mode UAMI configuration,
  least-privilege RBAC, EV2 registration, official build policy compliance, or ESRP code signing. The current YAML
  has no build-time ESRP signing integration. Official artifact publication, an SBOM, and `EsrpRelease@13` npm
  distribution are not substitutes.
- **Fix:** keep the cutover blocked and follow SKILL.md's manual-requirement and code-signing sections. Obtain the
  approved signing account/connection, per-format profile/operation, certificate configuration and trust/coverage
  verification before adding signing steps. Include the service-owned PowerShell and Node code consumed from
  `SdfEv2Inputs` and `scripts`, supplier evidence for the sealed runtime, and an approved disposition for immutable SDK
  bytes. Do not select sample credentials/profiles, accept unsigned or changed inputs, or label mocked verifier
  responses as real signing. A partial verifier that breaks the shared official producer is not a completed signing
  integration. Confirm the official non-production EV2 Test deployment scope separately; neither `TARGET_REGION` nor
  a fixed deployment location proves regional identity configuration. Never broaden UAMI roles to Owner, User Access
  Administrator, or Contributor at resource-group/subscription scope to get past a deployment failure.

### EV2 succeeds but SDF stops before publishing to npm

- **Cause:** a missing 1CDN container can be reported by the runtime as a warning/skip, or the expected CDN bytes are
  absent, different, or temporarily unreachable. The explicit CDN verification blocks npm in all those cases.
- **Fix:** inspect the EV2 rollout's upload results and actual CDN content. Check the existing container and UAMI
  grants through the internal process; do not assume a green rollout proves that every upload happened. Once the
  selected build's bundle is verified at the SDF CDN, retry only the failed npm stage with approval, then perform the
  normal end-to-end publication checks. Do not disable the verification step.

## Branches and versions

### Stale release branch

- **Symptom:** `release/<x.y.z>` already exists from an abandoned attempt, for example a prep PR closed unmerged.
- **Constraints:** downstream internal test pipelines look the branch up by its exact name, so you cannot use another
  name. The repository ruleset blocks deleting `release/*`; only an organization admin can.
- **Fix, preferred:** ask an organization admin to delete it, then cut it fresh from the source commit. Rulesets now
  block deleting and force-pushing `release/*`; older instructions that toggle "Allow deletions" in branch protection
  no longer apply, and repository admins cannot get around it, only organization admins.
- **Fix, if an admin is not available in time:** reuse it. Bring it up to the source commit through a reviewed PR into
  `release/<x.y.z>`, then continue with the prep PR. Squash merging keeps the later merge-back clean. Agree this with
  the release owner first; never force-push the branch.

### `main` moved during the release and the merge-back conflicts

- **Cause:** expected when PRs merge mid-release.
- **Fix:** merge back through `<alias>/cleanup_release_<x.y.z>` cut from the release branch, with `main` merged into
  it (Prod step 10). Never force-push `main` or change the deployed release branch.

### The merge-back re-adds change files the release consumed

- **Symptom:** after merging `main` into the cleanup branch, `change/` again holds files whose comments already appear
  in the new CHANGELOG section. It happened on the 2.59.0 merge-back.
- **Cause:** with a reused release branch, `main` gained those change files after the release branch's base, and the
  prep PR consumed them. Relative to the merge base the release side never touched them, so the merge keeps `main`'s
  copies.
- **Fix:** delete them in the cleanup branch before opening the PR. Left in place, the next release lists those
  entries again. Afterwards `check consumed-changes --version <x.y.z> --prep-commit <prep PR squash commit>` must
  pass: no file under `change/` was deleted by the prep commit. A change file whose comment only repeats a released
  entry is inconclusive (exit 3): keep it if it is a new change, delete it if it is the released change re-added under
  another name. Other changes `main` gained after the cut are expected.

### A fix must ship on an older release line (hotfix)

- **Constraint:** the Prod pipeline always publishes with the npm `latest` tag (`productstate: 'Latest'`), and steps
  9-10 then expect `latest` and GitHub Latest. Releasing an older line through it would move `latest` backwards, away
  from the newest version. Past patch releases were each the newest version, so this has not happened yet.
- **Fix:** an older-line hotfix is a maintainer decision outside this skill: it needs a publish path that does not
  tag `latest`, and its GitHub release is not marked Latest. Stop before queuing and raise it with the maintainers.
  Once it is published, bring the fix to `main` through an intermediate branch, as above.

### The 1CDN upload fails after npm succeeded

- **Symptom:** the ESRP npm publish is green and the 1CDN task is red. It has happened on three releases, all from
  release branches that ran the npm publish before the 1CDN upload in one job.
- **Why not re-run:** npm cannot publish an existing version again, so a plain re-run fails at the npm task before it
  reaches the CDN, and the CDN upload never overwrites.
- **Fix:** do not retry blindly; check what reached the CDN first (Prod step 9). Agree a CDN-only recovery with the
  maintainers; one past release recovered with a reviewed run from a separate retry branch. Contact the CDN team
  through the channel in the internal runbook with the run and the failing task, described in your own words.

### The 1CDN upload succeeded but the npm publish failed or did not run

- **Symptom:** the Lockbox stage's 1CDN upload is green, and the "Publish to npm" stage is red or skipped. Release
  branches with the separate "Publish to npm" stage upload to the CDN first.
- **Why not re-run the whole run:** the CDN upload never overwrites. Legacy uploads can fail before reaching npm;
  the migrated SDF EV2 runtime can skip existing blobs, but their contents must still match the selected build.
  Repeating deployment is unnecessary when only the npm stage needs recovery.
- **Fix:** check what reached npm and the CDN first (Prod step 9, or SDF step 5). If npm does not have the version,
  re-run only the failed "Publish to npm" stage of the same run, with approval; it depends only on the Lockbox stage,
  which already succeeded.

### The npm publish task fails with "return code 1"

- **Cause:** often transient; on two releases a later run published.
- **Fix:** before re-running, check whether the version already exists on npm (Prod step 9). If it does, the publish
  went through; if not, re-run the publish with approval (on the stage layout, only the failed "Publish to npm"
  stage).

### A tag or GitHub release points at a commit without the bump

- **Cause:** the release was created before the prep PR merged.
- **Fix:** do not move a published tag. Deleting a GitHub release leaves tag `v<x.y.z>` in place, and a release
  recreated with that tag reuses its old commit. If nothing has been published, stop for a maintainer decision that
  covers both the pre-release and the unshipped tag; removing them is a **⛔ Gate 4** write, and the release is
  recreated at the verified commit (Prod steps 5 and 7) only after the tag is gone. If the version has been
  published, raise it with the maintainers before changing anything.

### `beachball check` or the bump rejects a change type

- **Cause:** `beachball.config.js` disallows `major` and `prerelease`, and beachball rejects those files before
  bumping; it does not silently demote them. Other prerelease-style types can still produce versions such as
  `3.0.0-0`.
- **Fix:** a major or prerelease version is a maintainer decision with explicit, reviewed intent. It is out of scope
  for this skill. Do not relax the config inside a release.

### The version looks free but publishing fails as a duplicate, or looks unpublished when it is live

- **Cause:** a lookup that failed was read as "not found", or a corporate npm proxy or public mirror answered instead
  of the public registry. Proxies and mirrors can lag: on the 2.59.0 release day the corporate proxy still showed
  `latest` 2.58.0 and no 2.59.0 more than 25 minutes after the publish, while jsDelivr and unpkg showed 2.59.0 within
  about 10 minutes. npmjs.com web pages refuse automated requests, so check them in a browser.
- **Fix:** a proxy or mirror can confirm that a version is present, never that it is absent or that a dist-tag is
  current. Prove a version free only from `registry.npmjs.org`, from another network if needed, and treat any lookup
  error, timeout or unexpected status as inconclusive; `check-version`, `published` and `beta-version` exit 3 for
  these. Never re-queue a publish because a proxy lacks the version. The CDN upload never overwrites, so an existing
  CDN folder also blocks a version.

## Build and tooling

### `preRelease.js` fails

- **"beachball is not recognized":** run `pnpm install` first.
- **The manifest is not found:** the build inside the script failed. Fix the build; there is no integrity hash
  without it.
- **File not found on macOS or Linux:** the script is `preRelease.js` with a capital R.
- Use Node 18, as CI does.

### The CI bundle does not match the carrier SRI

- **Cause:** the CI build was produced from different source than the local bump, or the build is not deterministic.
- **Fix:** stop. Do not queue Prod. Rebuild from the merged release branch and compare again; if it still differs,
  investigate before releasing, because a wrong SRI breaks every page that pins it.

### npm or the CDN shows the version on one side only

- **Cause:** half published, for example the npm publish succeeded and the CDN upload failed.
- **Fix:** do not promote the GitHub release or announce. Finish the missing side through the pipeline with approval,
  then repeat the Prod step 9 checks.

## Valid domains

### The live valid-domains list does not change after a DDL run

- **Symptom:** the DDL upload task succeeded, but
  `https://res.cdn.office.net/teams-js/validDomains/json/validDomains.json` still serves the old list, and its
  `Last-Modified` header predates the run.
- **Cause:** the file's path has no version and the CDN caches it for a year, so the edge keeps serving the previous
  copy after the upload. This is expected after every DDL run, not an exception.
- **Fix:** request a CDN cache purge right after the run (DDL steps 3-4), then compare again on `res.cdn.office.net`.
  A "submitted" purge request may still not have run: one with a long reason failed without any error or email. If
  the list is still stale about 45 minutes later, ask the CDN team through the support contact in the internal runbook
  whether the request was picked up. Do not re-run the DDL to refresh the cache, and do not change the SDK's fallback
  list to work around it. A cache-busting query string does not get past the edge cache, so it is not proof either
  way.

### New origins merged and released, but hosts still reject them

- **Cause:** once the SDK has fetched the live list from the CDN it validates against that list, not the list bundled
  in the npm package. A Prod release alone does not make new origins valid; only a DDL run that reaches the edge does.
- **Fix:** run the DDL and purge the CDN cache for the merged `validDomains.json`, then check the live list.
