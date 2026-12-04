param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$MakeNsis = 'makensis.exe'
)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$releaseDir = Join-Path $projectDir "build\release\$Version"
$desktopBuild = Join-Path $releaseDir 'desktop'
$nodeBuild = Join-Path $releaseDir 'runtime'
$null = New-Item -ItemType Directory -Path $nodeBuild -Force
$compiler = (Get-Command $MakeNsis -CommandType Application).Source

# Fetch the official x64 runtime. Only node.exe and its redistribution license ship.
$nodeVersion = '24.23.0'
$nodeHash = '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772'
$baseName = "node-v$nodeVersion-win-x64"
$archive = Join-Path $env:TEMP "PricePilot-$baseName.zip"
if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $nodeHash) {
    & curl.exe --fail --location --silent --show-error --retry 2 --max-time 300 -o $archive "https://nodejs.org/dist/v$nodeVersion/$baseName.zip"
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $archive).Hash -ne $nodeHash) {
        throw 'Node.js download or checksum failed.'
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($name in @('node.exe', 'LICENSE')) {
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("$baseName/$name"), (Join-Path $nodeBuild $name), $true)
    }
} finally { $zip.Dispose() }

$head = git -C $projectDir rev-parse HEAD
if ($LASTEXITCODE) { throw 'Cannot identify source commit.' }
$changes = git -C $projectDir status --porcelain
if ($LASTEXITCODE -or $changes) { throw 'Commit source changes before building a release.' }
& "$PSScriptRoot\install.ps1" -BuildOnly -OutputDirectory $desktopBuild
$name = "PricePilot-$Version-windows-x64-setup.exe"
$installer = Join-Path $releaseDir $name
& $compiler /V2 /INPUTCHARSET UTF8 "/DVERSION=$Version" "/DROOT=$projectDir" "/DDESKTOP_BUILD=$desktopBuild" "/DNODE_BUILD=$nodeBuild" "/DOUTPUT=$installer" "$PSScriptRoot\installer.nsi"
if ($LASTEXITCODE -ne 0) { throw 'NSIS build failed.' }
$digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $releaseDir 'SHA256SUMS.txt'), "$digest  $name" + [Environment]::NewLine)
[IO.File]::WriteAllText((Join-Path $releaseDir 'source.commit'), $head)
Write-Output $installer
