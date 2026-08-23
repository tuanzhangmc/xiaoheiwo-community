#!/usr/bin/env bash
#  罗小黑窝 / 同人创作  一键部署脚本 (Ubuntu 20.04 / 22.04 / 24.04)
#  功能：
#    1) 系统更新 & 基础工具安装 (apt-transport-https / curl / wget / vim)
#    2) 安装 Node.js 20 LTS (nodesource 仓库)
#    3) 安装 Apache2 + 启用必要模块 (proxy / proxy_http / proxy_wstunnel
#       / rewrite / headers / ssl / socache_shmcb)
#    4) 放置整站文件到 /var/www/xiaoheiwo/htdocs
#    5) 写入 Apache 虚拟主机 + 反向代理配置（80/443 -> 8080/8081）
#    6) 写入 systemd 单元文件 xiaoheiwo.service 管理 Node 后端
#    7) （可选）自动申请 Let's Encrypt 证书 (certbot)
#    8) 安装后端 node_modules、启动服务、自启设置
#    9) 打印最终访问地址 & 健康检查
#  使用方式（在 Ubuntu 主机上执行）：
#    sudo bash install-xiaoheiwo.sh
#  可选参数（自动申请证书，需要先解析好域名）：
#    sudo DOMAIN=your.domain.com ADMIN_EMAIL=you@your.domain.com bash install-xiaoheiwo.sh
#  作者：罗小黑窝部署脚本

set -e

# ---------- 颜色输出 ----------
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}   $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
err()   { echo -e "${RED}[ERR]${NC}  $*"; exit 1; }

# ---------- 变量 ----------
DOMAIN=${DOMAIN:-}
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@example.com}
SITE_ROOT="/var/www/xiaoheiwo"
HTDOCS_SRC="$(cd "$(dirname "$0")/.." && pwd)/htdocs-package"
# 如果 htdocs-package 不存在，则使用脚本所在 dir 向上一级的 htdocs 副本目录
if [ ! -d "$HTDOCS_SRC" ]; then
    HTDOCS_SRC="/root/htdocs"
fi
BACKEND_DIR="${SITE_ROOT}/htdocs/xiaoheiwo/chat"
SERVICE_NAME="xiaoheiwo"

# ---------- root 检查 ----------
if [ "$(id -u)" -ne 0 ]; then
    err "请使用 sudo 运行此脚本：sudo bash $0"
fi

# ---------- 系统与版本 ----------
if [ ! -f /etc/os-release ]; then
    err "无法识别操作系统，此脚本仅适用于 Ubuntu/Debian"
fi
. /etc/os-release
UBUNTU_OK=0
for codename in "focal" "jammy" "noble"; do
    [ "$UBUNTU_CODENAME" = "$codename" ] && UBUNTU_OK=1
done
[ "$ID" = "debian" ] && UBUNTU_OK=1
if [ $UBUNTU_OK -eq 0 ]; then
    warn "检测到系统：$PRETTY_NAME，未在官方验证列表中，但仍继续尝试..."
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo -e "\n${GREEN}==========================================${NC}"
echo -e "${GREEN}  罗小黑窝 / 同人创作 一键部署脚本${NC}"
echo -e "${GREEN}==========================================${NC}"
echo -e "  系统:       $PRETTY_NAME"
echo -e "  站点根目录: $SITE_ROOT"
echo -e "  后端目录:   $BACKEND_DIR"
echo -e "  域名:       ${DOMAIN:-<未指定，仅本机IP访问>}"
echo -e "  管理员邮箱: $ADMIN_EMAIL"
echo ""
read -rp "  确认继续部署吗? (y/N) " confirm
[ "$confirm" != "y" ] && [ "$confirm" != "Y" ] && { info "用户取消部署"; exit 0; }

# ---------- 1) 系统更新 ----------
info "[1/9] 执行 apt update / 安装基础工具..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -qq
apt-get install -y -qq ca-certificates curl gnupg wget vim unzip tar rsync >/dev/null
ok "基础工具安装完成"

# ---------- 2) 安装 Node.js 20 LTS ----------
info "[2/9] 安装 Node.js 20 LTS ..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d 'v')" -lt 18 ]; then
    if [ ! -f /etc/apt/sources.list.d/nodesource.list ]; then
        mkdir -p /etc/apt/keyrings
        curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
            | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg 2>/dev/null
        echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_20.x nodistro main" \
            > /etc/apt/sources.list.d/nodesource.list
        apt-get update -y -qq
    fi
    apt-get install -y -qq nodejs >/dev/null
fi
NODE_V=$(node -v)
NPM_V=$(npm -v 2>/dev/null || echo "无npm")
ok "Node.js: $NODE_V   npm: $NPM_V"

# ---------- 3) 安装 Apache2 ----------
info "[3/9] 安装 Apache2 + 启用模块..."
apt-get install -y -qq apache2 >/dev/null
for mod in proxy proxy_http proxy_wstunnel rewrite headers ssl socache_shmcb env dir mime setenvif; do
    a2enmod -q "$mod" 2>/dev/null || true
done
systemctl enable apache2 >/dev/null 2>&1 || true
ok "Apache2 安装完成并启用所需模块"

# ---------- 4) 放置整站文件 ----------
info "[4/9] 同步整站文件到 $SITE_ROOT ..."
mkdir -p "$SITE_ROOT"

# 优先使用打包目录，否则回退到脚本同级
if [ -d "$HTDOCS_SRC" ]; then
    info "  从 $HTDOCS_SRC 同步..."
    rsync -a --delete "$HTDOCS_SRC/" "$SITE_ROOT/htdocs/"
elif [ -d "$SCRIPT_DIR/htdocs-package" ]; then
    info "  从 $SCRIPT_DIR/htdocs-package 同步..."
    rsync -a --delete "$SCRIPT_DIR/htdocs-package/" "$SITE_ROOT/htdocs/"
else
    warn "未找到打包的 htdocs 目录，请先把 Windows 上的 htdocs 整个放到 $SITE_ROOT/htdocs"
fi

# 权限修正（允许 www-data 读，允许 node 写上传目录）
mkdir -p "${SITE_ROOT}/htdocs/xiaoheiwo/chat/uploads" \
         "${SITE_ROOT}/htdocs/xiaoheiwo/fan/uploads" \
         "${SITE_ROOT}/htdocs/xiaoheiwo/fan/data"
chown -R www-data:www-data "$SITE_ROOT/htdocs"
find "$SITE_ROOT/htdocs" -type d -exec chmod 755 {} \;
find "$SITE_ROOT/htdocs" -type f -exec chmod 644 {} \;
chown -R "$(logname 2>/dev/null || root):$(id -gn 2>/dev/null || root)" \
    "${SITE_ROOT}/htdocs/xiaoheiwo/chat/uploads" \
    "${SITE_ROOT}/htdocs/xiaoheiwo/fan/uploads" \
    "${SITE_ROOT}/htdocs/xiaoheiwo/fan/data" 2>/dev/null || true
chmod -R u+w,go-w \
    "${SITE_ROOT}/htdocs/xiaoheiwo/chat/uploads" \
    "${SITE_ROOT}/htdocs/xiaoheiwo/fan/uploads" \
    "${SITE_ROOT}/htdocs/xiaoheiwo/fan/data" 2>/dev/null || true
ok "文件同步完成"

# ---------- 5) Apache 虚拟主机 + 反代 ----------
info "[5/9] 写入 Apache 虚拟主机配置..."
VHOST_CONF="/etc/apache2/sites-available/xiaoheiwo.conf"
cat > "$VHOST_CONF" <<APACHECONF
<VirtualHost *:80>
    ServerAdmin ${ADMIN_EMAIL}
    ${DOMAIN:+ServerName ${DOMAIN}}

    DocumentRoot ${SITE_ROOT}/htdocs
    <Directory ${SITE_ROOT}/htdocs>
        Options Indexes FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    <IfModule mod_proxy.c>
        ProxyPreserveHost On
        ProxyRequests Off

        # WebSocket 代理到 Node 8080
        <IfModule proxy_wstunnel_module>
            ProxyPass /xiaoheiwo/chat/ws ws://127.0.0.1:8080/ws
            ProxyPassReverse /xiaoheiwo/chat/ws ws://127.0.0.1:8080/ws
        </IfModule>

        # HTTP 代理到 Node 8081
        <IfModule proxy_http_module>
            ProxyPass /xiaoheiwo/chat/upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPassReverse /xiaoheiwo/chat/upload/avatar http://127.0.0.1:8081/upload/avatar

            ProxyPass /xiaoheiwo/chat/uploads http://127.0.0.1:8081/uploads
            ProxyPassReverse /xiaoheiwo/chat/uploads http://127.0.0.1:8081/uploads

            ProxyPass /xiaoheiwo/chat/bili-proxy http://127.0.0.1:8081/bili-proxy
            ProxyPassReverse /xiaoheiwo/chat/bili-proxy http://127.0.0.1:8081/bili-proxy

            ProxyPass /api/fan/ http://127.0.0.1:8081/api/fan/
            ProxyPassReverse /api/fan/ http://127.0.0.1:8081/api/fan/

            # 妖灵社区 · 通行证 SSO API（8082）
            ProxyPass /api/yaoLing/ http://127.0.0.1:8082/api/yaoLing/
            ProxyPassReverse /api/yaoLing/ http://127.0.0.1:8082/api/yaoLing/
            ProxyPassReverseCookieDomain 127.0.0.1:8082 xiaoheiwo.cn
            ProxyPassReverseCookiePath / /

            # 客户端 SDK API（/api/client/* → 8081）
            ProxyPass /api/client/ http://127.0.0.1:8081/api/client/
            ProxyPassReverse /api/client/ http://127.0.0.1:8081/api/client/

            # 给套壳客户端使用的简短 WebSocket 路径
            ProxyPass /ws ws://127.0.0.1:8080/ws
            ProxyPassReverse /ws ws://127.0.0.1:8080/ws

            ProxyPass /fan/uploads/ http://127.0.0.1:8081/fan/uploads/
            ProxyPassReverse /fan/uploads/ http://127.0.0.1:8081/fan/uploads/

            ProxyPass /fan/ http://127.0.0.1:8081/fan/
            ProxyPassReverse /fan/ http://127.0.0.1:8081/fan/

            ProxyPass /uploads/ http://127.0.0.1:8081/uploads/
            ProxyPassReverse /uploads/ http://127.0.0.1:8081/uploads/

            ProxyPass /upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPassReverse /upload/avatar http://127.0.0.1:8081/upload/avatar

            ProxyPass /bili-proxy http://127.0.0.1:8081/bili-proxy
            ProxyPassReverse /bili-proxy http://127.0.0.1:8081/bili-proxy
        </IfModule>
    </IfModule>

    ErrorLog \${APACHE_LOG_DIR}/xiaoheiwo-error.log
    CustomLog \${APACHE_LOG_DIR}/xiaoheiwo-access.log combined
</VirtualHost>
APACHECONF

# 启用站点 & 禁用默认
a2dissite -q 000-default 2>/dev/null || true
a2ensite -q xiaoheiwo 2>/dev/null || true
apache2ctl configtest >/dev/null 2>&1 || warn "Apache 配置检查有警告，请稍后手动执行 apache2ctl configtest"
ok "Apache 虚拟主机写入完成"

# ---------- 6) systemd 单元文件 ----------
info "[6/9] 写入 $SERVICE_NAME.service 单元..."
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
cat > "$SERVICE_FILE" <<SYSTEMD
[Unit]
Description=Xiaoheiwo Node Backend (Chat WS 8080 / HTTP 8081)
After=network.target apache2.service

[Service]
Type=simple
User=www-data
WorkingDirectory=${BACKEND_DIR}
ExecStart=/usr/bin/node ${BACKEND_DIR}/websocket-server.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
Environment=TZ=Asia/Shanghai

# 允许读写上传目录
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/chat/uploads
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/fan/uploads
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/fan/data

[Install]
WantedBy=multi-user.target
SYSTEMD
systemctl daemon-reload
ok "systemd 单元写入完成"

# ---------- 7)（可选）申请 HTTPS 证书 ----------
if [ -n "$DOMAIN" ]; then
    info "[7/9] 检测域名 $DOMAIN 是否解析，可选用 certbot 自动申请 Let's Encrypt 证书..."
    apt-get install -y -qq certbot python3-certbot-apache >/dev/null 2>&1 || true
    if command -v certbot >/dev/null 2>&1; then
        SSL_CONF="/etc/apache2/sites-available/xiaoheiwo-ssl.conf"
        mkdir -p /etc/apache2/ssl
        # 先用自签名证书顶替
        if [ ! -f /etc/apache2/ssl/${DOMAIN}-selfsigned.crt ]; then
            openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
                -keyout /etc/apache2/ssl/${DOMAIN}-selfsigned.key \
                -out /etc/apache2/ssl/${DOMAIN}-selfsigned.crt \
                -subj "/C=CN/ST=Beijing/L=Beijing/O=Xiaoheiwo/OU=Dev/CN=${DOMAIN}" 2>/dev/null || true
        fi
        cat > "$SSL_CONF" <<SSLCONF
<IfModule mod_ssl.c>
<VirtualHost *:443>
    ServerAdmin ${ADMIN_EMAIL}
    ServerName ${DOMAIN}

    DocumentRoot ${SITE_ROOT}/htdocs
    <Directory ${SITE_ROOT}/htdocs>
        Options Indexes FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    SSLEngine on
    SSLCertificateFile    /etc/apache2/ssl/${DOMAIN}-selfsigned.crt
    SSLCertificateKeyFile /etc/apache2/ssl/${DOMAIN}-selfsigned.key

    <IfModule mod_proxy.c>
        ProxyPreserveHost On
        ProxyRequests Off

        <IfModule proxy_wstunnel_module>
            ProxyPass /xiaoheiwo/chat/ws wss://127.0.0.1:8080/ws
            ProxyPassReverse /xiaoheiwo/chat/ws wss://127.0.0.1:8080/ws
        </IfModule>

        <IfModule proxy_http_module>
            ProxyPass /xiaoheiwo/chat/upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPassReverse /xiaoheiwo/chat/upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPass /xiaoheiwo/chat/uploads http://127.0.0.1:8081/uploads
            ProxyPassReverse /xiaoheiwo/chat/uploads http://127.0.0.1:8081/uploads
            ProxyPass /xiaoheiwo/chat/bili-proxy http://127.0.0.1:8081/bili-proxy
            ProxyPassReverse /xiaoheiwo/chat/bili-proxy http://127.0.0.1:8081/bili-proxy
            ProxyPass /api/fan/ http://127.0.0.1:8081/api/fan/
            ProxyPassReverse /api/fan/ http://127.0.0.1:8081/api/fan/
            ProxyPass /api/yaoLing/ http://127.0.0.1:8082/api/yaoLing/
            ProxyPassReverse /api/yaoLing/ http://127.0.0.1:8082/api/yaoLing/
            ProxyPassReverseCookieDomain 127.0.0.1:8082 xiaoheiwo.cn
            ProxyPassReverseCookiePath / /
            ProxyPass /api/client/ http://127.0.0.1:8081/api/client/
            ProxyPassReverse /api/client/ http://127.0.0.1:8081/api/client/
            ProxyPass /ws ws://127.0.0.1:8080/ws
            ProxyPassReverse /ws ws://127.0.0.1:8080/ws
            ProxyPass /fan/uploads/ http://127.0.0.1:8081/fan/uploads/
            ProxyPassReverse /fan/uploads/ http://127.0.0.1:8081/fan/uploads/
            ProxyPass /fan/ http://127.0.0.1:8081/fan/
            ProxyPassReverse /fan/ http://127.0.0.1:8081/fan/
            ProxyPass /uploads/ http://127.0.0.1:8081/uploads/
            ProxyPassReverse /uploads/ http://127.0.0.1:8081/uploads/
            ProxyPass /upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPassReverse /upload/avatar http://127.0.0.1:8081/upload/avatar
            ProxyPass /bili-proxy http://127.0.0.1:8081/bili-proxy
            ProxyPassReverse /bili-proxy http://127.0.0.1:8081/bili-proxy
        </IfModule>
    </IfModule>

    BrowserMatch "MSIE [2-5]" nokeepalive ssl-unclean-shutdown downgrade-1.0 force-response-1.0
    ErrorLog \${APACHE_LOG_DIR}/xiaoheiwo-ssl-error.log
    CustomLog \${APACHE_LOG_DIR}/xiaoheiwo-ssl-access.log combined
</VirtualHost>
</IfModule>
SSLCONF
        a2ensite -q xiaoheiwo-ssl 2>/dev/null || true
        ok "HTTPS 虚拟主机已写入（自签名证书）"
        info "  如需正式 Let's Encrypt，请手动执行："
        echo "      sudo certbot --apache -d $DOMAIN -m $ADMIN_EMAIL --agree-tos --no-eff-email"
    fi
else
    info "[7/9] 未指定 DOMAIN，跳过 HTTPS 配置（可后续单独加）"
fi

# ---------- 8) 安装后端依赖 & 启动 ----------
info "[8/9] 安装 Node 后端依赖 (npm install) ..."
if [ -d "$BACKEND_DIR" ] && [ -f "$BACKEND_DIR/package.json" ]; then
    cd "$BACKEND_DIR"
    # 兼容国内源
    npm config set registry https://registry.npmmirror.com 2>/dev/null || true
    npm install --omit=dev --no-audit --no-fund --loglevel=error 2>&1 | tail -n 20 || true
fi
systemctl enable --now "$SERVICE_NAME" 2>&1 | tail -n 5 || true
systemctl restart apache2 2>&1 | tail -n 3 || true
sleep 3
ok "Node 后端依赖安装完成，服务启动"

# ---------- 9) 健康检查 ----------
info "[9/9] 执行健康检查..."
SERVICE_STATUS=$(systemctl is-active "$SERVICE_NAME" 2>/dev/null || echo "unknown")
APACHE_STATUS=$(systemctl is-active apache2 2>/dev/null || echo "unknown")
API_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8081/api/fan/tags 2>/dev/null || echo "000")
FAN_CODE=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1/fan/index.html 2>/dev/null || echo "000")
PUB_IP=$(curl -s --max-time 3 ifconfig.me 2>/dev/null || echo "<本机IP>")

echo ""
echo -e "${GREEN}==========================================${NC}"
echo -e "${GREEN}  🎉 部署完成！${NC}"
echo -e "${GREEN}==========================================${NC}"
echo "  后端服务 [$SERVICE_NAME]  : $SERVICE_STATUS"
echo "  Apache2 服务            : $APACHE_STATUS"
echo "  同人创作 API (端口8081) : HTTP $API_CODE"
echo "  同人创作页 (通过Apache) : HTTP $FAN_CODE"
echo ""
echo "  🌐 访问地址："
if [ -n "$DOMAIN" ]; then
    echo "      HTTP:  http://$DOMAIN/"
    echo "      HTTPS: https://$DOMAIN/ (自签名，可选 certbot 转正)"
    echo "      同人创作: http://$DOMAIN/fan/index.html"
else
    echo "      http://$PUB_IP/"
    echo "      http://$PUB_IP/fan/index.html  (同人创作)"
    echo "      http://$PUB_IP/xiaoheiwo/  (小黑窝入口)"
fi
echo ""
echo "  🛠  常用命令："
echo "      查看后端状态:  sudo systemctl status $SERVICE_NAME"
echo "      重启后端:      sudo systemctl restart $SERVICE_NAME"
echo "      查看后端日志:  sudo journalctl -u $SERVICE_NAME -f -n 100"
echo "      重启Apache:    sudo systemctl restart apache2"
echo "      Apache配置检查: sudo apache2ctl configtest"
echo "      停止全站:      sudo systemctl stop apache2 && sudo systemctl stop $SERVICE_NAME"
echo ""
echo "  💾 关键路径："
echo "      站点根:    $SITE_ROOT/htdocs"
echo "      后端入口:   $BACKEND_DIR/websocket-server.js"
echo "      Apache VHost: /etc/apache2/sites-available/xiaoheiwo.conf"
echo "      systemd单元:  /etc/systemd/system/$SERVICE_NAME.service"
echo ""
info "✅ 全部步骤完成"
