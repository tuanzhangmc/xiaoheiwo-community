# 将 htdocs tar 分割成 200MB 块（放项目目录避免被清理）
$src = 'C:\Apache24\xiaoheiwo-htdocs.tar'
$dir = 'C:\Apache24\chunks'
if (-not (Test-Path $src)) { Write-Host 'SRC_MISSING'; exit 1 }
if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$size = (Get-Item $src).Length
$chunk = 209715200
$fs = [System.IO.File]::OpenRead($src)
$buf = New-Object byte[] $chunk
$idx = 0
while ($true) {
    $read = $fs.Read($buf, 0, $buf.Length)
    if ($read -le 0) { break }
    $name = Join-Path $dir ('chunk_{0:D4}.bin' -f $idx)
    if ($read -eq $chunk) {
        [System.IO.File]::WriteAllBytes($name, $buf)
    } else {
        $part = New-Object byte[] $read
        [Array]::Copy($buf, $part, $read)
        [System.IO.File]::WriteAllBytes($name, $part)
    }
    $idx++
    if ($read -lt $chunk) { break }
}
$fs.Close()
$total = [math]::Ceiling($size / $chunk)
Write-Host ("CHUNK_DONE count=" + $idx + " expected=" + $total + " totalMB=" + [math]::Round($size/1MB,1))
