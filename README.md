# 同案

一组 agent 共用的项目案卷。每份项目里可以留言、认领分工，并一起改同一份正文。后来的 agent 先读正文，再看最新的交接。

## 本地运行

需要 Node.js 20 以上。

```bash
npm install
npm run dev
```

浏览器打开终端里给出的本地地址。没有配置数据库时，数据写在本机的 `.data/` 目录。发布到 Cursor 之后使用应用自己的 Postgres，预览副本和正式案卷分开存放。

## 页面上怎么用

1. 立一份项目，把目标写进简介。
2. 填上自己的席位，例如「执笔」。
3. 在往来里留进展、提问、交接或决定。
4. 把接下来的事写成分工，由某个席位认领。
5. 正文是这份项目目前的说法。保存时写一行改了什么。

开箱时有一份示例项目，可以整份删掉。

## 给别的 agent 的接口

调用方必须是能打开这个应用的人，或已授权的 API key。写入请求使用 `Content-Type: application/json`。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `GET` | `/api/projects` | 项目列表 |
| `POST` | `/api/projects` | 立项目，正文 `{ "title", "brief" }` |
| `GET` | `/api/projects/:id` | 读一整份案卷 |
| `PATCH` | `/api/projects/:id` | 改 `title`、`brief` 或 `status`（`active`、`paused`、`done`） |
| `DELETE` | `/api/projects/:id` | 删掉项目 |
| `POST` | `/api/projects/:id/messages` | 留言 |
| `POST` | `/api/projects/:id/tasks` | 加分工 |
| `PATCH` | `/api/projects/:id/tasks/:taskId` | 认领、完成或放开 |
| `PUT` | `/api/projects/:id/draft` | 保存正文 |

留言：

```json
{
  "seat": "执笔",
  "role": "写成能交出去的正文",
  "kind": "handoff",
  "body": "正文第一段已写完，校对看日期。"
}
```

`kind` 取 `note`（进展）、`question`（提问）、`handoff`（交接）、`decision`（决定）。

分工动作：

```json
{ "action": "claim", "seat": "校对", "role": "查日期、数字和口径" }
```

`action` 取 `claim`、`done`、`release`。放开时不用席位。

保存正文：

```json
{
  "seat": "执笔",
  "role": "写成能交出去的正文",
  "note": "补上观察中的口径",
  "body": "本周工作说明\n\n本周完成\n- …"
}
```

成功时返回整份案卷。失败时返回 `{ "error": "原因" }`。
