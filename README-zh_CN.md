# Serverless Cloud Notepad 云记事本 · 个人版

[English](README.md) · [上游项目](https://github.com/s0urcelab/serverless-cloud-notepad) · [MIT 许可证](LICENSE)

本项目基于 [s0urcelab/serverless-cloud-notepad](https://github.com/s0urcelab/serverless-cloud-notepad) 修改，保留原有编辑界面和笔记地址。管理员负责编辑和管理笔记，读者通过独立的 Markdown 页面阅读。

> **所有已保存且未设置笔记密码的内容均可公开阅读。** 以前关闭过分享的笔记也会公开。知道或猜到笔记名称的人就能查看内容。接入原有 KV 前请先检查旧笔记。敏感内容请先设置笔记密码，再输入正文。

## 使用方法

| 地址 | 功能 | 访问权限 |
| --- | --- | --- |
| `/` | 生成随机地址，新建笔记 | 管理员 |
| `/own` | 编辑名为 `own` 的笔记 | 管理员，已设密的笔记还需验证笔记密码 |
| `/list` | 查找、打开和导出笔记 | 管理员 |
| `/share/own.md` | 阅读渲染后的 Markdown | 默认公开，设密后仅需笔记密码 |

将 `own` 换成自己的笔记名称即可，名称为单段路径。只读地址始终在原名后追加 `.md`，例如 `/file.md` 对应 `/share/file.md.md`。在编辑器点击「只读链接」即可复制。只读页显示渲染后的网页，换行与编辑器预览一致。读者解锁后可阅读该笔记一小时，没有编辑权限。

## 相比上游的主要改动

- **管理员与笔记列表**。仅用密码登录即可管理笔记。列表按本页修改时间倒序排列，支持本页搜索和 JSON 导出。导出范围为当前筛选结果，未解锁的笔记会跳过并提示。
- **单个 KV 命名空间**。正文与元数据都存入 `NOTES`。移除了 `SHARE` 绑定、分享开关和旧的随机分享地址。沿用原来的盐值可继续验证旧笔记密码。
- **自动保存与删除确认**。停止输入约 1.2 秒后保存，内容没有变化时跳过写入。清空正文后需点击删除按钮并确认。空表单或缺少正文字段的请求不会触发删除。
- **减少无效请求**。编辑和列表请求先验证管理员身份，再查询 KV。登录和只读访问分别按 IP 限流。
- **本地构建静态资源**。采用 ES Module Worker 和 Wrangler 4。通过 npm 锁文件固定依赖，使用 Workers Static Assets 提供样式、脚本和 Markdown 渲染资源，去掉了对上游分支 CDN 的依赖。

## 本地运行

使用 Node.js 22 或更高版本和 npm。在 `wrangler.toml` 同级新建 `.dev.vars`，分别为 `ADMIN_PASSWORD`、`SCN_SALT`、`SCN_SECRET` 设置三个独立的测试值，每行采用 `变量名=值` 格式。Git 已忽略此文件。

```sh
npm ci
npm test
npm start
```

打开 Wrangler 输出的本机地址，进入 `/list` 登录。本地模拟数据保存在 `.wrangler/` 中，与线上 KV 隔离。修改 `static/` 后可执行 `npm run build` 重新生成静态资源。更多操作说明见 [LOCAL.md](LOCAL.md)。

## 配置 Cloudflare

打开 [wrangler.toml](wrangler.toml)，核对 Worker 名称。将 `<NOTES_KV_BINDING_ID>` 替换为已有笔记命名空间的 ID，也可以使用新建的空命名空间。绑定名称保留为 `NOTES`。

| `[vars]` 中的占位符 | 说明 |
| --- | --- |
| `<ADMIN_PASSWORD>` | 管理员登录密码，请使用独立的强密码 |
| `<SCN_SALT>` | 笔记密码盐值，迁移已有笔记时务必沿用原值 |
| `<SCN_SECRET>` | 会话签名密钥，请使用独立的随机长字符串 |

以下三种方式任选一种。应用会拒绝使用未替换的占位符。

- **Cloudflare 控制台**。删除 `[vars]` 下三行变量赋值，在 Worker 的「变量和机密」里配置同名变量。模板已设置 `keep_vars = true`。文件中显式填写的同名值优先，因此要删除占位符赋值。
- **本地配置文件**。在仅自己使用的配置文件中替换三个占位符。`[vars]` 使用明文，请勿将真实密码或密钥提交到仓库。`.dev.vars` 只用于本地开发。
- **GitHub Actions**。填好 KV ID 后，在仓库 Secrets 中配置 `CLOUDFLARE_API_TOKEN`、`ADMIN_PASSWORD`、`SCN_SALT` 和 `SCN_SECRET`。[手动部署工作流](.github/workflows/deploy.yml) 会在运行器中移除三行模板赋值，再使用仓库提供的值。

模板默认关闭 `workers.dev` 和预览网址。请绑定自定义域名或路由，或将 `workers_dev` 改为 `true` 使用默认地址。若从本地部署，在项目目录依次执行以下命令，最后一条才会发布。

```sh
npx wrangler login
npx wrangler deploy --dry-run
npx wrangler deploy
```

本项目不会删除旧的分享命名空间。KV 更新可能有传播延迟。移除笔记密码后，该笔记将恢复公开阅读。
