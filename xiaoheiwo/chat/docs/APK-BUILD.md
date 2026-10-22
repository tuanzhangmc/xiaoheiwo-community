# 小黑窝聊天室 · Android APK 打包指南

本项目使用 Capacitor 将聊天室 Web 前端打包成 Android APK。前端代码同时服务 Web 和 APK，一套源码两处运行。

## 环境要求

1. **Node.js >= 18**（本地已装 v24）
2. **Android Studio**（含 Android SDK）
3. **JDK 17**（Android Studio 会自带，也可以单独装）
4. **Android SDK Platform 34+**（Android Studio 装完会自动下载）

## 快速开始

```bash
# 1. 安装依赖（含 Capacitor）
npm install

# 2. 首次运行添加 Android 平台（会生成 android/ 目录，不入 git）
npx cap add android

# 3. 同步 Web 资源到 android 平台
npx cap sync

# 4. 用 Android Studio 打开（可选，用于调试和签名）
npx cap open android

# 5. 一键打 APK（release 版）
npm run build:apk
```

构建产物：`android/app/build/outputs/apk/release/app-release.apk`

## 项目配置说明

- `capacitor.config.ts`：Capacitor 主配置
  - `appId`: `cn.xiaoheiwo.chat`
  - `appName`: `小黑窝聊天室`
  - `webDir`: `.`（当前目录，因为 index.html 就在 chat/ 下）
  - `androidScheme`: `https`（WebView 使用 https://localhost 作 origin，避免 mixed content 限制）

## 运行时行为差异

| 场景 | Web (浏览器) | APK (Capacitor) |
|------|-------------|-----------------|
| WebSocket 地址 | `wss://${location.host}/xiaoheiwo/chat/ws` | `wss://xiaoheiwo.cn/xiaoheiwo/chat/ws`（写死线上） |
| `/api/*` 请求 | 走当前 origin | 自动改写到 `https://xiaoheiwo.cn/api/*` |
| 静态资源 (js/css/img) | 走当前 origin | 走本地 `https://localhost/...` (打包进 APK 的 assets) |
| Service Worker | 正常注册 | 可能注册但功能受限，出错被 catch 不影响主流程 |

关键点：`index.html` 首行脚本里的 fetch 拦截器把 `/xxx` 开头的绝对路径改写成线上 URL，其他相对路径 (`css/style.css`、`js/app.js`、`assets/...`) 保持本地加载。

## 已打包的本地资源

已复制到 chat 目录供 APK 使用（Web 端也一并使用，路径已改为相对）：

- `emoji-system.js`（原 `/xiaoheiwo/emoji-system.js`）
- `sso-auto-login.js`（原 `/xiaoheiwo/sso-auto-login.js`）
- `assets/font-awesome/`（原 `/assets/font-awesome/`）

## 更新前端后重新打包

```bash
npx cap sync          # 同步最新 web 资源
npm run build:apk     # 重新打包 APK
```

## 签名与上架

`npx cap build android -- --type=release` 生成的 APK 是**未签名**的，只能用于测试。上架 Google Play 或用应用市场分发前需要签名：

1. 生成 keystore（一次性）：
   ```bash
   keytool -genkey -v -keystore xiaoheiwo-chat.jks -keyalg RSA -keysize 4096 -validity 10000 -alias xiaoheiwo
   ```
2. 把 keystore 放到 `android/app/` 下，编辑 `android/app/build.gradle` 配置 signingConfigs
3. 或用 Android Studio 的 "Build > Generate Signed Bundle / APK" 走 GUI

> 首次打包前建议先用 `npm run cap:sync && npx cap run android` 在模拟器上跑一遍 dev 版本，确认功能正常后再打 release。

## 常见问题

**Q: APK 里连不上 WebSocket？**
检查 `js/app.js` 里 `initModules()` 是否在 Capacitor 环境下走了 `wss://xiaoheiwo.cn/...` 分支。

**Q: 表情图片加载失败？**
检查 `emoji-system.js` 的 `resolveBasePath()`，Capacitor 环境下应返回 `assets/`，表情文件位于 `assets/emoji/hl/` 和 `assets/emoji/fd/`。

**Q: 更新前端后 APK 没生效？**
必须重新 `npx cap sync` 把最新 web 资源拷贝到 `android/app/src/main/assets/public/`，仅打包不 sync 会用到旧资源。

**Q: iOS 支持？**
本项目暂不支持。若将来需要，`npx cap add ios` + Xcode 即可，前端代码零改动。
