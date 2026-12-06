$ErrorActionPreference = 'Stop'
$key = [Security.Cryptography.RSA]::Create(2048)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=PricePilot shared ledger', $key, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $cert = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5), [DateTimeOffset]::UtcNow.AddYears(3))
    try {
        $hash = [Security.Cryptography.SHA256]::Create()
        try {
            @{pfx=[Convert]::ToBase64String($cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pkcs12))
              pin=[Convert]::ToBase64String($hash.ComputeHash($cert.RawData)).TrimEnd('=').Replace('+','-').Replace('/','_')} | ConvertTo-Json -Compress
        } finally { $hash.Dispose() }
    }
    finally { $cert.Dispose() }
} finally { $key.Dispose() }
