# 妖灵社区 · 客户端 SDK API 文档

为 Windows / Android 等客户端提供的完整 RESTful API。
实时消息（新聊天消息、私聊、新帖、新笔记等推送）请通过 WebSocket 接收，HTTP API 仅用于非实时操作和主动拉取数据。

## 基础信息

| 项目 | 地址 |
|------|------|
| HTTP API 基础地址 | `https://xiaoheiwo.cn/api/client` |
| WebSocket 实时消息 | `wss://xiaoheiwo.cn/xiaoheiwo/chat/ws`（亦可用 `wss://xiaoheiwo.cn/ws`） |
| 通行证服务（pass-server） | `https://xiaoheiwo.cn/api/yaoLing` |
| 认证 Header | `X-Session-Token: <sessionToken>` 或 `Authorization: Bearer <sessionToken>` |
| sessionToken 有效期 | 7 天，过期后需重新调用 sso-login |
| CORS | 支持 GET / POST / PUT / DELETE / OPTIONS；Header 支持 Content-Type / Authorization / X-Session-Token |

> 所有 API 与 WebSocket 均通过 Apache 443 端口反代到后端 Node 服务，客户端无需直连 8080/8081/8082 端口。

### 认证流程

1. 用通行证账号密码调用 `POST https://xiaoheiwo.cn/api/yaoLing/login` 获取 `passToken`
2. 用 `passToken` 调用 `POST /api/client/auth/sso-login` 换取 `sessionToken`
3. 后续所有需认证的请求在 Header 携带 `X-Session-Token` 或 `Authorization: Bearer <sessionToken>`

### 统一响应格式

```json
{ "success": true, "...其他字段": "..." }
{ "success": false, "error": "错误描述" }
```

---

## 1. 认证

| 方法 | 路径 | 说明 | 请求体 | 认证 |
|------|------|------|--------|------|
| POST | `/api/client/auth/sso-login` | passToken 换 sessionToken | `{ passToken }` | 否 |
| POST | `/api/client/auth/logout` | 退出登录 | — | 是 |
| GET | `/api/client/auth/me` | 当前会话用户（简版） | — | 是 |

**sso-login 响应示例：**

```json
{
  "success": true,
  "sessionToken": "abcd1234...",
  "expiresIn": 604800000,
  "user": {
    "id": "client_xxx",
    "username": "xxx",
    "nickname": "xxx",
    "avatar": "avatar3",
    "isAdmin": false,
    "isSuperAdmin": false
  }
}
```

---

## 2. 用户

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 认证 |
|------|------|------|-------------------|------|
| GET | `/api/client/user/me` | 我的详细信息（含好友/关注统计、禁言状态） | — | 是 |
| GET | `/api/client/user/:identifier` | 查指定用户（用户名或 ID） | — | 是 |
| PUT | `/api/client/user/profile` | 更新资料 | `{ nickname?, avatar?, signature? }` | 是 |
| PUT | `/api/client/user/username` | 修改用户名 | `{ username }`（2-20 字符，限中英文数字下划线） | 是 |

---

## 3. 好友

| 方法 | 路径 | 说明 | 请求体 | 认证 |
|------|------|------|--------|------|
| GET | `/api/client/friends` | 好友列表 | — | 是 |
| POST | `/api/client/friends` | 添加好友 | `{ identifier }`（用户名/ID） | 是 |
| DELETE | `/api/client/friends/:userId` | 删除好友 | — | 是 |

---

## 4. 关注

| 方法 | 路径 | 说明 | 认证 |
|------|------|------|------|
| GET | `/api/client/follow/stats/:userId` | 关注统计（关注数/粉丝数/互关） | 是 |
| GET | `/api/client/follow/check/:userId` | 检查是否关注 | 是 |
| GET | `/api/client/follow/followings/:userId` | 关注列表 | 是 |
| GET | `/api/client/follow/followers/:userId` | 粉丝列表 | 是 |
| GET | `/api/client/follow/activity/:userId` | 用户活动记录（发帖/回复/关注/好友） | 是 |
| POST | `/api/client/follow/:userId` | 关注用户 | 是 |
| DELETE | `/api/client/follow/:userId` | 取消关注 | 是 |

---

## 5. 聊天室

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 认证 |
|------|------|------|-------------------|------|
| GET | `/api/client/rooms` | 房间列表（含在线人数） | — | 是 |
| GET | `/api/client/rooms/:roomId` | 房间详情 | — | 是 |
| GET | `/api/client/rooms/:roomId/messages` | 历史消息 | `?limit=50` | 是 |
| POST | `/api/client/rooms/:roomId/messages` | 发送消息 | `{ content, type? }`（type=text/image/file） | 是 |
| GET | `/api/client/rooms/:roomId/plugins` | 房间插件列表 | — | 是 |
| PUT | `/api/client/rooms/:roomId/plugins` | 设置插件 | `{ plugins: [] }` | 是 |

---

## 6. 私聊（私信）

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 认证 |
|------|------|------|-------------------|------|
| GET | `/api/client/messages/sessions` | 私信会话列表（含最后一条消息、未读） | — | 是 |
| GET | `/api/client/messages/:userId` | 与某用户的私聊历史 | `?limit=50` | 是 |
| POST | `/api/client/messages/:userId` | 发送私信 | `{ content, type? }` | 是 |

---

## 7. 论坛

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 认证 | 权限 |
|------|------|------|-------------------|------|------|
| GET | `/api/client/forum` | 论坛首页（板块/热门/最新/置顶统计） | — | 否 | 所有 |
| GET | `/api/client/forum/search` | 搜索帖子 | `?keyword=&boardId=&page=1&pageSize=20` | 否 | 所有 |
| GET | `/api/client/forum/boards/:boardId` | 板块主题列表 | `?page=1&pageSize=20` | 否 | 所有 |
| GET | `/api/client/forum/boards/:boardId/threads` | 同上（兼容路径） | `?page=1&pageSize=20` | 否 | 所有 |
| GET | `/api/client/forum/user/:userId/threads` | 用户发布的主题 | — | 是 | 所有 |
| GET | `/api/client/forum/threads/:threadId` | 主题详情 + 回复分页 | `?page=1&pageSize=30` | 否 | 所有 |
| POST | `/api/client/forum/threads` | 发主题 | `{ boardId, title, content, contentType?, tags? }` | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/posts` | 回复主题 | `{ content, contentType? }` | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/like` | 点赞/取消主题 | — | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/posts/:postId/like` | 点赞/取消回复 | — | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/react` | 主题表情反应 | `{ emoji, reacted }` | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/posts/:postId/react` | 回复表情反应 | `{ emoji, reacted }` | 是 | 所有 |
| POST | `/api/client/forum/threads/:threadId/views` | 增加浏览量 | — | 否 | 所有 |
| PUT | `/api/client/forum/threads/:threadId/pin` | 置顶/取消 | `{ pinned }` | 是 | 管理员 |
| PUT | `/api/client/forum/threads/:threadId/essence` | 加精/取消 | `{ essence }` | 是 | 管理员 |
| PUT | `/api/client/forum/threads/:threadId/lock` | 锁定/解锁 | `{ locked }` | 是 | 管理员 |
| DELETE | `/api/client/forum/threads/:threadId` | 删除主题 | — | 是 | 作者/管理员 |
| DELETE | `/api/client/forum/threads/:threadId/posts/:postId` | 删除回复 | — | 是 | 作者/管理员 |

---

## 8. 笔记 Timeline

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 认证 |
|------|------|------|-------------------|------|
| GET | `/api/client/notes/timeline` | Timeline 流 | `?page=1&pageSize=20&userId=&timeline=all\|following` | 是 |
| POST | `/api/client/notes` | 发布笔记（支持转帖/引用/回复） | `{ content, renoteId?, quoteId?, replyId? }` | 是 |
| GET | `/api/client/notes/:noteId` | 笔记详情（含转帖原帖、回复） | — | 是 |
| POST | `/api/client/notes/:noteId/react` | 笔记表情反应 | `{ emoji, reacted }` | 是 |
| POST | `/api/client/notes/:noteId/renote` | 转帖/引用 | `{ content? }`（content 为引用时的评论） | 是 |

---

## 9. 管理后台

| 方法 | 路径 | 说明 | 请求体 / 查询参数 | 权限 |
|------|------|------|-------------------|------|
| GET | `/api/client/admin/stats` | 站点统计（注册/在线/房间/消息/封禁/公告/帖子/笔记） | — | 管理员 |
| GET | `/api/client/admin/users` | 用户列表（含在线/封禁/管理员状态） | — | 管理员 |
| POST | `/api/client/admin/users/:userId/ban` | 封禁用户 | `{ reason }` | 超管 |
| POST | `/api/client/admin/users/:userId/unban` | 解封用户 | — | 超管 |
| DELETE | `/api/client/admin/users/:userId` | 删除用户（连带好友/关注/活动/封禁） | — | 超管 |
| POST | `/api/client/admin/users/:userId/set-admin` | 设/取消管理员 | `{ isAdmin }` | 超管 |
| POST | `/api/client/admin/users/:userId/set-super-admin` | 设/取消超级管理员 | `{ isSuperAdmin }` | 超管 |
| GET | `/api/client/admin/rooms` | 房间列表（含密码/在线人数） | — | 管理员 |
| POST | `/api/client/admin/rooms` | 创建房间 | `{ name, description?, password? }` | 管理员 |
| DELETE | `/api/client/admin/rooms/:roomId` | 删除房间 | — | 管理员 |
| POST | `/api/client/admin/announcement` | 发公告（全站或指定房间） | `{ content, target?, roomId? }`（target=all/room） | 管理员 |
| GET | `/api/client/admin/messages` | 消息列表 | `?roomId=&limit=50` | 管理员 |
| DELETE | `/api/client/admin/messages/:messageId` | 删除消息 | `?roomId=` | 管理员 |

---

## 10. 通行证 SSO（pass-server）

客户端获取 `passToken` 调用以下接口（基础路径 `https://xiaoheiwo.cn/api/yaoLing`）：

| 方法 | 路径 | 说明 | 请求体 |
|------|------|------|--------|
| POST | `/api/yaoLing/register` | 注册（验证码） | `{ username, nickname, password, email, code }` |
| POST | `/api/yaoLing/sendCode` | 发送注册验证码邮件 | `{ email }` |
| POST | `/api/yaoLing/login` | 登录获取 passToken | `{ username, password }` |
| POST | `/api/yaoLing/logout` | 退出 | — |
| POST | `/api/yaoLing/verify` | 验证 passToken | `{ token }` |
| GET | `/api/yaoLing/user` | 获取当前用户 | Cookie |
| PUT | `/api/yaoLing/profile/nickname` | 修改昵称 | `{ nickname }` |
| GET | `/api/yaoLing/avatar/:userId` | 头像图片 | 路径 |
| POST | `/api/yaoLing/avatar/upload` | 上传头像 | multipart/form-data |
| GET | `/api/yaoLing/admin/check` | 检查管理员身份 | Cookie |
| GET | `/api/yaoLing/docs` | 通行证 API 文档 | — |

---

## 11. WebSocket 实时推送

**连接地址：** `wss://xiaoheiwo.cn/xiaoheiwo/chat/ws`（或 `wss://xiaoheiwo.cn/ws`）

拿到 `sessionToken` 后连接 WebSocket，握手阶段发送 `X-Session-Token` Header 或首条消息中携带认证信息，即可接收实时推送。

### 推送消息类型

| 类型 | 说明 |
|------|------|
| `user_message` | 聊天室新消息 |
| `private_message` | 新私信 |
| `forum_thread_created` | 新主题 |
| `forum_post_created` | 新回复 |
| `forum_thread_liked` | 主题被点赞 |
| `forum_thread_pinned` | 主题被置顶/取消 |
| `forum_thread_essence` | 主题被加精/取消 |
| `forum_thread_locked` | 主题被锁定/解锁 |
| `forum_thread_deleted` | 主题被删除 |
| `new_note` | 新笔记 / 转帖 / 引用 |
| `note_reaction_update` | 笔记反应更新 |
| `friend_request` | 好友请求 |
| `follow_notification` | 关注通知 |
| `announcement` | 公告推送 |
| `user_banned` | 用户被封禁 |
| `user_kicked` | 用户被踢出房间 |

---

## 在线文档

服务端会动态返回完整 API 列表（含最新字段）：

```
https://xiaoheiwo.cn/api/client/docs
```
