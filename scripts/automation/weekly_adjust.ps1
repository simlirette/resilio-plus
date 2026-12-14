# Unattended weekly plan run (Task Scheduler, Sunday 07:30).
#
#   .\scripts\automation\weekly_adjust.ps1            # live run
#   .\scripts\automation\weekly_adjust.ps1 -DryRun    # no approval, no apply
#
# 1. weekly_gate.py precheck : syncs (Strava, app logs, wellness), plan snapshot, stop conditions
# 2. claude -p               : designs next week within the standing-approval limits
#                              (skipped on a live run when a stop condition is already hit)
# 3. weekly_gate.py finalize : audit vs snapshot (rollback on drift), push to the app, report
#                              (blocked: the week stays empty and the app says so on Today)
# Google Calendar (auth, sync, review event) only when google_calendar.enabled is true.
#
# Report : data/plans/auto_runs/YYYY-MM-DD[.dry-run].md
# Log    : data/plans/auto_runs/logs/YYYY-MM-DD[.dry-run].log
#
# ASCII only on purpose: PowerShell 5.1 reads .ps1 as ANSI without a BOM.
# Secrets: HEVY_API_KEY is read from the user environment like the CLI does and is
# never written to the log. ErrorActionPreference stays Continue because native tools
# write progress to stderr; exit codes are checked explicitly.

param(
    [switch]$DryRun,
    [string]$RunDate = (Get-Date -Format "yyyy-MM-dd"),
    [int]$TimeoutMinutes = 60,
    [string]$Model = "opus"
)

$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location $repo

$mode = if ($DryRun) { "dry" } else { "live" }
$suffix = if ($DryRun) { ".dry-run" } else { "" }
$runsDir = Join-Path $repo "data\plans\auto_runs"
$logDir = Join-Path $runsDir "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir "$RunDate$suffix.log"
$runDir = Join-Path $runsDir "$RunDate$suffix"

function Write-Log([string]$msg) {
    $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $mode, $msg
    Add-Content -Path $log -Value $line -Encoding UTF8
    Write-Host $line
}

Write-Log "=== weekly automation start (run date $RunDate) ==="

# --- environment -------------------------------------------------------------
if (-not $env:HEVY_API_KEY) {
    $userKey = [Environment]::GetEnvironmentVariable("HEVY_API_KEY", "User")
    if ($userKey) { $env:HEVY_API_KEY = $userKey }
}
Write-Log ("HEVY_API_KEY present: {0}" -f [bool]$env:HEVY_API_KEY)

$venv = (& poetry env info -p 2>$null)
if (-not $venv -or -not (Test-Path (Join-Path $venv "Scripts\python.exe"))) {
    Write-Log "Poetry venv not found - run 'poetry install'. Aborting."
    exit 1
}
$python = Join-Path $venv "Scripts\python.exe"
$gate = Join-Path $repo "scripts\automation\weekly_gate.py"
$env:PYTHONIOENCODING = "utf-8"

$claude = (Get-Command claude.cmd -ErrorAction SilentlyContinue).Source
if (-not $claude) { $claude = (Get-Command claude -ErrorAction SilentlyContinue).Source }

# --- 1. precheck -------------------------------------------------------------
Write-Log "precheck: sync Strava + app logs, stop conditions"
$preOut = & $python $gate precheck --run-date $RunDate --mode $mode 2>&1
$preExit = $LASTEXITCODE
$preOut | ForEach-Object { Write-Log "  $_" }
$blocked = $true
if ($preExit -eq 0) {
    try {
        $pre = ($preOut | Where-Object { $_ -is [string] -and $_.TrimStart().StartsWith("{") } | Select-Object -Last 1) | ConvertFrom-Json
        $blocked = @($pre.blockers).Count -gt 0
    } catch {
        Write-Log "could not parse precheck output"
    }
} else {
    Write-Log "precheck failed with exit code $preExit"
}

# --- 2. coach (claude -p) ----------------------------------------------------
$coachExit = $null
$coachSkipped = $false
if ($blocked -and -not $DryRun) {
    Write-Log "stop condition hit: skipping the coach run"
    $coachSkipped = $true
} elseif (-not $claude) {
    Write-Log "claude CLI not found on PATH"
    $coachExit = 127
} else {
    $settings = Join-Path $repo "scripts\automation\claude_settings.json"
    $runDirRel = "data/plans/auto_runs/$RunDate$suffix"
    $launch = "Read scripts/automation/weekly_adjust_prompt.md and follow it exactly. MODE=$mode RUN_DATE=$RunDate RUN_DIR=$runDirRel"
    $argList = @(
        "-p", "`"$launch`"",
        "--settings", "`"$settings`"",
        "--setting-sources", "project",
        "--strict-mcp-config",
        "--permission-mode", "dontAsk",
        "--model", $Model,
        "--output-format", "stream-json",
        "--verbose"
    )
    if (-not $DryRun) {
        $argList += @(
            "--allowedTools",
            "`"Bash(poetry run python scripts/automation/weekly_gate.py approve:*)`"",
            "`"Bash(poetry run resilio plan populate:*)`""
        )
    }
    $transcript = Join-Path $runDir "claude_transcript.jsonl"
    $stderrFile = Join-Path $runDir "claude_stderr.txt"
    Write-Log "coach: claude -p (model $Model, timeout $TimeoutMinutes min), transcript $transcript"
    $proc = Start-Process -FilePath $claude -ArgumentList $argList -WorkingDirectory $repo `
        -NoNewWindow -PassThru -RedirectStandardOutput $transcript -RedirectStandardError $stderrFile
    $finished = $proc.WaitForExit($TimeoutMinutes * 60 * 1000)
    if (-not $finished) {
        Write-Log "coach timed out after $TimeoutMinutes min - killing process tree"
        & taskkill /T /F /PID $proc.Id 2>&1 | Out-Null
        $coachExit = 124
    } else {
        $proc.WaitForExit()
        $coachExit = $proc.ExitCode
        if ($null -eq $coachExit) { $coachExit = 0 }
    }
    Write-Log "coach exit code: $coachExit"
    try {
        $last = Get-Content $transcript -Encoding UTF8 | Where-Object { $_ -match '"type":"result"' } | Select-Object -Last 1
        if ($last) {
            $res = $last | ConvertFrom-Json
            Write-Log ("coach result: {0} | turns {1} | cost_usd {2}" -f $res.result, $res.num_turns, $res.total_cost_usd)
        }
    } catch { }
}

# --- 3. finalize -------------------------------------------------------------
$finArgs = @($gate, "finalize", "--run-date", $RunDate, "--mode", $mode)
if ($coachSkipped) { $finArgs += "--coach-skipped" }
if ($null -ne $coachExit) { $finArgs += @("--coach-exit", "$coachExit") }
$finOut = & $python @finArgs 2>&1
$finExit = $LASTEXITCODE
$finOut | ForEach-Object { Write-Log "  $_" }
Write-Log "finalize exit code: $finExit"
Write-Log "=== weekly automation end ==="
exit $finExit
