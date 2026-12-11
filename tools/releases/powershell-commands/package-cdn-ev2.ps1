param (
  [ValidateSet('Prepare', 'Package')][string]$Mode,
  [ValidateSet('SDF', 'Prod', 'DDL')][string]$Target,
  [string]$AssetsDirectory,
  [string]$ToolDirectory,
  [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Require-Value([string]$name) {
  $value = [Environment]::GetEnvironmentVariable($name)
  if ([string]::IsNullOrWhiteSpace($value) -or $value.Contains('$(') -or $value -match '[\r\n]') {
    throw "Required configuration $name is missing or unresolved. Configure the official build before packaging."
  }
  return $value
}

function Read-Json([string]$file) {
  return Get-Content -LiteralPath $file -Raw | ConvertFrom-Json -AsHashtable
}

function Write-Json([string]$file, $value) {
  [IO.File]::WriteAllText($file, ($value | ConvertTo-Json -Depth 30) + "`n", [Text.UTF8Encoding]::new($false))
}

function Get-RegularFiles([string]$root) {
  $directory = Get-Item -LiteralPath $root
  if (-not $directory.PSIsContainer -or ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Expected a regular directory: $root"
  }
  $pending = [Collections.Generic.Stack[string]]::new()
  $pending.Push($directory.FullName)
  while ($pending.Count -gt 0) {
    foreach ($item in Get-ChildItem -LiteralPath $pending.Pop() -Force) {
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Links are not accepted in deployment inputs: $($item.FullName)"
      }
      if ($item.PSIsContainer) {
        $pending.Push($item.FullName)
      } else {
        $item
      }
    }
  }
}

function Get-PayloadInfo {
  $root = Get-Item -LiteralPath $AssetsDirectory
  if (-not $root.PSIsContainer -or ($root.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'CDNFeed must be a regular artifact directory, not a link.'
  }
  $entries = @(Get-ChildItem -LiteralPath $AssetsDirectory -Force | Where-Object Name -ne '_manifest')
  if ($entries.Count -ne 1 -or -not $entries[0].PSIsContainer) {
    throw 'The CDN artifact must contain exactly one payload directory, apart from _manifest.'
  }
  $files = @(Get-RegularFiles $entries[0].FullName)
  foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($entries[0].FullName, $file.FullName).Replace('\', '/')
    if ($relative -match '(^|/)(\.npmrc|\.git|\.env(?:\.[^/]+)?)(/|$)') {
      throw 'CDN payload contains build configuration or credentials that must not enter assets.zip.'
    }
  }
  if ($Target -eq 'DDL') {
    $domainsFile = Join-Path $AssetsDirectory 'json\validDomains.json'
    if ($entries[0].Name -cne 'json' -or $files.Count -ne 1 -or
        $files[0].FullName -cne $domainsFile -or $files[0].Length -eq 0) {
      throw 'The validDomains artifact must contain only its non-empty json\validDomains.json payload.'
    }
    $domains = Read-Json $domainsFile
    if ($domains -isnot [Collections.IDictionary] -or -not $domains.Contains('validOrigins') -or
        $domains.validOrigins -isnot [array] -or
        @($domains.validOrigins | Where-Object { $_ -isnot [string] }).Count -gt 0) {
      throw 'The validDomains payload must contain a validOrigins array of strings.'
    }
    return @{ description = 'valid-domains'; root = $entries[0].FullName; archivePrefix = 'payload/validDomains/' }
  }
  $number = '(?:0|[1-9][0-9]*)'
  $pattern = if ($Target -eq 'SDF') { "^$number\.$number\.$number-beta\.$number$" } else { "^$number\.$number\.$number$" }
  if ($entries[0].Name -cnotmatch $pattern) {
    $kind = if ($Target -eq 'SDF') { 'beta' } else { 'stable' }
    throw "$Target EV2 packaging requires a canonical $kind version from the matching official CI build."
  }
  $bundle = Join-Path $entries[0].FullName 'js\MicrosoftTeams.min.js'
  if (-not ($files | Where-Object FullName -CEQ $bundle) -or (Get-Item -LiteralPath $bundle).Length -eq 0) {
    throw 'CDNFeed is missing its non-empty js\MicrosoftTeams.min.js bundle.'
  }
  return @{ description = $entries[0].Name; root = $entries[0].FullName; archivePrefix = 'payload/' }
}

function New-EmptyDirectory([string]$directory) {
  if (Test-Path -LiteralPath $directory) {
    if (-not (Test-Path -LiteralPath $directory -PathType Container) -or
        ((Get-Item -LiteralPath $directory).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        @(Get-ChildItem -LiteralPath $directory -Force).Count -gt 0) {
      throw "Refusing to overwrite an existing packaging directory: $directory"
    }
  }
  [IO.Directory]::CreateDirectory($directory) | Out-Null
}

function Write-Zip([string]$file, [Collections.Generic.SortedDictionary[string,string]]$entries) {
  $stream = [IO.File]::Open($file, [IO.FileMode]::CreateNew)
  $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create)
  try {
    foreach ($name in $entries.Keys) {
      $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
      $inputStream = [IO.File]::OpenRead($entries[$name])
      $outputStream = $entry.Open()
      try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose(); $inputStream.Dispose() }
    }
  } finally {
    $zip.Dispose()
    $stream.Dispose()
  }
}

function Add-ZipFile($entries, [string]$name, [string]$file) {
  if ($entries.ContainsKey($name)) {
    if ((Get-FileHash -LiteralPath $entries[$name] -Algorithm SHA256).Hash -ne
        (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) {
      throw "Conflicting installed dependency files at $name; cannot safely flatten the runtime."
    }
  } else {
    $entries.Add($name, $file)
  }
}

function Assert-ShellPackageSize([long]$length) {
  if ($length -lt 1 -or $length -ge 200000000) {
    throw 'The upload-tool ZIP must be non-empty and smaller than the EV2 200 MB shell-package limit.'
  }
}

function Assert-ProductionDependencies($files) {
  $pending = [Collections.Generic.Queue[string]]::new()
  $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  $pending.Enqueue('package.json')
  while ($pending.Count -gt 0) {
    $manifestPath = $pending.Dequeue()
    if (-not $seen.Add($manifestPath)) { continue }
    $package = Read-Json $files[$manifestPath]
    $dependencies = @{}
    if ($package.ContainsKey('dependencies')) {
      foreach ($name in $package.dependencies.Keys) { $dependencies[$name] = $false }
    }
    if ($package.ContainsKey('optionalDependencies')) {
      foreach ($name in $package.optionalDependencies.Keys) { $dependencies[$name] = $true }
    }
    if ($package.ContainsKey('peerDependencies')) {
      foreach ($name in $package.peerDependencies.Keys) {
        $optional = $package.ContainsKey('peerDependenciesMeta') -and
          $package.peerDependenciesMeta.ContainsKey($name) -and
          $package.peerDependenciesMeta[$name].ContainsKey('optional') -and
          $package.peerDependenciesMeta[$name].optional
        if (-not $optional -or -not $dependencies.ContainsKey($name)) { $dependencies[$name] = [bool]$optional }
      }
    }
    foreach ($name in $dependencies.Keys) {
      $directory = if ($manifestPath.Contains('/')) {
        $manifestPath.Substring(0, $manifestPath.LastIndexOf('/'))
      } else { '' }
      $resolved = $null
      while ($true) {
        if ($directory -ne 'node_modules' -and -not $directory.EndsWith('/node_modules', [StringComparison]::Ordinal)) {
          $prefix = if ($directory) { "$directory/" } else { '' }
          $candidate = "${prefix}node_modules/$name/package.json"
          if ($files.ContainsKey($candidate)) { $resolved = $candidate; break }
        }
        if (-not $directory) { break }
        $directory = if ($directory.Contains('/')) { $directory.Substring(0, $directory.LastIndexOf('/')) } else { '' }
      }
      if ($resolved) {
        $pending.Enqueue($resolved)
      } elseif (-not $dependencies[$name]) {
        throw "The packaged runtime is missing production dependency $name required by $manifestPath."
      }
    }
  }
}

try {
  if (-not $Mode -or -not $Target -or -not $AssetsDirectory -or -not $ToolDirectory -or -not $OutputDirectory) {
    throw 'Mode, Target, AssetsDirectory, ToolDirectory and OutputDirectory are required.'
  }
  $Target = switch ($Target.ToUpperInvariant()) {
    'SDF' { 'SDF' }
    'PROD' { 'Prod' }
    'DDL' { 'DDL' }
  }
  $environment = if ($Target -eq 'SDF') { 'SDF' } else { 'Prod' }
  if (@($AssetsDirectory, $ToolDirectory, $OutputDirectory) | Where-Object { $_.Contains('$(') }) {
    throw 'Packaging paths contain unresolved pipeline variables.'
  }
  $AssetsDirectory = [IO.Path]::GetFullPath($AssetsDirectory)
  $ToolDirectory = [IO.Path]::GetFullPath($ToolDirectory)
  $OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
  $roots = @($AssetsDirectory, $ToolDirectory, $OutputDirectory)
  for ($left = 0; $left -lt $roots.Count; $left++) {
    for ($right = 0; $right -lt $roots.Count; $right++) {
      if ($left -ne $right -and
          ($roots[$left].Equals($roots[$right], [StringComparison]::OrdinalIgnoreCase) -or
           $roots[$left].StartsWith($roots[$right].TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar,
             [StringComparison]::OrdinalIgnoreCase))) {
        throw 'AssetsDirectory, ToolDirectory and OutputDirectory must be separate, non-overlapping directories.'
      }
    }
  }
  $payload = Get-PayloadInfo
  $manifestFile = Join-Path $PSScriptRoot '..\ev2\package.json'
  $manifest = Read-Json $manifestFile
  $toolVersion = $manifest.dependencies['@1cdn/upload-assets-ev2']
  if ($manifest.private -isnot [bool] -or -not $manifest.private -or
      $toolVersion -cnotmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$') {
    throw 'The EV2 upload tool must be private and pinned to one exact stable package version.'
  }
  $servicePath = if ($Target -eq 'DDL') { 'Prod\UploadValidDomains' } else { "$Target\UploadAssets" }
  $serviceRoot = Join-Path $OutputDirectory $servicePath
  $deploymentName = "teams-js-$($Target.ToLowerInvariant())-upload"
  $resourceName = if ($Target -eq 'DDL') { 'deploy-valid-domains' } else { 'deploy-upload-assets' }

  if ($Mode -eq 'Prepare') {
    $prefix = "$($environment.ToUpperInvariant())_EV2"
    $subscription = Require-Value "${prefix}_DEPLOYMENT_SUBSCRIPTION_ID"
    $identity = Require-Value "${prefix}_MANAGED_IDENTITY_RESOURCE_ID"
    $subnet = Require-Value "${prefix}_SUBNET_RESOURCE_ID"
    $serviceGroup = Require-Value "${prefix}_SERVICE_GROUP"
    $location = Require-Value "${prefix}_LOCATION"
    $registry = Require-Value "${prefix}_NPM_REGISTRY"
    $collection = Require-Value 'SYSTEM_COLLECTIONURI'
    $buildId = Require-Value 'BUILD_BUILDID'
    $guid = [guid]::Empty
    if (-not [guid]::TryParseExact($subscription, 'D', [ref]$guid) -or $guid -eq [guid]::Empty) {
      throw "${prefix}_DEPLOYMENT_SUBSCRIPTION_ID must be a non-empty subscription GUID."
    }
    $identityMatch = [regex]::Match($identity,
      '^/subscriptions/([0-9a-fA-F-]{36})/resourceGroups/([\w().-]{1,90})/providers/Microsoft.ManagedIdentity/userAssignedIdentities/([\w-]{1,128})$',
      [Text.RegularExpressions.RegexOptions]::IgnoreCase)
    if (-not $identityMatch.Success -or $identityMatch.Groups[1].Value -ne $subscription) {
      throw 'The UAMI must be a full managed-identity resource ID in the EV2 deployment subscription.'
    }
    $subnetMatch = [regex]::Match($subnet,
      '^/subscriptions/([0-9a-fA-F-]{36})/resourceGroups/[\w().-]{1,90}/providers/Microsoft.Network/virtualNetworks/[\w.-]+/subnets/[\w.-]+$',
      [Text.RegularExpressions.RegexOptions]::IgnoreCase)
    if (-not $subnetMatch.Success -or $subnetMatch.Groups[1].Value -ne $subscription) {
      throw 'The delegated subnet with NAT gateway must be in the EV2 deployment subscription.'
    }
    if ($serviceGroup -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$' -or
        $location -cnotmatch '^[a-z][a-z0-9]+$' -or $buildId -notmatch '^[1-9][0-9]*$') {
      throw 'The EV2 service group, Azure location or build ID is invalid.'
    }
    $collectionUri = $null
    $organization = $null
    if ([uri]::TryCreate($collection, [UriKind]::Absolute, [ref]$collectionUri) -and
        $collectionUri.Scheme -eq 'https' -and $collectionUri.Port -eq 443 -and
        -not $collectionUri.UserInfo -and -not $collectionUri.Query -and -not $collectionUri.Fragment) {
      if ($collectionUri.Host -eq 'dev.azure.com' -and
          $collectionUri.AbsolutePath -match '^/([a-zA-Z0-9-]+)/$') {
        $organization = $Matches[1]
      } elseif ($collectionUri.Host -match '^([a-zA-Z0-9-]+)\.visualstudio\.com$' -and
          $collectionUri.AbsolutePath -eq '/') {
        $organization = $Matches[1]
      }
    }
    if (-not $organization) {
      throw 'SYSTEM_COLLECTIONURI must identify the HTTPS Azure DevOps build organization.'
    }
    $registryUri = $null
    if (-not [uri]::TryCreate($registry, [UriKind]::Absolute, [ref]$registryUri) -or
        $registryUri.Scheme -ne 'https' -or
        $registryUri.Port -ne 443 -or $registryUri.UserInfo -or $registryUri.Query -or $registryUri.Fragment -or
        ($registryUri.Host -ne 'pkgs.dev.azure.com' -and
         $registryUri.Host -notmatch '^[a-zA-Z0-9-]+\.pkgs\.visualstudio\.com$') -or
        $registryUri.AbsolutePath -notmatch '/_packaging/[^/]+/npm/registry/$') {
      throw "${prefix}_NPM_REGISTRY must be an approved HTTPS Azure Artifacts npm registry without credentials."
    }
    $feedOrganization = $null
    if ($registryUri.Host -eq 'pkgs.dev.azure.com' -and
        $registryUri.AbsolutePath -match '^/([a-zA-Z0-9-]+)/(?:[^/]+/)?_packaging/[^/]+/npm/registry/$') {
      $feedOrganization = $Matches[1]
    } elseif ($registryUri.Host -match '^([a-zA-Z0-9-]+)\.pkgs\.visualstudio\.com$' -and
        $registryUri.AbsolutePath -match '^/(?:[^/]+/)?_packaging/[^/]+/npm/registry/$') {
      $feedOrganization = $registryUri.Host.Split('.')[0]
    }
    if (-not $feedOrganization -or $feedOrganization -ne $organization) {
      throw 'The upload runtime must restore from a partner feed in the build organization with the approved 1CDN upstream, not a direct cross-organization registry.'
    }
    New-EmptyDirectory $ToolDirectory
    New-EmptyDirectory $OutputDirectory
    [IO.Directory]::CreateDirectory($serviceRoot) | Out-Null
    Copy-Item -LiteralPath $manifestFile -Destination (Join-Path $ToolDirectory 'package.json')
    # Keep consumer dependencies beside the tool's bundled versions rather than flattening conflicting versions.
    $npmConfiguration = @(
      "registry=$registry"
      'always-auth=true'
      'custom-host-suffix=pkgs.visualstudio.com'
      'ignore-scripts=true'
      'omit=dev'
      'install-strategy=nested'
      'audit=false'
      'fund=false'
      'update-notifier=false'
    ) -join "`n"
    [IO.File]::WriteAllText((Join-Path $ToolDirectory '.npmrc'),
      "$npmConfiguration`n",
      [Text.UTF8Encoding]::new($false))

    Write-Json (Join-Path $serviceRoot 'ServiceModel.json') ([ordered]@{
      '$schema' = 'https://ev2schema.azure.net/schemas/2020-01-01/serviceModel.json'
      contentVersion = '0.0.0.1'
      serviceMetadata = @{
        serviceGroup = $serviceGroup
        environment = $(if ($Target -eq 'SDF') { 'dogfood' } else { 'prod' })
      }
      serviceResourceGroupDefinitions = @(@{
        name = $deploymentName
        serviceResourceDefinitions = @(@{
          name = 'upload-assets-tool'
          composedOf = @{ extension = @{
            rolloutParametersPath = 'RolloutParameters.json'
            shell = @(@{ name = 'uploadAssets'; type = 'shell'; properties = @{
              imageName = 'adm-mariner-20-l'; imageVersion = 'v11'
            } })
          } }
        })
      })
      serviceResourceGroups = @(@{
        azureResourceGroupName = $identityMatch.Groups[2].Value
        azureSubscriptionId = $subscription
        location = $location
        instanceOf = $deploymentName
        serviceResources = @(@{
          name = $resourceName; instanceOf = 'upload-assets-tool'
          scopeTags = @(@{ name = $deploymentName })
        })
      })
    })
    Write-Json (Join-Path $serviceRoot 'RolloutSpec.json') ([ordered]@{
      '$schema' = 'https://ev2schema.azure.net/schemas/2020-01-01/rolloutSpecification.json'
      contentVersion = '1.0.0.0'
      rolloutMetadata = @{
        serviceModelPath = 'ServiceModel.json'; scopeBindingsPath = 'ScopeBindings.json'
        name = $deploymentName; rolloutType = 'Major'
        buildSource = @{ parameters = @{ versionFile = 'version.txt' } }
      }
      orchestratedSteps = @(@{
        name = 'UploadAssets'; targetType = 'serviceResource'; targetName = $resourceName
        actions = @('Shell/uploadAssets')
      })
    })
    Write-Json (Join-Path $serviceRoot 'RolloutParameters.json') ([ordered]@{
      '$schema' = 'https://ev2schema.azure.net/schemas/2020-01-01/rolloutParameters.json'
      contentVersion = '1.0.0.0'
      shellExtensions = @(@{
        name = 'uploadAssets'; type = 'shell'
        properties = @{ maxExecutionTime = 'PT45M'; useFallbackLocations = $false }
        package = @{ reference = @{ path = 'upload-assets-tool.zip' } }
        launch = @{
          command = @('pwsh', 'scripts/bootstrap.ps1')
          environmentVariables = @(
            @{ name = 'USER_ASSIGNED_IDENTITY'; value = '__USER_ASSIGNED_IDENTITY__' }
            @{ name = 'ENVIRONMENT'; value = $environment }
            @{ name = 'ASSET_ZIP_ASSETS'; reference = @{ path = 'assets.zip' } }
            @{ name = 'UPLOAD_JOB_TIMEOUT_MINUTES'; value = '40' }
            @{ name = 'ADDITIONAL_AZCOPY_ARGS'; value = $(if ($Target -eq 'DDL') {
              '--log-level=INFO --recursive --overwrite=true'
            } else { '--overwrite=false --log-level=INFO --recursive' }) }
          )
          identity = @{ type = 'UserAssigned'; userAssignedIdentities = @('__USER_ASSIGNED_IDENTITY__') }
          subnetIds = @(@{ id = $subnet })
        }
      })
    })
    Write-Json (Join-Path $serviceRoot 'ScopeBindings.json') ([ordered]@{
      '$schema' = 'https://ev2schema.azure.net/schemas/2020-01-01/scopeBindings.json'
      contentVersion = '0.0.0.1'
      scopeBindings = @(@{
        scopeTagName = $deploymentName
        bindings = @(@{ find = '__USER_ASSIGNED_IDENTITY__'; replaceWith = $identity })
      })
    })
    # DDL and the SDK can share a CI run and service group without sharing an artifact version.
    $rolloutVersion = if ($Target -eq 'DDL') { "1.0.$buildId-ddl" } else { "1.0.$buildId" }
    [IO.File]::WriteAllText((Join-Path $serviceRoot 'version.txt'), "$rolloutVersion`n")
    Write-Host "Prepared $Target EV2 configuration for $($payload.description). Restore the pinned tool before packaging."
    exit 0
  }

  foreach ($name in @('ServiceModel.json', 'RolloutSpec.json', 'RolloutParameters.json', 'ScopeBindings.json', 'version.txt')) {
    if (-not (Test-Path -LiteralPath (Join-Path $serviceRoot $name) -PathType Leaf)) {
      throw "Missing $name. Run Prepare successfully before Package."
    }
  }
  $nodeModules = Join-Path $ToolDirectory 'node_modules'
  $packageRoot = Join-Path $nodeModules '@1cdn\upload-assets-ev2'
  $installed = Read-Json (Join-Path $packageRoot 'package.json')
  if ($installed.name -cne '@1cdn/upload-assets-ev2' -or $installed.version -cne $toolVersion) {
    throw 'The installed upload runtime does not match the reviewed package pin.'
  }
  $toolFiles = [Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach ($file in Get-RegularFiles $packageRoot) {
    $relative = [IO.Path]::GetRelativePath($packageRoot, $file.FullName).Replace('\', '/')
    if ($relative -eq 'upload-config.json' -or $relative.StartsWith('test-assets/', [StringComparison]::Ordinal)) {
      continue
    }
    Add-ZipFile $toolFiles $relative $file.FullName
  }
  foreach ($file in Get-RegularFiles $nodeModules) {
    $relative = [IO.Path]::GetRelativePath($nodeModules, $file.FullName).Replace('\', '/')
    if ($relative.StartsWith('@1cdn/upload-assets-ev2/', [StringComparison]::Ordinal) -or
        $relative.StartsWith('.bin/', [StringComparison]::Ordinal) -or $relative -eq '.package-lock.json') {
      continue
    }
    Add-ZipFile $toolFiles "node_modules/$relative" $file.FullName
  }
  foreach ($name in @('package.json', 'dist/index.js', 'scripts/bootstrap.ps1', 'scripts/run-upload-jobs.js')) {
    if (-not $toolFiles.ContainsKey($name) -or (Get-Item -LiteralPath $toolFiles[$name]).Length -eq 0) {
      throw "The installed upload runtime is missing $name."
    }
  }
  $bootstrap = Get-Content -LiteralPath $toolFiles['scripts/bootstrap.ps1'] -Raw
  foreach ($runtime in @(
    @{ variable = 'NODE_VERSION'; prefix = 'runtime/node-v'; suffix = '-linux-x64.tar.xz' }
    @{ variable = 'AZCOPY_VERSION'; prefix = 'runtime/azcopy_linux_amd64_'; suffix = '.tar.gz' }
  )) {
    $match = [regex]::Match($bootstrap, '(?m)^\$' + $runtime.variable + '\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"')
    $name = $runtime.prefix + $match.Groups[1].Value + $runtime.suffix
    if (-not $match.Success -or -not $toolFiles.ContainsKey($name) -or
        (Get-Item -LiteralPath $toolFiles[$name]).Length -eq 0) {
      throw "The sealed runtime is missing the archive required by $($runtime.variable)."
    }
  }
  Assert-ProductionDependencies $toolFiles
  $uploadConfig = Join-Path $ToolDirectory 'upload-config.json'
  Write-Json $uploadConfig @{ jobs = @(@{
    name = "upload-teams-js-$($Target.ToLowerInvariant())"; containers = 'teams-js'; sourcePath = 'payload'; blobPrefix = ''
  }) }
  Add-ZipFile $toolFiles 'upload-config.json' $uploadConfig
  $toolZip = Join-Path $serviceRoot 'upload-assets-tool.zip'
  Write-Zip $toolZip $toolFiles
  Assert-ShellPackageSize (Get-Item -LiteralPath $toolZip).Length

  # Match sourcePath to the named ZIP root to preserve versioned SDK and unversioned DDL paths.
  $assetFiles = [Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::Ordinal)
  foreach ($file in Get-RegularFiles $payload.root) {
    $relative = [IO.Path]::GetRelativePath($AssetsDirectory, $file.FullName).Replace('\', '/')
    Add-ZipFile $assetFiles "$($payload.archivePrefix)$relative" $file.FullName
  }
  Write-Zip (Join-Path $serviceRoot 'assets.zip') $assetFiles
  Write-Host "Packaged $Target EV2 service root for $($payload.description) with $($assetFiles.Count) assets and upload runtime $toolVersion."
} catch {
  Write-Host "##vso[task.logissue type=error]$($_.Exception.Message)"
  exit 1
}
