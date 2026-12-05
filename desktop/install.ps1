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

# A high-resolution price-tag icon for Explorer, the taskbar and the window.
Add-Type -AssemblyName System.Drawing
$bitmap = New-Object Drawing.Bitmap 256,256
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$green = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(16,71,53))
$graphics.FillEllipse($green, 3, 3, 250, 250)
$pen = New-Object Drawing.Pen ([Drawing.Color]::FloralWhite),13
$pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
$points = [Drawing.Point[]]@([Drawing.Point]::new(53,144), [Drawing.Point]::new(138,59),
    [Drawing.Point]::new(192,59), [Drawing.Point]::new(192,115), [Drawing.Point]::new(109,199))
$graphics.DrawPolygon($pen, $points)
$graphics.FillEllipse([Drawing.Brushes]::FloralWhite, 159,79,14,14)
$png = New-Object IO.MemoryStream
$bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
$iconFile = Join-Path $dest 'PricePilot.ico'
$writer = New-Object IO.BinaryWriter ([IO.File]::Create($iconFile))
try {
    $writer.Write([UInt16]0); $writer.Write([UInt16]1); $writer.Write([UInt16]1)
    $writer.Write([byte[]]@(0,0,0,0)); $writer.Write([UInt16]1); $writer.Write([UInt16]32)
    $writer.Write([UInt32]$png.Length); $writer.Write([UInt32]22); $writer.Write($png.ToArray())
} finally {
    $writer.Dispose(); $png.Dispose(); $graphics.Dispose(); $green.Dispose(); $pen.Dispose(); $bitmap.Dispose()
}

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
$shortcut.IconLocation = "$program,0"
$shortcut.Description = 'PricePilot 价有据 · 本机定价与试卖工作台'
$shortcut.Save()
Write-Output "已创建桌面快捷方式 $linkPath"
