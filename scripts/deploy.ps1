<#
.SYNOPSIS
  One-command build, test, stage, and Zoho Catalyst AppSail deployment script.
.NOTES
  Per Zoho Catalyst CLI docs, `catalyst deploy` targets the Development environment only.
  Production promotion is performed in the Zoho Catalyst Console after Development staging/verification.
#>
[CmdletBinding()]
param(
  [ValidateSet("Development", "Production")]
  [string]$Environment = "Development",

  [string]$ProjectId = $(if ($env:CATALYST_PROJECT_ID) { $env:CATALYST_PROJECT_ID } elseif ($env:CANTO_PROJECT_ID) { $env:CANTO_PROJECT_ID } else { "102908000000021001" }),
  [string]$OrgId = $(if ($env:CATALYST_ORG_ID) { $env:CATALYST_ORG_ID } else { $env:CANTO_ORG_ID }),
  [string]$CatalystToken = $env:CATALYST_TOKEN
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

$ExpectedProjectName = "Canto-health"
$ExpectedProjectId = "102908000000021001"
$ExpectedAppSailHost = "50047883962"
$ExpectedAppSailUrl = if ($env:CANTO_APPSAIL_URL) { $env:CANTO_APPSAIL_URL.Trim().TrimEnd("/") } else { "https://canto-backend-50047883962.development.catalystappsail.in" }

function Assert-LastExitCode {
  param([string]$StepName)
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Deployment aborted: '$StepName' failed with exit code $LASTEXITCODE."
    exit $LASTEXITCODE
  }
}

$ProjectId = $ProjectId.Trim()
if ($ProjectId -ne $ExpectedProjectId) {
  Write-Error "DEPLOYMENT BLOCKED: Target Project ID '$ProjectId' does not match expected '$ExpectedProjectName' ID '$ExpectedProjectId'."
  exit 1
}

Write-Host ""
Write-Host "Target Catalyst Project : $ExpectedProjectName (ID: $ProjectId)" -ForegroundColor Cyan
Write-Host "Expected AppSail URL    : $ExpectedAppSailUrl" -ForegroundColor Cyan

if ($Environment -eq "Production") {
  Write-Host ""
  Write-Host "=== PRODUCTION DEPLOYMENT CONFIRMATION ===" -ForegroundColor Yellow
  Write-Host "This will build, test, stage, and push the Development candidate before Production promotion."
  $confirm = Read-Host "Type 'DEPLOY PRODUCTION' to continue"
  if ($confirm -ne "DEPLOY PRODUCTION") {
    Write-Host "Aborted by user." -ForegroundColor Red
    exit 1
  }
}

$CatalystCmd = Get-Command catalyst -ErrorAction SilentlyContinue
if (-not $CatalystCmd) {
  Write-Error "Catalyst CLI ('catalyst') is not installed or not on PATH. Run: npm install -g zcatalyst-cli"
  exit 1
}

Write-Host "`n[1/4] Building same-origin frontend (VITE_API_BASE_URL='')..." -ForegroundColor Cyan
$env:VITE_API_BASE_URL = ""
npm.cmd run build
Assert-LastExitCode "npm run build"

Write-Host "`n[2/4] Running backend test suite..." -ForegroundColor Cyan
$env:CANTO_TEST_MODE = "1"
python -m pytest backend/tests -v
Assert-LastExitCode "pytest backend/tests"

Write-Host "`n[3/4] Staging & verifying AppSail bundle in build/appsail..." -ForegroundColor Cyan
$env:CANTO_TEST_MODE = ""
python scripts/stage_appsail.py
Assert-LastExitCode "stage_appsail.py"

Write-Host "`n[4/4] Deploying canto-backend to Catalyst Development via CLI (--project $ProjectId)..." -ForegroundColor Cyan
$deployArgs = @("deploy", "--only", "appsail:canto-backend", "--project", $ProjectId)
if ($OrgId -and $OrgId.Trim().Length -gt 0) {
  $deployArgs += @("--org", $OrgId.Trim())
}
if ($CatalystToken -and $CatalystToken.Trim().Length -gt 0) {
  $deployArgs += @("--token", $CatalystToken.Trim())
}

$deployExe = if (Get-Command catalyst.cmd -ErrorAction SilentlyContinue) { "catalyst.cmd" } else { "catalyst" }
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$deployOutput = & $deployExe @deployArgs 2>&1
$deployExit = $LASTEXITCODE
$ErrorActionPreference = $prevEap
$deployOutput | ForEach-Object { Write-Host "$_" }
if ($deployExit -ne 0) {
  Write-Error "Deployment aborted: 'catalyst deploy --only appsail:canto-backend --project $ProjectId' failed with exit code $deployExit."
  exit $deployExit
}

$joinedOutput = ($deployOutput | Out-String)
$urlMatch = [regex]::Match($joinedOutput, 'https://[a-zA-Z0-9.-]+\.catalystappsail\.(?:in|com)')
$reportedUrl = if ($urlMatch.Success) { $urlMatch.Value } else { "" }

if ($reportedUrl) {
  Write-Host "`nDeployed AppSail URL: $reportedUrl" -ForegroundColor Green
  if ($reportedUrl -notmatch [regex]::Escape($ExpectedAppSailHost)) {
    Write-Error "DEPLOYMENT VERIFICATION FAILED: Deployed AppSail URL ($reportedUrl) does NOT contain expected host '$ExpectedAppSailHost'!"
    exit 1
  }
} else {
  Write-Host "`nExpected AppSail URL: $ExpectedAppSailUrl" -ForegroundColor Green
}

if ($Environment -eq "Production") {
  Write-Host ""
  Write-Host "Development candidate deployed and verified." -ForegroundColor Green
  Write-Host "Zoho Catalyst CLI deploys only to Development; promote to Production in the Console:" -ForegroundColor Yellow
  Write-Host "  Catalyst Console -> Settings -> Environments -> Deployments -> Create Deployment (or Deploy to Production)"
} else {
  Write-Host "`nDeployment to Catalyst Development succeeded." -ForegroundColor Green
}
