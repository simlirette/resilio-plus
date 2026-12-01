# Register the weekly automation in Windows Task Scheduler.
#
#   .\scripts\automation\register_task.ps1              # create or update
#   .\scripts\automation\register_task.ps1 -Unregister  # remove
#
# Weekly, Sunday 07:30 local time; runs as soon as possible after a missed start;
# only when the user is logged on (interactive token, no stored password).
# ASCII only (PowerShell 5.1).

param([switch]$Unregister)

$taskName = "Resilio weekly plan"
if ($Unregister) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "Removed task '$taskName'."
    exit 0
}

$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$script = Join-Path $repo "scripts\automation\weekly_adjust.ps1"
$user = "$env:USERDOMAIN\$env:USERNAME"

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" `
    -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At "07:30"
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 2) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings `
    -Description "Resilio coach: sync, generate and (within standing limits) apply next week. Report in data/plans/auto_runs." `
    -Force | Out-Null

$task = Get-ScheduledTask -TaskName $taskName
$info = Get-ScheduledTaskInfo -TaskName $taskName
Write-Host ("Registered '{0}' for {1}: next run {2}, StartWhenAvailable={3}, LogonType={4}" -f `
    $taskName, $user, $info.NextRunTime, $task.Settings.StartWhenAvailable, $task.Principal.LogonType)
