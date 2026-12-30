# KubeLearn 中文版

[浏览全部 50 节课](https://eastlaugh.github.io/kubelearn/lessons/) · [从部署应用开始](https://eastlaugh.github.io/kubelearn/deploy-an-app/) · [接着学第 7 课](https://eastlaugh.github.io/kubelearn/pod-to-pod-same-node/)

这是 [Joe Sabbagh 的 KubeLearn](https://github.com/joesabbagh1/kubelearn) 的简体中文版。50 节交互课程共 333 步、1,069 个事件。你可以跟着动画看请求如何在集群里传递，也可以停在任意一步，查看事件字段、时序图和耗时。

讲解和旁白用中文说明每一步。集群图、时序图和正文保留 Scheduler、Controller Manager、ReplicaSet 等英文名，方便查文档和对照日志。课程目录支持用「调度器」、Scheduler 或 kube-scheduler 搜索。命令、协议值和原始报错保留原文。

<details>
<summary>按播放顺序查看全部课程和源码</summary>

| 序号 | 在线课程 | 步骤 | 事件 | 课程文件 |
| ---: | --- | ---: | ---: | --- |
| 01 | [部署应用](https://eastlaugh.github.io/kubelearn/deploy-an-app/) | 7 | 23 | [源码](src/data/lessons/deploy-an-app.ts) |
| 02 | [请求如何到达 Pod](https://eastlaugh.github.io/kubelearn/request-finds-pod/) | 8 | 21 | [源码](src/data/lessons/request-finds-pod.ts) |
| 03 | [滚动更新](https://eastlaugh.github.io/kubelearn/rolling-update/) | 6 | 22 | [源码](src/data/lessons/rolling-update.ts) |
| 04 | [金丝雀发布](https://eastlaugh.github.io/kubelearn/canary-rollout/) | 6 | 28 | [源码](src/data/lessons/canary-rollout.ts) |
| 05 | [用 Argo CD 从 Git 部署](https://eastlaugh.github.io/kubelearn/argocd-gitops/) | 11 | 47 | [源码](src/data/lessons/argocd-gitops.ts) |
| 06 | [安装 Helm Chart](https://eastlaugh.github.io/kubelearn/helm-install/) | 6 | 19 | [源码](src/data/lessons/helm-install.ts) |
| 07 | [同一 Node 上的 Pod 如何通信](https://eastlaugh.github.io/kubelearn/pod-to-pod-same-node/) | 6 | 17 | [源码](src/data/lessons/pod-to-pod-same-node.ts) |
| 08 | [不同 Node 上的 Pod 如何通信](https://eastlaugh.github.io/kubelearn/pod-to-pod-across-nodes/) | 7 | 17 | [源码](src/data/lessons/pod-to-pod-across-nodes.ts) |
| 09 | [Pod 如何访问 Service](https://eastlaugh.github.io/kubelearn/pod-calls-service/) | 6 | 17 | [源码](src/data/lessons/pod-calls-service.ts) |
| 10 | [集群内的 DNS](https://eastlaugh.github.io/kubelearn/dns-in-cluster/) | 6 | 17 | [源码](src/data/lessons/dns-in-cluster.ts) |
| 11 | [LoadBalancer 类型的 Service](https://eastlaugh.github.io/kubelearn/loadbalancer-service/) | 6 | 22 | [源码](src/data/lessons/loadbalancer-service.ts) |
| 12 | [Ingress 与 Gateway API](https://eastlaugh.github.io/kubelearn/ingress-gateway/) | 6 | 15 | [源码](src/data/lessons/ingress-gateway.ts) |
| 13 | [NetworkPolicy 如何控制流量](https://eastlaugh.github.io/kubelearn/network-policy/) | 6 | 15 | [源码](src/data/lessons/network-policy.ts) |
| 14 | [Cilium 与 eBPF](https://eastlaugh.github.io/kubelearn/cilium-ebpf/) | 8 | 29 | [源码](src/data/lessons/cilium-ebpf.ts) |
| 15 | [用 Istio 搭建服务网格](https://eastlaugh.github.io/kubelearn/service-mesh-istio/) | 11 | 40 | [源码](src/data/lessons/service-mesh-istio.ts) |
| 16 | [启动一个容器](https://eastlaugh.github.io/kubelearn/starting-a-container/) | 6 | 11 | [源码](src/data/lessons/starting-a-container.ts) |
| 17 | [拉取镜像](https://eastlaugh.github.io/kubelearn/image-pull/) | 5 | 9 | [源码](src/data/lessons/image-pull.ts) |
| 18 | [探针与重启](https://eastlaugh.github.io/kubelearn/probes-restarts/) | 5 | 13 | [源码](src/data/lessons/probes-restarts.ts) |
| 19 | [Init Container 和 Sidecar](https://eastlaugh.github.io/kubelearn/init-sidecars/) | 6 | 29 | [源码](src/data/lessons/init-sidecars.ts) |
| 20 | [内存超限与 OOMKilled](https://eastlaugh.github.io/kubelearn/oom-killed/) | 5 | 9 | [源码](src/data/lessons/oom-killed.ts) |
| 21 | [日志、exec 与端口转发](https://eastlaugh.github.io/kubelearn/logs-exec-port-forward/) | 6 | 19 | [源码](src/data/lessons/logs-exec-port-forward.ts) |
| 22 | [挂载存储卷](https://eastlaugh.github.io/kubelearn/mounting-volume/) | 5 | 11 | [源码](src/data/lessons/mounting-volume.ts) |
| 23 | [Pod 如何申请 GPU](https://eastlaugh.github.io/kubelearn/gpu-device-plugin/) | 9 | 33 | [源码](src/data/lessons/gpu-device-plugin.ts) |
| 24 | [List 和 Watch](https://eastlaugh.github.io/kubelearn/list-and-watch/) | 5 | 12 | [源码](src/data/lessons/list-and-watch.ts) |
| 25 | [Scheduler 如何选择 Node](https://eastlaugh.github.io/kubelearn/the-scheduler/) | 5 | 7 | [源码](src/data/lessons/the-scheduler.ts) |
| 26 | [为什么我的 Pod 一直 Pending？](https://eastlaugh.github.io/kubelearn/pending-pod/) | 7 | 23 | [源码](src/data/lessons/pending-pod.ts) |
| 27 | [为什么 Namespace 删不掉？](https://eastlaugh.github.io/kubelearn/stuck-namespace/) | 6 | 21 | [源码](src/data/lessons/stuck-namespace.ts) |
| 28 | [Controller 如何补齐 Pod](https://eastlaugh.github.io/kubelearn/reconcile-loops/) | 5 | 9 | [源码](src/data/lessons/reconcile-loops.ts) |
| 29 | [Node 失联之后](https://eastlaugh.github.io/kubelearn/node-goes-dark/) | 5 | 10 | [源码](src/data/lessons/node-goes-dark.ts) |
| 30 | [Node 如何加入集群](https://eastlaugh.github.io/kubelearn/node-joins/) | 8 | 28 | [源码](src/data/lessons/node-joins.ts) |
| 31 | [排空 Node](https://eastlaugh.github.io/kubelearn/draining-a-node/) | 8 | 23 | [源码](src/data/lessons/draining-a-node.ts) |
| 32 | [升级集群](https://eastlaugh.github.io/kubelearn/upgrading-the-cluster/) | 7 | 25 | [源码](src/data/lessons/upgrading-the-cluster.ts) |
| 33 | [备份和恢复 etcd](https://eastlaugh.github.io/kubelearn/etcd-backup-restore/) | 7 | 20 | [源码](src/data/lessons/etcd-backup-restore.ts) |
| 34 | [GKE 如何工作](https://eastlaugh.github.io/kubelearn/how-gke-works/) | 7 | 30 | [源码](src/data/lessons/how-gke-works.ts) |
| 35 | [优雅关闭](https://eastlaugh.github.io/kubelearn/graceful-shutdown/) | 5 | 12 | [源码](src/data/lessons/graceful-shutdown.ts) |
| 36 | [用 Prometheus 采集指标](https://eastlaugh.github.io/kubelearn/prometheus-scrape/) | 6 | 15 | [源码](src/data/lessons/prometheus-scrape.ts) |
| 37 | [自动扩缩容](https://eastlaugh.github.io/kubelearn/autoscaling/) | 5 | 9 | [源码](src/data/lessons/autoscaling.ts) |
| 38 | [用 KEDA 缩容到零](https://eastlaugh.github.io/kubelearn/keda-scale-to-zero/) | 6 | 18 | [源码](src/data/lessons/keda-scale-to-zero.ts) |
| 39 | [启动模型服务](https://eastlaugh.github.io/kubelearn/model-server-startup/) | 7 | 19 | [源码](src/data/lessons/model-server-startup.ts) |
| 40 | [ConfigMap 与 Secret](https://eastlaugh.github.io/kubelearn/configmaps-secrets/) | 5 | 10 | [源码](src/data/lessons/configmaps-secrets.ts) |
| 41 | [StatefulSet 与持久存储](https://eastlaugh.github.io/kubelearn/statefulset-storage/) | 7 | 28 | [源码](src/data/lessons/statefulset-storage.ts) |
| 42 | [Job 与 CronJob](https://eastlaugh.github.io/kubelearn/jobs-cronjobs/) | 6 | 20 | [源码](src/data/lessons/jobs-cronjobs.ts) |
| 43 | [RBAC 与 ServiceAccount](https://eastlaugh.github.io/kubelearn/rbac-tokens/) | 6 | 15 | [源码](src/data/lessons/rbac-tokens.ts) |
| 44 | [Pod 如何获取 AWS 凭据](https://eastlaugh.github.io/kubelearn/pod-cloud-credentials/) | 7 | 15 | [源码](src/data/lessons/pod-cloud-credentials.ts) |
| 45 | [Pod 如何从 Vault 获取密钥](https://eastlaugh.github.io/kubelearn/vault-agent-injector/) | 7 | 26 | [源码](src/data/lessons/vault-agent-injector.ts) |
| 46 | [向 Let's Encrypt 申请证书](https://eastlaugh.github.io/kubelearn/cert-manager-tls/) | 8 | 38 | [源码](src/data/lessons/cert-manager-tls.ts) |
| 47 | [Kyverno 策略](https://eastlaugh.github.io/kubelearn/kyverno-policies/) | 11 | 66 | [源码](src/data/lessons/kyverno-policies.ts) |
| 48 | [只允许运行已签名的镜像](https://eastlaugh.github.io/kubelearn/signed-images/) | 6 | 35 | [源码](src/data/lessons/signed-images.ts) |
| 49 | [租户的配额与默认值](https://eastlaugh.github.io/kubelearn/tenant-quotas/) | 7 | 20 | [源码](src/data/lessons/tenant-quotas.ts) |
| 50 | [用 Falco 发现运行时异常](https://eastlaugh.github.io/kubelearn/falco-alerts/) | 11 | 32 | [源码](src/data/lessons/falco-alerts.ts) |

</details>

![部署应用，第 4 步，两个 Controller 分别创建 ReplicaSet 和 Pod](docs/zh-cn.png)

## 本地预览与静态构建

使用 Node.js 24，在仓库目录运行 `npm ci` 和 `npm run dev`。打开终端显示的本地地址，在路径后加上 `/deploy-an-app/4` 即可查看上图对应的步骤。

`npm run build` 会在 `dist/` 生成静态站点。部署到 GitHub Pages 的项目子目录时，把站点完整地址传给构建命令。以下命令只生成文件，不会发布网站。

```sh
VITE_SITE_URL=https://eastlaugh.github.io/kubelearn/ npm run build
```

换账号或仓库名时，请相应修改网址。中文版默认关闭原站的 Cloudflare 访问统计。原仓库自带的 Cloudflare 部署配置仍然指向原站域名，请勿用来发布这个 Fork。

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
