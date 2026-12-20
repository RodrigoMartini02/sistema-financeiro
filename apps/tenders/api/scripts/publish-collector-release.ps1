<#
.SYNOPSIS
  Publica uma versao fixa da API de Licitacoes para a coleta no PC rodar dela (e nao da pasta de trabalho).

.DESCRIPTION
  Plano .plans/coleta-estruturada-licitacoes.md, etapa "rodar sempre de uma versao publicada do main".
  Extrai apps/tenders/api do commit pedido (git archive: so le o repositorio), instala as dependencias com npm ci
  e grava <ReleasesDir>\atual.txt apontando para a pasta. Uma versao ja publicada e reaproveitada.
  Nao faz fetch: atualize a referencia antes (git fetch origin) se quiser o main mais recente.

.PARAMETER Ref
  Commit, branch ou tag. Padrao: origin/main.

.PARAMETER Repository
  Raiz do repositorio. Padrao: a do proprio script.

.PARAMETER ReleasesDir
  Pasta das versoes. Padrao: C:\tmp\coletor\releases.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\publish-collector-release.ps1
#>
[CmdletBinding()]
param(
    [string]$Ref = 'origin/main',
    [string]$Repository,
    [string]$ReleasesDir = 'C:\tmp\coletor\releases'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

function Stop-Script {
    param([string]$Message)
    Write-Host "ERRO: $Message" -ForegroundColor Red
    exit 1
}

if (-not $Repository) {
    $Repository = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path
}
foreach ($tool in @('git', 'node', 'npm', 'tar')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Stop-Script "$tool nao foi encontrado no PATH."
    }
}
$nodeVersion = ((& node --version) | Out-String).Trim()
if ($nodeVersion -notmatch '^v22\.') {
    Stop-Script "Node $nodeVersion no PATH: a coleta usa a versao 22.17.0. Ponha o Node 22 na frente do PATH."
}

$commit = ((& git -C $Repository rev-parse --verify "$Ref^{commit}") | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') {
    Stop-Script "Referencia nao encontrada: $Ref"
}
$target = Join-Path $ReleasesDir $commit.Substring(0, 12)
$marker = Join-Path $target '.pronto'
$apiDirectory = Join-Path $target 'apps\tenders\api'

if (Test-Path -LiteralPath $marker) {
    Write-Host "Versao $($commit.Substring(0, 12)) ja publicada em $target."
} else {
    New-Item -ItemType Directory -Force -Path $ReleasesDir | Out-Null
    $staging = "$target.parcial"
    if (Test-Path -LiteralPath $staging) {
        Remove-Item -LiteralPath $staging -Recurse -Force
    }
    New-Item -ItemType Directory -Path $staging | Out-Null
    $archive = Join-Path $ReleasesDir "$($commit.Substring(0, 12)).tar"
    & git -C $Repository archive --format=tar --output=$archive $commit apps/tenders/api
    if ($LASTEXITCODE -ne 0) { Stop-Script 'git archive falhou.' }
    & tar -x -f $archive -C $staging
    if ($LASTEXITCODE -ne 0) { Stop-Script 'Falha ao extrair a versao.' }
    Remove-Item -LiteralPath $archive -Force
    Write-Host "Instalando dependencias (npm ci) em $staging ..."
    & npm ci --prefix (Join-Path $staging 'apps\tenders\api') --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Stop-Script 'npm ci falhou; a versao nao foi publicada.' }
    Set-Content -LiteralPath (Join-Path $staging '.pronto') -Value $commit -Encoding ASCII
    Rename-Item -LiteralPath $staging -NewName (Split-Path -Leaf $target)
    Write-Host "Versao $($commit.Substring(0, 12)) publicada em $target."
}

Set-Content -LiteralPath (Join-Path $ReleasesDir 'atual.txt') -Value $target -Encoding ASCII
Write-Host "Versao atual da coleta: $target"
Write-Host "Script da coleta: $(Join-Path $apiDirectory 'scripts\run-collector-on-pc.ps1')"
