# 肥肥财经数据库设计与数据字典

## 1 数据库总体结构

本地 SQLite 负责桌宠设置、最近行情快照和已发布简报的持久化；云端 Cloudflare D1 负责账号、学习状态、资讯、简报生成与限流。两端通过 API 传递行情及简报，按代码或日期更新，不存在跨数据库外键。

本地 3 张表均已接入程序。云端 11 张表依据现有迁移脚本定义；其中两张 AI 额度表为预留，当前限流实际通过 request_limits 实现。本文反映源码结构，未直接查询生产库的当前表结构。

![本地 ER 图](FEIFEI_Local_ER.png)

![云端 ER 图](FEIFEI_Cloud_ER.png)

字段标记：PK=主键；FK=外键；UQ=唯一；复合主键使用 PK1、PK2 表示顺序。“非空”记录 DDL 中是否显式声明 NOT NULL，不把 TEXT PRIMARY KEY 误写为显式非空；应用写入时提供合法主键。

## 2 本地 SQLite 数据字典

数据库文件：macOS Application Support 下应用标识对应目录中的 feifei.sqlite3。updated_at 均为 Unix 秒。

### 2.1 桌宠设置  `desktop_settings`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `setting_key` | TEXT | PK | 否 | — | 设置键；现有值 preferences（偏好）和 position（位置） |
| `value_json` | TEXT | — | 是 | — | 设置内容 JSON；如尺寸、提醒、置顶、坐标等 |
| `updated_at` | INTEGER | — | 是 | — | 最后写入时刻，Unix 秒 |

**约束与说明：** 设置值须为有效 JSON；位置支持恢复默认值时删除 position 记录。

### 2.2 行情快照  `market_snapshots`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `code` | TEXT | PK | 否 | — | 六位行情代码 |
| `as_of` | TEXT | — | 是 | — | 行情快照时间，字符串 YYYY-MM-DD HH:mm:ss（北京时间） |
| `response_body` | TEXT | — | 是 | — | 上游行情响应原文，包含 snap 数据 |
| `updated_at` | INTEGER | — | 是 | — | 最后写入时刻，Unix 秒 |

**约束与说明：** 以行情代码为主键，仅当新数据时点不早于已有时点时覆盖。网络失败可读取上次快照。

### 2.3 每日简报  `daily_issues`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `issue_date` | TEXT | PK | 否 | — | 简报日期 YYYY-MM-DD |
| `generated_at` | TEXT | — | 是 | — | 简报生成时间字符串（含时区信息） |
| `payload_json` | TEXT | — | 是 | — | 完整已发布简报 JSON（含 editions） |
| `updated_at` | INTEGER | — | 是 | — | 最后写入时刻，Unix 秒 |

**约束与说明：** 简报须为已发布、日期与生成时点匹配、editions 非空；payload_json 必须是有效 JSON。旧版本不能覆盖同日新版本。

## 3 云端 D1 数据字典

云端时间整数均为 Unix 毫秒；日期标识为 YYYY-MM-DD。

### 3.1 用户账户  `accounts`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `id` | TEXT | PK | 否 | — | 账户唯一 ID |
| `username` | TEXT | — | 是 | — | 展示用户名 |
| `username_key` | TEXT | UQ | 是 | — | 规范化用户名，用于唯一性检查和登录 |
| `password_verifier` | TEXT | — | 否 | — | 加盐密码验证值（非明文密码），可空 |
| `identity_subject` | TEXT | UQ | 否 | — | 外部身份主体标识（预留，可空） |
| `created_at` | INTEGER | — | 是 | — | 账户创建时间，Unix 毫秒 |
| `disabled_at` | INTEGER | — | 否 | — | 账户停用时间，未停用时为空 |

**约束与说明：** 须存在 password_verifier 或 identity_subject 至少一项；username_key 唯一，identity_subject 唯一（可空）。

### 3.2 登录会话  `sessions`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `token_digest` | TEXT | PK | 否 | — | 会话令牌摘要 |
| `account_id` | TEXT | FK → accounts.id | 是 | — | 所属账户 ID |
| `created_at` | INTEGER | — | 是 | — | 会话创建时间，Unix 毫秒 |
| `expires_at` | INTEGER | — | 是 | — | 会话过期时间，Unix 毫秒 |

**约束与说明：** expires_at > created_at；account_id、expires_at 均有索引。

### 3.3 课程完成记录  `lesson_progress`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `account_id` | TEXT | PK1/FK → accounts.id | 是 | — | 所属账户 ID |
| `lesson_id` | TEXT | PK2 | 是 | — | 已完成课程标识（来自课程目录文件） |
| `completed_at` | INTEGER | — | 是 | — | 首次完成时间，Unix 毫秒 |

**约束与说明：** 联合主键 (account_id, lesson_id) 防止重复奖励。课程目录由应用文件提供，不存在独立课程表。

### 3.4 学习状态  `learning_state`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `account_id` | TEXT | PK/FK → accounts.id | 否 | — | 所属账户 ID，每账户至多一行 |
| `last_lesson_id` | TEXT | — | 否 | — | 上一节学习课程标识，可空 |
| `updated_at` | INTEGER | — | 是 | — | 学习状态更新时间，Unix 毫秒 |

**约束与说明：** account_id 同时是主键和外键，一个账户至多有一条状态记录。

### 3.5 新闻候选  `news_items`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `provider` | TEXT | PK1 | 是 | — | 新闻提供方（当前 eastmoney） |
| `source_id` | TEXT | PK2 | 是 | — | 提供方新闻标识 |
| `title` | TEXT | — | 是 | — | 新闻标题 |
| `excerpt` | TEXT | — | 是 | — | 新闻摘要 |
| `source_url` | TEXT | — | 是 | — | 新闻原文链接 |
| `published_at` | INTEGER | — | 是 | — | 新闻发布时间，Unix 毫秒 |
| `fetched_at` | INTEGER | — | 是 | — | 新闻获取时间，Unix 毫秒 |

**约束与说明：** 联合主键 (provider, source_id) 去重；published_at 建有降序索引。

### 3.6 行情快照  `market_snapshots`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `code` | TEXT | PK | 否 | — | 行情代码 |
| `as_of` | INTEGER | — | 是 | — | 行情数据时点，Unix 毫秒 |
| `snapshot_json` | TEXT | — | 是 | — | 快照响应 JSON |
| `fetched_at` | INTEGER | — | 是 | — | 数据获取时间，Unix 毫秒 |

**约束与说明：** snapshot_json 必须为有效 JSON；更新时避免较旧行情覆盖。

### 3.7 每日简报  `daily_issues`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `issue_date` | TEXT | PK | 否 | — | 简报日期 YYYY-MM-DD |
| `source_kind` | TEXT | — | 是 | — | 简报来源类型 |
| `window_start` | INTEGER | — | 否 | — | 新闻采集窗口起点，Unix 毫秒；历史导入可空 |
| `window_end` | INTEGER | — | 否 | — | 新闻采集窗口终点，Unix 毫秒；历史导入可空 |
| `generated_at` | INTEGER | — | 是 | — | 简报生成时间，Unix 毫秒 |
| `payload_json` | TEXT | — | 是 | — | 完整已发布简报 JSON |

**约束与说明：** payload_json 必须为有效 JSON；若有采集窗口，两端都须非空且间隔 86400000 毫秒，生成时刻不得早于窗口终点。

### 3.8 简报生成任务  `daily_runs`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `issue_date` | TEXT | PK | 否 | — | 拟生成简报日期 YYYY-MM-DD |
| `phase` | TEXT | — | 是 | — | 生成阶段（采集、生成、发布、重试等） |
| `attempts` | INTEGER | — | 是 | 0 | 生成尝试次数 |
| `next_retry_at` | INTEGER | — | 否 | — | 下次重试时刻，Unix 毫秒，可空 |
| `lease_until` | INTEGER | — | 否 | — | 任务租约到期时刻，Unix 毫秒，可空 |
| `updated_at` | INTEGER | — | 是 | — | 任务状态更新时间，Unix 毫秒 |

**约束与说明：** attempts 默认 0 且不得为负；issue_date 与 daily_issues.issue_date 在业务上对应，但没有外键。

### 3.9 账号额度（预留）  `ai_account_usage`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `usage_date` | TEXT | PK1 | 是 | — | 额度统计日期 |
| `account_id` | TEXT | PK2/FK → accounts.id | 是 | — | 关联账户 ID |
| `request_count` | INTEGER | — | 是 | 0 | 请求计数 |

**约束与说明：** 联合主键 (usage_date, account_id)；request_count 默认 0 且非负。预留表，当前限流不直接读写。

### 3.10 全局额度（预留）  `ai_global_usage`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `usage_date` | TEXT | PK | 否 | — | 全局额度统计日期 |
| `request_count` | INTEGER | — | 是 | 0 | 请求计数 |

**约束与说明：** request_count 默认 0 且非负。预留表，当前限流不直接读写。

### 3.11 请求限流  `request_limits`

| 字段名 | 类型 | 键/约束 | 显式非空 | 默认值 | 字段含义 |
|---|---|---|---|---|---|
| `bucket` | TEXT | PK | 否 | — | 限流桶标识（登录、注册或 AI 调用等） |
| `count` | INTEGER | — | 是 | — | 桶内累计请求次数 |
| `expires_at` | INTEGER | — | 是 | — | 限流桶到期时刻，Unix 毫秒 |

**约束与说明：** count 不得为负；expires_at 建有索引，过期数据由定时任务清理。

## 4 实体关系与实现说明

| 主实体 | 从实体 | 基数 | 数据库约束 |
|---|---|---|---|
| accounts | sessions | 1 : 0..N | account_id → accounts.id；级联删除 |
| accounts | lesson_progress | 1 : 0..N | account_id → accounts.id；级联删除 |
| accounts | learning_state | 1 : 0..1 | account_id → accounts.id；级联删除 |
| accounts | ai_account_usage | 1 : 0..N | account_id → accounts.id；级联删除 |

- news_items 按发布时间窗口筛选为简报的候选内容；简报以 JSON 保存，未建立逐新闻的关系表。
- daily_runs 与 daily_issues 按 issue_date 进行业务对应，未定义外键。
- 本地与云端的 market_snapshots 对应行情代码，daily_issues 对应发布日期；属于接口传输后的缓存写入，不是跨库外键。
- 登录会话、用户学习记录和限流信息保存在云端；桌面本地数据库不保存密码、会话令牌或 API 密钥。
- 金币根据已完成课程数推导，不额外建立金币表。

## 5 结构核对依据

- native/PetDatabase.swift：本地 SQLite 建表及读写逻辑。
- backend/migrations/0001_initial.sql、0002_request_limits.sql：D1 迁移定义。
- backend/cloud-auth.mjs、cloud-daily.mjs、worker.mjs：账户、学习、资讯、快照、简报及限流数据读写。
