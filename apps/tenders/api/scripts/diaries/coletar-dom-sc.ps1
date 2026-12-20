[CmdletBinding()]
param(
    [ValidateRange(2021, 2099)][int]$Year = 2021,
    [ValidateRange(0, 12)][int]$Month = 0,
    [ValidateRange(500, 60000)][int]$DelayMilliseconds = 750,
    [switch]$RefreshCatalog,
    [switch]$SomenteLocal
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$utf8 = [Text.UTF8Encoding]::new($false)
# Pasta de trabalho dos diários (DIARY_WORK_DIR); o script fica no repositório.
if (-not $env:DIARY_WORK_DIR) { throw 'Defina DIARY_WORK_DIR com a pasta de trabalho dos diários.' }
$workRoot = $env:DIARY_WORK_DIR
$catalogPath = Join-Path $workRoot 'catalogo-arquivos-dom-sc-2021-2026.json'
$queuePath = Join-Path $workRoot 'fila-brasil-municipios-2021-2026.csv'
$catalogEndpoint = 'https://dados.ciga.sc.gov.br/api/3/action/package_search'
$query = [uri]::EscapeDataString('tags:"Publicações - DOMSC"')

function Save-Text([string]$Path, [string]$Content) {
    $temporary = "$Path.partial"
    [IO.File]::WriteAllText($temporary, $Content, $utf8)
    if ([IO.File]::Exists($Path)) { [IO.File]::Replace($temporary, $Path, [NullString]::Value) }
    else { [IO.File]::Move($temporary, $Path) }
}

function Get-Catalog {
    $packages = [Collections.Generic.List[object]]::new()
    $total = $null
    do {
        $url = '{0}?fq={1}&rows=100&sort=name%20asc&start={2}' -f $catalogEndpoint, $query, $packages.Count
        $page = Invoke-RestMethod -Uri $url -TimeoutSec 35
        if (!$page.success -or !$page.result.results.Count) { throw 'Página inválida no catálogo do DOM/SC.' }
        if ($null -eq $total) { $total = $page.result.count }
        if ($page.result.count -ne $total) { throw 'O catálogo mudou durante a consulta. Rode novamente.' }
        foreach ($item in $page.result.results) { $packages.Add($item) }
        if ($packages.Count -lt $total) { Start-Sleep -Milliseconds $DelayMilliseconds }
    } while ($packages.Count -lt $total)
    if (@($packages.name | Sort-Object -Unique).Count -ne $total) { throw 'Paginação incompleta no catálogo.' }
    $files = foreach ($package in $packages) {
        if ($package.name -notmatch '(?:^|-)publicacoes-de-(\d{2})-(20\d{2})(?:$|-)') { continue }
        $resourceMonth = [int]$Matches[1]
        $resourceYear = [int]$Matches[2]
        foreach ($resource in $package.resources) {
            if ($resource.format -eq 'ZIP' -and $resource.url) {
                [pscustomobject]@{ year = $resourceYear; month = $resourceMonth; id = $resource.id
                    dataset = $package.name; name = $resource.name; url = $resource.url; bytes = $resource.size }
            }
        }
    }
    if (!$files.Count -or @($files.id | Sort-Object -Unique).Count -ne $files.Count) { throw 'Catálogo sem arquivos ou com IDs repetidos.' }
    [pscustomobject]@{ checkedAt = [datetime]::UtcNow.ToString('o'); catalog = $catalogEndpoint; files = @($files) }
}

function Normalize-Text([string]$Text) {
    $plain = [regex]::Replace($Text.Normalize([Text.NormalizationForm]::FormD), '\p{Mn}', '')
    [regex]::Replace($plain.ToLowerInvariant(), '[^a-z0-9]+', ' ').Trim()
}

function Save-Archive([string]$Url, [string]$Path, [long]$ExpectedBytes) {
    $source = [uri]$Url
    if ($source.Scheme -ne 'https' -or $source.Host -ne 'dados.ciga.sc.gov.br') {
        throw "Endereço de download fora do portal do CIGA: $Url"
    }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($Path))
    $minimumFree = 6000000000L + [Math]::Max($ExpectedBytes, 96000000L)
    while ($drive.AvailableFreeSpace -lt $minimumFree) {
        Write-Warning "Espaco em disco abaixo da reserva. Aguardando o arquivamento no R2."
        Start-Sleep -Seconds 60
    }
    $temporary = "$Path.partial"
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 35 -OutFile $temporary
            if ($ExpectedBytes -gt 0 -and ([IO.FileInfo]::new($temporary)).Length -ne $ExpectedBytes) {
                throw 'Tamanho diferente do informado pelo CIGA.'
            }
            [IO.File]::Move($temporary, $Path)
            Start-Sleep -Milliseconds $DelayMilliseconds
            return
        } catch {
            if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
            $response = $_.Exception.Response
            if ($attempt -eq 3 -or ($response -and [int]$response.StatusCode -notin @(408,429,500,502,503,504))) { throw }
            $delay = $attempt * 2
            if ($response -and $response.Headers['Retry-After']) {
                $header = $response.Headers['Retry-After']
                $seconds = 0
                $date = [DateTimeOffset]::MinValue
                if ([int]::TryParse($header, [ref]$seconds)) { $delay = [Math]::Max($delay, $seconds) }
                elseif ([DateTimeOffset]::TryParse($header, [ref]$date)) {
                    $delay = [Math]::Max($delay, [Math]::Ceiling(($date - [DateTimeOffset]::UtcNow).TotalSeconds))
                }
            }
            if ($delay -gt 60) { throw }
            Start-Sleep -Seconds $delay
        }
    }
}

function Read-Publications([string]$Path) {
    $zip = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        $entries = @($zip.Entries | Where-Object Name -Match '\.json$')
        if (!$entries.Count) { throw 'O ZIP não contém arquivos JSON.' }
        foreach ($entry in $entries) {
            $reader = [IO.StreamReader]::new($entry.Open())
            try {
                $items = $reader.ReadToEnd() | ConvertFrom-Json
                if ($items.PSObject.Properties['autopublicacoes'] -or $items.PSObject.Properties['edicao_ordinaria'] -or
                    $items.PSObject.Properties['edicoes_ordinarias_exclusivas']) {
                    foreach ($item in $items.autopublicacoes) { $item }
                    foreach ($field in 'edicao_ordinaria', 'edicoes_ordinarias_exclusivas') {
                        foreach ($edition in @($items.$field)) {
                            if ($null -eq $edition) { continue }
                            foreach ($item in $edition.atos) {
                                if (!$item.data -and $edition.data) {
                                    $item | Add-Member -NotePropertyName data -NotePropertyValue $edition.data -Force
                                }
                                if (!$item.municipio -and $edition.municipio) {
                                    $item | Add-Member -NotePropertyName municipio -NotePropertyValue $edition.municipio -Force
                                }
                                $item
                            }
                        }
                    }
                } else {
                    foreach ($item in $items) { $item }
                }
            }
            finally { $reader.Dispose() }
        }
    } finally { $zip.Dispose() }
}

function Select-Publications($Publications, [string]$BatchId) {
    $pattern = '\b(licitacao|licitacoes|contratacao|contratacoes|contrato|contratos|pregao|aditivo|aditamento|apostilamento|rescisao|dispensa|inexigibilidade|concorrencia|credenciamento)\b'
    $codes = [Collections.Generic.HashSet[string]]::new()
    foreach ($publication in $Publications) {
        $code = [string]$publication.codigo
        if ($code -notmatch '^\d+$' -or !$codes.Add($code)) { continue }
        if ((Normalize-Text $publication.categoria) -notmatch $pattern -and (Normalize-Text $publication.titulo) -notmatch $pattern) { continue }
        [pscustomobject]@{ fonte = 'dom-sc'; codigo_ato = $code
            codigo_ibge = $cities[(Normalize-Text $publication.municipio)]; municipio = $publication.municipio
            orgao = $publication.entidade; titulo = $publication.titulo; categoria = $publication.categoria
            publicado_em = $publication.data; link = $publication.link; lote_origem = $BatchId }
    }
}

if ($SomenteLocal -and ($RefreshCatalog -or !(Test-Path -LiteralPath $catalogPath))) {
    throw 'A validação local exige um catálogo já disponível.'
}
if ($RefreshCatalog -or !(Test-Path -LiteralPath $catalogPath)) {
    $catalog = Get-Catalog
    Save-Text $catalogPath (ConvertTo-Json -InputObject $catalog -Depth 5)
} else {
    $catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
}
$cities = @{}
if (Test-Path -LiteralPath $queuePath) {
    $sc = @(Import-Csv -LiteralPath $queuePath | Where-Object uf -EQ 'SC')
    $reference = @($sc | Where-Object ano -EQ $Year)
    if (!$reference.Count) {
        $latest = ($sc.ano | Measure-Object -Maximum).Maximum
        $reference = @($sc | Where-Object ano -EQ $latest)
    }
    foreach ($row in $reference) { $cities[(Normalize-Text $row.municipio_ou_equivalente)] = $row.codigo_ibge }
}

$resources = @($catalog.files | Where-Object { $_.year -eq $Year -and (!$Month -or $_.month -eq $Month) })
if (!$resources.Count) { throw "Nenhum ZIP no catálogo para ano $Year e mês $Month. Tente -RefreshCatalog." }
$failures = 0
foreach ($group in ($resources | Sort-Object month, name, id | Group-Object month)) {
    $label = '{0}-{1:00}' -f $Year, [int]$group.Name
    $folder = Join-Path $workRoot "dom-sc-$label"
    $progress = Join-Path $folder 'progresso'
    [IO.Directory]::CreateDirectory($progress) | Out-Null
    $lock = [IO.File]::Open((Join-Path $folder 'execucao.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    $states = [Collections.Generic.List[object]]::new()
    $skipped = 0
    try {
        $batches = foreach ($resource in $group.Group) {
            if ($resource.id -notmatch '^[0-9a-fA-F-]{36}$' -or $resource.name -notmatch '(\d{2})/(\d{2})/(20\d{2}).*\((\d+)\)') {
                throw "Entrada inválida no catálogo: $($resource.name)"
            }
            $date = '{0}-{1}-{2}' -f $Matches[3], $Matches[2], $Matches[1]
            if (!$date.StartsWith($label)) { throw "Data fora do mês: $date" }
            [pscustomobject]@{ date = $date; expected = [int]$Matches[4]; resource = $resource }
        }
        $dailyCounts = @{}
        foreach ($batchGroup in ($batches | Group-Object date)) { $dailyCounts[$batchGroup.Name] = $batchGroup.Count }
        foreach ($batch in $batches) {
            $resource = $batch.resource
            $suffix = if ($dailyCounts[$batch.date] -gt 1) { '-' + $resource.id } else { '' }
            $file = "dom-sc-publicacoes-$($batch.date)$suffix.zip"
            $zip = Join-Path $folder $file
            $checkpoint = Join-Path $progress "$($resource.id).json"
            $candidatesPath = Join-Path $progress "$($resource.id).jsonl"
            try {
                if ((Test-Path -LiteralPath $checkpoint) -and (Test-Path -LiteralPath $candidatesPath)) {
                    $old = Get-Content -LiteralPath $checkpoint -Raw -Encoding UTF8 | ConvertFrom-Json
                    if ($old.status -eq 'validado' -and $old.expected -eq $batch.expected -and $old.url -eq $resource.url) {
                        $copyMatches = (Test-Path -LiteralPath $zip -PathType Leaf) -and
                            $old.sha256 -eq (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
                        $receiptPath = "$zip.r2.json"
                        if (!$copyMatches -and (Test-Path -LiteralPath $receiptPath -PathType Leaf)) {
                            $receipt = Get-Content -LiteralPath $receiptPath -Raw -Encoding UTF8 | ConvertFrom-Json
                            $copyMatches = $receipt.status -eq 'arquivado_r2' -and $receipt.file -eq $file -and
                                $receipt.sha256 -eq $old.sha256 -and $receipt.sourceUrl -eq $resource.url -and
                                $receipt.key -like 'producao/diarios-oficiais/originais/v1/*'
                        }
                        if ($copyMatches) {
                            $states.Add($old)
                            $skipped++
                            continue
                        }
                    }
                }
                if (!(Test-Path -LiteralPath $zip)) {
                    if ($SomenteLocal) { throw 'ZIP sem cópia local nem recibo válido do R2.' }
                    Save-Archive $resource.url $zip $resource.bytes
                }
                $publications = @(Read-Publications $zip)
                if ($publications.Count -ne $batch.expected) { throw "Esperadas $($batch.expected) publicações. Lidas $($publications.Count)." }
                $candidates = @(Select-Publications $publications $resource.id)
                $encoded = @($candidates | ForEach-Object { ConvertTo-Json -InputObject $_ -Compress })
                Save-Text $candidatesPath ($encoded -join [Environment]::NewLine)
                $state = [pscustomobject]@{ id = $resource.id; date = $batch.date; status = 'validado'
                    url = $resource.url; file = $file; expected = $batch.expected; publications = $publications.Count
                    candidates = $candidates.Count; sha256 = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash }
                Save-Text $checkpoint (ConvertTo-Json -InputObject $state)
                $states.Add($state)
                Write-Host "$($batch.date) validado. $($publications.Count) publicações, $($candidates.Count) candidatas."
            } catch {
                $message = $_.Exception.Message
                $states.Add([pscustomobject]@{id = $resource.id; date = $batch.date; status = 'pendente'; file = $file; url = $resource.url; error = $message})
                $failures++
                Write-Warning "$($batch.date) pendente. $message"
            } finally {
                $publications = $null
                $candidates = $null
                $encoded = $null
                if ([GC]::GetTotalMemory($false) -gt 300MB) {
                    [Runtime.GCSettings]::LargeObjectHeapCompactionMode = [Runtime.GCLargeObjectHeapCompactionMode]::CompactOnce
                    [GC]::Collect(2, [GCCollectionMode]::Optimized, $true, $true)
                }
            }
        }
        $codes = [Collections.Generic.HashSet[string]]::new()
        $lines = [Collections.Generic.List[string]]::new()
        foreach ($state in $states) {
            if ($state.status -ne 'validado') { continue }
            foreach ($line in Get-Content -LiteralPath (Join-Path $progress "$($state.id).jsonl") -Encoding UTF8) {
                if ($line -and $codes.Add(([regex]::Match($line, '"codigo_ato":"(\d+)"')).Groups[1].Value)) { $lines.Add($line) }
            }
        }
        Save-Text (Join-Path $folder 'atos-para-revisao.jsonl') ($lines -join [Environment]::NewLine)
        Save-Text (Join-Path $folder 'manifesto.json') (ConvertTo-Json -InputObject $states.ToArray() -Depth 4)
        $confirmed = @($states | Where-Object status -EQ 'validado')
        $sum = ($confirmed | Measure-Object publications -Sum).Sum
        Write-Host "$label. $($confirmed.Count)/$($states.Count) lotes validados, $skipped reaproveitados, $sum publicações, $($lines.Count) atos para revisão."
    } finally { $lock.Dispose() }
}
if ($failures) { exit 1 }
