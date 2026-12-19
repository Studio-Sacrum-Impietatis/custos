param(
    [string]$TaskName = 'custos-collector',
    [int]$EverySeconds = 300,
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'

if ($Remove) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    "removed $TaskName"
    return
}

$node = (Get-Command node -ErrorAction Stop).Source
$script = Join-Path (Split-Path $PSScriptRoot -Parent) 'custos.mjs'
if (-not (Test-Path $script)) { throw "custos.mjs not found at $script" }
if (-not [Environment]::GetEnvironmentVariable('CUSTOS_URL', 'User')) { Write-Warning 'CUSTOS_URL is not set as a user environment variable; the collector will only print locally.' }

$q = [char]34
$inner = "Start-Process -FilePath '{0}' -ArgumentList '{1}{2}{1} --quiet --every {3}' -WindowStyle Hidden" -f $node.Replace("'", "''"), $q, $script.Replace("'", "''"), $EverySeconds
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner))
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -EncodedCommand $encoded"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$trigger.Delay = 'PT1M'
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description 'custos usage collector' -Force | Out-Null
"registered $TaskName (runs at logon, every $EverySeconds s). Start now: Start-ScheduledTask -TaskName $TaskName"
Write-Warning 'A terminal window may open once each time the collector starts. If windows keep opening after that, agy is being run outside custos and checks for updates. To turn that check off: setx AGY_CLI_DISABLE_AUTO_UPDATE true, reopen the programs that use agy, and run agy update by hand now and then.'
