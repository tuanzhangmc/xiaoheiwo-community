# 小黑窝 · 妖灵社区

罗小黑主题的社区站点，线上地址 `https://xiaoheiwo.cn`。

「小黑窝」是一个整体项目，围绕罗小黑与妖灵世界搭建：聊天室、论坛、同人创作、影视播放、Live2D 桌宠、互动页、音乐播放器，加上角色与剧情档案页，共同组成一个小而完整的罗小黑社区。

## 功能总览

- 实时聊天室：多房间、在线用户、私聊、表情、图片、语音
- 论坛：板块、主题、回复、点赞、表情反应、置顶/加精/锁定、搜索、标签
- 笔记 Timeline：发帖、转帖、引用、关注流
- 同人创作：绘画与小说作品发布、收藏、评论、打赏、投稿审核、导入 docx
- 插件市场：`*.mlpack` / `*.ctpark` 插件上传、下载、房间启用
- 管理后台：站点统计、用户管理（封禁/解封/设管理员）、房间管理、公告、消息管理
- 通行证 SSO：统一账号体系（注册验证码、登录、头像）
- Live2D 桌宠：表情追踪（MediaPipe）、背景音乐，网页版与 Windows 桌面版
- 音乐播放器：歌词显示、黑胶唱片视觉
- 影视播放页与角色/剧情/系列档案页

## 模块

| 模块 | 说明 |
| ---- | ---- |
| [chat/](chat/README.md) | 聊天室：实时聊天、论坛、笔记、同人创作、插件市场、管理后台、SSO。含 Node.js 后端与完整文档 |
| fan/ | 同人创作：绘画 / 小说作品发布、收藏、评论、审核，数据在 `fan/data/`，上传在 `fan/uploads/` |
| film/ | 影视播放页（`index.html` / `2index.html`，播放器逻辑在 `player.js`） |
| luo-lv2d/ | Live2D 桌宠：网页版（`pages/`）+ Windows 桌面版（`罗小黑桌宠/`，WebView2），含罗小黑与小黑两套模型 |
| luo-lv2d-toy/ | Live2D 桌宠网页发行版：`biliblitoy/`（B 站版）、`toy/`（开发版）、`toy-release/`（发布版） |
| music-player/ | 罗小黑音乐播放器：`music/` 音乐与歌词（lrc）、`assets/` 素材 |
| luoxiaohe-game-song-happy/ | 「我们做朋友吧～」互动页：打字机开场、成就系统、天气切换、钓鱼小游戏、海报生成、二维码分享 |
| pages/ | 站点页面：`about.html`、`characters.html`、`series.html`、`story.html`、`xiaoheiwo.html` 等 |
| yaoling/ | 小黑窝通行证页（`index.html` + `theme.css`，含 `admin.html` 管理页） |
| chatroom/ | 聊天室入口页 |

## 模块关联

各模块不是孤立的，靠几套公共机制串在一起：

- **通行证 SSO 贯穿全站**：`server/pass-server.js` 提供统一账号体系（注册、登录、头像）。`chat/` 聊天室、`fan/` 同人创作（`auth.js` 校验登录）都走同一套登录；站点根目录的 `sso-auto-login.js` 让首页等静态页面也能自动识别登录态。
- **聊天室是社区核心**：`chat/` 内的同人创作入口与 `fan/` 共用同一内容生态；`chatroom/index.html` 只是聊天室的独立入口页；根目录 `emoji-system.js` 的表情体系与聊天室表情（`chat/assets/emoji/`）同源。
- **桌宠的版本关系**：`luo-lv2d/` 是桌宠的本体（网页 + Windows 桌面版），`luo-lv2d-toy/` 下的 `biliblitoy/`、`toy/`、`toy-release/` 是同一网页版的三个发行副本（B 站版 / 开发版 / 发布版），结构与 `luo-lv2d/pages/` 同构。
- **互动页的历史版本**：`luoxiaohe-game-song-happy/` 主目录是开发目录，`old data/` 是历史版本备份。
- **素材共用**：`images/` 的角色立绘、logo、背景图被首页、`pages/`、`fan/` 等页面共用；`music/` 的 BGM 素材同时供给桌宠与玩具使用；`music-player/` 收录的歌曲与互动页、桌宠背景音乐同属罗小黑曲库。
- **站点页面与功能页分工**：`pages/` 是展示型档案页（关于、角色、系列、剧情），功能型页面（发布、编辑、投稿）集中在 `chat/` 与 `fan/`。
- **第三方开发者参考**：根目录 `第三方开发者参考/` 是供外部开发者使用的资源副本（角色立绘、图库、BGM）。

## 子目录架构

### 根目录

```
xiaoheiwo/
├── README.md            # 本文件
├── index.html           # 站点首页
├── script.js / styles.css          # 首页逻辑与样式
├── account.html / admin.html       # 账号页与站点管理页
├── announce.js / site-content.js   # 公告与站点文案
├── emoji-system.js      # 表情体系（与聊天室表情同源）
├── sso-auto-login.js / pass-auth.js # SSO 自动登录与通行证校验
├── favicon.ico
├── chat/                # 聊天室（见下方）
├── fan/                 # 同人创作
├── film/                # 影视播放页
├── luo-lv2d/            # Live2D 桌宠
├── luo-lv2d-toy/        # 桌宠网页发行版
├── music-player/        # 音乐播放器
├── luoxiaohe-game-song-happy/     # 罗小黑互动页
├── pages/               # 站点档案页
├── chatroom/            # 聊天室入口
├── yaoling/             # 小黑窝通行证页（含管理页）
├── images/              # 角色立绘、图库、logo（全站共用）
├── music/               # BGM 素材
├── fonts/               # 字体（站酷快乐体子集）
├── data/                # 站点数据（角色档案、资源清单、文案 JSON）
└── 第三方开发者参考/     # 对外资源副本
```

### chat/（聊天室，前后端一体）

```
chat/
├── index.html           # 主页面（聊天 + 论坛 + 笔记 + 插件市场）
├── websocket-server.js  # 后端服务（WS 8080 + HTTP 8081）
├── client-api.js        # 客户端 SDK API（/api/client/*）
├── pass-server.js       # 通行证 SSO 服务（现位于站点根目录 server/）
├── generate-toolkit.js / hash-passwords.js   # 工具脚本
├── ig-demo.html         # 图片画廊演示
├── manifest.json / package.json
├── js/                  # 前端逻辑
│   ├── chat.js / chat2.js / websocket.js     # 聊天
│   ├── forum.js         # 论坛
│   ├── plugin-loader.js # 插件加载与插件市场
│   ├── image-grid.js / voice.js / settings.js / storage.js / user.js / ui.js / utils.js / app.js
├── css/                 # 样式（style.css、forum.css、responsive.css、voice.css、image-grid.css、publish-workbench.css）
├── assets/              # 静态资源
│   ├── emoji/           # 表情包（fd/、hl/）
│   ├── icons/ images/ sounds/ vendors/
├── ai/                  # AI 角色（persona/、agent-api.js、luoxiaohei.js）
├── embed/               # 嵌入页（index.html）
├── data/                # 运行数据 JSON 备份（users.json、forum.json、rooms.json 等；主存 MySQL）
├── uploads/             # 上传文件（头像 avatars/）
├── plugins/             # 插件文件（.mlpack / .ctpark）、市场元数据、小程序与 bilibili-api 代理
├── docs/                # 开发文档（插件开发、AI 插件开发、部署）
├── deploy_tmp/          # 部署临时文件
├── old_data/            # 旧数据备份
├── toy-login.js / toy-guard.js       # B 站 Toy 内的登录引导与安全区适配
└── sso-auto-login.js / mc-bridge.js  # SSO 自动登录与跨站桥接
```

### yaoling/（通行证页）

```
yaoling/
├── index.html          # 小黑窝通行证页
├── admin.html          # 管理页
├── theme.css           # 主题样式
└── assets/             # 站内素材
```

### fan/（同人创作）

```
fan/
├── index.html / fan.js / fan.css      # 首页与作品流
├── work.html / work.js                # 作品详情
├── art-editor.html / art-editor.js    # 绘画作品编辑
├── novel-editor.html / novel-editor.js# 小说作品编辑
├── admin.html                         # 管理后台
├── user.html / user.js                # 用户空间
├── questionnaire.html                 # 问卷页
├── auth.js                            # 登录校验（走 SSO）
├── data/                              # 运行数据（works.json、comments.json 等）
└── uploads/                           # 上传的作品与封面
```

### film/（影视播放页）

```
film/
├── index.html          # 播放页
├── index-full.html     # 完整版播放页
├── 2index.html         # 备用播放页
├── player.js           # 播放器逻辑
└── player.css          # 播放器样式
```

### luo-lv2d/（Live2D 桌宠）

```
luo-lv2d/
├── pages/              # 网页版桌宠（live2d-new.html、script.js、styles.css）
├── lib/                # 运行库（Live2D Cubism、PixiJS、MediaPipe）
├── 罗小黑/             # 罗小黑模型（moc3、纹理、动画、表情）
├── xxxxxh/             # 小黑（vh）模型
├── 罗小黑桌宠/         # Windows 桌面版（WebView2 + 模型）
├── 罗小黑.zip / 罗小黑桌宠.zip       # 本地打包（不入仓库）
└── favicon.ico
```

### luo-lv2d-toy/（桌宠网页发行版）

```
luo-lv2d-toy/
├── biliblitoy/         # B 站发行版
├── toy/                # 开发版
└── toy-release/        # 发布版
```

三个发行版内部结构一致：

```
biliblitoy（toy / toy-release 同构）
├── index.html          # 主页面
├── script.js / styles.css
├── model/              # 罗小黑模型
├── model2/             # 小黑（vh）模型
├── lib/                # Live2D / PixiJS / MediaPipe 运行库
├── music/              # 背景音乐（bgm1-9）
└── images/             # 背景图与 logo
```

### music-player/（音乐播放器）

```
music-player/
├── index.html          # 播放页面
├── admin.html          # 歌单管理页
├── script.js / style.css
├── playlist.json       # 歌单配置
├── music/              # 音乐（mp3）与歌词（lrc）
└── assets/             # 背景图、唱片封面、黑胶纹理
```

### luoxiaohe-game-song-happy/（罗小黑互动页）

```
luoxiaohe-game-song-happy/
├── 罗小黑.html         # 主入口
├── script.js / styles.css
├── image/              # 角色立绘
├── new/                # 表情动图
├── sounds/             # 背景音乐
├── HB/                 # 海报模板
└── old data/           # 历史版本备份
```

### pages/ 与 chatroom/

```
pages/
├── about.html          # 关于
├── characters.html     # 角色
├── series.html         # 系列
├── story.html          # 剧情
└── xiaoheiwo.html      # 小黑窝

chatroom/
└── index.html          # 聊天室入口
```

## 技术栈

- 后端：Node.js，`ws` 模块（WebSocket）+ 原生 `http` 模块（REST API），仅聊天室需要
- 前端：原生 HTML/CSS/JS，无构建步骤，静态文件可直接托管
- 桌宠：Live2D（Cubism）+ PixiJS + MediaPipe 表情追踪
- 数据存储：MySQL / MariaDB 为主 + JSON 文件同步备份（双写兼容），由站点根目录 `server/db.js` 存储层统一读写；`chat/data/` 与 `fan/data/` 仍保留 JSON 副本

## 运行

纯静态模块（首页、pages、film、music-player、luo-lv2d-toy、luoxiaohe-game-song-happy 等）放入任意 Web 服务器（Apache / Nginx）即可访问。

聊天室需要 Node.js 后端：

```bash
cd chat
npm install
npm start        # 或 node websocket-server.js
```

详细部署见 [chat/README.md](chat/README.md) 与 `chat/docs/DEPLOYMENT.md`。

线上为 systemd 服务 `xiaoheiwo` 托管 `chat/websocket-server.js`（WS 8080 + HTTP 8081），Apache 反代 HTTPS 对外提供服务。

## 数据说明

- 主存储为 MySQL / MariaDB（数据库 `xiaoheiwo`，表结构见站点根目录 `server/schema.sql`），`chat/data/` 与 `fan/data/` 的 JSON 文件为同步备份（双写），MySQL 不可用时自动降级为纯 JSON
- 连接配置：`server/db.config.json`（可选）或环境变量 `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME`，默认 `127.0.0.1:3306`、用户 `xiaoheiwo`
- 已有 JSON 数据可用站点根目录 `server/migrate-to-mysql.js` 一键迁入 MySQL
- 上传文件不入库：聊天室在 `chat/uploads/`，同人创作在 `fan/uploads/`
- 同步 / 备份时切勿覆盖线上运行数据，否则会丢失用户数据

## 版权

本仓库代码与素材版权归作者所有，未经书面授权，禁止复制、分发、修改后发布或用于商业用途。

## 免责声明

本站为非商业性粉丝社区项目，仅为用户提供信息交流与身份认证服务，与官方无任何隶属或合作关系。所有涉及《罗小黑战记》及相关角色、形象、作品的内容，其著作权、商标权等知识产权均归原作者及寒木春华动画工作室所有。本站未获官方授权，相关内容仅作学习交流与个人欣赏使用，禁止商用与二次分发；如有侵权，请联系管理员删除。
