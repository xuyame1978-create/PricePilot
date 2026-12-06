param([string]$OutputDirectory, [switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$dest = if ($OutputDirectory) { $OutputDirectory } else { Join-Path $projectDir 'build\desktop' }
$null = New-Item -ItemType Directory -Force -Path $dest

$version = '1.0.2903.40'
$hash = 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74'
$archive = Join-Path $env:TEMP "PricePilot-WebView2-$version.nupkg"
if (!(Test-Path -LiteralPath $archive) -or (Get-FileHash -LiteralPath $archive).Hash -ne $hash) {
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    & curl.exe --fail --location --silent --show-error --max-time 90 -o $archive $url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $archive).Hash -ne $hash) {
        throw 'WebView2 SDK 下载或校验失败。'
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = [IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($entryName in @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll', 'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt')) {
        $target = Join-Path $dest ([IO.Path]::GetFileName($entryName))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($package.GetEntry($entryName), $target, $true)
    }
} finally { $package.Dispose() }

$iconFile = Join-Path $dest 'PricePilot.ico'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'PricePilot.ico') -Destination $iconFile -Force

$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$program = Join-Path $dest 'PricePilot.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$program" "/win32icon:$iconFile" "/win32manifest:$PSScriptRoot\PricePilot.manifest" "/resource:$PSScriptRoot\workbench.js,PricePilot.DesktopBridge" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/reference:$dest\Microsoft.Web.WebView2.Core.dll" "/reference:$dest\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\PricePilot.cs" "$PSScriptRoot\DesktopWorkspace.cs"
if ($LASTEXITCODE -ne 0) { throw '桌面应用编译失败。' }
if ($BuildOnly) { return }

$desktopDir = [Environment]::GetFolderPath('DesktopDirectory')
$linkPath = Join-Path $desktopDir 'PricePilot 价有据.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($linkPath)
$shortcut.TargetPath = $program
$shortcut.WorkingDirectory = $dest
$shortcut.IconLocation = "$iconFile,0"
$shortcut.Description = 'PricePilot 价有据 · 本机定价与试卖工作台'
$shortcut.Save()
Write-Output "已创建桌面快捷方式 $linkPath"
