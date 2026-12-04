$ErrorActionPreference = 'Stop'
$shell = (Get-Process -Id $PID).Path
$root = Join-Path ([IO.Path]::GetTempPath()) ('teams-js-cdn-tests-' + [guid]::NewGuid().ToString('N'))
$source = Join-Path $PSScriptRoot 'verify-cdn.ps1'
$version = '2.60.0-beta.1'
$oldCapture = $env:SDF_VERIFY_TEST_CAPTURE
$oldExit = $env:SDF_VERIFY_TEST_EXIT

function Write-Fixture([string]$file, [string]$text) {
  [IO.Directory]::CreateDirectory((Split-Path -Parent $file)) | Out-Null
  [IO.File]::WriteAllText($file, $text)
}

function New-Case([string]$name, [string]$payloadVersion = $version) {
  $directory = Join-Path $root $name
  $case = @{
    script = Join-Path $directory 'inputs\tools\releases\powershell-commands\verify-cdn.ps1'
    checker = Join-Path $directory 'inputs\.github\skills\release-teamsjs\check-release.js'
    cdn = Join-Path $directory 'CDNFeed'
    capture = Join-Path $directory 'arguments.json'
  }
  [IO.Directory]::CreateDirectory((Split-Path -Parent $case.script)) | Out-Null
  Copy-Item -LiteralPath $source -Destination $case.script
  Write-Fixture $case.checker @'
const fs = require('node:fs');
fs.writeFileSync(process.env.SDF_VERIFY_TEST_CAPTURE, JSON.stringify(process.argv.slice(2)));
process.exitCode = Number(process.env.SDF_VERIFY_TEST_EXIT || 0);
'@
  Write-Fixture (Join-Path $case.cdn "$payloadVersion\js\MicrosoftTeams.min.js") 'console.log("bundle");'
  Write-Fixture (Join-Path $case.cdn '_manifest\metadata.json') '{}'
  return $case
}

function Invoke-Verification($case, [int]$expected, [int]$checkerExit = 0, [string]$pattern = '', [string]$environment = 'sdf') {
  $env:SDF_VERIFY_TEST_CAPTURE = $case.capture
  $env:SDF_VERIFY_TEST_EXIT = [string]$checkerExit
  $output = & $shell -NoProfile -File $case.script -Environment $environment -CDNFeed $case.cdn 2>&1 | Out-String
  if ($LASTEXITCODE -ne $expected) {
    throw "Expected exit $expected, got ${LASTEXITCODE}: $output"
  }
  if ($pattern -and $output -notmatch $pattern) { throw "Expected '$pattern': $output" }
}

try {
  $case = New-Case 'valid'
  Invoke-Verification $case 0
  $arguments = @(Get-Content -LiteralPath $case.capture -Raw | ConvertFrom-Json)
  $expected = @('cdn', '--version', $version, '--environment', 'sdf', '--file',
    (Join-Path $case.cdn "$version\js\MicrosoftTeams.min.js"))
  if (($arguments -join "`n") -cne ($expected -join "`n")) {
    throw "The verification did not use the selected SDF artifact: $($arguments -join ' ')"
  }
  Write-Host 'Passed: verification uses the downloaded checker and selected SDF bundle'

  $case = New-Case 'prod' '2.60.0'
  Invoke-Verification $case 0 -environment prod
  $arguments = @(Get-Content -LiteralPath $case.capture -Raw | ConvertFrom-Json)
  $expected = @('cdn', '--version', '2.60.0', '--environment', 'prod', '--file',
    (Join-Path $case.cdn '2.60.0\js\MicrosoftTeams.min.js'))
  if (($arguments -join "`n") -cne ($expected -join "`n")) { throw 'Production verification used the wrong artifact or environment.' }
  $case = New-Case 'prod-beta'
  Invoke-Verification $case 1 -pattern 'canonical production stable' -environment prod
  foreach ($code in @(1, 2, 3)) {
    $case = New-Case "prod-checker-exit-$code" '2.60.0'
    Invoke-Verification $case 1 $code 'npm publication is blocked' -environment prod
  }
  Write-Host 'Passed: production verification requires a stable version and blocks npm on every non-passing result'

  foreach ($code in @(1, 2, 3)) {
    $case = New-Case "checker-exit-$code"
    Invoke-Verification $case 1 $code 'npm publication is blocked'
  }
  Write-Host 'Passed: failed, invalid and inconclusive CDN checks all block npm publication'

  $case = New-Case 'missing-artifact'
  $case.cdn = Join-Path $root 'does-not-exist'
  Invoke-Verification $case 1 0 'no CDNFeed'
  $case = New-Case 'stable-version'
  Rename-Item -LiteralPath (Join-Path $case.cdn $version) -NewName '2.60.0'
  Invoke-Verification $case 1 0 'canonical SDF beta'
  $case = New-Case 'extra-version'
  [IO.Directory]::CreateDirectory((Join-Path $case.cdn '2.61.0-beta.1')) | Out-Null
  Invoke-Verification $case 1 0 'exactly one'
  $case = New-Case 'missing-checker'
  Remove-Item -LiteralPath $case.checker
  Invoke-Verification $case 1 0 'missing the CDN bundle or its release checker'
  $case = New-Case 'missing-bundle'
  Remove-Item -LiteralPath (Join-Path $case.cdn "$version\js\MicrosoftTeams.min.js")
  Invoke-Verification $case 1 0 'missing the CDN bundle or its release checker'
  Write-Host 'Passed: missing artifacts/checkers and invalid versions are rejected before publishing'
  if ($IsWindows) {
    $case = New-Case 'linked-input'
    $target = Join-Path (Split-Path -Parent $case.cdn) 'original'
    Move-Item -LiteralPath $case.cdn -Destination $target
    New-Item -ItemType Junction -Path $case.cdn -Target $target | Out-Null
    Invoke-Verification $case 1 0 'not a link'
    Write-Host 'Passed: verification refuses a linked artifact directory'
  }
} finally {
  $env:SDF_VERIFY_TEST_CAPTURE = $oldCapture
  $env:SDF_VERIFY_TEST_EXIT = $oldExit
  if (Test-Path -LiteralPath $root) { Remove-Item -LiteralPath $root -Recurse -Force }
}
