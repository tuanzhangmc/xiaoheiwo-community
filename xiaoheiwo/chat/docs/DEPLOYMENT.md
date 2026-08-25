# 罗小黑聊天室部署说明

> ⚠️ **本文档已过时**：这是早期独立版聊天室的部署说明（存储描述的是 LocalStorage，且结构已与当前代码不一致）。当前小黑窝聊天室为「聊天 + 论坛 + 同人 + SSO」一体的 Node.js 后端（`websocket-server.js`，WS 8080 + HTTP 8081，数据存 MySQL/MariaDB 并双写 JSON 备份），部署请见 **[deploy/DEPLOYMENT.md](../deploy/DEPLOYMENT.md)** 与根目录 `README.md`。

## 项目介绍
罗小黑聊天室是一个基于 WebSocket 技术开发的实时聊天应用，采用罗小黑主题设计，具有用户系统、聊天功能、房间系统、在线列表等核心功能，支持响应式设计，适配各种设备。

## 技术栈
- 前端：HTML5、CSS3、纯原生 JavaScript（不使用框架）
- 通信：WebSocket 或长轮询模拟实时聊天
- 存储：LocalStorage 保存聊天记录和用户设置
- 服务器：Apache 24

## 目录结构
```
luoxiaohei-chat/
├── assets/                  # 静态资源文件夹
│   ├── images/              # 图片资源
│   ├── fonts/               # 字体资源
│   ├── icons/               # 图标资源
│   └── sounds/              # 音频资源
├── css/                     # CSS 样式文件
│   ├── style.css            # 主样式文件
│   └── responsive.css       # 响应式样式文件
├── js/                      # JavaScript 文件
│   ├── utils.js             # 工具函数模块
│   ├── storage.js           # 本地存储模块
│   ├── user.js              # 用户管理模块
│   ├── websocket.js         # WebSocket 通信模块
│   ├── chat.js              # 聊天功能模块
│   ├── ui.js                # UI 交互模块
│   ├── settings.js          # 设置管理模块
│   └── app.js               # 主应用模块
├── config/                  # 配置文件
│   └── httpd-vhosts.conf     # Apache 虚拟主机配置示例
├── docs/                    # 文档
│   └── DEPLOYMENT.md        # 部署说明文档
├── .htaccess                # Apache 目录级配置文件
├── index.html               # 主页面
└── manifest.json           # PWA 支持文件
```

## 部署步骤

### 1. 准备工作
- 确保已安装 Apache 24 服务器
- 确保 Apache 已启用以下模块：
  - mod_rewrite
  - mod_deflate
  - mod_expires
  - mod_headers
  - mod_mpm_prefork (或其他 MPM 模块)

### 2. 上传文件
将项目文件上传到 Apache 的文档根目录（默认为 `C:/Apache24/htdocs/`），形成以下目录结构：
```
C:/Apache24/htdocs/
└── luoxiaohei-chat/        # 聊天室项目文件夹
    ├── assets/
    ├── css/
    ├── js/
    ├── config/
    ├── docs/
    ├── .htaccess
    ├── index.html
    └── manifest.json
```

### 3. 配置虚拟主机

#### 3.1 修改 hosts 文件
在 `C:/Windows/System32/drivers/etc/hosts` 文件中添加以下内容：
```
127.0.0.1   lxhchat.local
127.0.0.1   www.lxhchat.local
```

#### 3.2 配置 Apache 虚拟主机
1. 打开 Apache 配置文件 `C:/Apache24/conf/httpd.conf`
2. 确保以下行未被注释（删除行首的 `#`）：
   ```
   Include conf/extra/httpd-vhosts.conf
   ```
3. 打开虚拟主机配置文件 `C:/Apache24/conf/extra/httpd-vhosts.conf`
4. 添加以下配置：
   ```apache
   <VirtualHost *:80>
       ServerName lxhchat.local
       ServerAlias www.lxhchat.local
       DocumentRoot "C:/Apache24/htdocs/luoxiaohei-chat"
       
       <Directory "C:/Apache24/htdocs/luoxiaohei-chat">
           Options Indexes FollowSymLinks
           AllowOverride All
           Require all granted
           
           RewriteEngine On
           RewriteCond %{REQUEST_FILENAME} !-f
           RewriteCond %{REQUEST_FILENAME} !-d
           RewriteRule ^ index.html [L]
           
           DirectoryIndex index.html
       </Directory>
       
       ErrorLog "logs/lxhchat-error.log"
       CustomLog "logs/lxhchat-access.log" combined
   </VirtualHost>
   ```

### 4. 配置 WebSocket 服务器
本项目使用 WebSocket 进行实时通信，需要配置一个 WebSocket 服务器。你可以：

#### 4.1 使用 Node.js + ws 模块（推荐）
1. 安装 Node.js
2. 创建一个简单的 WebSocket 服务器脚本 `websocket-server.js`：
   ```javascript
   const WebSocket = require('ws');
   
   const wss = new WebSocket.Server({ port: 8080 });
   
   wss.on('connection', (ws) => {
       console.log('Client connected');
       
       ws.on('message', (message) => {
           console.log(`Received: ${message}`);
           // 广播消息给所有连接的客户端
           wss.clients.forEach((client) => {
               if (client.readyState === WebSocket.OPEN) {
                   client.send(message);
               }
           });
       });
       
       ws.on('close', () => {
           console.log('Client disconnected');
       });
   });
   
   console.log('WebSocket server running on ws://localhost:8080');
   ```
3. 安装依赖并启动服务器：
   ```bash
   npm install ws
   node websocket-server.js
   ```

#### 4.2 使用其他 WebSocket 服务器
你也可以使用其他 WebSocket 服务器，如：
- Socket.IO
- SockJS
- Go 语言的 gorilla/websocket
- Python 的 websockets 库

### 5. 重启 Apache 服务器
重启 Apache 服务器以应用配置更改：
- 在 Windows 服务中重启 Apache 24 服务
- 或使用命令行：
  ```bash
  httpd -k restart
  ```

### 6. 访问聊天室
在浏览器中访问以下 URL 即可进入聊天室：
```
http://lxhchat.local
```
或
```
http://www.lxhchat.local
```

## 配置说明

### 1. Apache 配置

#### 1.1 .htaccess 文件
- 启用了 URL 重写，支持单页应用路由
- 启用了 Gzip 压缩，优化文件传输速度
- 配置了浏览器缓存策略，提高加载速度
- 设置了安全头，增强安全性

#### 1.2 虚拟主机配置
- 配置了服务器名称和别名
- 设置了文档根目录
- 启用了重写引擎
- 配置了错误日志和访问日志

### 2. WebSocket 配置
在 `js/app.js` 文件中可以修改 WebSocket 服务器 URL：
```javascript
// 初始化WebSocket模块
WebSocketManager.init('ws://localhost:8080');
```

### 3. 主题配置
在 `css/style.css` 文件中可以修改主题颜色：
```css
:root {
    /* 罗小黑主题色 */
    --primary-color: #4CAF50; /* 主绿色 */
    --primary-dark: #388E3C; /* 深绿色 */
    --primary-light: #81C784; /* 浅绿色 */
    --secondary-color: #333333; /* 黑色 */
    --background-color: #F5F5F5; /* 浅灰色背景 */
    --surface-color: #FFFFFF; /* 白色表面 */
    /* 其他颜色变量 */
}
```

## 使用说明

### 1. 首次使用
- 打开聊天室页面
- 输入昵称并选择头像
- 点击"进入聊天室"按钮

### 2. 核心功能
- **发送消息**：在输入框中输入文本，按 Enter 或点击发送按钮发送消息
- **发送表情**：点击表情按钮，选择表情插入到消息中
- **发送图片**：点击图片按钮，选择本地图片发送
- **切换房间**：在右侧边栏点击房间名称切换聊天房间
- **查看在线用户**：在左侧边栏查看当前房间的在线用户
- **设置**：点击右上角设置按钮，调整主题、通知等设置

### 3. 设置选项
- **主题设置**：浅色主题、深色主题、自动主题
- **通知设置**：声音提醒、桌面通知、消息预览
- **聊天设置**：保存聊天记录、显示时间戳

## 常见问题解答

### 1. 聊天室无法连接怎么办？
- 检查 WebSocket 服务器是否正在运行
- 检查浏览器控制台是否有错误信息
- 检查防火墙是否允许 WebSocket 连接

### 2. 页面无法正常加载怎么办？
- 检查 Apache 服务器是否正在运行
- 检查文件路径是否正确
- 检查浏览器控制台是否有错误信息

### 3. 如何自定义主题颜色？
- 修改 `css/style.css` 文件中的 CSS 变量
- 修改 `--primary-color`、`--secondary-color` 等变量值

### 4. 如何添加新的聊天房间？
- 在 `index.html` 文件中添加新的房间项
- 在 `ChatManager` 模块中添加房间逻辑

### 5. 如何修改 WebSocket 服务器地址？
- 修改 `js/app.js` 文件中的 `WebSocketManager.init()` 调用
- 替换 URL 为你的 WebSocket 服务器地址

## 性能优化

### 1. 前端优化
- 使用 CSS3 动画替代 JavaScript 动画
- 合理使用 LocalStorage，避免存储过多数据
- 优化图片大小，使用适当的图片格式
- 启用浏览器缓存

### 2. 服务器优化
- 启用 Gzip 压缩
- 配置合理的缓存策略
- 优化 Apache 配置参数
- 使用高性能的 WebSocket 服务器

## 安全性考虑

### 1. 前端安全
- 输入验证和过滤，防止 XSS 攻击
- 转义 HTML 特殊字符
- 设置安全头

### 2. 服务器安全
- 配置 HTTPS（推荐）
- 限制访问敏感文件
- 定期更新服务器软件
- 配置适当的访问控制

## 许可证
本项目采用 GNU AGPLv3（GNU Affero General Public License v3）开源协议。

## 联系方式
如有问题或建议，请联系项目维护者。

---

罗小黑聊天室 © 2023
