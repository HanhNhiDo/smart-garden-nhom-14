<#
.SYNOPSIS
    Chay Smart Garden voi SQL Server tren Windows.
.DESCRIPTION
    Chuan bi SQL Server va .env.server.local theo README, sau do chay script.
    Mo http://127.0.0.1:5174/ va giu cua so nay mo trong luc su dung.
#>
$ErrorActionPreference = 'Stop'

function Test-LocalPort([int]$Port) {
    $client = [Net.Sockets.TcpClient]::new()
    try {
        return $client.ConnectAsync('127.0.0.1', $Port).Wait(500) -and $client.Connected
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Test-SessionEndpoint([int]$Port) {
    try {
        Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/session" -UseBasicParsing -TimeoutSec 2 | Out-Null
        return $false
    } catch {
        return $_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401
    }
}

$projectRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$backend = $null
$errorLog = $null
$previousSqlPassword = $env:MSSQL_PASSWORD
Push-Location -LiteralPath $projectRoot
try {
    Get-Command node.exe,npm.cmd -ErrorAction Stop | Out-Null
    $nodeMajor = [int]((node.exe --version).TrimStart('v').Split('.')[0])
    if ($nodeMajor -lt 22) { throw 'Can cai Node.js 22 tro len.' }

    $backendRunning = Test-LocalPort 3000
    if ($backendRunning -and !(Test-SessionEndpoint 3000)) {
        throw 'Cong 3000 dang duoc ung dung khac su dung.'
    }
    if ((Test-LocalPort 5174) -and $backendRunning -and (Test-SessionEndpoint 5174)) {
        Write-Host 'Smart Garden dang chay tai http://127.0.0.1:5174/'
        return
    }

    $installedLock = Get-Item -LiteralPath 'node_modules/.package-lock.json' -ErrorAction SilentlyContinue
    if (!$installedLock -or
        !(Test-Path -LiteralPath 'node_modules/.bin/vite.cmd') -or
        !(Test-Path -LiteralPath 'node_modules/mssql/package.json') -or
        !(Test-Path -LiteralPath 'node_modules/argon2/package.json') -or
        (Get-Item -LiteralPath package-lock.json).LastWriteTimeUtc -gt $installedLock.LastWriteTimeUtc) {
        $env:MSSQL_PASSWORD = $null
        try {
            npm.cmd ci
            if ($LASTEXITCODE -ne 0) { throw 'npm ci that bai.' }
        } finally {
            $env:MSSQL_PASSWORD = $previousSqlPassword
        }
    }

    if (!$backendRunning) {
        if (!(Test-Path -LiteralPath .env.server.local) -and
            !($env:MSSQL_HOST -and $env:MSSQL_DATABASE -and $env:MSSQL_USER -and $env:MSSQL_PASSWORD)) {
            throw 'Sao chep .env.server.example thanh .env.server.local va dien thong tin SQL Server.'
        }
        $errorLog = [IO.Path]::GetTempFileName()
        $backend = Start-Process node.exe -ArgumentList '--env-file-if-exists=.env','--env-file-if-exists=.env.server.local','server/auth.mjs' `
            -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardError $errorLog -PassThru
        for ($i = 0; $i -lt 30 -and !$backend.HasExited -and !(Test-LocalPort 3000); $i++) {
            Start-Sleep -Milliseconds 250
        }
        if ($backend.HasExited -or !(Test-SessionEndpoint 3000)) {
            Get-Content -LiteralPath $errorLog | Write-Host
            throw 'Backend dang nhap khong khoi dong duoc. Kiem tra ket noi SQL Server.'
        }
    }

    $env:MSSQL_PASSWORD = $null
    if (Test-LocalPort 5174) {
        if (!(Test-SessionEndpoint 5174)) { throw 'Cong 5174 dang duoc ung dung khac su dung.' }
        Write-Host 'Smart Garden dang chay tai http://127.0.0.1:5174/'
        if ($backend) { Wait-Process -InputObject $backend }
    } else {
        Write-Host 'Mo http://127.0.0.1:5174/ khi Vite san sang. Nhan Ctrl+C de dung.'
        npm.cmd run dev:auth
        if ($LASTEXITCODE -ne 0) { throw 'Frontend khong khoi dong duoc.' }
    }
} finally {
    if ($backend -and !$backend.HasExited) {
        Stop-Process -InputObject $backend -ErrorAction SilentlyContinue
        $backend.WaitForExit()
    }
    if ($errorLog) { Remove-Item -LiteralPath $errorLog -ErrorAction SilentlyContinue }
    $env:MSSQL_PASSWORD = $previousSqlPassword
    Pop-Location
}
