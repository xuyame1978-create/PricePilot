param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [Parameter(Mandatory)][string]$NotesFile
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
if ([IO.File]::ReadAllText($sums).Trim() -cne "$hash  $name") { throw 'Installer checksum mismatch.' }

$notes = (Resolve-Path -LiteralPath $NotesFile).Path
& gh release create $tag $installer $sums --repo $repo --target $commit --title "PricePilot $tag" --notes-file $notes --draft
if ($LASTEXITCODE) { throw 'Draft was not created. Inspect any existing release before retrying.' }
$checkDir = Join-Path $env:TEMP ('PricePilot-release-check-' + [guid]::NewGuid())
& gh release download $tag --repo $repo --dir $checkDir
if ($LASTEXITCODE -or (Get-FileHash -LiteralPath (Join-Path $checkDir $name)).Hash -ne $hash -or
    (Get-FileHash -LiteralPath (Join-Path $checkDir 'SHA256SUMS.txt')).Hash -ne (Get-FileHash -LiteralPath $sums).Hash) {
    throw 'Draft attachments failed verification. The release has not been published.'
}
& gh release edit $tag --repo $repo --draft=false
if ($LASTEXITCODE) { throw 'GitHub did not publish the release.' }
$tagCommit = gh api "repos/$repo/commits/$tag" --jq .sha
if ($LASTEXITCODE -or $tagCommit -ne $commit) { throw 'Published tag does not match the tested source.' }
& gh release view $tag --repo $repo --json url,isDraft,assets --jq '{url,isDraft,files:[.assets[].name]}'
if ($LASTEXITCODE) { throw 'Verify the published release in GitHub.' }
