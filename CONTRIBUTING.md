# How to Contribute

**How we ship.** Open an issue that says what you need and why, or go straight to a pull request for a small fix. A member of the team reviews it, the required checks run, and a code owner approves and merges it. Changes merged to `main` normally ship in a weekly beta and then the monthly release.

**Access.** Anyone can open issues and pull requests. Microsoft employees should get write access ([Access for Microsoft employees](#access-for-microsoft-employees)) and work from a branch in this repo, because pull requests from forks can't run all the required checks on their own ([Pull requests from forks](#pull-requests-from-forks)).

## Questions and Requests

- **Everyone:** open a [GitHub issue](https://github.com/OfficeDev/microsoft-teams-library-js/issues) for bugs, questions and feature requests.
- **Microsoft employees:** post questions, feature requests and contribution proposals in the [MetaOS Hub SDK and TeamsJS](https://teams.microsoft.com/l/channel/19%3a542c41bd1cf447ba9de5149a52842f2a%40thread.tacv2/MetaOS%2520Hub%2520SDK%2520and%2520TeamsJS?groupId=1e1913ee-1d2b-4655-bcc3-dbfe7dc3c55e&tenantId=72f988bf-86f1-41af-91ab-2d7cd011db47) channel in Microsoft Teams. The link opens only for Microsoft accounts. Asking there rather than in a group chat or 1:1 means everyone can see the answer.
- **What to include:** what you need and why, its priority (P1: blocks your release date, P2: needed this quarter, P3: nice to have), the date you need it by, and a contact. We reply within 1 business day and triage requests weekly.
- **Security vulnerabilities:** follow [SECURITY.md](SECURITY.md), never a public issue.

## Access for Microsoft employees

Write access comes from the [Teams Client SDK Contributors](https://github.com/orgs/OfficeDev/teams/teams-client-sdk-contributors) team. To join it:

1. **Use a standard GitHub.com account**, not an EMU account. EMU accounts can't join OfficeDev.
2. **Link it to Microsoft** at [repos.opensource.microsoft.com/link](https://repos.opensource.microsoft.com/link).
3. **Join OfficeDev** at [repos.opensource.microsoft.com/orgs/OfficeDev/join](https://repos.opensource.microsoft.com/orgs/OfficeDev/join).
4. **Request the team** at [repos.opensource.microsoft.com/orgs/OfficeDev/teams/teams-client-sdk-contributors/join](https://repos.opensource.microsoft.com/orgs/OfficeDev/teams/teams-client-sdk-contributors/join), with a one-line reason. A team maintainer approves it. If nothing happens within 2 working days, ask in the MetaOS Hub SDK and TeamsJS channel.

If the GitHub team page shows you a 404, use the portal links above instead.

## From issue to PR

1. **Open an issue** unless it's a trivial change. Say what's wrong or what you need, why, and what done looks like. Before starting a feature or a substantial change, discuss it in the issue so it fits the product roadmap.
2. **Read the [architectural guidelines](https://github.com/OfficeDev/microsoft-teams-library-js/wiki/Library-Architecture)** before adding or changing functionality in the teams-js library.
3. **Write the PR** and link the issue with `Closes #<number>`.

**Manual path.** A trivial fix or small change needs no issue: open a PR with green checks and a code-owner approval.

## Your PR

1. **Clone** this repository. Use Node 18 or later and pnpm 9.15.9 or later.
2. **Build and test:** `pnpm install`, `pnpm build` and `pnpm test` from the repo root (see the [README](README.md#building-this-project)).
3. **Add a change file:** run `pnpm changefile` from the repo root and commit what it creates. The pipeline checks fail without one when `packages/teams-js` changes; see [Change log using Beachball](#change-log-using-beachball).
4. **Push a branch** named `users/<alias>/<short-description>` and open the PR against `main`. Fill in the [PR template](.github/pull_request_template.md), including how you tested it.
5. **Security review.** If your change might need a security review, say so in the PR. Microsoft employees own getting it through their team's security process and adding the evidence to the PR; external contributors, ask a maintainer. Start early: a review found late blocks your PR and can block a release.

### Pull requests from forks

If you don't have write access, [fork](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks) the repo, push a branch to your fork and [open a pull request from it](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/creating-a-pull-request-from-a-fork). What happens next:

- **GitHub Actions** (build, unit tests, CodeQL) can wait until a maintainer approves the runs.
- **The Azure DevOps check** (`OfficeDev.microsoft-teams-library-js-PR`) doesn't run on forks. Microsoft's build policy doesn't run unreviewed fork code on internal build infrastructure, and the pipeline needs internal resources. After reviewing the whole diff, a maintainer runs it on your exact commit from a branch in this repo, and the result shows on your PR.
- **Every new push** (including Update branch) needs the checks run again and resets approvals, so batch your changes and say when the PR is ready.

Microsoft employees: get write access ([above](#access-for-microsoft-employees)) and use a branch in this repo instead.

### Commits

Please format commit messages as follows (based on this [excellent post](http://tbaggery.com/2008/04/19/a-note-about-git-commit-messages.html)):

```console
Summarize change in 50 characters or less

Provide more detail after the first line. Leave one blank line below the
summary and wrap all lines at 72 characters or less.

If the change fixes an issue, leave another blank line after the final
paragraph and indicate which issue is fixed in the specific format
below.

Fix #42
```

Also do your best to factor commits appropriately, i.e not too large with unrelated
things in the same commit, and not too small with the same small change applied N
times in N different commits. If there was some accidental reformatting or whitespace
changes during the course of your commits, please rebase them away before submitting
the PR.

## Checks, review and merge

- **Required checks on `main`:** `build (18.x)` (GitHub Actions), `OfficeDev.microsoft-teams-library-js-PR` (Azure DevOps) and `license/cla`.
- **Review:** approval from a code owner (`@OfficeDev/teams-client-sdk-approvers`), given after the last push.
- **Up to date:** the branch must be up to date with `main` before it merges. Updating it counts as a push, so it needs the checks and approval again.
- **Merge:** PRs merge by squash.

## After merge

- **Weekly beta:** the SDF beta publishes the latest `main` build to npm `beta` on Wednesdays at 18:00 UTC. It's skipped in the week of a production release, and when there's nothing new to publish.
- **Monthly release:** production releases go out on the first Wednesday of the month to npm `latest` and the production CDN.
- **Change log:** your change file becomes the [CHANGELOG](./packages/teams-js/CHANGELOG.md) entry for the next release.

## Change log using Beachball

[Beachball](https://microsoft.github.io/beachball/) is a semantic version bumper that also has an automated tool to ask contributors to log changes in a simple CLI manner.

The TeamsJS Client library contains a [Change Log](./packages/teams-js/CHANGELOG.md) for substantial changes in the `<root>/packages/teams-js` directory. If you make any changes to the `<root>/packages/teams-js` directory (you can see the exception files and directories in [beachball.config.js](./beachball.config.js)), you must run `pnpm changefile` from the monorepo root to generate change files.

Beachball generates JSON change files based on a few simple answers from you:

- Change type: this can be one of four types: Major, Minor, Patch, and None. In addition to the descriptions provided in the prompt, the following can help guide which type to choose:

  - Major - when you make incompatible API changes,
  - Minor - when you add functionality in a backwards compatible manner,
  - Patch - when you make backwards compatible bug fixes
  - None - when the change does not affect the published package in any way.

- Describe changes: Type your own message or choose one of the commit messages. Try to make it descriptive - it will help you if you need to locate the change file later.
  - Please use past tense (e.g., "Added comments to \`app.initialize\`")
  - Enclose function/interface/enum/etc. names in backticks

And that's it! As easy as hitting 'enter' twice. Commit the change file it creates. All you have to do is run `pnpm changefile` in the monorepo root to do the above change file generation as the last step in your branch to make sure your PR is ready for review. Our pipelines will check to see if you generated a change file and will fail if you forgot. If they do, please create the change file as per the steps listed and update the content accordingly.

## Contributor License

You must sign a [Contributor License Agreement](https://cla.microsoft.com/) before submitting your pull request. To complete the Contributor License Agreement (CLA), you will need to submit a request via the [form](https://cla.microsoft.com/) and then electronically sign the CLA when you receive the email containing the link to the document. You need to sign the CLA only once to cover submission to any Microsoft OSS project.

---

This project has adopted the [Microsoft Open Source Code of Conduct](https://opensource.microsoft.com/codeofconduct/). For more information see the [Code of Conduct FAQ](https://opensource.microsoft.com/codeofconduct/faq/) or contact [opencode@microsoft.com](mailto:opencode@microsoft.com) with any additional questions or comments.

## Q & A

### Q. Can I have more than one change file in one PR?

Each PR will not be able to have more than one change file. (e.g. A bug fix and a minor change should go through separate PRs.)

### Q. I made new changes during my PR after I already generated the change file/I made a mistake while generating the change file! How can I edit it?

You can manually edit the change file- it's actually just a JSON file. Locate your change file under the [change](./change) directory. If you're having trouble finding your change file, try searching the directory in your IDE for your change description or going through your branch's commit history for the change file you had committed.
