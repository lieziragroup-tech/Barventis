param(
  [switch]$ForceSoul
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$orcaBotsRoot = Join-Path $env:USERPROFILE ".orca\bots"

$bots = @(
  @{ Name = "ayling"; Skills = @("ayling", "barventis-architect") },
  @{ Name = "nia";    Skills = @("nia", "antislop") },
  @{ Name = "izumi";  Skills = @("izumi", "antislop") },
  @{ Name = "akari";  Skills = @("akari", "antislop") }
)

if (-not (Test-Path $orcaBotsRoot)) {
  Write-Host "Folder $orcaBotsRoot belum ada." -ForegroundColor Yellow
  Write-Host "Buat dulu 4 bot (ayling, nia, izumi, akari) di Orca Desktop -> menu Bots, lalu jalankan ulang script ini." -ForegroundColor Cyan
  exit 0
}

$missing = @()
$synced = @()

foreach ($bot in $bots) {
  $name = $bot.Name
  $botDir = Join-Path $orcaBotsRoot $name
  if (-not (Test-Path $botDir)) {
    $missing += $name
    continue
  }

  $srcDir = Join-Path $PSScriptRoot "orca-bots\$name"
  $dstSoul = Join-Path $botDir "SOUL.md"
  $srcSoul = Join-Path $srcDir "SOUL.md"

  if ((-not (Test-Path $dstSoul)) -or $ForceSoul) {
    if (Test-Path $dstSoul) {
      Copy-Item $dstSoul "$dstSoul.bak" -Force
    }
    Copy-Item $srcSoul $dstSoul -Force
  }

  $dstMem = Join-Path $botDir "MEMORY.md"
  $srcMem = Join-Path $srcDir "MEMORY.md"
  $memNeedsSeed = -not (Test-Path $dstMem)
  if (-not $memNeedsSeed) {
    $existingMem = Get-Content $dstMem -Raw -ErrorAction SilentlyContinue
    if (-not ($existingMem -match "(?m)^-\s+")) {
      $memNeedsSeed = $true
    }
  }
  if ($memNeedsSeed) {
    Copy-Item $srcMem $dstMem -Force
  }

  $botSkillsDir = Join-Path $botDir "skills"
  if (-not (Test-Path $botSkillsDir)) {
    New-Item -ItemType Directory -Path $botSkillsDir -Force | Out-Null
  }

  foreach ($skill in $bot.Skills) {
    $srcSkill = Join-Path $repoRoot "skills\$skill"
    $dstSkill = Join-Path $botSkillsDir $skill
    if (Test-Path $srcSkill) {
      if (Test-Path $dstSkill) {
        Remove-Item $dstSkill -Recurse -Force
      }
      Copy-Item $srcSkill $dstSkill -Recurse -Force
    } else {
      Write-Warning "Skill sumber tidak ditemukan: $srcSkill"
    }
  }

  $synced += "$name ($($bot.Skills -join ', '))"
}

if ($synced.Count -gt 0) {
  Write-Host "Sinkronisasi selesai untuk bot:" -ForegroundColor Green
  $synced | ForEach-Object { Write-Host "  - $_" }
}

if ($missing.Count -gt 0) {
  Write-Host "`nBot berikut belum dibuat di Orca Desktop ($orcaBotsRoot):" -ForegroundColor Yellow
  $missing | ForEach-Object { Write-Host "  - $_" }
  Write-Host "Buat di Orca Desktop -> Bots (atau via chat bot pertama dengan orca bot create --offer), lalu jalankan kembali:" -ForegroundColor Cyan
  Write-Host "  powershell -ExecutionPolicy Bypass -File scripts/sync-orca-bots.ps1 -ForceSoul"
}
