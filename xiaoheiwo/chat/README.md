# 小黑窝 · 聊天室

罗小黑主题的实时社区。基于 WebSocket 的聊天室，集成了论坛、笔记（Timeline）、同人创作、插件市场、管理后台和通行证（SSO）体系。

线上地址：`https://xiaoheiwo.cn`

## 功能

- 实时聊天：多房间、在线用户、私聊、表情、图片、语音
- 好友与关注：好友列表、关注/粉丝、用户动态
- 论坛：板块、主题、回复、点赞、表情反应、置顶/加精/锁定、搜索、标签
- 笔记 Timeline：发帖、转帖、引用、表情反应、关注流
- 同人创作（fan）：作品发布、收藏、评论、打赏、附件、导入 docx
- 插件市场：`*.mlpack` / `*.ctpark` 插件上传、下载、房间启用
- 管理后台：站点统计、用户管理（封禁/解封/设管理员）、房间管理、公告、消息管理
- 通行证 SSO：统一账号体系（注册验证码、登录、头像），客户端 API 基于此认证
- B 站 API 代理、小程序（miniprogram）支持

## 技术栈

- 后端：Node.js，`ws` 模块（WebSocket）+ 原生 `http` 模块（REST API）
- 前端：原生 HTML/CSS/JS，无构建步骤
- 数据存储：MySQL / MariaDB 为主 + JSON 文件同步备份（双写），存储层为站点根目录 `server/db.js`，表结构见 `server/schema.sql`；上传文件仍在 `uploads/`
- 依赖：`ws`、`jszip`、`mammoth`、`nodemailer`、`mysql2`

## 目录结构

```
chat/
├── index.html          # 主页面（聊天室 + 论坛 + 笔记 + 插件市场）
├── websocket-server.js # 后端服务（WS 8080 + HTTP 8081）
├── client-api.js       # 客户端 SDK API（/api/client/*）
├── pass-server.js      # 通行证 SSO 服务（线上位于站点根目录 server/）
├── js/                 # 前端逻辑
│   ├── chat.js         # 聊天
│   ├── forum.js        # 论坛
│   ├── plugin-loader.js# 插件加载与插件市场
│   └── ...
├── css/                # 样式
├── assets/             # 静态资源（表情、头像、图标、声音）
├── ai/                 # AI 角色（persona/、agent-api.js）
├── embed/              # 嵌入页
├── data/               # 运行数据（users.json、forum.json、rooms.json 等）
├── uploads/            # 上传文件（头像等）
├── plugins/            # 插件文件（.mlpack / .ctpark）、市场元数据、小程序
├── docs/               # 开发文档
│   ├── plugin-developer-guide.md   # 插件开发手册
│   └── AI-plugin-developer-guide.md# AI 插件开发文档（含喂 AI 提示词模板）
└── deploy_tmp/         # 部署临时文件
```

## 本地开发

```bash
npm install
npm start        # 或 node websocket-server.js
```

- WebSocket：`ws://localhost:8080/ws`
- HTTP API：`http://localhost:8081/api/client/*`
- 页面：直接打开 `index.html`，或经 Apache 访问

## 部署

线上为 systemd 服务 `xiaoheiwo`，托管 `websocket-server.js`（WS 8080 + HTTP 8081），由 Apache 反代 HTTPS（443）对外提供服务：

- 页面与 API：`https://xiaoheiwo.cn/...`
- WebSocket：`wss://xiaoheiwo.cn/xiaoheiwo/chat/ws`

部署与运行细节见站点根目录 [README](../../README.md) 的「运行」一节。

## 数据

- 主存储为 MySQL / MariaDB（库 `xiaoheiwo`，建表见站点根目录 `server/schema.sql`；连接配置见 `server/db.config.json` 或环境变量 `DB_*`）。`server/db.js` 存储层在连接失败时自动降级为纯文件
- `data/` 下 JSON 为同步备份：`users.json`（用户）、`forum.json`（论坛）、`rooms.json`（房间）、`user-credentials.json` 等；聊天历史在 `old_data/messages_*.json`
- 上传文件在 `uploads/`（不入库）
- **同步/备份时切勿覆盖线上运行数据**，否则会丢失用户数据

## 插件系统

插件格式为 `*.mlpack`（zip 打包：`manifest.json` + `main.js` + `style.css` + `assets/`）或 `*.ctpark`（单 JSON）。开发文档见 `docs/plugin-developer-guide.md`；让 AI 帮你写插件见 `docs/AI-plugin-developer-guide.md`。

## 版权

本项目代码版权归作者所有，未经书面授权，禁止复制、分发、修改后发布或用于商业用途。

## 免责声明

本聊天室为非商业性粉丝社区项目，仅提供信息交流与身份认证服务，与官方无任何隶属或合作关系。所有涉及《罗小黑战记》及相关角色、形象、作品的内容，其著作权、商标权等知识产权均归原作者及寒木春华动画工作室所有。本站未获官方授权，相关内容仅作学习交流与个人欣赏使用，禁止商用与二次分发；如有侵权，请联系管理员删除。
