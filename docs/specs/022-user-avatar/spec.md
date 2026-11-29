# Feature Specification: 用户与成员头像自定义 (Profile Avatars)

**Feature Branch**: `022-user-avatar`

**Created**: 2026-11-30

**Status**: Accepted

**Acceptance Record**: 维护者于 2026-11-30 以「用户头像和成员头像支持自定义功能;默认给出几个预选;预选不满意可直接使用本地图片上传」指令授权实施（含规格接受与实现）。

**Governance**: 遵循 `.specify/memory/constitution.md`。重点对齐原则一（规格驱动、多层证据、负向验收）、原则二/六（Household/Profile 边界、角色差异化设置）、技术约束 3（可逆演进：本规格零迁移）、约束 5/8（HeroUI v3 + 语义 token，偏离记录）、约束 9（lucide-react 图标）。

**Related ADRs**:
- [ADR-0017: 角色差异化设置体系](../adr/0017-role-differentiated-settings.md)（普通成员在「我的档案」自助编辑、免 PIN/密码）
- [ADR-0015: 仓储抽取](../../adr/0015-repository-extraction.md)（ProfileStore 端口与事务边界）
- 既有 014/018 媒体资产上传模式（base64 → `DATA_DIR/uploads/<subdir>` → 同源静态直读）在本规格以「头像」为对象复用，不新增结构性决策，故不新增 ADR。

**Input**: 用户要求：「用户头像和成员头像支持自定义功能;默认给出几个预选;预选不满意可直接使用本地图片上传。」

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 普通成员在「我的档案」更换自己的头像 (Priority: P1)

普通成员（含儿童）打开右上角头像菜单 →「我的档案」，看到一组预置头像（语义色圆 + 线性图标）。点选任一预置立即生效；若都不满意，点「上传本地图片」选择本地图片，上传成功后立即作为头像生效。顶栏与设置页头像同步更新，无需整页刷新。

**Why this priority**: 这是需求主体——头像自定义的价值全部落在「成员能自己换头像」；管理端与展示点属于配套。

**Independent Test**: 以普通成员登录 →「我的档案」→ 选预置 → 服务端 `PATCH /api/profile/avatar` 成功、`GET /auth/session` 回读新值；上传一张 PNG → `POST /api/profile/avatar/upload` 返回同源 URL 后自动 PATCH 生效。

**Acceptance Scenarios**:

1. **Given** 已选档普通成员，**When** 在「我的档案」点选「猫咪」预置，**Then** 头像立即变为该预置、顶栏头像同步变化，且只写入当前 Profile。
2. **Given** 同上，**When** 选择一张 ≤5MB 的 PNG 并上传，**Then** 系统返回同源头像 URL 并自动保存；刷新页面后头像保持。
3. **Given** 保存失败（版本冲突/网络错误），**When** 操作完成，**Then** 界面保留原头像，并以可读文案提示失败，不静默覆盖。
4. **Given** 当前头像是自定义上传图，**When** 点击「移除自定义头像」，**Then** 回落为首字母头像（`avatar = null`）。

---

### User Story 2 - 管理员在成员管理中设置成员头像 (Priority: P2)

管理员在「设置 → 成员管理」新建或编辑成员时，可为该成员选择预置头像或上传图片；编辑时可清除已设头像回落首字母。

**Why this priority**: 家庭成员（尤其儿童）常由管理员代为配置；与 US1 共用同一选择器与校验。

**Independent Test**: 管理员新建成员时选择预置 → `POST /api/settings/profiles` 请求体携带 `avatar`；编辑成员改选预置 → `PATCH /api/settings/profiles/{id}` 携带 `avatar`；清除 → 携带 `avatar: null`。

**Acceptance Scenarios**:

1. **Given** 管理员打开「新建档案」，**When** 选择预置头像并创建，**Then** 列表行与选档弹窗显示该头像。
2. **Given** 管理员编辑已有成员，**When** 改选头像并保存，**Then** 仅该成员头像变化，`expectedVersion` CAS 语义不变。
3. **Given** 成员已有自定义头像，**When** 管理员点击「移除自定义头像」并保存，**Then** 服务端 `avatar` 为 null，界面回落首字母。

---

### User Story 3 - 头像在各展示点一致呈现 (Priority: P3)

顶栏身份菜单、登录选档列表、设置侧栏、我的档案、成员管理列表统一以同一组件渲染头像：预置显示图标、自定义显示图片、无头像显示姓名首字；图片加载失败自动回退首字，不出现破图。

**Why this priority**: 一致性影响观感与「改完立即看到」的确认感；但不改变数据能力。

**Independent Test**: 为同一 Profile 设置三种形态（预置/上传/空），逐一渲染上述五个位置，断言图标/img/首字与可读名称。

**Acceptance Scenarios**:

1. **Given** Profile 头像为 `preset:cat`，**When** 渲染任一展示点，**Then** 呈现猫咪图标而非文字首字。
2. **Given** 头像为不可达 URL，**When** 图片加载失败，**Then** 回落姓名首字，无破图占位。
3. **Given** 头像为空，**When** 渲染，**Then** 呈现姓名首字并保留既有语义色（主管理员 accent / 儿童 warning / 其他 default）。

---

### Edge Cases

- 未登录 / 未选档 / 会话失效访问头像写接口 → 401 / 403，不产生写入。
- 上传体超过 5MB、非图片 MIME、伪造扩展名、空字节 → 400 `VALIDATION_FAILED`，不落盘。
- 请求体夹带 `profileId`/`householdId`/`isAdmin` 等身份字段 → 400（strict schema）。
- 头像值形如 `data:...`、`javascript:...`、超长字符串（>1024）→ 400，禁止内联大对象与非 http(s) 方案。
- 静态读取路径穿越（`..%2f`、绝对路径）或非白名单扩展名 → 404 同形。
- 跨站写（Origin 不符 / 非 JSON 体）→ 403（SameOriginGuard）。
- 管理员与本人并发修改同一 Profile → 后到者按 `expectedVersion` 得到 409 `VERSION_CONFLICT`，不静默覆盖。
- 上传成功但未保存（用户取消）→ 产生孤立文件；不影响数据正确性，属已记录的可接受残留。

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 预置目录**：提供固定预置集合（猫咪/小狗/兔子/小鸟/小鱼/游戏手柄/火箭/星星 8 个，语义色圆 + Lucide 线性图标），以稳定标识 `preset:<key>`（`^preset:[a-z0-9-]{1,32}$`）存入 `profile.avatar`；预置的视觉映射只存在于 Web 端，服务端仅校验形态。
- **FR-002 本地上传**：新增 `POST /api/profile/avatar/upload`（SessionGuard → CurrentProfileGuard → SameOriginGuard），请求体 `{ filename, data }`（data 为 data URL 或裸 base64），解码后 ≤5MB，扩展名白名单 `.png/.jpg/.jpeg/.webp/.gif`（未知回落 `.png`），以随机 UUID 文件名落盘 `DATA_DIR/uploads/avatars`，返回 `{ url }`（`/api/public/media/custom-avatars/<file>`）。
- **FR-003 本人设置**：新增 `PATCH /api/profile/avatar`（同一守卫链），严格请求体 `{ avatar: string | null, expectedVersion: number }`；单语句 CAS 仅更新「会话 household + account + 激活 Profile」这一行，`version+1`；成功返回 `{ avatar, version }`；版本不符 → 409 `VERSION_CONFLICT`；无激活档案 → 403 `ACTIVE_PROFILE_REQUIRED`。
- **FR-004 管理端设置**：`POST /api/settings/profiles` 与 `PATCH /api/settings/profiles/{id}` 的 `avatar` 支持 `null`（清除）；非空值走与 FR-007 相同的形态校验；其余授权/CAS 语义不变。
- **FR-005 统一渲染**：新增共享头像渲染组件，按 `profile.avatar` 三态渲染（预置图标 / 同源或外部图片 / 首字回退），并接入顶栏身份菜单、选档列表、设置侧栏、我的档案、成员管理列表与档案表单预览；图片加载失败自动回落首字。
- **FR-006 我的档案即时保存**：选择预置、上传成功、移除自定义后立即提交 PATCH；成功后以服务端真值刷新会话（顶栏即时更新）并失效成员列表缓存；失败保留原值并以可读文案提示。
- **FR-007 值校验**：`avatar` 允许四种形态——`preset:<key>`、`/api/public/media/custom-avatars/<白名单文件名>`、`http(s)://` 绝对 URL、`null`；其余（含 `data:`、`javascript:`、空串）→ 400 `VALIDATION_FAILED`；总长 ≤1024。
- **FR-008 公开读取**：新增 `GET /api/public/media/custom-avatars/:filename`（匿名、`@RateLimit('public')`），仅接受白名单字符集与扩展名；存在即按扩展名返回 `image/*`，`Cache-Control: public, max-age=86400`（端点显式覆盖全局 `no-store`）；不存在/非法名 → 404 同形。
- **FR-009 隔离与负向**：头像写接口不接受任何身份字段，一律由服务端会话推导；跨家庭/跨账号不可能写入其他 Profile；未登录/未选档/跨站/超限/非法值全部拒绝且零写入（负向契约测试覆盖）。
- **FR-010 可访问性**：预置选择为单一选择控件（ToggleButtonGroup），每个预置按钮带中文可读名（如「猫咪头像」），选中态不仅依赖颜色；上传按钮可键盘触发，错误文案经 `role="alert"` 呈现；上传中按钮呈等待态且禁用重复提交。
- **FR-011 存储与迁移**：`profile.avatar` 为既有可空列，本规格零数据库迁移；上传文件不入库，仅以同源 URL 引用。

### Key Entities

- **Profile.avatar**（既有列）：`null` = 首字母回退；`preset:<key>` = 预置；同源头像路径 = 本地上传；`http(s)://` = 外部图片（兼容既有管理端写入）。
- **上传文件**：`DATA_DIR/uploads/avatars/<uuid>.<ext>`，无数据库行，无归属元数据（与 014/018 既有自定义台标同口径）。

## Constitution Compliance *(mandatory)*

| 约束 | 结论 | 依据 |
| --- | --- | --- |
| 原则一 规格驱动/负向验收 | PASS | 本规格先行；负向用例见 FR-009 与测试计划 |
| 原则二 Household/Profile 边界 | PASS | 写路径仅按会话 household+account+激活 Profile 定位；无客户端身份字段 |
| 技术约束 3 可逆/迁移 | PASS | 零迁移（既有列），无破坏性变更 |
| 技术约束 5 HeroUI v3 优先 | PASS（含偏差记录） | 选择/按钮/预览均 HeroUI；**偏差**：HeroUI v3.2.6 未提供文件选择组件，沿用 018 `ChannelEditModal` 既有的「隐藏原生 `<input type="file">` + HeroUI Button 触发」模式，原生控件仅作浏览器能力载体，用户可见交互全部由 HeroUI 承载 |
| 技术约束 8 语义 token | PASS | 颜色取 `accent/success/warning/danger/default` 语义 soft token，间距/圆角用标准工具类 |
| 技术约束 9 lucide-react | PASS | 预置图标取自已安装 `lucide-react@1.70.0`；集中登记于 `avatar-presets.tsx`，不散落硬编码 |
| 原则六 角色差异化设置 | PASS | 自助路径 SessionGuard+CurrentProfileGuard，零 PIN/密码（ADR-0017）；管理端保持 SettingsGuard |

## Success Criteria *(mandatory)*

- **SC-001**：普通成员从「我的档案」进入后 ≤3 次操作完成头像更换，且顶栏无需整页刷新即同步。
- **SC-002**：预置、上传、清除三条路径在浏览器刷新后仍保持（服务端真值）。
- **SC-003**：FR-009 列出的全部负向场景返回 4xx 且数据库零变更（契约测试断言行值未变）。
- **SC-004**：上传图片可被匿名同源读取（200，`image/*`，缓存头正确），路径穿越与非法名 404。
- **SC-005**：`pnpm --filter @hmp/web test`、`pnpm --filter @hmp/server test`、`pnpm typecheck`、`pnpm lint`、`pnpm --filter @hmp/server audit:boundaries`、`audit:purity` 全绿。

## Out of Scope

- 头像裁剪/压缩/多尺寸衍生图；GIF 动图治理；对象存储/CDN。
- 昵称自助编辑（仍为管理端专属，见 013/ADR-0017）。
- 头像历史版本、审计日志、跨设备实时推送。
- 旧数据批量迁移（`avatar` 既有值全部按外部 URL 兼容渲染）。