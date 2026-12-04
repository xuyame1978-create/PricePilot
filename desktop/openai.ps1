# The secret and request body arrive on stdin, never on the process command line.
param([Parameter(Mandatory)][ValidateSet('models','responses','protect','unprotect')][string]$Action)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
try {
    $payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if ($Action -in @('protect','unprotect')) {
        Add-Type -AssemblyName System.Security
        if ($Action -eq 'protect') {
            $bytes = [Security.Cryptography.ProtectedData]::Protect($utf8.GetBytes($payload.key), $null, 'CurrentUser')
            [Console]::Write([Convert]::ToBase64String($bytes))
        } else {
            $bytes = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($payload.secret), $null, 'CurrentUser')
            [Console]::Write($utf8.GetString($bytes))
        }
        exit 0
    }
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $request = [Net.HttpWebRequest]::Create("https://api.openai.com/v1/$Action")
    $request.Proxy = [Net.WebRequest]::GetSystemWebProxy()
    $request.AllowAutoRedirect = $false
    $request.Timeout = if ($Action -eq 'models') { 18000 } else { 90000 }
    $request.ReadWriteTimeout = $request.Timeout
    $request.Headers['Authorization'] = 'Bearer ' + $payload.key
    if ($Action -eq 'responses') {
        $request.Method = 'POST'
        $request.ContentType = 'application/json'
        $bytes = $utf8.GetBytes($payload.body)
        $request.ContentLength = $bytes.Length
        $stream = $request.GetRequestStream()
        try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
    }
    try { $response = $request.GetResponse() }
    catch [Net.WebException] {
        $response = $_.Exception.Response
        if (!$response) { throw }
    }
    try {
        [Console]::WriteLine([int]$response.StatusCode)
        $reader = New-Object IO.StreamReader($response.GetResponseStream(), $utf8)
        try { [Console]::Write($reader.ReadToEnd()) } finally { $reader.Dispose() }
    } finally { $response.Dispose() }
} catch { exit 1 }
