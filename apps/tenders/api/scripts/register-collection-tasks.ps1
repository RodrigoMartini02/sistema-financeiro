<#
.SYNOPSIS
  Define as tarefas agendadas da fila de coleta, rodando da versao publicada (publish-collector-release.ps1).

.DESCRIPTION
  Plano .plans/coleta-estruturada-licitacoes.md. Duas tarefas:
    Licitacoes - fila de coleta       todo dia as 19:00 e ao entrar no Windows: run-collector-on-pc.ps1 -Mode queue
                                      (sem limite de duracao: a fila sai sozinha quando fica ociosa)
    Licitacoes - supervisor da fila   a cada 10 minutos: run-collector-on-pc.ps1 -Mode supervise, que tambem religa a
                                      fila parada quando ha trabalho
  Sem -Apply so mostra o que faria. Com -Apply cria ou substitui essas duas tarefas. Com -DisableLegacyTasks tambem
  desativa as tarefas antigas ("Licitacoes - rotina diaria" e "Licitacoes - incorporar diarios R2"), que a fila
  substitui: rodando juntas, a rotina do PNCP de uma espera a trava da outra.
  Antes de ativar: migration 0032 aplicada, versao publicada e o orquestrador antigo dos diarios parado
  (coletar-brasil-uf-ano.cjs e o arquivador com --follow), porque a fila assume esse trabalho.

.PARAMETER DiaryWorkDir
  Pasta de trabalho dos coletores de diarios. Padrao: C:\tmp\coletor\levantamentos\cobertura-brasil-20261215.

.PARAMETER ReleasesDir
  Pasta das versoes publicadas (le atual.txt). Padrao: C:\tmp\coletor\releases.

.PARAMETER DuckDbMemoryMb
  Repassado a fila (run-collector-on-pc.ps1). Use o mesmo valor da rotina antiga; sem ele vale o padrao do script.

.PARAMETER DiskLimitMb
  Repassado a fila (run-collector-on-pc.ps1). Use o mesmo valor da rotina antiga; sem ele vale o padrao do script.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File register-collection-tasks.ps1
.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File register-collection-tasks.ps1 -Apply -DisableLegacyTasks -DuckDbMemoryMb 2560 -DiskLimitMb 6000
#>
[CmdletBinding()]
param(
    [string]$DiaryWorkDir = 'C:\tmp\coletor\levantamentos\cobertura-brasil-20261215',
    [string]$ReleasesDir = 'C:\tmp\coletor\releases',
    [int]$DuckDbMemoryMb = 0,
    [int]$DiskLimitMb = 0,
    [switch]$Apply,
    [switch]$DisableLegacyTasks
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$QueueTask = 'Licitacoes - fila de coleta'
$SupervisorTask = 'Licitacoes - supervisor da fila'
$LegacyTasks = @('Licitacoes - rotina diaria', 'Licitacoes - incorporar diarios R2')

$pointer = Join-Path $ReleasesDir 'atual.txt'
if (-not (Test-Path -LiteralPath $pointer)) {
    Write-Host "ERRO: nenhuma versao publicada ($pointer). Rode publish-collector-release.ps1 antes." -ForegroundColor Red
    exit 1
}
$release = (Get-Content -LiteralPath $pointer -TotalCount 1).Trim()
$script = Join-Path $release 'apps\tenders\api\scripts\run-collector-on-pc.ps1'
if (-not (Test-Path -LiteralPath $script)) {
    Write-Host "ERRO: script da coleta nao encontrado na versao publicada: $script" -ForegroundColor Red
    exit 1
}
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
# Nome completo: quando o PC e o usuario tem o mesmo nome, o nome curto e ambiguo e o Agendador recusa o gatilho.
$taskUser = if ($env:USERDOMAIN) { "$env:USERDOMAIN\$env:USERNAME" } else { $env:USERNAME }
$limitArguments = ''
if ($DuckDbMemoryMb -gt 0) { $limitArguments += " -DuckDbMemoryMb $DuckDbMemoryMb" }
if ($DiskLimitMb -gt 0) { $limitArguments += " -DiskLimitMb $DiskLimitMb" }
$queueArguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Mode queue -Yes$limitArguments -DiaryWorkDir `"$DiaryWorkDir`""
$supervisorArguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Mode supervise -Yes -QueueTaskName `"$QueueTask`""

Write-Host "Versao: $release"
Write-Host "[$QueueTask] 19:00 diario e ao entrar no Windows, sem limite de duracao: $powershell $queueArguments"
Write-Host "[$SupervisorTask] a cada 10 minutos (religa a fila parada com trabalho): $powershell $supervisorArguments"
if ($DisableLegacyTasks) {
    Write-Host ('Desativaria: ' + ($LegacyTasks -join ', '))
}
if (-not $Apply) {
    Write-Host ''
    Write-Host 'Nada foi alterado. Use -Apply para criar as tarefas.'
    exit 0
}

$queueSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$queueTriggers = @((New-ScheduledTaskTrigger -Daily -At '19:00'), (New-ScheduledTaskTrigger -AtLogOn -User $taskUser))
Register-ScheduledTask -TaskName $QueueTask -Action (New-ScheduledTaskAction -Execute $powershell -Argument $queueArguments) `
    -Trigger $queueTriggers -Settings $queueSettings -Description 'Fila unica da coleta de licitacoes (plano coleta-estruturada).' -Force | Out-Null

$supervisorSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$supervisorTrigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $SupervisorTask -Action (New-ScheduledTaskAction -Execute $powershell -Argument $supervisorArguments) `
    -Trigger $supervisorTrigger -Settings $supervisorSettings -Description 'Supervisor da fila de coleta: travas, falhas repetidas e PNCP atrasado.' -Force | Out-Null

if ($DisableLegacyTasks) {
    foreach ($name in $LegacyTasks) {
        if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
            Disable-ScheduledTask -TaskName $name | Out-Null
            Write-Host "Desativada: $name"
        }
    }
}
Write-Host 'Tarefas criadas.'
