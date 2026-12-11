const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const build = fs.readFileSync(path.join(__dirname, 'build-release.yml'), 'utf8').replace(/\r\n/g, '\n');
const steps = fs
  .readFileSync(path.join(__dirname, '..', 'yaml-templates', 'package-cdn-ev2.yml'), 'utf8')
  .replace(/\r\n/g, '\n');
const branchGuard =
  "and(succeeded(), or(eq(variables['Build.SourceBranch'], 'refs/heads/main'), startsWith(variables['Build.SourceBranch'], 'refs/heads/release/')), ne(variables['Build.Reason'], 'PullRequest'))";

function job(name) {
  const marker = `          - job: ${name}\n`;
  const start = build.indexOf(marker);
  assert.notEqual(start, -1, `Missing ${name}`);
  const next = build.indexOf('          - job: ', start + marker.length);
  return build.slice(start, next < 0 ? undefined : next);
}

describe('official EV2 artifact production', () => {
  for (const [name, target, input, output] of [
    ['OneCDN_EV2_Package', '$(cdnEv2Target)', 'CDNFeed', '_expressv2'],
    ['OneCDN_EV2_DDL_Package', 'DDL', 'validDomains', '_expressv2_ddl'],
  ]) {
    it(`${name} consumes only the intended artifact and cannot package PR or feature builds`, () => {
      const text = job(name);
      assert.equal(/^ {12}condition: (.+)$/m.exec(text)?.[1], branchGuard);
      assert.match(text, /^ {12}dependsOn: Build$/m);
      assert.ok(text.includes('template: tools/yaml-templates/package-cdn-ev2.yml@self'));
      assert.ok(text.includes(`target: ${target}\n`));
      assert.ok(text.includes(`assetsArtifact: ${input}\n`));
      assert.ok(text.includes(`outputArtifact: ${output}\n`));
      assert.ok(text.includes(`artifactName: '${output}'`) || text.includes(`artifactName: ${output}\n`));
      assert.doesNotMatch(text, /continueOnError:\s*true/i);
    });
  }

  it('selects the SDK environment from the source branch, with a readonly target', () => {
    const text = job('OneCDN_EV2_Package');
    assert.match(text, /name: cdnEv2Target\s+readonly: true/);
    assert.ok(
      text.includes("${{ if eq(variables['Build.SourceBranch'], 'refs/heads/main') }}:\n                  value: SDF"),
    );
    assert.ok(text.includes('${{ else }}:\n                  value: Prod'));
  });

  it('keeps DDL configuration production-only', () => {
    const text = job('OneCDN_EV2_DDL_Package');
    for (const field of [
      'DEPLOYMENT_SUBSCRIPTION_ID',
      'MANAGED_IDENTITY_RESOURCE_ID',
      'SUBNET_RESOURCE_ID',
      'SERVICE_GROUP',
      'LOCATION',
      'NPM_REGISTRY',
    ]) {
      assert.ok(text.includes(`PROD_EV2_${field}:`));
    }
    assert.doesNotMatch(text, /SDF_EV2_/);
  });

  it('runs shared packaging only from tracked inputs and isolates each output workspace', () => {
    assert.match(steps, /checkout: none/);
    assert.match(steps, /artifact: CdnEv2Inputs/);
    assert.ok(
      steps.includes('$(Pipeline.Workspace)/CdnEv2Inputs/tools/releases/powershell-commands/package-cdn-ev2.ps1'),
    );
    assert.ok(steps.includes('$(Agent.TempDirectory)/teams-js-${{ parameters.outputArtifact }}'));
    assert.match(steps, /env:\n {6}\$\{\{ insert \}\}: \$\{\{ parameters.settings \}\}/);
    assert.match(steps, /^ {6}SYSTEM_COLLECTIONURI: \$\(System.CollectionUri\)$/m);
    assert.doesNotMatch(steps, /targetType:\s*inline|Build\.SourcesDirectory|continueOnError:\s*true/i);
  });
});
