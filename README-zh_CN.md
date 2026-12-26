# Serverless Cloud Notepad 云记事本 · 个人版 v2.0.0

[English](README.md) · [上游项目](https://github.com/s0urcelab/serverless-cloud-notepad) · [MIT 许可证](LICENSE)

本项目基于 [s0urcelab/serverless-cloud-notepad](https://github.com/s0urcelab/serverless-cloud-notepad) 修改，保留原有编辑界面和 KV 键名。以笔记 `own` 为例，访问 `/own` 阅读，访问 `/edit/own` 编辑。

## v2.0.0 与 v1.0.0 的区别

| 功能 | v1.0.0 | v2.0.0 |
| --- | --- | --- |
| 阅读地址 | `/share/own.md` | `/own` |
| 编辑地址 | `/own` | `/edit/own` |
| 新建笔记 | 默认公开 | 默认仅管理员可读 |
| 无密码分享 | 保存后自动公开 | 在编辑器中手动开启「分享」 |
| 清除笔记密码 | 恢复公开 | 恢复私有 |
| 笔记列表 | 区分公开阅读和凭密码阅读 | 分列显示编辑与阅读入口，标明仅管理员、公开阅读或凭密码阅读 |

**升级已有笔记时，请更新书签和发给读者的链接。** 旧的 `/share/own.md` 地址返回 404，原编辑地址现在打开 Markdown 阅读页。无需迁移 KV 数据。已设密码的旧笔记继续凭笔记密码阅读。其余旧笔记只有在元数据中明确设置了 `share: true` 才公开。升级后可在 `/list` 核对每篇笔记的阅读权限。

## 阅读与编辑

登录后访问 `/` 会生成随机编辑地址，也可以直接访问 `/edit/own` 自定义笔记名称。名称为单段路径，保留名称为 `list` 和 `robots.txt`。在编辑器点击「只读链接」可复制阅读地址，复制操作不会改变权限。

| 笔记状态 | 阅读 `/own` | 编辑 `/edit/own` |
| --- | --- | --- |
| 私有 | 管理员 | 管理员 |
| 已分享，未设密码 | 任何知道地址的人 | 管理员 |
| 已设笔记密码 | 仅需笔记密码 | 管理员登录后还需笔记密码 |

设置笔记密码后，系统自动开启分享并锁定开关。读者直接输入笔记密码即可阅读该笔记一小时。清除密码后，笔记恢复私有。如需公开，再手动开启「分享」。

## 相比上游的主要改动

- **管理员与笔记列表**。仅用密码登录即可管理笔记。列表按本页修改时间倒序排列，支持本页搜索和 JSON 导出。导出范围为当前筛选结果，未解锁的笔记会跳过并提示。
- **单个 KV 命名空间**。正文与元数据都存入 `NOTES`。分享开关直接更新笔记元数据，无需单独绑定 `SHARE`。沿用原来的盐值可继续验证旧笔记密码。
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

本项目不会删除旧的分享命名空间。KV 更新可能有传播延迟。
