#  罗小黑窝整站同步脚本  -  Windows PowerShell 版
#  功能：
#    把本机 C:\Apache24\htdocs 整个打包并通过 scp 推送到远程
#    Ubuntu 主机上，并自动放置到 /var/www/xiaoheiwo/htdocs
#    之后可在远程执行 install-xiaoheiwo.sh 完成部署。
#  前提（在本机 Windows 执行一次）：
#    1) 确保 Windows 已带 OpenSSH：
#        命令行输入 ssh -V  （Win10 1809+ / Win11 默认带）
#        如无：  设置→应用→可选功能→"添加功能"→搜索"OpenSSH"安装客户端
#    2) 确保能 ping 通远程 Ubuntu 主机 IP
#    3) 拥有远程主机用户名和密码（或密钥）
#  使用：
#    .\rsync-xiaoheiwo.ps1 -Server <服务器IP> -User root -Port 22
#  例如：
#    .\rsync-xiaoheiwo.ps1 -Server 192.168.1.100 -User root

param(
    [Parameter(Mandatory=$true)] [string]$Server,
    [Parameter(Mandatory=$false)] [string]$User = "root",
    [Parameter(Mandatory=$false)] [int]$Port = 22,
    [Parameter(Mandatory=$false)] [string]$LocalHtdocs = "C:\Apache24\htdocs",
    [Parameter(Mandatory=$false)] [string]$RemoteDir = "/var/www/xiaoheiwo"
)

$ErrorActionPreference = "Stop"

function Write-HostColor($msg, $color="Gray") {
    Write-Host $msg -ForegroundColor $color
}
function Step($n,$t) { Write-HostColor "`n[$n/5] $t" Cyan }
function OK($m)  { Write-HostColor "  OK   : $m" Green }
function WAR($m) { Write-HostColor "  WARN : $m" Yellow }
function ERR($m) { Write-HostColor "  ERR  : $m" Red; exit 1 }

# ---------- 环境检查 ----------
Write-HostColor "=====================================" Green
Write-HostColor "  罗小黑窝整站同步脚本 (Windows)" Green
Write-HostColor "=====================================" Green
Write-Host "  服务器:   $Server"
Write-Host "  用户:     $User"
Write-Host "  SSH 端口: $Port"
Write-Host "  本地目录: $LocalHtdocs"
Write-Host "  远程目录: $RemoteDir/htdocs"

# ssh 检查
if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
    ERR "未检测到 ssh 命令，请先在 Windows 安装 OpenSSH 客户端。"
}

# htdocs 检查
if (-not (Test-Path $LocalHtdocs)) {
    ERR "本地 htdocs 目录不存在：$LocalHtdocs"
}
$localFileCount = (Get-ChildItem $LocalHtdocs -Recurse -File | Measure-Object).Count
OK "本地检测到文件：$localFileCount 个"

# ---------- 1) 打包为 tar.gz ----------
Step 1 "打包本地 htdocs ..."
$tempDir = [System.IO.Path]::GetTempPath()
$tarFile  = Join-Path $tempDir "xiaoheiwo-htdocs.tar.gz"

# 使用 tar 打包（Win10+ 自带 tar）
if (Get-Command tar -ErrorAction SilentlyContinue) {
    Push-Location $LocalHtdocs
    tar -czf $tarFile --exclude="*.log" --exclude="node_modules" --exclude=".git" .
    Pop-Location
    $sizeKB = [math]::Round( (Get-Item $tarFile).Length / 1KB )
    OK "tar 打包完成，大小 ${sizeKB} KB -> $tarFile"
}
else {
    ERR "本机未找到 tar 命令，无法打包。"
}

# ---------- 2) SSH 登录检查 ----------
Step 2 "SSH 连通性 & 密码登录检查..."
Write-HostColor "  注意：如果是首次连接或使用密码登录，ssh 会弹窗/命令行提示输入密码。" Yellow

# 先让用户手动做一次 ssh 信任检查，避免后续卡住
$confirm = Read-Host "  准备好了？请确保远程主机已开启 ssh 服务，按 Y 继续 (Y/n)"
if ($confirm -ne "Y" -and $confirm -ne "y" -and $confirm -ne "") { exit 0 }

# ---------- 3) 上传 tar 包 ----------
Step 3 "上传 tar 包到远程主机 /tmp/ ..."
$remoteTmp = "/tmp/xiaoheiwo-htdocs.tar.gz"
$scpArgs = @(
    "-P", $Port,
    "-o", "StrictHostKeyChecking=accept-new",
    $tarFile,
    "${User}@${Server}:${remoteTmp}"
)
& scp @scpArgs
if ($LASTEXITCODE -ne 0) { ERR "scp 上传失败，请检查网络/用户名/密码/端口。" }
OK "上传到 ${User}@${Server}:${remoteTmp} 完成"

# ---------- 4) 远程解压到目标目录 ----------
Step 4 "远程创建目录并解压 tar 包..."
$remoteScript = @"
set -e
sudo mkdir -p ${RemoteDir}/htdocs
sudo tar -xzf ${remoteTmp} -C ${RemoteDir}/htdocs
sudo chown -R www-data:www-data ${RemoteDir}/htdocs || true
sudo find ${RemoteDir}/htdocs -type d -exec chmod 755 {} \;
sudo find ${RemoteDir}/htdocs -type f -exec chmod 644 {} \;
echo UNPACK_OK
rm -f ${remoteTmp}
"@
$bytes = [System.Text.Encoding]::UTF8.GetBytes($remoteScript)
$remoteScriptFile = Join-Path $tempDir "xiaoheiwo-unpack.sh"
[System.IO.File]::WriteAllBytes($remoteScriptFile, $bytes)

# 上传解压脚本
& scp -P $Port -o StrictHostKeyChecking=accept-new $remoteScriptFile "${User}@${Server}:/tmp/xiaoheiwo-unpack.sh"
# 远程执行
& ssh -p $Port -o StrictHostKeyChecking=accept-new "${User}@${Server}" "bash /tmp/xiaoheiwo-unpack.sh && rm -f /tmp/xiaoheiwo-unpack.sh"
if ($LASTEXITCODE -ne 0) { ERR "远程解压失败。" }
OK "远程目录 ${RemoteDir}/htdocs 已就位"

# ---------- 5) 上传 deploy 目录（install 脚本 + systemd unit） ----------
Step 5 "上传 deploy 目录到远程 /tmp/xiaoheiwo-deploy ..."
$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$deployTar = Join-Path $tempDir "xiaoheiwo-deploy.tar.gz"
Push-Location $deployDir
tar -czf $deployTar .
Pop-Location
& scp -P $Port -o StrictHostKeyChecking=accept-new $deployTar "${User}@${Server}:/tmp/xiaoheiwo-deploy.tar.gz"
& ssh -p $Port -o StrictHostKeyChecking=accept-new "${User}@${Server}" @"
mkdir -p /tmp/xiaoheiwo-deploy && tar -xzf /tmp/xiaoheiwo-deploy.tar.gz -C /tmp/xiaoheiwo-deploy && rm -f /tmp/xiaoheiwo-deploy.tar.gz
"@
if ($LASTEXITCODE -ne 0) { ERR "deploy 目录上传失败" }
OK "部署脚本已上传到 /tmp/xiaoheiwo-deploy"

# 清理本地临时文件
Remove-Item $tarFile -ErrorAction SilentlyContinue
Remove-Item $remoteScriptFile -ErrorAction SilentlyContinue
Remove-Item $deployTar -ErrorAction SilentlyContinue

# 打印下一步
Write-HostColor "`n=====================================" Green
Write-HostColor "  🎉 文件同步完成！" Green
Write-HostColor "=====================================" Green
Write-Host ""
Write-Host "  下一步（在远程 Ubuntu 主机上执行）："
Write-Host ""
Write-Host "    # 方案 A：全新环境，一键全装（推荐）"
Write-Host "    #   有域名+自动证书（先解析好A记录）："
Write-Host "    sudo DOMAIN=your.domain.com ADMIN_EMAIL=you@your.com bash /tmp/xiaoheiwo-deploy/install-xiaoheiwo.sh"
Write-Host ""
Write-Host "    #   无域名，只用 IP 访问："
Write-Host "    sudo bash /tmp/xiaoheiwo-deploy/install-xiaoheiwo.sh"
Write-Host ""
Write-Host "    # 方案 B：已装 Apache + Node，仅执行 systemd 服务注册"
Write-Host "    sudo bash /tmp/xiaoheiwo-deploy/quick-setup-service.sh"
Write-Host ""
