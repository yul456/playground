# 페이지 도우미 업데이트. 같은 폴더의 "업데이트.cmd"를 더블클릭하면 돈다 (2026-11-30 사용자 요청, 1.40.0).
# 사이트에서 새 ZIP을 임시 폴더에 받아 풀고, 이 폴더의 파일을 새 판으로 바꾼다.
# 폴더는 지우지 않고 안의 파일만 바꿔서 경로가 그대로다. 크롬은 같은 확장 프로그램으로 보고 설정도 남는다.
# 다 바꾼 뒤 확장 프로그램 창의 "다시 불러오기"(또는 chrome://extensions의 새로고침)를 누르면 적용된다.
# 이 파일은 한글을 담아서 UTF-8(BOM)로 둔다. 윈도우 PowerShell 5.1은 BOM이 없으면 한글을 잘못 읽는다.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # 받는 중 진행 표시가 윈도우 PowerShell에서 받기를 크게 늦춘다
$url = 'https://yul456.github.io/playground/photo-saver/photo-saver.zip'
$name = '페이지 도우미'

function Read-Manifest($folder) {
  $path = Join-Path $folder 'manifest.json'
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  return Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
}

# 폴더 안 파일들의 상대 경로 (소문자로 견준다. 윈도우는 대소문자를 가리지 않는다)
function Get-Files($folder) {
  $base = (Get-Item -LiteralPath $folder).FullName.TrimEnd('\', '/')
  Get-ChildItem -LiteralPath $base -Recurse -File -Force | ForEach-Object {
    [pscustomobject]@{ Path = $_.FullName; Rel = $_.FullName.Substring($base.Length + 1) }
  }
}

$dir = $PSScriptRoot
$work = Join-Path ([IO.Path]::GetTempPath()) ('page-helper-update-' + [Guid]::NewGuid().ToString('N'))
try {
  # 엉뚱한 폴더의 파일을 지우지 않게, 이 폴더가 페이지 도우미인지 먼저 본다
  $old = Read-Manifest $dir
  if (-not $old -or $old.name -ne $name) { throw "이 폴더는 페이지 도우미 폴더가 아니라서 바꾸지 않습니다: $dir" }
  Write-Host "지금 판: $($old.version)"
  Write-Host '새 판을 받는 중입니다...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  New-Item -ItemType Directory -Path $work | Out-Null
  $zip = Join-Path $work 'photo-saver.zip'
  # 주소 뒤의 값은 중간에 남아 있는 예전 ZIP을 받지 않으려는 것이다
  Invoke-WebRequest -Uri ('{0}?t={1}' -f $url, [DateTime]::UtcNow.Ticks) -OutFile $zip -UseBasicParsing
  $files = Join-Path $work 'files'
  Expand-Archive -LiteralPath $zip -DestinationPath $files
  $new = Read-Manifest $files
  if (-not $new -or $new.name -ne $name) { throw '받은 파일이 페이지 도우미가 아닙니다.' }
  if ($new.version -eq $old.version) {
    Write-Host "이미 최신 판입니다 ($($new.version)). 바꾸지 않았습니다."
    exit 0
  }

  # 새 파일을 넣고, 새 판에 없는 파일은 지운다
  $keep = @{}
  foreach ($file in Get-Files $files) {
    $target = Join-Path $dir $file.Rel
    $parent = Split-Path -Parent $target
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent | Out-Null }
    Copy-Item -LiteralPath $file.Path -Destination $target -Force
    $keep[$file.Rel.ToLowerInvariant()] = $true
  }
  foreach ($file in Get-Files $dir) {
    if (-not $keep.ContainsKey($file.Rel.ToLowerInvariant())) { Remove-Item -LiteralPath $file.Path -Force }
  }
  # 비게 된 폴더도 지운다 (깊은 것부터)
  Get-ChildItem -LiteralPath $dir -Recurse -Directory -Force | Sort-Object { $_.FullName.Length } -Descending | ForEach-Object {
    if (-not (Get-ChildItem -LiteralPath $_.FullName -Force)) { Remove-Item -LiteralPath $_.FullName -Force }
  }

  Write-Host ''
  Write-Host "업데이트했습니다: $($old.version) → $($new.version)" -ForegroundColor Green
  Write-Host '크롬에서 페이지 도우미 창을 열고 "다시 불러오기"를 누르면 새 판이 적용됩니다.'
} catch {
  Write-Host ''
  Write-Host "업데이트하지 못했습니다: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '다시 해 보거나, 전처럼 ZIP을 받아 폴더를 바꿔 주세요.'
  exit 1
} finally {
  if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
}
