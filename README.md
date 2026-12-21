# KubeLearn 中文版

这是 [Joe Sabbagh 的 KubeLearn](https://github.com/joesabbagh1/kubelearn) 的简体中文预览版。按原站「下一课」的顺序，前六期已翻译，共 44 步、160 个事件。其余 44 期保留英文。首页可以直接选课，也可以在课程页搜索「中文」。

| 期数 | 课程 | 步骤 | 事件 |
| --- | --- | ---: | ---: |
| 01 | [部署应用](src/data/lessons/deploy-an-app.ts) | 7 | 23 |
| 02 | [请求如何到达 Pod](src/data/lessons/request-finds-pod.ts) | 8 | 21 |
| 03 | [滚动更新](src/data/lessons/rolling-update.ts) | 6 | 22 |
| 04 | [金丝雀发布](src/data/lessons/canary-rollout.ts) | 6 | 28 |
| 05 | [用 Argo CD 从 Git 部署](src/data/lessons/argocd-gitops.ts) | 11 | 47 |
| 06 | [安装 Helm Chart](src/data/lessons/helm-install.ts) | 6 | 19 |

![部署应用，第 2 步，API 服务器检查请求](docs/zh-cn.png)

## 本地预览与静态构建

使用 Node.js 24，在仓库目录运行 `npm ci` 和 `npm run dev`。打开终端显示的本地地址，在路径后加上 `/deploy-an-app/2` 即可查看上图对应的步骤。

`npm run build` 会在 `dist/` 生成静态站点。部署到 GitHub Pages 的项目子目录时，把站点完整地址传给构建命令。以下命令只生成文件，不会发布网站。

```sh
VITE_SITE_URL=https://eastlaugh.github.io/kubelearn/ npm run build
```

换账号或仓库名时，请相应修改网址。预览版默认关闭原站的 Cloudflare 访问统计。原仓库自带的 Cloudflare 部署配置仍然指向原站域名，请勿用来发布这个 Fork。

## Original project

[![KubeLearn — Featured on Emerged](https://www.emerged.app/api/badge/kubelearn)](https://www.emerged.app/p/kubelearn?ref=badge)

Every layer, from packet to pod. An interactive explainer that plays out what a Kubernetes cluster actually does, event by event: API calls, etcd writes, watch notifications, container runtime calls and real packets, each one decoded field by field.

English version at https://kubelearn.joesabbagh.com

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest + jsdom
npm run typecheck
npm run build      # static site in dist/, one HTML file per page
```

## How it's put together

| Path | What |
|---|---|
| `src/data/lessons/*.ts` | One file per lesson: steps, the events in each step, timing spans, summary. Adding a lesson means writing one of these. |
| `src/data/types.ts` | The lesson format. |
| `src/scene/world.ts` | Every actor in the diagram, at each zoom level (cluster, inside a node, inside a Pod, and two Pods in a service mesh with or without sidecars), with positions, links and descriptions. |
| `src/scene/camera.ts` | The stage camera: the auto-framing the lesson drives, plus hand-steering — scroll to zoom at the cursor, drag or pinch to pan, +/− keys and buttons, Reset view. |
| `src/iso/iso.ts` | Isometric drawing helpers that produce the SVG icons. |
| `src/playback.ts`, `src/hooks.ts`, `src/store.ts` | Playback: the lesson timeline, the driver that launches and lands each event, and app state (Zustand). |
| `src/components/` | The homepage, the Lessons page (search and category filter), the header breadcrumb, the diagram with its playback controls, the sequence view, the story column, and the events drawer with decoder and timing. |
| `src/route.ts`, `src/meta.ts` | Which page an address is, and that page's title, description and share tags. |
| `src/prerender.tsx`, `scripts/prerender.mjs` | Writes every page as its own HTML file after the build. |
| `src/data/text.ts` | Turns the lessons' capitalized titles into sentence case for display. |
| `design/style-tile.html` | The approved visual identity. |

Interactive controls come from [UI SDK](https://ui-sdk.dev) (`@ui-sdk/react`, pinned beta). Its agent skill lives in `.claude/skills/ui-sdk`.

## Writing a lesson

Each step has a `view` (which zoom level), a `focus` (the actors the camera frames) and `events`. Each event can have a `path: [from, to]` of actor ids on that level; the same id twice makes the marker pulse on one actor instead of travelling. The control plane is a group (`GROUPS` in `world.ts`): a lesson's `actors` says `"cp"` to put all of it on screen, while `focus` and `path` name the component: `api`, `sched`, `kcm` (controller manager) or `etcd`. A step that changes level zooms through the actor that opens the new one: a node or a Pod, or whatever the lesson names in `opens`. `npm test` checks that every id exists on the right level, that event times never go backwards, and that each lesson has a summary and timing.

Links like `/request-finds-pod/5` open a lesson on a given step. `/rolling-update/summary` opens its summary, `/lessons` is the lesson list and `/` the homepage. Each route has its own `index.html`, such as `rolling-update/index.html`. The build also writes `404.html` for unknown routes.

`seo` is the lesson's search result: a title people would search for, and a description. `npm test` checks their lengths.

## Search engines

`scripts/prerender.mjs` runs at the end of the build. It renders every page (`src/prerender.tsx`) with its own title, description, canonical address, share tags and structured data (`src/meta.ts`), and writes `sitemap.xml`. A lesson's steps and summary name the lesson as their canonical address, since its overview holds the whole lesson as text.

## Analytics

Production builds include the cookieless [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/) beacon when `VITE_CF_BEACON_TOKEN` is set in `.env.production`. The token is public, since it ships in the page. Without it, and in `npm run dev`, no beacon is added.

## Contributing

New lessons, fixes and corrections are welcome from anyone. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to set up, what to check and how to open a pull request. If you spot something technically wrong in a lesson, an [issue](https://github.com/joesabbagh1/kubelearn/issues/new) is just as helpful.

## License

MIT, see [LICENSE](LICENSE).
