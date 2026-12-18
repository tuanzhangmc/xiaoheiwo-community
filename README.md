# 小黑窝 · 妖灵社区

罗小黑主题的社区站点，线上地址 `https://xiaoheiwo.cn`。

「小黑窝」是一个整体项目：以罗小黑与妖灵世界为主题，包含聊天室、论坛、同人创作、Live2D 桌宠、互动页、音乐播放器等模块，共同组成一个小而完整的罗小黑社区。主体代码在 [xiaoheiwo/](xiaoheiwo/) 目录。

## 内容模块

| 模块 | 说明 |
| ---- | ---- |
| [xiaoheiwo/chat/](xiaoheiwo/chat/README.md) | 聊天室：实时聊天、论坛、笔记、插件市场、管理后台、通行证 SSO，含 Node.js 后端与完整文档 |
| [xiaoheiwo/fan/](xiaoheiwo/fan/) | 同人创作：绘画 / 小说作品发布、收藏、评论、审核 |
| [xiaoheiwo/film/](xiaoheiwo/film/) | 影视播放页 |
| [xiaoheiwo/luo-lv2d/](xiaoheiwo/luo-lv2d/) | Live2D 桌宠：网页版 + Windows 桌面版，含罗小黑与小黑两套模型 |
| [xiaoheiwo/luo-lv2d-toy/](xiaoheiwo/luo-lv2d-toy/) | Live2D 桌宠网页发行版 |
| [xiaoheiwo/music-player/](xiaoheiwo/music-player/) | 音乐播放器：歌词显示、黑胶唱片视觉 |
| [xiaoheiwo/luoxiaohe-game-song-happy/](xiaoheiwo/luoxiaohe-game-song-happy/) | 「我们做朋友吧～」互动页：打字机开场、成就、天气切换、钓鱼小游戏、海报生成 |
| [xiaoheiwo/pages/](xiaoheiwo/pages/) | 站点档案页：关于、角色、系列、剧情 |
| [xiaoheiwo/chatroom/](xiaoheiwo/chatroom/) | 聊天室入口 |
| [gitmkc/](gitmkc/) | Gitmkc 创作平台：作品广场、投稿、个人主页、管理后台 |
| [mekoncube/](mekoncube/) | 墨核立方个人开发者官网 |

## 模块关联

- 通行证 SSO 贯穿全站：`server/pass-server.js` 提供统一账号体系，聊天室与同人创作共用登录态
- 聊天室是社区核心，插件市场支持上传 `*.mlpack` / `*.ctpark` 插件
- 桌宠本体在 `luo-lv2d/`，`luo-lv2d-toy/` 下为同一网页版的发行副本
- 角色立绘、背景音乐等素材在各模块间共用

## 仓库结构

```
htdocs/
├── README.md / README.en.md    # 本文件（中文 / 英文）
├── index.html                  # 妖灵社区通行证登录页（root-home.js / styles-root.css）
├── server/                     # Node 后端（通行证 SSO、数据存储层、迁移脚本）
├── xiaoheiwo/                  # 小黑窝主体（上述所有模块）
├── gitmkc/                     # Gitmkc 创作平台（作品广场、投稿、个人主页、管理后台）
├── mekoncube/                  # 墨核立方个人开发者官网
├── games/                      # 网页小游戏（chrome-dinosaur、MC.html）
├── video/                      # 影视播放页与视频资源说明
├── assets/                     # 全站公共资源（Font Awesome、media）
├── image/                      # 站点图片素材
├── RCDATA/                     # 彩蛋素材（音效、动图）
├── deploy-tools/               # 部署辅助脚本（大文件分块传输）
└── sw.js / .htaccess           # Service Worker 与 Apache 配置
```

## 运行

- 纯静态部分：放入任意 Web 服务器（Apache / Nginx）即可访问
- 聊天室：需要 Node.js 后端（`cd xiaoheiwo/chat && npm install && npm start`），详见 [xiaoheiwo/chat/README.md](xiaoheiwo/chat/README.md)
- 通行证 SSO：由 `server/pass-server.js` 提供
- 数据存储：需要 MySQL / MariaDB。数据以 MySQL 为主、JSON 文件同步备份（双写兼容），存储层为 [server/db.js](server/db.js)；连接配置可用 `server/db.config.json` 或环境变量 `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME` 覆盖（默认 `127.0.0.1:3306` 库 `xiaoheiwo`）。首次使用先执行 [server/schema.sql](server/schema.sql) 建库建表；已有 JSON 数据可用 [server/migrate-to-mysql.js](server/migrate-to-mysql.js) 迁入 MySQL

## 版权

本仓库代码与素材版权归作者所有，未经书面授权，禁止复制、分发、修改后发布或用于商业用途。

## 免责声明

本站为非商业性粉丝社区项目，仅为用户提供信息交流与身份认证服务，与官方无任何隶属或合作关系。所有涉及《罗小黑战记》及相关角色、形象、作品的内容，其著作权、商标权等知识产权均归原作者及寒木春华动画工作室所有。本站未获官方授权，相关内容仅作学习交流与个人欣赏使用，禁止商用与二次分发；如有侵权，请联系管理员删除。
