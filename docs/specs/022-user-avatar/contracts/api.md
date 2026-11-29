# API Contract: 022-user-avatar

全部写接口要求有效会话；请求体为 `strictObject`（未知字段 400 `VALIDATION_FAILED`），写操作挂 `SameOriginGuard`（Origin 不符 403 `FORBIDDEN`；非 JSON 体 400）。

## 0. avatar 值形态（`avatar-value.ts`，纯函数）

```
AvatarValue = null
            | `preset:<key>`                              // key ∈ 预置集合，^[a-z0-9-]{1,32}$
            | `/api/public/media/custom-avatars/<file>`   // file: ^[A-Za-z0-9][A-Za-z0-9-]*\.(png|jpg|jpeg|webp|gif)$
            | `http(s)://...`                             // 既有管理端外部 URL 兼容
```

- 总长 ≤1024；`data:`/`javascript:`/相对路径/空串 → 400。
- 清除头像统一为 `null`（不接受 `""`）。

## 1. 本人设置头像

### PATCH `/api/profile/avatar`

守卫：`SessionGuard` → `CurrentProfileGuard` → `SameOriginGuard`。

```json
{ "avatar": "preset:cat", "expectedVersion": 3 }
```

- 200 → `{ "avatar": "preset:cat", "version": 4 }`
- 400 `VALIDATION_FAILED`：未知字段（含 `profileId`/`householdId`/`isAdmin`）、非法 avatar 形态、`expectedVersion < 1`。
- 401 `SESSION_INVALID`：无会话/会话失效。
- 403 `ACTIVE_PROFILE_REQUIRED`：未选档/档案停用/归属不符。
- 409 `VERSION_CONFLICT`：`expectedVersion` 与服务端现值不符（不静默覆盖）。
- 写入范围：仅 `household_id = 会话家庭 AND account_id = 会话账号 AND id = 激活 Profile` 一行；`version = version + 1`。
- 响应头 `Cache-Control: no-store`（全局拦截器）。

### POST `/api/profile/avatar/upload`

守卫同上。

```json
{ "filename": "me.png", "data": "data:image/png;base64,iVBORw0KGgo..." }
```

- 200 → `{ "url": "/api/public/media/custom-avatars/<uuid>.png", "filename": "<uuid>.png" }`
- 400 `VALIDATION_FAILED`：`data` 解码后 > 5 MiB、解码为空、MIME 前缀非 `image/`（当 data 为 data URL 时）、filename 为空/超 255。
- 401/403 同上；403 `FORBIDDEN` 源于 SameOriginGuard。
- 落盘：`path.resolve(env.DATA_DIR, 'uploads', 'avatars')`；扩展名白名单 `.png/.jpg/.jpeg/.webp/.gif`，未知扩展名回落 `.png`；文件名仅 `randomUUID()`，不使用用户文件名。
- 不写数据库；不校验/不绑定到任何 Profile（调用方随后 PATCH）。

## 2. 公开读取

### GET `/api/public/media/custom-avatars/:filename`

- 匿名可访问；`@RateLimit('public')`（每 IP 120 次/分钟，429 + `Retry-After`）。
- 200 → 图片字节，`Content-Type` 按扩展名（png/jpeg/webp/gif），`Cache-Control: public, max-age=86400`。
- 404 `NOT_FOUND`：文件不存在、`filename` 含路径分隔符/非白名单字符、扩展名不在白名单（同形，不泄露存储形态）。
- 不返回目录列表、不接受 query 参数（未知 query 400）。

## 3. 管理端（既有端点扩展）

### POST `/api/settings/profiles`

```json
{ "name": "女儿", "type": "child", "avatar": "preset:rabbit", "isDefault": false, "pin": "123456" }
```

- `avatar` 可省略（null）；允许预置/同源路径/http(s) URL；非法形态 400。
- 其余契约（201、SettingsGuard、免当次密码）不变。

### PATCH `/api/settings/profiles/{profileId}`

```json
{ "expectedVersion": 2, "avatar": null, "clearPin": false }
```

- `avatar: null` = 清除（回落首字母）；字符串 = 设置（同形态校验）。
- CAS/条件密码/PIN 语义不变；主档案守卫不变。

## 4. 既有读取端点（零改动，值语义扩展）

- `GET /api/auth/session`、`GET /api/profiles`、`GET /api/settings/profiles` 的 `avatar` 字段原样返回新形态字符串或 `null`。

## 5. 错误码汇总

| code | status | 触发 |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | 严格 schema 失败、avatar 形态非法、上传超限/空/非图片 |
| `SESSION_INVALID` | 401 | 无会话 |
| `ACTIVE_PROFILE_REQUIRED` | 403 | 未选档/停用/归属不符 |
| `FORBIDDEN` | 403 | 跨站 Origin |
| `NOT_FOUND` | 404 | 静态文件不存在/非法名 |
| `VERSION_CONFLICT` | 409 | 自助 PATCH CAS 失败 |
| `PLAYBACK_RATE_LIMITED` | 429 | 公共读取限频（既有码） |