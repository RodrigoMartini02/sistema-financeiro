<#
.SYNOPSIS
  Roda a coleta de editais e contratos numa maquina propria, gravando na producao.

.DESCRIPTION
  Plano .plans/coleta-licitacoes-no-pc.md (secao "Rodar numa maquina propria" do README do modulo de licitacoes).

  Modos:
    backfill   Carga do historico de contratos: repete blocos de `contracts-backfill` ate nao sobrar dia pendente.
    daily      A rotina diaria (`npm run daily-jobs`): varredura de editais, contratos do dia, federais e lembretes.
    queue      Fila unica (plano .plans/coleta-estruturada-licitacoes.md): `queue plan` e `queue run`. Roda o PNCP do dia,
               os diarios (com -DiaryWorkDir), a publicacao dos diarios do R2 e o historico dos TCEs, ate a fila esvaziar.
    supervise  Uma passada do supervisor da fila (`queue supervise`): devolve tarefas travadas, pausa fontes que so falham
               e mostra uma notificacao do Windows para cada problema. Precisa da migration 0032 aplicada. Depois religa
               a tarefa da fila (-QueueTaskName) quando ela esta parada e ha trabalho (`queue demand`): tarefa vencida
               ou o dia ainda sem plano. Nao religa tarefa desativada nem religa de novo antes de 30 min (fila que cai
               logo apos subir vira aviso).

  O script so define variaveis do proprio processo: nao edita nenhum .env. Do arquivo de ambiente (-EnvFile) ele le
  as 5 variaveis do banco e do R2 (aceita aliases antigos), a data opcional de historico de editais no modo daily
  e, opcionalmente, PNCP_BASE_URL e PNCP_API_BASE_URL (enderecos do PNCP). Variavel do PNCP ja definida no ambiente
  do Windows vale mais que a do arquivo.
  A pasta do R2 e sempre `producao`. Recusa banco local e, sem -Yes, pede
  confirmacao digitada. Segredos nunca sao impressos: so o host do banco.

  Funciona no Windows PowerShell 5.1 e no PowerShell 7 (pwsh). Mensagens sem acento de proposito: o 5.1 le arquivos sem
  BOM na pagina de codigo local.

.PARAMETER Mode
  backfill, daily, queue ou supervise.

.PARAMETER DiaryWorkDir
  Pasta de trabalho dos coletores de diarios (scripts/diaries): diarios baixados, progresso e catalogos. Sem ela, o modo
  queue nao coleta diarios (so publica os que ja estao no R2). Tambem lida da variavel DIARY_WORK_DIR.

.PARAMETER MaxParallel
  Modo queue: tarefas simultaneas. Padrao: uma por nucleo, limitada pela memoria livre.

.PARAMETER EnvFile
  Arquivo KEY=VALUE com as 5 variaveis (TENDERS_COLLECTOR_DATABASE_URL, R2_ENDPOINT,
  R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY). Aceita TENDERS_ARCHIVE_* como aliases e
  TENDERS_NOTICES_BACKFILL_FROM como opcao do modo daily. Padrao: <WorkDir>\collector.env. Fica fora do repositorio.

.PARAMETER WorkDir
  Pasta da coleta (tmp e logs). Padrao: C:\tmp\coletor no Windows e ~/coletor nos outros sistemas. O coletor mede a
  pasta temporaria inteira contra o limite de disco; por isso o TEMP deste processo aponta para <WorkDir>\tmp, so da coleta.

.PARAMETER From
  Dia de publicacao mais antigo da carga (modo backfill). Padrao: 2021-01-01.

.PARAMETER MaxMinutes
  Duracao de cada bloco da carga, de 1 a 600 (modo backfill). Padrao: 600.

.PARAMETER DuckDbMemoryMb
  Memoria do DuckDB do gravador (TENDERS_DUCKDB_MEMORY_MB). Padrao: 3072. Use ate ~40% da RAM da maquina.

.PARAMETER DiskLimitMb
  Limite de ocupacao da pasta temporaria (TENDERS_DISK_LIMIT_MB). Padrao: 20000.

.PARAMETER LogLevel
  Nivel de log do coletor. Padrao: info. Use debug durante o diagnostico.

.PARAMETER Yes
  Dispensa a confirmacao digitada (para o Agendador de Tarefas).

.PARAMETER ScheduledAt
  Horario HH:mm em Brasilia da tarefa diaria. Habilita a retomada persistente das rodadas agendadas.

.PARAMETER QueueTaskName
  Nome da tarefa agendada da fila, que o modo supervise religa. Padrao: Licitacoes - fila de coleta.

.PARAMETER DryRun
  Confere tudo (arquivo de ambiente, banco, Node, dependencias) e mostra o que rodaria, sem gravar nem executar nada.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\run-collector-on-pc.ps1 -Mode backfill -DryRun

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\run-collector-on-pc.ps1 -Mode backfill -MaxMinutes 30
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('backfill', 'daily', 'queue', 'supervise')]
    [string]$Mode,

    [string]$DiaryWorkDir,

    [ValidateRange(1, 64)]
    [int]$MaxParallel,

    [string]$EnvFile,

    [string]$WorkDir,

    [ValidatePattern('^\d{4}-\d{2}-\d{2}$')]
    [string]$From = '2021-01-01',

    [ValidateRange(1, 600)]
    [int]$MaxMinutes = 600,

    [ValidateRange(128, 16384)]
    [int]$DuckDbMemoryMb = 3072,

    [ValidateRange(512, 1000000)]
    [int]$DiskLimitMb = 20000,

    [ValidateSet('info', 'debug')]
    [string]$LogLevel = 'info',

    [switch]$Yes,

    [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')]
    [string]$ScheduledAt,

    [string]$QueueTaskName = 'Licitacoes - fila de coleta',

    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

# A carga so para sozinha ao ver "sem dia pendente". Os limites abaixo evitam um laco infinito quando algo esta errado.
$ShortBlockMinutes = 5
$MaxShortBlocksInARow = 6
$MaxFailedBlocksInARow = 3
$WaitBetweenAttemptsSeconds = 60

# Supervisor: `queue demand` sai com este codigo quando a fila nao tem trabalho; religada recente bloqueia outra por
# este tempo (plano .plans/fila-sem-limite-e-religada-pelo-supervisor.md).
$QueueNoDemandExitCode = 4
$RestartLoopMinutes = 30
if (-not $QueueTaskName -or -not $QueueTaskName.Trim()) {
    $QueueTaskName = 'Licitacoes - fila de coleta'
}

$RequiredKeys = @(
    'TENDERS_COLLECTOR_DATABASE_URL',
    'R2_ENDPOINT',
    'R2_BUCKET',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY'
)
$NoticesHistoryKey = 'TENDERS_NOTICES_BACKFILL_FROM'
# Enderecos do PNCP: opcionais. Sem eles, o coletor usa www.pncp.gov.br (src/pncpEndpoints.ts).
$PncpAddressKeys = @('PNCP_BASE_URL', 'PNCP_API_BASE_URL')
$KeyAliases = @{
    'R2_ENDPOINT' = 'TENDERS_ARCHIVE_ENDPOINT'
    'R2_BUCKET' = 'TENDERS_ARCHIVE_BUCKET'
    'R2_ACCESS_KEY_ID' = 'TENDERS_ARCHIVE_ACCESS_KEY_ID'
    'R2_SECRET_ACCESS_KEY' = 'TENDERS_ARCHIVE_SECRET_ACCESS_KEY'
}
$LocalDatabaseHosts = @('localhost', '127.0.0.1', '::1', '[::1]')

function Stop-Script {
    param([string]$Message)
    Write-Host "ERRO: $Message" -ForegroundColor Red
    exit 1
}

function Read-EnvFile {
    param([string]$Path)
    $values = @{}
    foreach ($line in Get-Content -LiteralPath $Path -Encoding UTF8) {
        $text = $line.Trim()
        if ($text -eq '' -or $text.StartsWith('#')) {
            continue
        }
        if ($text.StartsWith('export ')) {
            $text = $text.Substring(7).Trim()
        }
        $separator = $text.IndexOf('=')
        if ($separator -lt 1) {
            continue
        }
        $key = $text.Substring(0, $separator).Trim()
        $value = $text.Substring($separator + 1).Trim()
        $quoted = ($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))
        if ($value.Length -ge 2 -and $quoted) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        if ($RequiredKeys -contains $key -or $key -eq $NoticesHistoryKey -or $PncpAddressKeys -contains $key -or @($KeyAliases.Values) -contains $key) {
            $values[$key] = $value
        }
    }
    foreach ($key in $KeyAliases.Keys) {
        $canonical = if ($values.ContainsKey($key)) { $values[$key].Trim() } else { '' }
        $alias = $KeyAliases[$key]
        $legacy = if ($values.ContainsKey($alias)) { $values[$alias].Trim() } else { '' }
        if ($canonical -ne '') {
            $values[$key] = $canonical
        } elseif ($legacy -ne '') {
            $values[$key] = $legacy
        }
    }
    return $values
}

function Invoke-CollectorCommand {
    param(
        [string[]]$NpmArguments,
        [string]$LogFile
    )

    # No Windows PowerShell 5.1, o stderr de um programa nativo redirecionado com 2>&1 vira erro terminante com 'Stop'.
    $ErrorActionPreference = 'Continue'
    $result = [pscustomobject]@{
        ExitCode = 0
        Finished = $false
        NotStarted = $false
        RetryablePncp503 = $false
        OtherError = $false
        FailedSteps = @()
    }
    $failedSteps = New-Object System.Collections.Generic.List[string]
    $npm = if ($IsWindowsHost) { 'npm.cmd' } else { 'npm' }
    $logWriter = New-Object System.IO.StreamWriter($LogFile, $true, (New-Object System.Text.UTF8Encoding($false)))
    $logWriter.AutoFlush = $true
    try {
        & $npm @NpmArguments 2>&1 | ForEach-Object {
            $line = "$_"
            Write-Host $line
            $logWriter.WriteLine($line)
            if ($line -match 'Carga de contratos sem dia pendente') {
                $result.Finished = $true
            }
            if ($line -match 'Carga de contratos n.+o iniciada') {
                $result.NotStarted = $true
            }
            if ($line -match '"endpoint":"contratos".*"name":"PncpRequestError".*"message":".*HTTP 503') {
                $result.RetryablePncp503 = $true
            } elseif ($line -match '"level":"error"') {
                $result.OtherError = $true
            }
            if ($line -match '"msg":"Etapa falhou".*?"step":"([a-z-]+)"') {
                $failedSteps.Add($Matches[1])
            }
        }
        $result.ExitCode = $LASTEXITCODE
    } finally {
        $logWriter.Dispose()
    }
    $result.FailedSteps = @($failedSteps)
    return $result
}

function Invoke-Backfill {
    $shortBlocks = 0
    $failedBlocks = 0
    $blockNumber = 0
    while ($true) {
        $blockNumber += 1
        $startedAt = Get-Date
        Write-Host ('[{0}] Bloco {1} da carga (ate {2} min)...' -f $startedAt.ToString('yyyy-MM-dd HH:mm'), $blockNumber, $MaxMinutes)
        $arguments = @('--prefix', $ApiDirectory, 'run', 'tenders', '--', 'contracts-backfill', '--from', $From, '--max-minutes', "$MaxMinutes")
        $result = Invoke-CollectorCommand -NpmArguments $arguments -LogFile $LogFile

        if ($result.Finished) {
            Write-Host 'Carga concluida: nenhum dia pendente.'
            return 0
        }
        if ($result.NotStarted) {
            Stop-Script 'A carga nao iniciou porque o R2 nao esta configurado: confira as variaveis do R2 no arquivo de ambiente.'
        }
        if ($result.RetryablePncp503 -and -not $result.OtherError) {
            $failedBlocks = 0
            $shortBlocks = 0
            Write-Host ('PNCP retornou HTTP 503; tentando novamente em {0} segundos.' -f $WaitBetweenAttemptsSeconds) -ForegroundColor Yellow
            Start-Sleep -Seconds $WaitBetweenAttemptsSeconds
            continue
        }

        $minutes = ((Get-Date) - $startedAt).TotalMinutes
        if ($result.ExitCode -ne 0) {
            $failedBlocks += 1
        } else {
            $failedBlocks = 0
        }
        if ($minutes -lt $ShortBlockMinutes) {
            $shortBlocks += 1
        } else {
            $shortBlocks = 0
        }
        if ($failedBlocks -ge $MaxFailedBlocksInARow) {
            Stop-Script "Os ultimos $failedBlocks blocos terminaram com erro. Veja o log: $LogFile"
        }
        if ($shortBlocks -ge $MaxShortBlocksInARow) {
            Stop-Script "Os ultimos $shortBlocks blocos terminaram em menos de $ShortBlockMinutes min sem concluir (trava presa ou PNCP fora?). Veja o log: $LogFile"
        }
        if ($minutes -lt $ShortBlockMinutes -or $result.ExitCode -ne 0) {
            Write-Host ('Bloco curto ou com erro (codigo {0}); esperando {1} min para tentar de novo.' -f $result.ExitCode, [math]::Round($WaitBetweenAttemptsSeconds / 60, 1))
            Start-Sleep -Seconds $WaitBetweenAttemptsSeconds
        }
    }
}

function Invoke-Queue {
    Write-Host ('[{0}] Fila de coleta: planejando o dia...' -f (Get-Date).ToString('yyyy-MM-dd HH:mm'))
    $plan = Invoke-CollectorCommand -NpmArguments @('--prefix', $ApiDirectory, 'run', 'queue', '--', 'plan', '--seed-coverage') -LogFile $LogFile
    if ($plan.ExitCode -ne 0) {
        Write-Host "O planejamento da fila falhou (codigo $($plan.ExitCode)). Veja o log: $LogFile" -ForegroundColor Red
        return $plan.ExitCode
    }
    $arguments = @('--prefix', $ApiDirectory, 'run', 'queue', '--', 'run', '--exit-when-idle')
    if ($MaxParallel) {
        $arguments += @('--max-parallel', "$MaxParallel")
    }
    $result = Invoke-CollectorCommand -NpmArguments $arguments -LogFile $LogFile
    if ($result.ExitCode -ne 0) {
        Write-Host "A fila terminou com tarefas que falharam (codigo $($result.ExitCode)). Veja o log: $LogFile" -ForegroundColor Yellow
    }
    return $result.ExitCode
}

function Show-WindowsNotification {
    param([string]$Title, [string]$Message)
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
        $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
        $escape = { param($text) [System.Security.SecurityElement]::Escape($text) }
        $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$(& $escape $Title)</text><text>$(& $escape $Message)</text></binding></visual></toast>")
        # AppUserModelID do PowerShell: a notificacao aparece mesmo sem atalho proprio no menu Iniciar.
        $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
    } catch {
        Write-Warning "Notificacao do Windows indisponivel: $($_.Exception.Message)"
    }
}

function Write-SuperviseLog {
    param([string]$Message)
    $line = '[{0}] {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $Message
    Write-Host $line
    Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
}

# Religa a tarefa da fila quando ela esta parada e ha trabalho: o Windows a encerrou, ela caiu, o PC acordou ou ela saiu
# ociosa e depois venceu tarefa ou virou o dia. Nao religa tarefa desativada (foi o usuario) nem em laco.
function Invoke-QueueRestartIfNeeded {
    if (-not $IsWindowsHost -or -not (Get-Command Get-ScheduledTask -ErrorAction SilentlyContinue)) {
        return
    }
    $task = Get-ScheduledTask -TaskName $QueueTaskName -ErrorAction SilentlyContinue
    if (-not $task) {
        Write-SuperviseLog "Tarefa da fila '$QueueTaskName' nao encontrada: nada a religar."
        return
    }
    if ("$($task.State)" -eq 'Running') {
        return
    }
    if ("$($task.State)" -eq 'Disabled') {
        Write-SuperviseLog "Tarefa da fila '$QueueTaskName' desativada: o supervisor nao religa."
        return
    }
    $demand = Invoke-CollectorCommand -NpmArguments @('--prefix', $ApiDirectory, 'run', '--silent', 'queue', '--', 'demand') -LogFile $LogFile
    if ($demand.ExitCode -eq $QueueNoDemandExitCode) {
        return
    }
    if ($demand.ExitCode -ne 0) {
        Write-SuperviseLog "Nao foi possivel medir o trabalho da fila (codigo $($demand.ExitCode)); a fila nao foi religada."
        return
    }
    $markerFile = Join-Path $WorkDir 'supervisor-religou.json'
    if (Test-Path -LiteralPath $markerFile) {
        $last = $null
        try {
            $stored = (Get-Content -LiteralPath $markerFile -Raw | ConvertFrom-Json).religadaEm
            $last = [DateTime]::Parse($stored, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)
        } catch {
            $last = $null
        }
        if ($last -and ((Get-Date) - $last).TotalMinutes -lt $RestartLoopMinutes) {
            $queueLog = Get-ChildItem -LiteralPath $LogDirectory -Filter 'queue-*.log' -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | Select-Object -First 1
            $where = if ($queueLog) { $queueLog.FullName } else { $LogDirectory }
            $message = "A fila caiu logo apos ser religada; o supervisor so tenta de novo depois de $RestartLoopMinutes min. Veja o log: $where"
            Write-SuperviseLog $message
            Show-WindowsNotification -Title 'Coleta de licitacoes' -Message $message
            return
        }
    }
    try {
        Start-ScheduledTask -TaskName $QueueTaskName -ErrorAction Stop
    } catch {
        $message = "Nao foi possivel religar a fila de coleta: $($_.Exception.Message)"
        Write-SuperviseLog $message
        Show-WindowsNotification -Title 'Coleta de licitacoes' -Message $message
        return
    }
    @{ religadaEm = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $markerFile -Encoding UTF8
    $message = 'Fila de coleta religada pelo supervisor: estava parada e havia trabalho.'
    Write-SuperviseLog $message
    Show-WindowsNotification -Title 'Coleta de licitacoes' -Message $message
}

function Invoke-Supervise {
    $result = Invoke-CollectorCommand -NpmArguments @('--prefix', $ApiDirectory, 'run', '--silent', 'queue', '--', 'supervise') -LogFile $LogFile
    $problems = @(Get-Content -LiteralPath $LogFile -Encoding UTF8 | Where-Object { $_ -match '^\{"level":"warn"' } | ForEach-Object {
        try { ($_ | ConvertFrom-Json).msg } catch { $null }
    } | Where-Object { $_ })
    foreach ($message in ($problems | Select-Object -First 3)) {
        Show-WindowsNotification -Title 'Coleta de licitacoes' -Message $message
    }
    if ($problems.Count -gt 3) {
        Show-WindowsNotification -Title 'Coleta de licitacoes' -Message "Mais $($problems.Count - 3) aviso(s) no log: $LogFile"
    }
    # A religada nunca muda o codigo de saida da passada.
    Invoke-QueueRestartIfNeeded | Out-Null
    # Codigo 3: o supervisor encontrou problemas (ja avisados); nao e falha do script.
    if ($result.ExitCode -eq 3) {
        return 0
    }
    return $result.ExitCode
}

function Invoke-Daily {
    Write-Host ('[{0}] Rotina diaria...' -f (Get-Date).ToString('yyyy-MM-dd HH:mm'))
    $arguments = @('--prefix', $ApiDirectory, 'run', 'daily-jobs')
    if ($ScheduledAt) {
        $arguments += @('--', '--scheduled-at', $ScheduledAt)
    }
    $result = Invoke-CollectorCommand -NpmArguments $arguments -LogFile $LogFile

    $failed = @($result.FailedSteps | Select-Object -Unique)
    if ($result.ExitCode -ne 0) {
        if ($failed.Count -gt 0) {
            Write-Host ('Etapas com falha registrada: ' + ($failed -join ', ') + ". Veja o log: $LogFile") -ForegroundColor Red
        } else {
            Write-Host "A rotina saiu com erro (codigo $($result.ExitCode)). Veja o log: $LogFile" -ForegroundColor Red
        }
        return $result.ExitCode
    }
    Write-Host 'Rotina diaria concluida.'
    return 0
}

# --- Ambiente e conferencias -----------------------------------------------------------------------------------------

$IsWindowsHost = $env:OS -eq 'Windows_NT'
if (-not $WorkDir) {
    $WorkDir = if ($IsWindowsHost) { 'C:\tmp\coletor' } else { Join-Path $HOME 'coletor' }
}
$WorkDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($WorkDir)
if (-not $EnvFile) {
    $EnvFile = Join-Path $WorkDir 'collector.env'
}
$EnvFile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($EnvFile)
$ApiDirectory = Split-Path -Parent $PSScriptRoot
$TempDirectory = Join-Path $WorkDir 'tmp'
$LogDirectory = Join-Path $WorkDir 'logs'
$LogFile = Join-Path $LogDirectory ('{0}-{1}.log' -f $Mode, (Get-Date).ToString('yyyyMMdd-HHmmss'))

foreach ($tool in @('node', 'npm')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-Script "$tool nao foi encontrado no PATH."
    }
}
$nodeVersion = ((& node --version) | Out-String).Trim()
if ($nodeVersion -notmatch '^v22\.') {
    Write-Warning "Node ${nodeVersion}: o projeto usa a versao 22.17.0 (AGENT.md)."
}
if (-not (Test-Path -LiteralPath (Join-Path $ApiDirectory 'node_modules'))) {
    Stop-Script "Dependencias da API de Licitacoes nao instaladas: rode 'npm ci' na pasta apps/tenders/api."
}
if (-not (Test-Path -LiteralPath $EnvFile)) {
    Stop-Script "Arquivo de ambiente nao encontrado: $EnvFile"
}

$values = Read-EnvFile -Path $EnvFile
$missing = @($RequiredKeys | Where-Object { -not $values.ContainsKey($_) -or $values[$_] -eq '' })
if ($missing.Count -gt 0) {
    Stop-Script ('Faltam no arquivo de ambiente: ' + ($missing -join ', '))
}
$noticesHistoryFrom = ''
if ($Mode -eq 'daily' -or $Mode -eq 'queue') {
    $processValue = [Environment]::GetEnvironmentVariable($NoticesHistoryKey, 'Process')
    $noticesHistoryFrom = if ($null -ne $processValue) { $processValue.Trim() } else { ([string]$values[$NoticesHistoryKey]).Trim() }
    $date = [DateTime]::MinValue
    if ($noticesHistoryFrom -ne '' -and -not [DateTime]::TryParseExact(
        $noticesHistoryFrom, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture,
        [Globalization.DateTimeStyles]::None, [ref]$date
    )) {
        Stop-Script "$NoticesHistoryKey deve ser uma data valida no formato AAAA-MM-DD."
    }
}

# Nunca mostra a URL do banco inteira (tem usuario e senha): so o host, a porta e o nome do banco.
try {
    $databaseUri = [System.Uri]$values['TENDERS_COLLECTOR_DATABASE_URL']
} catch {
    Stop-Script 'TENDERS_COLLECTOR_DATABASE_URL nao e uma URL valida.'
}
if ($databaseUri.Scheme -notin @('postgres', 'postgresql')) {
    Stop-Script 'TENDERS_COLLECTOR_DATABASE_URL precisa comecar com postgres:// ou postgresql://.'
}
if ($LocalDatabaseHosts -contains $databaseUri.Host.ToLowerInvariant()) {
    Stop-Script 'Este script grava na PRODUCAO e recusa banco local. Para o banco local, use tenders:dev em apps/tenders/api.'
}
$databasePort = if ($databaseUri.Port -gt 0) { ':' + $databaseUri.Port } else { '' }
$databaseLabel = $databaseUri.Host + $databasePort + $databaseUri.AbsolutePath

Write-Host "Modo: $Mode"
Write-Host "Banco: $databaseLabel (producao)"
Write-Host 'R2: pasta producao'
Write-Host "Pasta de trabalho: $WorkDir (temporarios em $TempDirectory)"
Write-Host "Log: $LogFile"
Write-Host "Memoria do DuckDB: $DuckDbMemoryMb MB | limite de disco: $DiskLimitMb MB | nivel de log: $LogLevel"
if ($Mode -eq 'daily' -or $Mode -eq 'queue') {
    $historyLabel = if ($noticesHistoryFrom) { "desde $noticesHistoryFrom" } else { 'desativado' }
    Write-Host "Historico de editais: $historyLabel"
}
if (-not $DiaryWorkDir -and $env:DIARY_WORK_DIR) {
    $DiaryWorkDir = $env:DIARY_WORK_DIR
}
if ($Mode -eq 'queue') {
    if ($DiaryWorkDir) {
        $DiaryWorkDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DiaryWorkDir)
        if (-not (Test-Path -LiteralPath $DiaryWorkDir -PathType Container)) {
            Stop-Script "Pasta de trabalho dos diarios nao encontrada: $DiaryWorkDir"
        }
        Write-Host "Diarios: coleta em $DiaryWorkDir"
    } else {
        Write-Host 'Diarios: sem -DiaryWorkDir, so a publicacao do que ja esta no R2.'
    }
}

if ($DryRun) {
    Write-Host ''
    Write-Host 'DryRun: tudo conferido; nada foi gravado nem executado.'
    if ($Mode -eq 'backfill') {
        Write-Host "Rodaria em laco: npm --prefix `"$ApiDirectory`" run tenders -- contracts-backfill --from $From --max-minutes $MaxMinutes"
    } elseif ($Mode -eq 'queue') {
        Write-Host "Rodaria: npm --prefix `"$ApiDirectory`" run queue -- plan --seed-coverage"
        Write-Host "e depois: npm --prefix `"$ApiDirectory`" run queue -- run --exit-when-idle"
    } elseif ($Mode -eq 'supervise') {
        Write-Host "Rodaria: npm --prefix `"$ApiDirectory`" run queue -- supervise (com notificacao do Windows por problema)"
        Write-Host "e religaria a tarefa '$QueueTaskName' se estivesse parada com trabalho (npm --prefix `"$ApiDirectory`" run queue -- demand)"
    } else {
        $scheduleArguments = if ($ScheduledAt) { " -- --scheduled-at $ScheduledAt" } else { '' }
        Write-Host "Rodaria: npm --prefix `"$ApiDirectory`" run daily-jobs$scheduleArguments"
    }
    exit 0
}

if (-not $Yes) {
    $answer = Read-Host "Isto grava na PRODUCAO ($databaseLabel). Digite SIM para continuar"
    if ($answer -cne 'SIM') {
        Stop-Script 'Cancelado: nada foi gravado.'
    }
}

New-Item -ItemType Directory -Force -Path $TempDirectory, $LogDirectory | Out-Null
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    Write-Warning "Nao foi possivel ajustar a codificacao do console para UTF-8 ($($_.Exception.Message)); acentos do log podem sair trocados."
}

# O coletor mede a pasta temporaria inteira: ela precisa ser so da coleta.
$env:TEMP = $TempDirectory
$env:TMP = $TempDirectory
$env:TMPDIR = $TempDirectory
foreach ($key in $RequiredKeys) {
    Set-Item -Path "Env:$key" -Value $values[$key]
}
foreach ($key in $PncpAddressKeys) {
    $processValue = [Environment]::GetEnvironmentVariable($key)
    if (-not $processValue -and $values.ContainsKey($key) -and $values[$key].Trim() -ne '') {
        Set-Item -Path "Env:$key" -Value $values[$key].Trim()
    }
}
$env:R2_STORAGE_PREFIX = 'producao'
if ($Mode -eq 'backfill') {
    $env:TENDERS_COVERAGE = 'national'
} else {
    $env:TENDERS_NOTICES_BACKFILL_FROM = $noticesHistoryFrom
}
if ($DiaryWorkDir) {
    $env:DIARY_WORK_DIR = $DiaryWorkDir
} else {
    Remove-Item -Path 'Env:DIARY_WORK_DIR' -ErrorAction SilentlyContinue
}
$env:TENDERS_FEDERAL_ENABLED = '1'
$env:TENDERS_FEDERAL_MINUTES = '30'
$env:TENDERS_DUCKDB_MEMORY_MB = "$DuckDbMemoryMb"
$env:TENDERS_DISK_LIMIT_MB = "$DiskLimitMb"
$env:TENDERS_COLLECTOR_LOG_LEVEL = $LogLevel.ToLowerInvariant()
# Log completo de cada tarefa da fila (saida inteira do processo filho); a fila apaga os de mais de 14 dias.
$env:TENDERS_COLLECTOR_JOB_LOG_DIR = Join-Path $LogDirectory 'tarefas'
# Este script nao usa arquivo de ambiente do coletor: tira da sessao qualquer um que alguem tenha deixado definido.
Remove-Item -Path 'Env:DOTENV_CONFIG_PATH' -ErrorAction SilentlyContinue

Push-Location $ApiDirectory
try {
    $exitCode = switch ($Mode) {
        'backfill' { Invoke-Backfill }
        'queue' { Invoke-Queue }
        'supervise' { Invoke-Supervise }
        default { Invoke-Daily }
    }
} finally {
    Pop-Location
}
exit $exitCode
