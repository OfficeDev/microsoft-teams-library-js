param (
  [ValidateSet('sdf', 'prod')][string]$Environment,
  [string]$CDNFeed
)

$ErrorActionPreference = 'Stop'

function Fail([string]$message) {
  Write-Host "##vso[task.logissue type=error]$message"
  exit 1
}

if (-not $Environment) { Fail 'A CDN verification environment is required.' }
$Environment = $Environment.ToLowerInvariant()
if (-not $CDNFeed -or -not (Test-Path -LiteralPath $CDNFeed -PathType Container)) {
  Fail 'The selected CI build has no CDNFeed artifact.'
}
if ((Get-Item -LiteralPath $CDNFeed).Attributes -band [IO.FileAttributes]::ReparsePoint) {
  Fail 'CDNFeed must be a regular artifact directory, not a link.'
}
$versions = @(Get-ChildItem -LiteralPath $CDNFeed -Force | Where-Object Name -ne '_manifest')
$number = '(?:0|[1-9][0-9]*)'
$pattern = if ($Environment -eq 'sdf') { "^$number\.$number\.$number-beta\.$number$" } else { "^$number\.$number\.$number$" }
if ($versions.Count -ne 1 -or -not $versions[0].PSIsContainer -or
    ($versions[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $versions[0].Name -cnotmatch $pattern) {
  $kind = if ($Environment -eq 'sdf') { 'SDF beta' } else { 'production stable' }
  Fail "CDNFeed must contain exactly one canonical $kind version."
}
$bundle = Join-Path $versions[0].FullName 'js\MicrosoftTeams.min.js'
$check = Join-Path $PSScriptRoot '..\..\..\.github\skills\release-teamsjs\check-release.js'
if (-not (Test-Path -LiteralPath $bundle -PathType Leaf) -or
    -not (Test-Path -LiteralPath $check -PathType Leaf)) {
  Fail 'The CI build is missing the CDN bundle or its release checker. Select a fresh build.'
}
foreach ($file in @((Split-Path -Parent $bundle), $bundle)) {
  if ((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    Fail 'The CDN bundle must come from regular artifact files, not links.'
  }
}
node $check cdn --version $versions[0].Name --environment $Environment --file $bundle
if ($LASTEXITCODE -ne 0) {
  Fail "$Environment CDN content is missing, different, or unverifiable. npm publication is blocked; inspect the EV2 rollout."
}
