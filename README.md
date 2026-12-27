# shirone_strapi

本站使用 Shirone 2.2.0 的前端代码、Astro 混合渲染、Strapi 5 和 Meilisearch。内容路由从服务端读取已发布内容，后台编辑后不需要重新构建站点。站点域名为 `hyperbola.cc`。

## 本地开发和验证

使用 pnpm 12（容器固定为 12.16.1）依照锁文件安装依赖。前端脚本通过 pnpm 使用项目固定的 Node.js 26.13.1，下载源为 npmmirror。CMS 仍使用 Node.js 22.23.4。站点需要能访问 Strapi；`LIVE_PROBE_FILE` 只用于隔离测试，不能用于生产。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm check
pnpm type-check
pnpm --dir cms install --frozen-lockfile
pnpm --dir cms test
```

Strapi 所需的数据库、密钥和渲染服务变量见 [cms/.env.example](cms/.env.example)；站点需要 `STRAPI_URL`、仅供服务端使用的 `STRAPI_API_TOKEN`、`MEILI_URL`、搜索专用 `MEILI_SEARCH_KEY` 和 `INTERNAL_RENDER_TOKEN`。实际密钥由受保护的部署配置提供，禁止写入 Git。

## 内容与安全

Strapi 以 Markdown 和原 frontmatter 保存内容；仅发布的内容会被页面读取。保存时使用受认证的内部渲染服务，服务暂不可用时清除旧快照并在请求时重新渲染。动态内容的 include 只读取已发布的 Strapi 片段，不读取服务器本地文件。搜索索引排除加密和草稿内容，搜索结果及上传资源会重新核对当前发布状态。不要将 Strapi 的整个上传目录直接公开。

旧站内容迁移入口及 dry-run 说明在 [cms/README.md](cms/README.md)；生产部署、回退和数据恢复说明见 [deploy/k8s/README.md](deploy/k8s/README.md) 与 [deploy/k8s/RECOVERY.md](deploy/k8s/RECOVERY.md)。按站点所有者要求，当前没有自动应用备份。

四项基础功能的验收结果见 [项目交接记录](docs/HANDOFF.md)。本机 Obsidian 写作、草稿与发布流程见 [Obsidian 写作说明](docs/obsidian-strapi.md)。

## 前端上游同步

本次同步到 [LyraVoid/Shirone 2.2.0 的 ca1649d](https://github.com/LyraVoid/Shirone/commit/ca1649d68ab8935cde8b6c843efb425dcc7f860c)。npm 底包仍为 `shirones@0.1.7`，包内 `build-info.json` 的 `upstreamSha` 对应 [97d6280](https://github.com/LyraVoid/Shirone/commit/97d62800d44c45b2e6fe534f55ba7fe5537de80b)。[pnpm 补丁](patches/shirones@0.1.7.patch) 包含两者之间的主题源码、集成入口 `index.js` 和本站的 SSR 适配。新增依赖由 `pnpm-workspace.yaml` 的 `packageExtensions` 补齐。

下次同步时从 `ca1649d` 比较新增改动，再根据实际安装的 npm 底包重新生成补丁，并检查以下文件。

- `shirones/config` 和 `shirones/assets` 保存本站设置、移动导航插画和高清封面。中文字体分片的生成方法见 [字体说明](src/assets/fonts/yozai-shards/README.md)。
- `src/components/organisms/Search.svelte` 使用本站的 `/api/search/` 接口。保留 Meilisearch 的发布状态过滤，继续禁用 Pagefind。
- `src/components/organisms/PasswordGate.svelte` 在解锁后申请媒体会话。私密文章的站内上传封面随正文加密，动态与文章分开授权。
- 修改 Markdown 渲染逻辑时，同步更新 [rendererId](src/strapi/render.ts) 和对应测试。SSR 遇到旧快照会按需重新渲染，无需重新发布文章。

文章设置 `hidden: true` 后仍可通过直链访问，首页、归档、日历、订阅源、站点地图和搜索会排除该文章。私密正文请设置密码。使用隐藏文章、单篇版权或动态加密时，CMS 也需要对应的字段和搜索适配。

相册仍在 `public/images/albums/<id>/info.json` 中配置。构建时该文件移至 `dist/server/images/albums/` 供 SSR 读取。相册密码只控制浏览器内的展示，知道原图地址仍可直接访问公开图片。请勿将敏感资料放进相册或提交到仓库。

### 受保护媒体浏览器回归

`pnpm test:browser` 使用本地 Chromium 和 Playwright 验证浏览器解密、HttpOnly Cookie、正文图片和仅含封面的私密文章，以及改密和撤回后的拒绝访问。它仅允许访问指定的本地测试站点，测试凭据均为虚拟数据。

先在 `/tmp` 下准备项目的隔离副本，将副本 `shirones/config/siteConfig.ts` 中的 `site` 设置为与测试端口一致的 HTTP loopback 地址（例如 `http://127.0.0.1:43888/`），并在该副本运行 `pnpm build`。随后从项目目录运行：

```sh
BROWSER_E2E_ROOT=/tmp/已构建副本 \
BROWSER_E2E_ORIGIN=http://127.0.0.1:43888 \
PLAYWRIGHT_MODULE=/Playwright/index.mjs的绝对路径 \
CHROMIUM_EXECUTABLE=/Chromium可执行文件的绝对路径 \
pnpm test:browser
```

需事先提供兼容的本地 Playwright 和 Chromium；该回归不会下载浏览器。结果写入隔离副本的 `evidence.json`。正式 HTTPS 的 Secure Cookie 属性另由 `pnpm test` 验证。
