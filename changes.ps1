
param(
    [string]$OutputZip = "git-changes.zip"
)

$ErrorActionPreference = "Stop"

# Get repository root
$RepoRoot = git rev-parse --show-toplevel

if (-not $RepoRoot) {
    throw "Not inside a Git repository."
}

Set-Location $RepoRoot

# Get modified, added, renamed, and untracked files
$ChangedFiles = @(
    git diff --name-only --diff-filter=ACMRT HEAD
    git ls-files --others --exclude-standard
) | Sort-Object -Unique

if ($ChangedFiles.Count -eq 0) {
    Write-Host "No changed files found."
    exit
}

# Resolve output path
$OutputPath = Join-Path $RepoRoot $OutputZip

# Create temporary staging directory
$TempDir = Join-Path $env:TEMP ("git-changes-" + [guid]::NewGuid())

New-Item -ItemType Directory -Path $TempDir | Out-Null

try {
    foreach ($File in $ChangedFiles) {
        $Source = Join-Path $RepoRoot $File

        if (Test-Path -LiteralPath $Source -PathType Leaf) {
            $Destination = Join-Path $TempDir $File
            $DestinationDir = Split-Path $Destination -Parent

            New-Item -ItemType Directory -Path $DestinationDir -Force |
                Out-Null

            Copy-Item -LiteralPath $Source -Destination $Destination -Force

            Write-Host "Added: $File"
        }
    }

    if (Test-Path $OutputPath) {
        Remove-Item $OutputPath -Force
    }

    Compress-Archive -Path "$TempDir\*" -DestinationPath $OutputPath -Force

    Write-Host "`nZIP created successfully:"
    Write-Host $OutputPath
}
finally {
    Remove-Item $TempDir -Recurse -Force -ErrorAction SilentlyContinue
}
