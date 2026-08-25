# 罗小黑窝 / 同人创作 部署到 Ubuntu 主机

## 📦 一、整体架构

```
        ┌──────────────────────────────────────────────┐
浏览器  │                                              │  Ubuntu 主机
请求 ──►│ 80 (HTTP) / 443 (HTTPS)  Apache2 反代       │
        │   ├──► /fan/*          ──► 127.0.0.1:8081    │
        │   ├──► /api/fan/*      ──► 127.0.0.1:8081    │
        │   ├──► /fan/uploads/*  ──► 127.0.0.1:8081    │
        │   ├──► /uploads/*      ──► 127.0.0.1:8081    │
        │   ├──► /upload/avatar  ──► 127.0.0.1:8081    │
        │   ├──► /bili-proxy     ──► 127.0.0.1:8081    │
        │   └──► /xiaoheiwo/chat/ws  ──► WS 127.0.0.1:8080 │
        │                                              │
        │  8080 端口：WebSocket 聊天 + 论坛消息         │
        │  8081 端口：所有 HTTP API + 静态文件服务       │
        └──────────────────────────────────────────────┘
```

后端 Node 进程通过 `systemd` 托管（`xiaoheiwo.service`），开机自启、崩溃自动重启。

---

## 🚀 二、推荐部署路径（3 步完成）

### 第 1 步：在 Windows 本机打包并上传到 Ubuntu

打开 **PowerShell**，进入部署脚本目录：

```powershell
cd C:\Apache24\htdocs\xiaoheiwo\chat\deploy
```

执行同步脚本（替换下面的 IP / 用户）：

```powershell
# 使用默认 root 账户和 22 端口
.\rsync-xiaoheiwo.ps1 -Server 你的Ubuntu公网IP -User root

# 如果是其他用户 / 非默认端口：
.\rsync-xiaoheiwo.ps1 -Server 192.168.1.100 -User ubuntu -Port 22
```

> 💡 这一步做了什么：
> 1. 把 `C:\Apache24\htdocs` 打包成 `xiaoheiwo-htdocs.tar.gz`（自动排除 node_modules / .git / *.log）
> 2. 用 `scp` 上传到 Ubuntu 的 `/tmp/`
> 3. 远程解压到 `/var/www/xiaoheiwo/htdocs` 并修正权限
> 4. 把整个 `deploy/` 目录也上传到 `/tmp/xiaoheiwo-deploy/`

如果脚本执行中途卡住，多半是 SSH 首次登录需要你**手动在命令行输入 yes 或密码**，看到提示请不要直接关闭窗口。

---

### 第 2 步：在 Ubuntu 主机上登录并执行一键安装

**SSH 登录到 Ubuntu**：

```bash
ssh root@你的Ubuntu公网IP
```

**进入部署目录并执行一键脚本：**

```bash
# 方案 A：无域名，只用 IP 访问（本机/内网 IP）
sudo bash /tmp/xiaoheiwo-deploy/install-xiaoheiwo.sh

# 方案 B：有域名，准备好 HTTPS + 证书
# 先到你的域名服务商把 A 记录指向这台主机，等 DNS 生效后再执行：
sudo DOMAIN=fan.yourdomain.com ADMIN_EMAIL=you@yourdomain.com \
     bash /tmp/xiaoheiwo-deploy/install-xiaoheiwo.sh
```

脚本执行过程中会问你 `确认继续部署吗? (y/N)`，输入 **`y`** 回车即可。

脚本会自动：
1. `apt update` + 装基础工具
2. 装 Node.js 20 LTS
3. 装 Apache2 并启用 proxy / proxy_http / proxy_wstunnel / ssl 等模块
4. 写入虚拟主机 + 反向代理配置
5. 写 `systemd` 单元并启动 Node 后端
6. （可选）写 HTTPS 虚拟主机 + 自签名证书（可后续用 certbot 转正）
7. 健康检查并打印访问地址

---

### 第 3 步：浏览器访问验证

- **没有域名**：打开 `http://你的服务器IP/` 看首页
  - 同人创作：`http://你的服务器IP/fan/index.html`
  - 小黑窝聊天室：`http://你的服务器IP/xiaoheiwo/chat/`

- **有域名且已解析**：`http://fan.yourdomain.com/` / `https://fan.yourdomain.com/`

打开后：
- 控制台没有红色报错
- 能正常进入同人创作页
- 能正常注册登录 / 上传作品 / 进入聊天室发消息
- 作品封面图片能正常加载（不是裂开的图）

如果一切正常，部署完成 🎉

### 第 4 步：安装 MySQL / MariaDB 并迁移数据

后端存储已迁移为 **MySQL / MariaDB 为主 + JSON 文件同步备份（双写）**，必须安装数据库：

```bash
# 安装 MariaDB（也可用 MySQL，用法一致）
sudo apt install -y mariadb-server
sudo systemctl enable --now mariadb

# 创建数据库与专用账号（密码请替换为强密码）
sudo mariadb <<'EOF'
CREATE DATABASE IF NOT EXISTS xiaoheiwo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'xiaoheiwo'@'localhost' IDENTIFIED BY '你的强密码';
GRANT ALL PRIVILEGES ON xiaoheiwo.* TO 'xiaoheiwo'@'localhost';
FLUSH PRIVILEGES;
EOF

# 建表（16 张数据表，均为 JSON 存储）
cd /var/www/xiaoheiwo/htdocs
sudo mariadb xiaoheiwo < schema.sql
```

后端连接配置：把根目录 `db.config.json` 按实际账号填写（也可用环境变量 `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME` 覆盖，默认 `127.0.0.1:3306` 库 `xiaoheiwo`）：

```json
{ "host": "127.0.0.1", "port": 3306, "user": "xiaoheiwo", "password": "你的强密码", "database": "xiaoheiwo" }
```

服务器上已有旧 JSON 数据（`chat/data/`、`fan/data/`、`yaoling-data/` 等）时，装好依赖后一键迁移：

```bash
cd /var/www/xiaoheiwo/htdocs
npm install
node migrate-to-mysql.js
```

> 💡 `db.js` 存储层**先读 MySQL 缓存**，JSON 文件作为同步备份；MySQL 连不上时自动降级为纯文件读写，站点仍可用。

---

## 🛠 三、日常运维命令

部署完成后，在 Ubuntu 上用这些命令管理服务：

| 作用 | 命令 |
|------|------|
| 查看 Node 后端状态 | `sudo systemctl status xiaoheiwo` |
| 重启后端（改了后端代码之后） | `sudo systemctl restart xiaoheiwo` |
| 停止后端 | `sudo systemctl stop xiaoheiwo` |
| 实时查看后端日志（最后 100 行，持续跟踪） | `sudo journalctl -u xiaoheiwo -f -n 100` |
| 只看最近 200 行日志 | `sudo journalctl -u xiaoheiwo -n 200 --no-pager` |
| 重启 Apache（改了反代配置之后） | `sudo systemctl restart apache2` |
| 检查 Apache 配置是否有语法错误 | `sudo apache2ctl configtest` |
| 查看 Apache 访问日志 | `sudo tail -n 50 /var/log/apache2/xiaoheiwo-access.log` |
| 查看 Apache 错误日志 | `sudo tail -n 50 /var/log/apache2/xiaoheiwo-error.log` |
| 整站停止（维护时用） | `sudo systemctl stop apache2 && sudo systemctl stop xiaoheiwo` |
| 整站启动 | `sudo systemctl start apache2 && sudo systemctl start xiaoheiwo` |

---

## 📁 四、服务器上的关键路径

| 目录 / 文件 | 用途 |
|------------|------|
| `/var/www/xiaoheiwo/htdocs/` | 整站根目录，对应 Windows 上的 `C:\Apache24\htdocs` |
| `/var/www/xiaoheiwo/htdocs/xiaoheiwo/chat/websocket-server.js` | Node 后端入口（WS 8080 + HTTP 8081） |
| `/var/www/xiaoheiwo/htdocs/db.js` | 数据存储层（MySQL 为主 + JSON 双写，连接失败自动降级） |
| `/var/www/xiaoheiwo/htdocs/schema.sql` | MySQL 建表脚本（16 张表） |
| `/var/www/xiaoheiwo/htdocs/db.config.json` | 数据库连接配置（可选，未配置走默认值） |
| `/var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/data/` | 同人创作 JSON 备份（作品、评论、点赞） |
| `/var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/uploads/` | 作品封面 & 内容图片 |
| `/etc/apache2/sites-available/xiaoheiwo.conf` | Apache HTTP 虚拟主机 + 反代 |
| `/etc/apache2/sites-available/xiaoheiwo-ssl.conf` | Apache HTTPS 虚拟主机（可选） |
| `/etc/systemd/system/xiaoheiwo.service` | Node 后端 systemd 单元 |
| `/var/log/apache2/xiaoheiwo*.log` | Apache 访问/错误日志 |

---

## 🔄 五、如何更新代码（后续日常迭代）

**场景：你在 Windows 本机改了代码，想推到服务器生效。**

有两种办法：

### 办法 A：重新全量同步（简单粗暴，推荐小站用）

直接再跑一遍 `rsync-xiaoheiwo.ps1`（和第 1 步一样），它会用 `--delete` 把服务器 `/var/www/xiaoheiwo/htdocs` 跟 Windows 对齐：

```powershell
cd C:\Apache24\htdocs\xiaoheiwo\chat\deploy
.\rsync-xiaoheiwo.ps1 -Server 你的UbuntuIP -User root
```

同步完之后在服务器**重启两个服务**即可：

```bash
sudo systemctl restart xiaoheiwo
sudo systemctl restart apache2
```

> ⚠️ 注意：如果服务器 `/var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/uploads/` 和 `data/` 里有新的数据（比如用户上传了作品），**全量同步 --delete 会删掉服务器上有而 Windows 没有的东西**，造成数据丢失。
> 所以生产环境应该用「办法 B」只同步代码目录。

### 办法 B：只同步代码目录（生产推荐）

手动用 `rsync` 或 `scp` 同步 **源代码** 目录，**不同步 `uploads/` 和 `data/`**。例如：

```bash
# 在 Windows PowerShell 里：
# 假设你只改了 fan 目录的前端
scp -r C:\Apache24\htdocs\xiaoheiwo\fan\* root@IP:/var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/

# 改了后端 websocket-server.js / package.json
scp C:\Apache24\htdocs\xiaoheiwo\chat\websocket-server.js root@IP:/var/www/xiaoheiwo/htdocs/xiaoheiwo/chat/
```

然后在服务器重启服务。

---

## 🔒 六、HTTPS 证书（把浏览器不安全提示去掉）

如果你在一键脚本里用了 **方案 B（有 DOMAIN）**，部署后访问 `https://你的域名/` 会提示证书不安全，因为目前用的是自签名证书。

**申请正式 Let's Encrypt 证书（免费，90 天自动续期）：**

```bash
# 1. 确保 80 / 443 端口已经在云服务器安全组和防火墙放行
# 2. 确认域名 A 记录已经正确指向服务器 IP（能 ping 通域名）
sudo apt-get install -y certbot python3-certbot-apache
sudo certbot --apache -d fan.yourdomain.com -m you@yourdomain.com --agree-tos --no-eff-email
```

执行完会提示你选 redirect，选 `2: Redirect`（所有 HTTP 自动跳 HTTPS）。之后证书 90 天自动续期，不用再管。

---

## 🧱 七、常见报错 & 排查

### ❌ 浏览器访问 `http://IP/fan/index.html` 返回 404

说明 Apache 没找到文件，检查：

```bash
# 看文件是否真的解压到位
ls /var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/
# → 应该能看到 index.html / work.html / fan.js 这些文件

# 看 Apache 服务状态
sudo systemctl status apache2
# → active (running) 才对，否则 journalctl -u apache2 -n 50 看报错

# 检查虚拟主机是否启用
sudo a2query -s xiaoheiwo
# → xiaoheiwo (enabled 8080) 之类的字样
```

如果虚拟主机没启用，手动：`sudo a2ensite xiaoheiwo && sudo systemctl restart apache2`。

### ❌ 页面出来了，但接口全是 500 / 503

说明 Apache 通但后端 Node 没起来：

```bash
# 看服务状态
sudo systemctl status xiaoheiwo

# 看后端日志，有具体报错
sudo journalctl -u xiaoheiwo -n 100 --no-pager

# 80% 的情况是 npm install 没装依赖
cd /var/www/xiaoheiwo/htdocs/xiaoheiwo/chat
ls node_modules  # 看有没有目录，没有就 npm install
npm install --omit=dev
sudo systemctl restart xiaoheiwo
```

### ❌ 页面能打开，上传头像 / 作品报错 500

是后端进程**写不了目录**的问题：

```bash
# 把三个写入目录彻底设为 www-data 可写
sudo chown -R www-data:www-data \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/chat/uploads \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/uploads \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/data
sudo chmod -R u+w \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/chat/uploads \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/uploads \
    /var/www/xiaoheiwo/htdocs/xiaoheiwo/fan/data
sudo systemctl restart xiaoheiwo
```

### ❌ 网页控制台报：WebSocket 连接失败 / ERR_CONNECTION_REFUSED

检查：

1. 浏览器请求的 WebSocket 地址应该是 `ws(s)://域名/xiaoheiwo/chat/ws`，不是 `:8080`
2. 服务器上 Apache 的 `proxy_wstunnel` 模块启用没？
   ```bash
   sudo a2enmod proxy proxy_wstunnel
   sudo apache2ctl configtest
   sudo systemctl restart apache2
   ```
3. 看 8080 端口是不是被 Node 监听：
   ```bash
   ss -tlnp | grep -E ':(8080|8081)'
   ```

### ❌ 服务器重启后 Node 没有自动起来

```bash
sudo systemctl is-enabled xiaoheiwo
# → 如果不是 enabled，执行：
sudo systemctl enable xiaoheiwo
```

---

## 🧩 八、可选：ufw 防火墙放行 80 / 443

如果 Ubuntu 开了 ufw 防火墙：

```bash
sudo ufw allow 22/tcp      # SSH
sudo ufw allow 80/tcp      # HTTP
sudo ufw allow 443/tcp     # HTTPS
sudo ufw status            # 看规则是否已加入
```

**云服务器（阿里云 / 腾讯云 / AWS）别忘了在「安全组」也放行 80 和 443 端口！** 很多时候本地 ufw 开了但云安全组没开，外部就是不通。

---

## 📚 九、部署脚本总览（全部在 deploy/ 目录）

| 文件 | 作用 | 执行位置 |
|------|------|----------|
| `install-xiaoheiwo.sh` | **主部署脚本**：一键安装 Apache2 + Node20 + 反代 + systemd + HTTPS | Ubuntu（sudo） |
| `rsync-xiaoheiwo.ps1` | Windows → Ubuntu 文件同步脚本 | Windows PowerShell |
| `quick-setup-service.sh` | 快速注册服务（适用于已经装了 Apache/Node 的主机） | Ubuntu（sudo） |
| `xiaoheiwo.service` | systemd 单元文件范本（一般不用手动用，脚本会自动写入） | —— |
| `DEPLOYMENT.md` | 本说明文档 | —— |

按上面的「二、推荐部署路径（3 步完成）」执行即可，祝部署顺利 🎉
