param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$SdkRoot = $env:ANDROID_HOME,
    [string]$JdkHome = $env:JAVA_HOME,
    [string]$SigningDirectory = (Join-Path $env:LOCALAPPDATA 'PricePilot-Signing'),
    [switch]$InitializeSigningKey
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "build\release\$Version"
$stage = Join-Path $root ('build\android\' + [guid]::NewGuid())
$null = New-Item -ItemType Directory -Force -Path $stage,$out
$tools = Join-Path $SdkRoot 'build-tools\35.0.0'
$platform = Join-Path $SdkRoot 'platforms\android-35\android.jar'
$java = Join-Path $JdkHome 'bin\java.exe'
function Invoke-Tool([string]$exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE) { throw "Build tool failed: $exe ($LASTEXITCODE)" }
}
$parts = $Version.Split('.')
if ([int]$parts[1] -ge 100 -or [int]$parts[2] -ge 100) { throw 'Use minor and patch version components below 100.' }
$code = 1 + [int]$parts[0] * 10000 + [int]$parts[1] * 100 + [int]$parts[2]
$name = "PricePilot-$Version-android.apk"
$apk = Join-Path $out $name
$store = Join-Path $SigningDirectory 'PricePilot.p12'
$password = Join-Path $SigningDirectory 'password.dpapi'
if ($InitializeSigningKey) {
    if ((Test-Path $store) -or (Test-Path $password)) { throw 'A signing identity already exists. Omit -InitializeSigningKey.' }
    $null = New-Item -ItemType Directory -Force -Path $SigningDirectory
    $random = New-Object byte[] 36
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($random) } finally { $rng.Dispose() }
    $secret = ConvertTo-SecureString ([Convert]::ToBase64String($random)) -AsPlainText -Force
    [IO.File]::WriteAllText($password, (ConvertFrom-SecureString $secret))
}
if (!(Test-Path $password)) { throw 'Restore the existing signing identity or use -InitializeSigningKey for the first release.' }
$secure = ConvertTo-SecureString ([IO.File]::ReadAllText($password))
$env:PRICEPILOT_SIGNING_PASSWORD = [Net.NetworkCredential]::new('', $secure).Password
try {
    if ($InitializeSigningKey) {
        Invoke-Tool "$JdkHome\bin\keytool.exe" @('-genkeypair','-alias','pricepilot','-keystore',$store,'-storetype','PKCS12','-storepass:env','PRICEPILOT_SIGNING_PASSWORD','-keyalg','RSA','-keysize','3072','-validity','10950','-dname','CN=PricePilot, OU=T032')
    }
    if (!(Test-Path $store)) { throw 'Missing PricePilot release keystore.' }
    Invoke-Tool 'node' @("$PSScriptRoot\assets.js","$stage\assets")
    Invoke-Tool "$tools\aapt2.exe" @('compile','--dir',"$PSScriptRoot\res",'-o',"$stage\resources.zip")
    Invoke-Tool "$tools\aapt2.exe" @('link','-I',$platform,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'--min-sdk-version','28','--target-sdk-version','35','--version-code',"$code",'--version-name',$Version,'-A',"$stage\assets",'-o',"$stage\base.apk","$stage\resources.zip")
    $null = New-Item -ItemType Directory -Path "$stage\classes","$stage\dex"
    $sources = @(Get-ChildItem "$PSScriptRoot\src\*.java" | ForEach-Object FullName)
    Invoke-Tool "$JdkHome\bin\javac.exe" (@('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',"$tools\core-lambda-stubs.jar;$platform",'-d',"$stage\classes") + $sources)
    Invoke-Tool "$JdkHome\bin\jar.exe" @('cf',"$stage\classes.jar",'-C',"$stage\classes",'.')
    Invoke-Tool $java @('-cp',"$tools\lib\d8.jar",'com.android.tools.r8.D8','--release','--min-api','28','--lib',$platform,'--output',"$stage\dex","$stage\classes.jar")
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::Open("$stage\base.apk",'Update')
    try { $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,"$stage\dex\classes.dex",'classes.dex') }
    finally { $archive.Dispose() }
    Invoke-Tool "$tools\zipalign.exe" @('-f','4',"$stage\base.apk","$stage\aligned.apk")
    $signer = "$tools\lib\apksigner.jar"
    Invoke-Tool $java @('-jar',$signer,'sign','--ks',$store,'--ks-key-alias','pricepilot','--ks-pass','env:PRICEPILOT_SIGNING_PASSWORD','--out',$apk,"$stage\aligned.apk")
    $signature = Invoke-Tool $java @('-jar',$signer,'verify','--verbose','--print-certs',$apk)
    $certificate = $signature | Select-String '^Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})$'
    if (!$certificate) { throw 'Cannot identify the APK signing certificate.' }
    [IO.File]::WriteAllText((Join-Path $out 'android.certificate'), $certificate.Matches[0].Groups[1].Value)
    $hash = (Get-FileHash -Algorithm SHA256 $apk).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText((Join-Path $out 'android.sha256'),"$hash  $name")
    $commit = git -C $root rev-parse HEAD
    $changes = git -C $root status --porcelain
    [IO.File]::WriteAllText((Join-Path $out 'android.commit'), $(if ($changes) {'development'} else {$commit}))
    Write-Output $apk
} finally { Remove-Item Env:\PRICEPILOT_SIGNING_PASSWORD }
