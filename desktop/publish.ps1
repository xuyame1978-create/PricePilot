param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [Parameter(Mandatory)][string]$NotesFile,
    [switch]$IncludeAndroid
)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$releaseDir = Join-Path $projectDir "build\release\$Version"
$repo = 'xuyame1978-create/PricePilot'
$tag = "v$Version"
$name = "PricePilot-$Version-windows-x64-setup.exe"
$installer = Join-Path $releaseDir $name
$sums = Join-Path $releaseDir 'SHA256SUMS.txt'
$commit = [IO.File]::ReadAllText((Join-Path $releaseDir 'source.commit')).Trim()
$head = git -C $projectDir rev-parse HEAD
if ($LASTEXITCODE -or $head -ne $commit) { throw 'Build and test the installer from the current commit first.' }
$remote = gh api "repos/$repo/commits/main" --jq .sha
if ($LASTEXITCODE -or $remote -ne $commit) { throw 'Push the release commit to main before publishing.' }
$hash = (Get-FileHash -LiteralPath $installer).Hash.ToLowerInvariant()
if ([IO.File]::ReadAllLines($sums)[0] -cne "$hash  $name") { throw 'Installer checksum mismatch.' }
$assets = @($installer)
$digests = @("$hash  $name")
if ($IncludeAndroid) {
    $mobileName = "PricePilot-$Version-android.apk"
    $mobile = Join-Path $releaseDir $mobileName
    $mobileHash = (Get-FileHash -LiteralPath $mobile).Hash.ToLowerInvariant()
    if ([IO.File]::ReadAllText((Join-Path $releaseDir 'android.certificate')).Trim() -ne '0cbbac5dffd06d9b4abae6d22e144606a94e8e5a7f84f3e75bba8b00fefaf725') {
        throw 'The APK signer does not match the PricePilot update certificate.'
    }
    if ([IO.File]::ReadAllText((Join-Path $releaseDir 'android.commit')).Trim() -ne $commit -or
        [IO.File]::ReadAllText((Join-Path $releaseDir 'android.sha256')).Trim() -cne "$mobileHash  $mobileName") {
        throw 'Build and test the signed Android APK from the same commit first.'
    }
    $assets += $mobile
    $digests += "$mobileHash  $mobileName"
}
[IO.File]::WriteAllLines($sums, [string[]]$digests)
$assets += $sums

$notes = (Resolve-Path -LiteralPath $NotesFile).Path
& gh release create $tag @assets --repo $repo --target $commit --title "PricePilot $tag" --notes-file $notes --draft
if ($LASTEXITCODE) { throw 'Draft was not created. Inspect any existing release before retrying.' }
$checkDir = Join-Path $env:TEMP ('PricePilot-release-check-' + [guid]::NewGuid())
& gh release download $tag --repo $repo --dir $checkDir
if ($LASTEXITCODE) { throw 'Could not download the draft release.' }
foreach ($asset in $assets) {
    $download = Join-Path $checkDir ([IO.Path]::GetFileName($asset))
    if ((Get-FileHash -LiteralPath $download).Hash -ne (Get-FileHash -LiteralPath $asset).Hash) {
        throw 'Draft attachment checksum mismatch. The release has not been published.'
    }
}
& gh release edit $tag --repo $repo --draft=false
if ($LASTEXITCODE) { throw 'GitHub did not publish the release.' }
$tagCommit = gh api "repos/$repo/commits/$tag" --jq .sha
if ($LASTEXITCODE -or $tagCommit -ne $commit) { throw 'Published tag does not match the tested source.' }
& gh release view $tag --repo $repo --json url,isDraft,assets --jq '{url,isDraft,files:[.assets[].name]}'
if ($LASTEXITCODE) { throw 'Verify the published release in GitHub.' }
