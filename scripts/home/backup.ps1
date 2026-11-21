[CmdletBinding()]
param(
    [string]$Destination
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$projectDirectory = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if ([string]::IsNullOrWhiteSpace($Destination)) {
    $backupStamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $Destination = Join-Path (Split-Path $projectDirectory -Parent) "lacquer-backups\$backupStamp"
}
$backupDirectory = [System.IO.Path]::GetFullPath($Destination)
if ($backupDirectory.IndexOfAny([char[]]",`r`n") -ge 0) {
    throw 'The backup destination cannot contain commas or line breaks.'
}
if (Test-Path -LiteralPath $backupDirectory) {
    throw "The backup destination already exists: $backupDirectory. Choose a new directory."
}

$authFile = Join-Path $projectDirectory '.home\auth.json'
$accessFile = Join-Path $projectDirectory '.home\access.txt'
$envFile = Join-Path $projectDirectory '.env'
foreach ($sourceFile in @($authFile, $accessFile, $envFile)) {
    if (-not (Test-Path -LiteralPath $sourceFile -PathType Leaf)) {
        throw "A required configuration file is missing: $sourceFile"
    }
}
Get-Command docker -ErrorAction Stop | Out-Null

Push-Location -LiteralPath $projectDirectory
try {
    docker image inspect lacquer-library:home | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Build the lacquer-library:home image before backing up.' }
    docker volume inspect lacquer-library_lacquer_data | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The household data volume does not exist.' }
    $containerIds = @(docker compose ps --all --quiet app)
    if ($LASTEXITCODE -ne 0 -or $containerIds.Count -eq 0) {
        throw 'The app container does not exist. Start the Compose stack before backing up.'
    }

    New-Item -ItemType Directory -Path $backupDirectory -ErrorAction Stop | Out-Null
    $backupAuthDirectory = Join-Path $backupDirectory '.home'
    New-Item -ItemType Directory -Path $backupAuthDirectory -ErrorAction Stop | Out-Null

    try {
        docker compose stop app
        if ($LASTEXITCODE -ne 0) { throw 'Could not stop the app for backup.' }
        foreach ($containerId in $containerIds) {
            $isRunning = docker inspect --format '{{.State.Running}}' $containerId
            if ($LASTEXITCODE -ne 0 -or $isRunning -ne 'false') {
                throw 'The app is still running or its stopped state could not be verified.'
            }
        }

        docker run --rm --network none --read-only --user 0:0 --entrypoint tar `
            --mount 'type=volume,source=lacquer-library_lacquer_data,target=/data,readonly' `
            --mount "type=bind,source=$backupDirectory,target=/backup" `
            lacquer-library:home -C /data -czf /backup/data.tar.gz .
        if ($LASTEXITCODE -ne 0) { throw 'Data backup failed. The incomplete backup was retained for inspection.' }

        Copy-Item -LiteralPath $authFile -Destination (Join-Path $backupAuthDirectory 'auth.json') -ErrorAction Stop
        Copy-Item -LiteralPath $accessFile -Destination (Join-Path $backupAuthDirectory 'access.txt') -ErrorAction Stop
        Copy-Item -LiteralPath $envFile -Destination (Join-Path $backupDirectory '.env') -ErrorAction Stop
    } finally {
        docker compose start app
        if ($LASTEXITCODE -ne 0) {
            throw 'The app could not be restarted after backup. Run docker compose start app and inspect its logs.'
        }
    }

    Write-Output "Backup saved to $backupDirectory"
    Write-Output 'Keep this folder private. It contains the household password and session key.'
} finally {
    Pop-Location
}
