#!/usr/bin/env bash
#  罗小黑窝 Node 后端快速注册服务（适用于已安装 Apache2/Node 的情况）
#  本脚本只做：
#    1) npm install 后端依赖
#    2) 写入 /etc/systemd/system/xiaoheiwo.service
#    3) 写入 /etc/apache2/sites-available/xiaoheiwo.conf (+反代)
#    4) 启用、重启
#  使用：sudo bash quick-setup-service.sh
set -e
SITE_ROOT="/var/www/xiaoheiwo"
BACKEND_DIR="${SITE_ROOT}/htdocs/xiaoheiwo/chat"
DOMAIN=${DOMAIN:-}
ADMIN_EMAIL=${ADMIN_EMAIL:-admin@example.com}
SERVICE_NAME="xiaoheiwo"

if [ "$(id -u)" -ne 0 ]; then echo "请 sudo 运行"; exit 1; fi
if [ ! -f "$BACKEND_DIR/package.json" ]; then
    echo "❌ 没找到 $BACKEND_DIR/package.json，请先执行 rsync-xiaoheiwo.ps1 同步文件！"
    exit 1
fi

cd "$BACKEND_DIR"
npm config set registry https://registry.npmmirror.com 2>/dev/null || true
npm install --omit=dev --no-audit --no-fund 2>&1 | tail -n 5

# systemd 单元
cat > /etc/systemd/system/${SERVICE_NAME}.service <<SYSTEMD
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
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/chat/uploads
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/fan/uploads
ReadWritePaths=${SITE_ROOT}/htdocs/xiaoheiwo/fan/data

[Install]
WantedBy=multi-user.target
SYSTEMD

# Apache 虚拟主机
a2enmod -q proxy proxy_http proxy_wstunnel rewrite headers ssl 2>/dev/null || true

cat > /etc/apache2/sites-available/xiaoheiwo.conf <<APACHE
<VirtualHost *:80>
    ServerAdmin ${ADMIN_EMAIL}
    ${DOMAIN:+ServerName ${DOMAIN}}
    DocumentRoot ${SITE_ROOT}/htdocs
    <Directory ${SITE_ROOT}/htdocs>
        Options Indexes FollowSymLinks AllowOverride All Require all granted
    </Directory>
    <IfModule mod_proxy.c>
        ProxyPreserveHost On
        <IfModule proxy_wstunnel_module>
            ProxyPass /xiaoheiwo/chat/ws ws://127.0.0.1:8080/ws
            ProxyPassReverse /xiaoheiwo/chat/ws ws://127.0.0.1:8080/ws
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
    ErrorLog \${APACHE_LOG_DIR}/xiaoheiwo-error.log
    CustomLog \${APACHE_LOG_DIR}/xiaoheiwo-access.log combined
</VirtualHost>
APACHE

a2dissite -q 000-default 2>/dev/null || true
a2ensite -q xiaoheiwo 2>/dev/null || true

systemctl daemon-reload
systemctl enable --now xiaoheiwo
systemctl restart apache2

sleep 2
echo ""
echo "✅  服务状态："
systemctl status xiaoheiwo --no-pager -l | head -n 8
echo ""
echo "🌐 健康检查："
echo "  同人创作 API  (本地端口): $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8081/api/fan/tags 2>/dev/null || echo '000')"
echo "  同人创作页面（Apache 80）: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/fan/index.html 2>/dev/null || echo '000')"
echo ""
echo "🛠  管理："
echo "  sudo systemctl status|restart|stop xiaoheiwo"
echo "  sudo journalctl -u xiaoheiwo -f"
echo "  sudo apache2ctl configtest && sudo systemctl restart apache2"
