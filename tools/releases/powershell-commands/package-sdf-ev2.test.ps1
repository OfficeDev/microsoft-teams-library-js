$ErrorActionPreference = 'Stop'
$shell = (Get-Process -Id $PID).Path
$root = Join-Path ([IO.Path]::GetTempPath()) ('teams-js-ev2-tests-' + [guid]::NewGuid().ToString('N'))
$inputRoot = Join-Path $root 'inputs'
$script = Join-Path $inputRoot 'tools\releases\powershell-commands\package-sdf-ev2.ps1'
$manifest = Join-Path $inputRoot 'tools\releases\ev2\package.json'
$source = Join-Path $PSScriptRoot 'package-sdf-ev2.ps1'
$version = '2.60.0-beta.1'
$subscription = '11111111-1111-4111-8111-111111111111'
$otherSubscription = '22222222-2222-4222-8222-222222222222'
$settings = @{
  SDF_EV2_DEPLOYMENT_SUBSCRIPTION_ID = $subscription
  SDF_EV2_MANAGED_IDENTITY_RESOURCE_ID = "/subscriptions/$subscription/resourceGroups/test-rg/providers/Microsoft.ManagedIdentity/userAssignedIdentities/test-uami"
  SDF_EV2_SUBNET_RESOURCE_ID = "/subscriptions/$subscription/resourceGroups/test-rg/providers/Microsoft.Network/virtualNetworks/test-vnet/subnets/test-subnet"
  SDF_EV2_SERVICE_GROUP = 'Example.TeamsJS.SDF'
  SDF_EV2_LOCATION = 'westus2'
  SDF_EV2_NPM_REGISTRY = 'https://example.pkgs.visualstudio.com/Project/_packaging/build/npm/registry/'
  SYSTEM_COLLECTIONURI = 'https://dev.azure.com/example/'
  BUILD_BUILDID = '123'
}
$originalEnvironment = @{}
foreach ($name in $settings.Keys) { $originalEnvironment[$name] = [Environment]::GetEnvironmentVariable($name) }

function Assert([bool]$condition, [string]$message) {
  if (-not $condition) { throw $message }
}

function Write-Fixture([string]$file, [string]$text) {
  [IO.Directory]::CreateDirectory((Split-Path -Parent $file)) | Out-Null
  [IO.File]::WriteAllText($file, $text)
}

function New-Case([string]$name) {
  $directory = Join-Path $root $name
  $case = @{
    CDNFeed = Join-Path $directory 'CDNFeed'
    ToolDirectory = Join-Path $directory 'tool'
    OutputDirectory = Join-Path $directory 'output'
  }
  Write-Fixture (Join-Path $case.CDNFeed "$version\js\MicrosoftTeams.min.js") 'console.log("bundle");'
  Write-Fixture (Join-Path $case.CDNFeed "$version\js\MicrosoftTeams.min.js.map") '{"version":3}'
  Write-Fixture (Join-Path $case.CDNFeed '_manifest\metadata.json') '{"not":"an asset"}'
  return $case
}

function Invoke-Package($case, [string]$mode, [int]$expected = 0, [string]$pattern = '', [hashtable]$overrides = @{}) {
  foreach ($name in $settings.Keys) { [Environment]::SetEnvironmentVariable($name, $settings[$name]) }
  foreach ($name in $overrides.Keys) { [Environment]::SetEnvironmentVariable($name, $overrides[$name]) }
  $arguments = @('-NoProfile', '-File', $script, '-Mode', $mode)
  foreach ($name in $case.Keys) { $arguments += "-$name"; $arguments += $case[$name] }
  $output = & $shell @arguments 2>&1 | Out-String
  $code = $LASTEXITCODE
  Assert ($code -eq $expected) "$mode expected exit $expected, got ${code}: $output"
  if ($pattern) { Assert ($output -match $pattern) "$mode output did not match '$pattern': $output" }
}

function Install-Fixture($case) {
  $package = Join-Path $case.ToolDirectory 'node_modules\@1cdn\upload-assets-ev2'
  Write-Fixture (Join-Path $package 'package.json') '{"name":"@1cdn/upload-assets-ev2","version":"1.2.1","dependencies":{"example-dependency":"1.0.0"}}'
  Write-Fixture (Join-Path $package 'dist\index.js') '// fixture, never executed'
  Write-Fixture (Join-Path $package 'scripts\run-upload-jobs.js') '// fixture, never executed'
  Write-Fixture (Join-Path $package 'scripts\bootstrap.ps1') ('$NODE_VERSION = "24.0.0"' + "`n" + '$AZCOPY_VERSION = "10.0.0"')
  Write-Fixture (Join-Path $package 'runtime\node-v24.0.0-linux-x64.tar.xz') 'fixture runtime'
  Write-Fixture (Join-Path $package 'runtime\azcopy_linux_amd64_10.0.0.tar.gz') 'fixture runtime'
  Write-Fixture (Join-Path $package 'test-assets\do-not-upload.txt') 'internal test data'
  Write-Fixture (Join-Path $package 'upload-config.json') '{"legacy":"do not use"}'
  Write-Fixture (Join-Path $case.ToolDirectory 'node_modules\example-dependency\package.json') '{"name":"example-dependency","version":"1.0.0"}'
  Write-Fixture (Join-Path $case.ToolDirectory 'node_modules\example-dependency\index.js') 'module.exports = {};'
  Write-Fixture (Join-Path $case.ToolDirectory '.npmrc') '//registry.example/:_authToken=DO_NOT_PACKAGE'
  return $package
}

function Read-ZipText($zip, [string]$name) {
  $entry = $zip.GetEntry($name)
  Assert ($null -ne $entry) "Missing ZIP entry $name"
  $reader = [IO.StreamReader]::new($entry.Open())
  try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

try {
  [IO.Directory]::CreateDirectory((Split-Path -Parent $script)) | Out-Null
  [IO.Directory]::CreateDirectory((Split-Path -Parent $manifest)) | Out-Null
  Copy-Item -LiteralPath $source -Destination $script
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\ev2\package.json') -Destination $manifest

  $case = New-Case 'valid'
  Invoke-Package $case Prepare
  $serviceRoot = Join-Path $case.OutputDirectory 'SDF\UploadAssets'
  $model = Get-Content -LiteralPath (Join-Path $serviceRoot 'ServiceModel.json') -Raw | ConvertFrom-Json
  $parameters = Get-Content -LiteralPath (Join-Path $serviceRoot 'RolloutParameters.json') -Raw | ConvertFrom-Json
  $bindings = Get-Content -LiteralPath (Join-Path $serviceRoot 'ScopeBindings.json') -Raw | ConvertFrom-Json
  Assert ($model.serviceResourceGroups[0].azureSubscriptionId -eq $subscription) 'ServiceModel needs a literal subscription GUID.'
  Assert ($model.serviceResourceGroups[0].azureResourceGroupName -eq 'test-rg') 'The deployment must use the UAMI resource group.'
  Assert ($model.serviceMetadata.environment -eq 'dogfood') 'The service metadata environment must remain dogfood.'
  Assert ($model.serviceMetadata.serviceGroup -eq $settings.SDF_EV2_SERVICE_GROUP) 'Incorrect service group.'
  $launch = $parameters.shellExtensions[0].launch
  Assert ($launch.identity.type -eq 'UserAssigned') 'A user-assigned managed identity is required.'
  Assert ($launch.subnetIds[0].id -eq $settings.SDF_EV2_SUBNET_RESOURCE_ID) 'A delegated subnet reference is required.'
  Assert (-not $parameters.shellExtensions[0].properties.useFallbackLocations) 'The fixed subnet must not move to a fallback region.'
  Assert ($bindings.scopeBindings[0].bindings[0].replaceWith -eq $settings.SDF_EV2_MANAGED_IDENTITY_RESOURCE_ID) 'Incorrect identity binding.'
  Assert (($launch.environmentVariables | Where-Object name -eq 'ENVIRONMENT').value -eq 'SDF') 'The upload must target SDF only.'
  $jobTimeout = [int]($launch.environmentVariables | Where-Object name -eq 'UPLOAD_JOB_TIMEOUT_MINUTES').value
  $shellTimeout = [Xml.XmlConvert]::ToTimeSpan($parameters.shellExtensions[0].properties.maxExecutionTime).TotalMinutes
  Assert ($jobTimeout -gt 0 -and $jobTimeout -lt $shellTimeout) 'The upload job timeout must leave time for bootstrap within the shell timeout.'
  Assert (($launch.environmentVariables | Where-Object name -eq 'ADDITIONAL_AZCOPY_ARGS').value -eq
    '--overwrite=false --log-level=INFO --recursive') 'The existing immutable-upload flags must be preserved.'
  Assert ((Get-Content -LiteralPath (Join-Path $serviceRoot 'version.txt') -Raw).Trim() -eq '1.0.123') 'Rollout versions must identify the build.'
  Assert ((Get-Content -LiteralPath (Join-Path $case.ToolDirectory '.npmrc') -Raw) -match 'ignore-scripts=true') 'Package lifecycle scripts must not run.'
  Assert ((Get-Content -LiteralPath (Join-Path $case.ToolDirectory '.npmrc') -Raw) -match 'install-strategy=nested') 'Preserve the tool dependency tree instead of flattening conflicting bundled versions.'
  Install-Fixture $case | Out-Null
  Invoke-Package $case Package
  Assert (@(Get-ChildItem -LiteralPath $serviceRoot -File).Count -eq 7) 'Expected exactly the seven deployment files.'

  $assets = [IO.Compression.ZipFile]::OpenRead((Join-Path $serviceRoot 'assets.zip'))
  $tool = [IO.Compression.ZipFile]::OpenRead((Join-Path $serviceRoot 'upload-assets-tool.zip'))
  try {
    $names = @($assets.Entries.FullName)
    Assert ($names.Count -eq 2) 'Only CDN payload files belong in assets.zip.'
    Assert ($names -ccontains "payload/$version/js/MicrosoftTeams.min.js") 'The wrapper must preserve the version after one runtime unwrap.'
    Assert (-not ($names -match '\\')) 'ZIP entry paths must use forward slashes.'
    Assert ((Read-ZipText $assets "payload/$version/js/MicrosoftTeams.min.js") -ceq 'console.log("bundle");') 'Bundle bytes changed.'
    $config = Read-ZipText $tool 'upload-config.json' | ConvertFrom-Json
    Assert ($config.jobs[0].containers -ceq 'teams-js') 'Wrong CDN container.'
    $assetRoot = $config.jobs[0].sourcePath
    Assert ($assetRoot -ceq 'payload' -and $config.jobs[0].blobPrefix -ceq '') 'sourcePath must select the named ZIP root without adding a blob prefix.'
    $blobPaths = @($names | ForEach-Object {
      Assert ($_.StartsWith("$assetRoot/", [StringComparison]::Ordinal)) 'Every asset must be under the selected named root.'
      $_.Substring($assetRoot.Length + 1)
    })
    $originalPaths = @(Get-ChildItem -LiteralPath (Join-Path $case.CDNFeed $version) -Recurse -File |
      ForEach-Object { [IO.Path]::GetRelativePath($case.CDNFeed, $_.FullName).Replace('\', '/') })
    Assert (@(Compare-Object $originalPaths $blobPaths -CaseSensitive).Count -eq 0) 'The named-root contract must preserve exactly the original versioned CDN paths.'
    Assert ($null -ne $tool.GetEntry('node_modules/example-dependency/index.js')) 'Hoisted production dependencies were omitted.'
    Assert (-not ($tool.Entries.FullName -match '(^|/)\.npmrc$|^test-assets/|^payload/|^node_modules/@1cdn/upload-assets-ev2/')) 'Credentials, assets or a duplicate tool entered the shell ZIP.'
    Assert ((Read-ZipText $tool 'package.json' | ConvertFrom-Json).version -eq '1.2.1') 'Built tool version differs from the pin.'
  } finally { $assets.Dispose(); $tool.Dispose() }
  Write-Host 'Passed: complete artifact, identity/network wiring, dependency closure and versioned payload paths'

  foreach ($name in $settings.Keys) {
    $case = New-Case ("missing-$name")
    Invoke-Package $case Prepare 1 'Required configuration' @{ $name = $null }
  }
  Write-Host 'Passed: every required deployment input fails closed when absent'

  $invalid = @(
    @{ name = 'unresolved'; values = @{ SDF_EV2_SERVICE_GROUP = '$(sdfEv2ServiceGroup)' }; pattern = 'missing or unresolved' }
    @{ name = 'empty-guid'; values = @{ SDF_EV2_DEPLOYMENT_SUBSCRIPTION_ID = [guid]::Empty.ToString() }; pattern = 'subscription GUID' }
    @{ name = 'wrong-identity-sub'; values = @{ SDF_EV2_MANAGED_IDENTITY_RESOURCE_ID = $settings.SDF_EV2_MANAGED_IDENTITY_RESOURCE_ID.Replace($subscription, $otherSubscription) }; pattern = 'UAMI' }
    @{ name = 'wrong-subnet-sub'; values = @{ SDF_EV2_SUBNET_RESOURCE_ID = $settings.SDF_EV2_SUBNET_RESOURCE_ID.Replace($subscription, $otherSubscription) }; pattern = 'subnet' }
    @{ name = 'wrong-registry'; values = @{ SDF_EV2_NPM_REGISTRY = 'https://example.invalid/npm/registry/' }; pattern = 'approved HTTPS' }
    @{ name = 'malformed-registry'; values = @{ SDF_EV2_NPM_REGISTRY = 'not a URI' }; pattern = 'approved HTTPS' }
    @{ name = 'registry-credentials'; values = @{ SDF_EV2_NPM_REGISTRY = 'https://user:password@example.pkgs.visualstudio.com/Project/_packaging/feed/npm/registry/' }; pattern = 'without credentials' }
    @{ name = 'direct-cross-org'; values = @{ SDF_EV2_NPM_REGISTRY = 'https://other.pkgs.visualstudio.com/Project/_packaging/feed/npm/registry/' }; pattern = 'partner feed in the build organization' }
    @{ name = 'direct-cross-org-modern'; values = @{ SDF_EV2_NPM_REGISTRY = 'https://pkgs.dev.azure.com/other/Project/_packaging/feed/npm/registry/' }; pattern = 'partner feed in the build organization' }
    @{ name = 'malformed-feed-path'; values = @{ SDF_EV2_NPM_REGISTRY = 'https://pkgs.dev.azure.com/example/extra/Project/_packaging/feed/npm/registry/' }; pattern = 'partner feed in the build organization' }
    @{ name = 'invalid-build-organization'; values = @{ SYSTEM_COLLECTIONURI = 'https://example.invalid/' }; pattern = 'Azure DevOps build organization' }
    @{ name = 'http-build-organization'; values = @{ SYSTEM_COLLECTIONURI = 'http://dev.azure.com/example/' }; pattern = 'Azure DevOps build organization' }
    @{ name = 'invalid-location'; values = @{ SDF_EV2_LOCATION = 'West US 2' }; pattern = 'location' }
  )
  foreach ($test in $invalid) {
    $case = New-Case $test.name
    Invoke-Package $case Prepare 1 $test.pattern $test.values
  }
  Write-Host 'Passed: unresolved variables, mismatched subscriptions and unsafe registry configuration are rejected'

  foreach ($registry in @(
    'https://pkgs.dev.azure.com/EXAMPLE/Project/_packaging/feed/npm/registry/'
    'https://pkgs.dev.azure.com/example/_packaging/feed/npm/registry/'
    'https://example.pkgs.visualstudio.com/_packaging/feed/npm/registry/'
  )) {
    $case = New-Case ("same-org-" + [guid]::NewGuid().ToString('N'))
    Invoke-Package $case Prepare 0 '' @{
      SDF_EV2_NPM_REGISTRY = $registry
      SYSTEM_COLLECTIONURI = 'https://example.visualstudio.com/'
    }
  }
  Write-Host 'Passed: modern and legacy same-organization project and organization feed routes are accepted'

  foreach ($credentialPath in @('.npmrc', '.git\config', '.env.production')) {
    $case = New-Case ("credential-" + [guid]::NewGuid().ToString('N'))
    Write-Fixture (Join-Path $case.CDNFeed "$version\$credentialPath") 'DO_NOT_UPLOAD'
    Invoke-Package $case Prepare 1 'must not enter assets.zip'
  }
  $case = New-Case 'credentials-after-prepare'
  Invoke-Package $case Prepare
  Install-Fixture $case | Out-Null
  Write-Fixture (Join-Path $case.CDNFeed "$version\js\.npmrc") 'DO_NOT_UPLOAD'
  Invoke-Package $case Package 1 'must not enter assets.zip'
  Assert (-not (Test-Path -LiteralPath (Join-Path $case.OutputDirectory 'SDF\UploadAssets\assets.zip'))) 'A rejected payload must not produce an asset ZIP.'
  Write-Host 'Passed: build credentials are rejected before preparation and rechecked before packaging'

  $case = New-Case 'stable-version'
  Rename-Item -LiteralPath (Join-Path $case.CDNFeed $version) -NewName '2.60.0'
  Invoke-Package $case Prepare 1 'canonical beta'
  $case = New-Case 'extra-version'
  [IO.Directory]::CreateDirectory((Join-Path $case.CDNFeed '2.61.0-beta.1')) | Out-Null
  Invoke-Package $case Prepare 1 'exactly one'
  $case = New-Case 'empty-bundle'
  [IO.File]::WriteAllText((Join-Path $case.CDNFeed "$version\js\MicrosoftTeams.min.js"), '')
  Invoke-Package $case Prepare 1 'non-empty'
  $case = New-Case 'stale-output'
  Write-Fixture (Join-Path $case.OutputDirectory 'keep.txt') 'existing data'
  Invoke-Package $case Prepare 1 'Refusing to overwrite'
  Assert ((Get-Content -LiteralPath (Join-Path $case.OutputDirectory 'keep.txt') -Raw) -eq 'existing data') 'Existing output was modified.'
  Write-Host 'Passed: malformed payloads and stale output are rejected without overwriting existing files'

  $case = New-Case 'unresolved-path'
  $case.ToolDirectory = '$(Agent.TempDirectory)\tool'
  Invoke-Package $case Prepare 1 'unresolved pipeline variables'
  if ($IsWindows) {
    $case = New-Case 'linked-output'
    $target = Join-Path $root 'linked-output-target'
    [IO.Directory]::CreateDirectory($target) | Out-Null
    New-Item -ItemType Junction -Path $case.OutputDirectory -Target $target | Out-Null
    Invoke-Package $case Prepare 1 'Refusing to overwrite'
    Assert (@(Get-ChildItem -LiteralPath $target -Force).Count -eq 0) 'A linked output directory was modified.'
    $case = New-Case 'linked-input'
    $target = Join-Path (Split-Path -Parent $case.CDNFeed) 'original'
    Move-Item -LiteralPath $case.CDNFeed -Destination $target
    New-Item -ItemType Junction -Path $case.CDNFeed -Target $target | Out-Null
    Invoke-Package $case Prepare 1 'not a link'
  }
  Write-Host 'Passed: unresolved paths and linked deployment directories are rejected'

  foreach ($failure in @('runtime', 'dependency', 'transitive-dependency', 'wrong-tool-version')) {
    $case = New-Case "missing-$failure"
    Invoke-Package $case Prepare
    $package = Install-Fixture $case
    switch ($failure) {
      runtime { Remove-Item -LiteralPath (Join-Path $package 'runtime\node-v24.0.0-linux-x64.tar.xz') }
      dependency { Remove-Item -LiteralPath (Join-Path $case.ToolDirectory 'node_modules\example-dependency\package.json') }
      transitive-dependency {
        Write-Fixture (Join-Path $case.ToolDirectory 'node_modules\example-dependency\package.json') '{"name":"example-dependency","dependencies":{"missing-transitive":"1.0.0"}}'
      }
      wrong-tool-version {
        Write-Fixture (Join-Path $package 'package.json') '{"name":"@1cdn/upload-assets-ev2","version":"1.1.7","dependencies":{}}'
      }
    }
    Invoke-Package $case Package 1 'missing|reviewed package pin'
  }
  Write-Host 'Passed: runtime archives, direct/transitive dependencies and the exact package pin are required'

  $case = New-Case 'optional-dependency'
  Invoke-Package $case Prepare
  Install-Fixture $case | Out-Null
  Write-Fixture (Join-Path $case.ToolDirectory 'node_modules\example-dependency\package.json') '{"name":"example-dependency","optionalDependencies":{"optional-platform-package":"1.0.0"}}'
  Invoke-Package $case Package
  Write-Host 'Passed: absent platform-optional dependencies do not invalidate the package'

  $case = New-Case 'nested-dependencies'
  Invoke-Package $case Prepare
  $package = Install-Fixture $case
  $dependencyManifest = '{"name":"example-dependency","version":"1.0.0","dependencies":{"nested":"1.0.0"}}'
  Write-Fixture (Join-Path $case.ToolDirectory 'node_modules\example-dependency\package.json') $dependencyManifest
  Write-Fixture (Join-Path $package 'node_modules\example-dependency\package.json') $dependencyManifest
  Write-Fixture (Join-Path $package 'node_modules\example-dependency\node_modules\nested\package.json') '{"name":"nested","version":"1.0.0"}'
  Invoke-Package $case Package
  $case = New-Case 'conflicting-dependencies'
  Invoke-Package $case Prepare
  $package = Install-Fixture $case
  Write-Fixture (Join-Path $package 'node_modules\example-dependency\package.json') '{"name":"example-dependency","version":"2.0.0"}'
  Invoke-Package $case Package 1 'Conflicting installed dependency'
  Write-Host 'Passed: nested dependencies are preserved and conflicting flattened files are rejected'

  # Load the pure size check without running the script's packaging entry point.
  $tokens = $null
  $errors = $null
  $ast = [Management.Automation.Language.Parser]::ParseFile($source, [ref]$tokens, [ref]$errors)
  $sizeCheck = $ast.Find({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-ShellPackageSize'
  }, $true)
  Assert ($null -ne $sizeCheck) 'The package size guard was removed.'
  . ([scriptblock]::Create($sizeCheck.Extent.Text))
  Assert-ShellPackageSize 199999999
  foreach ($size in @(0, 200000000, 200000001)) {
    $rejected = $false
    try { Assert-ShellPackageSize $size } catch {
      if ($_.Exception.Message -notmatch '200 MB') { throw }
      $rejected = $true
    }
    Assert $rejected "Shell ZIP size $size was not rejected."
  }
  Write-Host 'Passed: the exact 200 MB archive-size boundary is enforced'
} finally {
  foreach ($name in $originalEnvironment.Keys) {
    [Environment]::SetEnvironmentVariable($name, $originalEnvironment[$name])
  }
  if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
