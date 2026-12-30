import type { Lesson, PodLayout, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const CTRL = "application-controller"
const REPO = "repo-server"
const SERVER = "argocd-server"
const GITHUB = "GitHub"
const K1 = "kubelet · node-1"
const K2 = "kubelet · node-2"
const APP = "/apis/argoproj.io/v1alpha1/namespaces/argocd/applications/web"
const REPO_URL = "https://github.com/kubelearn/demo-config"
const IMAGE = "registry.example.com/shop/web"
const TRACK = "argocd.argoproj.io/tracking-id"
const GENERATE = "gRPC repository.RepoServerService/GenerateManifest → argocd-repo-server:8081"

const C1 = "9f3c2e1" // web 1.8.2, the first deploy
const C2 = "3f8a7c2" // web 1.9.0
const C3 = "9b2e4f7" // configmap.yaml deleted
const C4 = "c41d8e26" // web 1.9.1, an image that was never pushed
const C5 = "e07f5b3a" // the revert

const RS1 = "web-6f7c9d8b4" // the 1.8.2 template
const RS2 = "web-7b5d4c9f6" // the 1.9.0 template
const RS3 = "web-9e3f8a2c1" // the 1.9.1 template

const app = (sub: string, state?: Resource["state"]): Resource => ({ kind: "application", name: "Application web", sub, state })
const dep = (sub: string, state?: Resource["state"]): Resource => ({ kind: "deployment", name: "Deployment web", sub, state })
const rs = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet …d8b4", sub, state })
const rs2 = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet …c9f6", sub, state })
const rs3 = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet …e7a1", sub, state })
const svc = (sub: string, state?: Resource["state"]): Resource => ({ kind: "service", name: "Service web", sub, state })
const cm = (sub: string, state?: Resource["state"]): Resource => ({ kind: "configmap", name: "ConfigMap web-config", sub, state })

/** Argo CD's own Pods are the two grey ones on node-1; web has one Pod there and two on node-2, as in every lesson */
const DEPLOYED: PodLayout = { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] }
const ON_V2: PodLayout = { node1: ["other", "other", "v2"], node2: ["other", "v2", "v2"] }

export const argocdGitops: Lesson = {
  id: "argocd-gitops",
  lang: "zh-CN",
  title: "用 Argo CD 从 Git 部署",
  subtitle: "自动同步、配置漂移与自愈",
  category: "app",
  seo: {
    title: "Argo CD 如何在 Kubernetes 上实现 GitOps",
    description: "跟着一个 Application，看 Argo CD 如何用 Kustomize 生成清单、与集群现状比较，再通过自动同步、Webhook、自愈和资源清理让集群与 Git 保持一致。",
  },
  actors: ["you", "cp", "node1", "node2", "git", "web-app", "web-deploy", "web-rs", "web-rs2", "web-rs3", "web-svc", "app-cm"],
  opens: { node1: "argocd" },
  pods: { node1: ["other", "other"], node2: ["other"] },
  lanes: {
    kubectl: "you", git: "you",
    [API]: "control plane", etcd: "control plane", "kube-scheduler": "control plane", "kube-controller-manager": "control plane",
    "deployment ctrl": "control plane", "replicaset ctrl": "control plane",
    [CTRL]: "Argo CD", [REPO]: "Argo CD", [SERVER]: "Argo CD",
    [GITHUB]: "GitHub",
    [K1]: "node-1", [K2]: "node-2",
  },
  overview: {
    body: "前几课改动集群都从敲一条 kubectl 命令开始。光看集群，很难知道之前执行过哪些命令。使用 Argo CD 后，应用应该部署成什么样由 Git 仓库里的文件决定。集群里的 Controller 读取仓库内容，在内存中缓存集群现状，发现差异就按策略同步。本课从尚未部署 web 的集群开始，先看它如何自动创建 Deployment，再看提交新版本、手动扩容、删除文件和发布失败时会发生什么。",
    facts: [
      ["Argo CD", "v3.6 · 位于 node-1 的 argocd Namespace"],
      ["仓库", "github.com/kubelearn/demo-config · apps/web"],
      ["策略", "自动同步 · prune · selfHeal"],
      ["比较时机", "收到变更通知时，以及每隔 2 到 3 分钟"],
    ],
  },
  steps: [
    {
      title: "创建 Application",
      subtitle: "一个对象连起 Git 仓库和目标集群",
      body: "Application 是安装 Argo CD 时引入的一种自定义资源。本例要求从 demo-config 仓库的 main 分支读取 apps/web 目录，把应用部署到当前集群的 default Namespace，并持续保持一致。这里开启了自动同步和两个选项。prune 会删除 Git 中已移除的资源，selfHeal 会撤销直接在集群中做的手动修改。Kubernetes 像保存其他对象一样保存 Application，由 Argo CD Controller 监听它的变化。",
      facts: [
        ["资源类型", "Application · argoproj.io/v1alpha1"],
        ["来源", "github.com/kubelearn/demo-config · apps/web · main"],
        ["目标", "当前集群的 default Namespace"],
        ["策略", "自动同步 · prune · selfHeal"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd", "node1", "git", "web-app"],
      events: [
        ev({
          id: "ag1", at: 0, src: "kubectl", dst: API, layer: "api", size: "1.1 KB", title: "提交 Application", path: ["you", "api"],
          says: "你创建一个 Application，指定从 Git 的哪个目录读取配置，以及部署到哪里。",
          info: `kubectl apply -f application.yaml  →  POST ${APP}`,
          res: { "web-app": app("暂无状态", "creating") },
          decoded: [
            sec("期望配置（spec）", [["source.repoURL", REPO_URL, true], ["source.targetRevision · path", "main · apps/web"], ["destination.server", "https://kubernetes.default.svc"], ["destination.namespace", "default"]]),
            sec("同步策略", [["automated", "{}", true], ["prune", "true · 删除 Git 中已移除的资源"], ["selfHeal", "true · 撤销集群内的手动修改"]]),
          ],
          note: "https://kubernetes.default.svc 指向本集群 API Server 的 Service。要部署到其他集群，需要指定那个集群的地址，并把访问凭证保存在 argocd Namespace 的 Secret 中。",
        }),
        ev({
          id: "ag2", at: 40, src: API, dst: "etcd", layer: "state", size: "1.1 KB", title: "保存对象", path: ["api", "etcd"],
          says: "API Server 像处理其他对象一样保存 Application。此时 Controller 还没读到它。",
          info: "Txn put /registry/argoproj.io/applications/argocd/web",
          decoded: [sec("已保存的对象", [["apiVersion · kind", "argoproj.io/v1alpha1 · Application"], ["namespace", "argocd · Argo CD 自身使用的 Namespace"], ["status", "为空"]])],
        }),
        ev({
          id: "ag3", at: 300, src: API, dst: CTRL, layer: "control", size: "1.2 KB", title: "Argo CD 收到通知", path: ["api", "node1"],
          says: "node-1 上的 Argo CD Controller 一直在监听 Application，现在收到了新增事件。",
          info: "WATCH ADDED applications.argoproj.io/web",
          res: { "web-app": app("暂无状态") },
          decoded: [sec("Application Controller", [["运行方式", "在 argocd Namespace 中以 StatefulSet 运行，含 1 个 Pod"], ["监听对象", "通过 API Server 的 watch 监听 Application"], ["权限", "这里的 ServiceAccount 对本集群的所有资源都有全部操作权限（* 对 *）"], ["下一步", "比较 Git 中的 web 配置和集群里的实际状态"]])],
          note: "本课主要涉及 3 个 Pod。安装时还会部署另外 4 个，分别负责缓存的 Redis、处理单点登录的 argocd-dex-server、发送告警的通知 Controller，以及根据模板生成 Application 的 ApplicationSet Controller。点击 node-1 可以查看内部结构。",
        }),
      ],
    },
    {
      title: "读取期望状态",
      subtitle: "Git 中声明了什么",
      body: "每轮检查时，Controller 都会对每个 Application 比较集群现状和 Git 配置。先看 Git 这一边。Controller 请仓库服务 repo-server 从 main 分支的 apps/web 目录生成资源清单。repo-server 向 GitHub 查询 main 当前指向哪次提交，拉取并检出该提交，再运行这个目录需要的工具。本例用 Kustomize 生成普通 YAML，最后返回 3 份来自同一次提交的清单。",
      facts: [
        ["请求", "GenerateManifest · main · apps/web"],
        ["Git 操作", "先 ls-remote，再 fetch，最后检出 9f3c2e1"],
        ["生成命令", "kustomize build apps/web"],
        ["结果", "3 份清单，分别为 ConfigMap、Service、Deployment"],
      ],
      view: "argocd",
      focus: ["ac.ctrl", "ac.repo", "ac.git"],
      events: [
        ev({
          id: "ag4", at: 400, src: CTRL, dst: REPO, layer: "control", size: "0.5 KB", title: "请求生成清单", path: ["ac.ctrl", "ac.repo"],
          says: "Controller 调用 GenerateManifest，请 repo-server 把 main 上的 apps/web 转成 Kubernetes 清单。",
          info: GENERATE,
          decoded: [sec("请求", [["repo", `${REPO_URL} · 使用仓库凭证`], ["revision", "main"], ["applicationSource.path", "apps/web"], ["appName · namespace", "web · default"]])],
        }),
        ev({
          id: "ag5", at: 450, src: REPO, dst: GITHUB, layer: "net", size: "1.4 KB", title: "查询分支指向", path: ["ac.repo", "ac.git"],
          says: "repo-server 先用 git ls-remote 查询 GitHub 上的 main 指向哪次提交。",
          info: "git ls-remote origin  →  refs/heads/main " + C1,
          decoded: [sec("Git 引用", [["refs/heads/main", `${C1}3fa7…`, true], ["确认提交的原因", "main 的指向可能变化，提交 ID 对应的内容固定"], ["何时再次查询", "每次请求刷新时"]])],
          note: "本例中，只有 repo-server 这个 Argo CD 组件直接访问 Git。它在本地保留各个 Application 用到的仓库副本。访问私有仓库需要凭证，凭证保存在 argocd Namespace 的 Secret 中。",
        }),
        ev({
          id: "ag6", at: 700, src: REPO, dst: GITHUB, layer: "net", size: "0.9 KB", title: "拉取提交", path: ["ac.repo", "ac.git"],
          says: "repo-server 的本地仓库还没有这个提交，于是执行 git fetch。",
          info: "git fetch origin --tags --force --prune",
          decoded: [sec("拉取内容", [["首次拉取", "先 git init，再拉取所有分支和标签"], ["--prune", "清理远端已删除的引用"], ["后续跳过条件", "本地仓库中已有这个提交"]])],
        }),
        ev({
          id: "ag7", at: 1400, src: REPO, dst: CTRL, layer: "control", size: "3.1 KB", title: "生成 3 份清单", path: ["ac.repo", "ac.ctrl"],
          says: "repo-server 检出对应提交，运行 Kustomize，将 3 份清单返回给 Controller。",
          info: `git checkout --force ${C1}…  →  kustomize build apps/web`,
          decoded: [
            sec("响应", [["revision", `${C1}3fa7…`, true], ["manifests", "3 个对象，格式为 JSON"], ["commands", "kustomize build apps/web"]]),
            sec("渲染结果", [["ConfigMap web-config", "3 个配置项"], ["Service web", "ClusterIP · 端口 80 → 8080"], ["Deployment web", `${IMAGE}:1.8.2 · 3 个副本`]]),
          ],
          note: "repo-server 会按仓库、提交和路径缓存结果。缓存有效期间，请求同一版本的同一路径就不用再访问 Git 或运行 Kustomize。",
        }),
      ],
    },
    {
      title: "发现集群尚未同步",
      subtitle: "集群中实际有什么",
      body: "再看集群这一边。Controller 启动时通过 list 分别列出各类资源，再用 watch 持续接收变化，在内存中维护集群状态的副本。做比较时直接查缓存，无需逐个向 API Server 查询。这次没找到带 web 跟踪注解的 ConfigMap、Service 和 Deployment。期望的 3 个对象都缺失，所以同步状态为 OutOfSync。健康状况另算，用来判断已部署的资源是否正常。现在资源都不存在，所以是 Missing。Controller 把两个结果写进 Application 的 status，网页和 argocd app get 命令从这里读取。",
      facts: [
        ["实际状态", "由 list 和 watch 持续更新的 Controller 本地缓存"],
        ["查询结果", "没有匹配对象，web 从未部署过"],
        ["同步状态", "OutOfSync · 3 个资源都缺失"],
        ["健康状况", "Missing"],
      ],
      view: "argocd",
      focus: ["ac.ctrl", "ac.api"],
      events: [
        ev({
          id: "ag8", at: 1600, src: CTRL, dst: API, layer: "control", size: " - ", title: "维护集群缓存", path: ["ac.ctrl", "ac.api"],
          says: "Controller 启动后列出各类对象，并持续监听每一类对象的变化。",
          info: "对集群中的各类对象先执行 LIST，再执行 WATCH",
          decoded: [sec("启动时建立的监听", [["GET /apis/apps/v1/deployments", "一次列出所有 Deployment"], ["接下来", "GET …/deployments?watch=true · 持续接收后续变化"], ["同样处理", "ConfigMap、Service、Pod 等其他资源"], ["此后", "查询缓存即可了解集群现状"]])],
        }),
        ev({
          id: "ag9", at: 1700, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "比较差异", path: ["ac.ctrl", "ac.ctrl"],
          says: "需要 3 个对象，实际 1 个都没有。同步状态为 OutOfSync，健康状况为 Missing。",
          info: "期望 3 个资源 · 实际 0 个",
          decoded: [
            sec("逐个比较资源", [["ConfigMap default/web-config", "OutOfSync", true], ["Service default/web", "OutOfSync", true], ["Deployment default/web", "OutOfSync", true]]),
            sec("如何识别所管理的资源", [["匹配依据", `${TRACK}: web:apps/Deployment:default/web`], ["跟踪注解", "每个提交的对象都带有跟踪注解，避免标签与其他工具冲突"]]),
            sec("同步状态和健康状况", [["sync", "集群配置是否与 Git 一致？当前为 OutOfSync"], ["health", "资源运行是否正常？当前为 Missing"], ["分开判断的原因", "同步可以成功，应用却仍可能无法启动"]]),
          ],
        }),
        ev({
          id: "ag10", at: 1750, src: CTRL, dst: API, layer: "api", size: "0.9 KB", title: "写回状态", path: ["ac.ctrl", "ac.api"],
          says: "Controller 将两项结果写回 Application，供网页和命令行工具读取。",
          info: `PATCH ${APP}  {"status": …}`,
          res: { "web-app": app("OutOfSync · Missing") },
          decoded: [sec("状态", [["sync.status", "OutOfSync", true], ["sync.revision", `${C1}3fa7…`], ["health.status", "Missing"], ["读取方", "网页、argocd app get、kubectl get application web -o yaml"]])],
        }),
      ],
    },
    {
      title: "第一次同步",
      subtitle: "按固定顺序应用资源清单",
      body: "自动同步已开启，无需手动点「同步」。发现差异的这一轮，Controller 就为提交 9f3c2e1 发起同步。先对所有清单执行试运行（dry run），只要有一份失败就不再继续。通过后，Controller 使用与 kubectl apply 相同的逻辑，创建缺失对象、合并已有对象的变更，并加上跟踪注解。按资源类型排序，先提交 ConfigMap，再提交 Service，最后提交 Deployment，这样应用启动时依赖已经就绪。清单提交后，Kubernetes Controller 就会像《部署应用》里那样创建 ReplicaSet 和 Pod。",
      facts: [
        ["操作", "同步提交 9f3c2e1 的 3 个资源"],
        ["方式", "kubectl apply，先逐个试运行"],
        ["顺序", "ConfigMap → Service → Deployment"],
        ["谁创建 Pod", "Deployment Controller 创建 ReplicaSet，再由 ReplicaSet Controller 创建 Pod"],
      ],
      view: "argocd",
      focus: ["ac.ctrl", "ac.api"],
      events: [
        ev({
          id: "ag11", at: 1900, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "开始自动同步", path: ["ac.ctrl", "ac.ctrl"],
          says: "自动同步策略生效，Controller 为提交 9f3c2e1 发起同步。",
          info: "operation: sync · 3 个资源 · 无钩子",
          decoded: [sec("同步操作", [["revision", `${C1}3fa7…`], ["initiatedBy", "automated", true], ["retry", "如果 API Server 拒绝请求，最多重试 5 次"], ["执行阶段", "PreSync 钩子 → Sync → PostSync 钩子 · 本例未声明钩子"]])],
          note: "清单可以通过 argocd.argoproj.io/hook 注解声明钩子。例如，在同步前迁移数据库，在同步后运行冒烟测试。同一阶段内还可以用数字划分同步批次（sync wave），控制执行顺序。",
        }),
        ev({
          id: "ag12", at: 1950, src: CTRL, dst: API, layer: "api", size: "1.8 KB", title: "试运行并提交前两个资源", path: ["ac.ctrl", "ac.api"],
          says: "3 份清单全部通过试运行，Controller 先提交 ConfigMap 和 Service。",
          info: "kubectl apply · GET → 404，再 POST …/configmaps → 201 Created · …/services 同理",
          res: { "app-cm": cm("3 个配置项", "creating"), "web-svc": svc("暂无端点", "creating") },
          decoded: [
            sec("请求", [["试运行", "先试运行全部 3 份清单，此时不写入资源"], ["接下来", "对象尚不存在，因此发送 POST"], ["同时保存", "kubectl.kubernetes.io/last-applied-configuration · 用于下次比较"], ["另一条注解", `${TRACK}: web:/ConfigMap/default/web-config`]]),
            sec("创建结果", [["configmap/web-config", "created", true], ["service/web", "created", true]]),
          ],
          note: "可以通过 ServerSideApply=true 为这个 Application 启用服务端应用。Argo CD 会使用 application/apply-patch+yaml 提交对象，并以 argocd-controller 作为字段管理者。这适用于很大的对象，或由多个工具共同管理的对象。",
        }),
        ev({
          id: "ag13", at: 2000, src: CTRL, dst: API, layer: "api", size: "2.6 KB", title: "提交 Deployment", path: ["ac.ctrl", "ac.api"],
          says: "最后提交 Deployment。要让这些 Pod 运行起来，Argo CD 只需发出这个请求。",
          info: "kubectl apply · GET …/deployments/web → 404，再 POST /apis/apps/v1/namespaces/default/deployments → 201 Created",
          res: { "web-deploy": dep("1.8.2 · 3 个副本", "creating"), "app-cm": cm("3 个配置项"), "web-svc": svc("暂无端点") },
          decoded: [
            sec("请求体 · Deployment", [["spec.replicas", "3"], ["…containers[web].image", `${IMAGE}:1.8.2`], [`annotations[${TRACK}]`, "web:apps/Deployment:default/web · 供 Controller 再次识别对象"]]),
            sec("执行顺序", [["规则", "先按阶段，再按批次、资源类型、名称排序"], ["结果", "ConfigMap 在前，接着是 Service，最后是 Deployment"], ["自定义资源", "通常排在最后，除非指定了其他同步批次"]]),
            sec("创建结果", [["deployment.apps/web", "created", true], ["Pod", "由 ReplicaSet Controller 创建，Scheduler 分配 Node，kubelet 启动容器"]]),
          ],
        }),
        ev({
          id: "ag14", at: 2100, src: CTRL, dst: API, layer: "api", size: "1.0 KB", title: "同步成功", path: ["ac.ctrl", "ac.api"],
          says: "3 个对象都已提交，Controller 将同步结果记入 Application。",
          info: `PATCH ${APP}  status.operationState`,
          res: { "web-deploy": dep("1.8.2 · 3 个副本") },
          decoded: [sec("操作状态", [["phase", "Succeeded", true], ["message", "successfully synced (all tasks run)"], ["syncResult.revision", `${C1}3fa7…`], ["resources[].status", "Synced · Synced · Synced"], ["耗时", "200 ms"]])],
        }),
      ],
    },
    {
      title: "Kubernetes 开始部署",
      subtitle: "Argo CD 继续观察发布进度",
      body: "回到集群视图。Deployment Controller 创建 ReplicaSet，ReplicaSet Controller 创建 3 个 Pod。Scheduler 为 Pod 分配 Node，各 Node 的 kubelet 开始拉取镜像。此时 Argo CD 再次比较，发现 Deployment 已符合 Git 中的清单，所以同步状态是 Synced。但还没有可用的 Pod，健康状况是 Progressing。几秒后，容器启动，Pod 就绪，Service 有了可用端点。Argo CD 看到 Deployment 的 3 个副本都已可用，才把健康状况改为 Healthy。",
      facts: [
        ["ReplicaSet", "…d8b4 · 3 个运行 web:1.8.2 的 Pod"],
        ["同步状态", "Synced · 对象与 Git 一致"],
        ["健康状况", "3 个 Pod 全部可用前为 Progressing"],
        ["负责组件", "Deployment 和 ReplicaSet Controller、Scheduler、kubelet"],
      ],
      view: "cluster",
      focus: ["kcm", "sched", "node1", "node2", "web-app", "web-deploy", "web-rs", "web-svc"],
      events: [
        ev({
          id: "ag15", at: 2150, src: "deployment ctrl", dst: API, layer: "control", size: "1.4 KB", title: "创建 ReplicaSet", path: ["web-deploy", "web-rs"],
          says: "Deployment Controller 为 Argo CD 提交的 Pod 模板创建 ReplicaSet。",
          info: `POST …/replicasets  ${RS1} · replicas 3`,
          res: { "web-rs": rs("期望 3 个 · v1.8.2", "creating") },
          decoded: [sec("请求体 · ReplicaSet", [["metadata.name", RS1], ["spec.replicas", "3"], ["ownerReferences[0]", "Deployment web"]])],
        }),
        ev({
          id: "ag16", at: 2200, src: "replicaset ctrl", dst: API, layer: "api", size: "2.3 KB", title: "创建 3 个 Pod", path: ["web-rs", "web-rs"],
          says: "ReplicaSet Controller 创建 3 个 Pod，暂时都还没有分配到 Node。",
          info: "POST …/pods ×3  kq9tw · x2kqp · p8m4z",
          res: { "web-rs": rs("3 个 Pod · v1.8.2") },
          decoded: [sec("Pod 列表", [[`${RS1}-kq9tw`, "Pending"], [`${RS1}-x2kqp`, "Pending"], [`${RS1}-p8m4z`, "Pending"], ["image", `${IMAGE}:1.8.2`]])],
        }),
        ev({
          id: "ag17", at: 2300, src: "kube-scheduler", dst: API, layer: "api", size: "0.3 KB", title: "绑定 3 个 Pod", path: ["sched", "api"],
          says: "Scheduler 把 1 个 Pod 放在 node-1，把另外 2 个放在 node-2。",
          info: "POST …/pods/{…}/binding → node-1, node-2, node-2",
          pods: { node1: ["other", "other", "starting"], node2: ["other", "starting", "starting"] },
          decoded: [sec("绑定结果", [["kq9tw", "node-1"], ["x2kqp", "node-2"], ["p8m4z", "node-2"], ["后续过程", "与《部署应用》相同"]])],
        }),
        ev({
          id: "ag18", at: 2500, src: API, dst: CTRL, layer: "control", size: "1.3 KB", title: "Argo CD 发现部署开始", path: ["api", "node1"],
          says: "Controller 通过 watch 收到新建的 Deployment，再次比较实际状态和期望状态。",
          info: "WATCH MODIFIED Deployment default/web",
          res: { "web-app": app("Synced · Progressing") },
          decoded: [
            sec("比较方式", [["容易误解的比较方式", "直接比较实际对象和 YAML 原文"], ["实际比较方式", "比较实际对象和应用 Git 清单后预期得到的对象"], ["结果", "Kubernetes 自动填入的默认值不会被误判为差异"], ["sync", "Synced", true]]),
            sec("Deployment 健康检查", [["规则", "已更新且可用的副本数达到 spec 的要求"], ["当前状态", "3 个副本中有 0 个可用"], ["结果", "Progressing · Waiting for rollout to finish: 0 of 3 updated replicas are available…"]]),
          ],
        }),
        ev({
          id: "ag19", at: 7000, src: K2, dst: API, layer: "api", size: "0.9 KB", title: "3 个 Pod 就绪", path: ["node2", "api"],
          says: "拉取镜像并启动容器用了 5 秒，3 个 Pod 都通过了就绪探测。",
          info: `PATCH …/pods/${RS1}-x2kqp/status  Ready=True ×3`,
          pods: DEPLOYED,
          res: { "web-rs": rs("3/3 · v1.8.2"), "web-svc": svc("3 个端点") },
          decoded: [sec("Deployment 状态", [["replicas · updatedReplicas", "3 · 3"], ["availableReplicas", "0 → 3", true], ["Available 条件", "True · Deployment has minimum availability."]])],
        }),
        ev({
          id: "ag20", at: 7200, src: CTRL, dst: API, layer: "api", size: "0.9 KB", title: "应用健康", path: ["node1", "api"],
          says: "Controller 再次检查，发现已有 3 个可用的 Pod，于是写入 Healthy。",
          info: `PATCH ${APP}  {"status": {"health": {"status": "Healthy"}}}`,
          res: { "web-app": app("Synced · Healthy") },
          decoded: [sec("状态", [["health.status", "Healthy", true], ["Application 事件", "Updated health status: Progressing -> Healthy"], ["支持检查的类型", "Deployment, Service, Ingress, Job, StatefulSet, DaemonSet…"]])],
          note: "Argo CD 对不同类型的资源分别执行健康检查。ClusterIP 类型的 Service 一经创建就会被判定为 Healthy，检查不会尝试实际连接。对于自定义资源，可以编写一小段 Lua 脚本来定义检查方式。",
        }),
      ],
    },
    {
      title: "提交新版本",
      subtitle: "GitHub 发出通知，Argo CD 拉取变更",
      body: "这就是 GitOps 的日常用法。十分钟后，同事把镜像标签改成 1.9.0 并合并代码。整个过程没人用 kubectl 操作集群。GitHub 通过预先配置的 Webhook，将 push 事件发到 Argo CD 的 API Server。后者把使用该仓库的 Application 标记为待刷新。Controller 让 repo-server 再查一次，发现 main 已指向 3f8a7c2。新生成的 Deployment 只有一个字段与集群里的对象不同，自动同步随即应用这项变更。",
      facts: [
        ["Webhook", "POST /api/webhook · X-GitHub-Event: push"],
        ["新提交", "3f8a7c2 · 镜像 web:1.9.0"],
        ["差异", "Deployment 为 OutOfSync，ConfigMap 和 Service 为 Synced"],
        ["未配置 Webhook", "下一轮定期比较时发现，最多约 3 分钟"],
      ],
      view: "argocd",
      focus: ["ac.git", "ac.server", "ac.ctrl", "ac.repo", "ac.api"],
      events: [
        ev({
          id: "ag21", at: 600000, src: GITHUB, dst: SERVER, layer: "net", size: "6.2 KB", title: "收到 Webhook", path: ["ac.git", "ac.server"],
          says: "GitHub 通知 Argo CD，main 分支有了新提交。通知只说明哪里变了，具体操作由 Argo CD 决定。",
          info: "POST https://argocd.example.com/api/webhook",
          decoded: [
            sec("请求头", [["X-GitHub-Event", "push", true], ["X-Hub-Signature-256", "sha256=9c1f… · 用 argocd-secret 中的密钥校验请求体的 HMAC"], ["content-type", "application/json"]]),
            sec("请求体 · 用到的字段", [["ref", "refs/heads/main"], ["变更前 → 变更后", `${C1}… → ${C2}…`, true], ["repository.html_url", REPO_URL], ["commits", "1 · modified: apps/web/deployment.yaml"]]),
          ],
          note: "Webhook 可以配置共享密钥以验证通知来源。这里的通知只能触发刷新，系统本来就会每隔 2 到 3 分钟刷新一次。对公网开放时应配置密钥。",
        }),
        ev({
          id: "ag22", at: 600040, src: SERVER, dst: API, layer: "api", size: "0.6 KB", title: "标记为待刷新", path: ["ac.server", "ac.api"],
          says: "argocd-server 查找引用该仓库的 Application，把 web 标记为待刷新。",
          info: `PATCH ${APP}  metadata.annotations: argocd.argoproj.io/refresh=normal, …refresh-timestamp=…`,
          res: { "web-app": app("Synced · Healthy · 待刷新") },
          decoded: [sec("匹配方式", [["匹配依据", "将 spec.source.repoURL 与 repository.html_url 匹配，再将分支与 targetRevision 匹配"], ["找到的对象", "Application web"], ["同样处理", "其他引用这个仓库的 Application"], ["接下来", "刷新完成后，Controller 移除两条注解"]])],
        }),
        ev({
          id: "ag23", at: 600080, src: API, dst: CTRL, layer: "control", size: "1.3 KB", title: "监听到刷新标记", path: ["ac.api", "ac.ctrl"],
          says: "Controller 通过 watch 得知 web 需要立即检查，于是重新查询 main 的指向。",
          info: "WATCH MODIFIED applications.argoproj.io/web",
          decoded: [
            sec("使用推送通知的原因", [
              ["定期比较", "每 2 到 3 分钟一次，即 120 秒加上最多 60 秒的随机延迟"],
              ["Webhook 通知", "不到一秒就能收到新提交的通知"],
              ["后续拉取", "两种触发方式都会执行同样的拉取"],
            ]),
          ],
        }),
        ev({
          id: "ag24", at: 600120, src: CTRL, dst: REPO, layer: "control", size: "0.5 KB", title: "再次请求生成清单", path: ["ac.ctrl", "ac.repo"],
          says: "和上次一样，Controller 请求生成 main 分支 apps/web 目录下的清单。",
          info: GENERATE,
          decoded: [sec("请求", [["repo", REPO_URL], ["revision", "main"], ["applicationSource.path", "apps/web"]])],
        }),
        ev({
          id: "ag25", at: 600170, src: REPO, dst: GITHUB, layer: "net", size: "0.9 KB", title: "查询并拉取提交", path: ["ac.repo", "ac.git"],
          says: "这次 main 的指向变了，repo-server 通过 git fetch 拉回新提交。",
          info: `git ls-remote origin → ${C2}…  ·  git fetch origin --tags --force --prune`,
          decoded: [sec("来自 GitHub", [["refs/heads/main", `${C1}… → ${C2}…`, true], ["资源", "1 个提交 · 1 个 blob · 2.1 KB"]])],
        }),
        ev({
          id: "ag26", at: 601100, src: REPO, dst: CTRL, layer: "control", size: "3.1 KB", title: "一个字段改变", path: ["ac.repo", "ac.ctrl"],
          says: "根据 3f8a7c2 生成的清单仍包含原先 3 个对象，只改了镜像标签。",
          info: `git checkout --force ${C2}…  →  kustomize build apps/web`,
          decoded: [
            sec("响应", [["revision", `${C2}b91e…`, true], ["ConfigMap · Service", "没有变化"], ["Deployment", "…containers[web].image: web:1.8.2 → web:1.9.0"]]),
          ],
        }),
        ev({
          id: "ag27", at: 601200, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "比较差异", path: ["ac.ctrl", "ac.ctrl"],
          says: "与集群中的 Deployment 相比，有一行不同。应用再次变为 OutOfSync。",
          info: "argocd app diff web",
          res: { "web-app": app("OutOfSync") },
          decoded: [sec("差异", [["=====", "apps/Deployment default/web ======"], ["集群现状", `${IMAGE}:1.8.2`], ["Git", `${IMAGE}:1.9.0`, true], ["已同步", "ConfigMap · Service"]])],
        }),
        ev({
          id: "ag28", at: 601300, src: CTRL, dst: API, layer: "api", size: "2.6 KB", title: "更新 Deployment", path: ["ac.ctrl", "ac.api"],
          says: "自动同步应用发生变化的 Deployment。其他两个对象本来就与 Git 一致。",
          info: "kubectl apply · 先 GET，再 PATCH …/deployments/web → 200 OK",
          res: { "web-deploy": dep("1.9.0 · 3 个副本"), "web-app": app("同步中") },
          decoded: [sec("应用清单", [["已更改", "…containers[web].image → web:1.9.0", true], ["结果", "deployment.apps/web configured"], ["ConfigMap, Service", "再次应用，结果为 unchanged"]])],
        }),
      ],
    },
    {
      title: "再次滚动更新",
      subtitle: "和用 kubectl 修改镜像时一样",
      body: "回到集群视图，接下来的过程和执行 kubectl set image 时相同。新的 Pod 模板对应新的 ReplicaSet。Deployment Controller 按 maxSurge 为 1、maxUnavailable 为 0 的策略逐个替换 Pod。Argo CD 继续观察。API Server 上的对象已经与 Git 一致，同步状态是 Synced。健康状况随发布进展而变，先是 Progressing，等 3 个新版 Pod 都可用后再变为 Healthy。",
      facts: [
        ["新 ReplicaSet", "…c9f6 · web:1.9.0"],
        ["更新轮数", "共 3 轮，每轮约 11 秒，与《滚动更新》相同"],
        ["更新中", "Synced · Progressing"],
        ["更新后", "Synced · Healthy"],
      ],
      view: "cluster",
      focus: ["kcm", "sched", "node1", "node2", "web-app", "web-deploy", "web-rs", "web-rs2"],
      events: [
        ev({
          id: "ag29", at: 601350, src: "deployment ctrl", dst: API, layer: "api", size: "1.4 KB", title: "新建 ReplicaSet", path: ["web-deploy", "web-rs2"],
          says: "Deployment Controller 为 1.9.0 模板创建 ReplicaSet，先启动 1 个副本。",
          info: `POST …/replicasets  ${RS2} · replicas 1`,
          res: { "web-rs2": rs2("期望 1 个 · v1.9.0", "creating") },
          decoded: [sec("请求体 · ReplicaSet", [["metadata.name", RS2], ["spec.replicas", "1"], ["labels.pod-template-hash", "7b5d4c9f6"]])],
        }),
        ev({
          id: "ag30", at: 615000, src: "deployment ctrl", dst: API, layer: "control", size: " - ", title: "分三轮替换", path: ["kcm", "node2"],
          says: "每轮都等 1 个新 Pod 就绪，再移除 1 个旧 Pod。这样重复 3 次。",
          info: "+h4vzn · +m2xbd · +zq7wd 已就绪   −kq9tw · −x2kqp · −p8m4z",
          pods: ON_V2,
          res: { "web-rs": rs("0 个 Pod · 保留"), "web-rs2": rs2("3/3 · v1.9.0"), "web-svc": svc("3 个端点"), "web-app": app("Synced · Progressing") },
          decoded: [sec("更新轮次", [["1", "+h4vzn 在 node-1 就绪 · −p8m4z"], ["2", "+m2xbd 在 node-2 就绪 · −kq9tw"], ["3", "+zq7wd 在 node-2 就绪 · −x2kqp"], ["已就绪的 Pod", "始终不少于 3 个"]])],
        }),
        ev({
          id: "ag31", at: 615200, src: CTRL, dst: API, layer: "api", size: "0.9 KB", title: "恢复健康", path: ["node1", "api"],
          says: "Argo CD 再次检查时，3 个新版 Pod 都已经可用。",
          info: `PATCH ${APP}  health.status → Healthy · sync.revision ${C2}…`,
          res: { "web-app": app("Synced · Healthy") },
          decoded: [sec("状态", [["sync.status · revision", `Synced · ${C2}…`], ["health.status", "Healthy", true], ["从推送到 Healthy", "约 15 秒"]])],
        }),
      ],
    },
    {
      title: "有人手动扩容",
      subtitle: "kubectl 命令仍然能执行",
      body: "十分钟后，流量突然上升，你手动给 web 扩容。Kubernetes 按 kubectl 的请求把副本数增加了 2 个。Argo CD 是监听变化的 Controller，并没有在准入阶段拦截这个请求。等 API Server 保存修改后，负责更新集群缓存的那条 watch 连接就会把变更通知送到 Argo CD。",
      facts: [
        ["命令", "kubectl scale deployment web --replicas=5"],
        ["当前目标", "集群期望 5 个 Pod，Git 仍写着 3 个"],
        ["Kubernetes", "用户有 RBAC 权限，扩容请求获准"],
        ["Argo CD", "通过 watch 立即得知变更"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "web-app", "web-deploy", "web-rs2"],
      events: [
        ev({
          id: "ag32", at: 1200000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "扩到 5 个副本", path: ["you", "api"],
          says: "你手动修改 Deployment，扩容请求顺利通过。",
          info: "PATCH …/deployments/web/scale  replicas 3 → 5",
          res: { "web-deploy": dep("1.9.0 · 手动扩到 5 个副本") },
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 5", true], ["操作者", "kubernetes-admin · 来自你的 kubeconfig"], ["权限检查", "本例通过了 RBAC 鉴权"]])],
        }),
        ev({
          id: "ag33", at: 1200040, src: "replicaset ctrl", dst: API, layer: "api", size: "1.5 KB", title: "新增 2 个 Pod", path: ["web-rs2", "web-rs2"],
          says: "ReplicaSet Controller 又创建了 2 个 Pod，但它们还没来得及启动。",
          info: `POST …/pods ×2  ${RS2}-t8wck · ${RS2}-n4pld`,
          pods: { node1: ["other", "other", "v2", "starting"], node2: ["other", "v2", "v2", "starting"] },
          res: { "web-rs2": rs2("5 个 Pod · Git 指定 3 个") },
          decoded: [sec("新 Pod", [[`${RS2}-t8wck`, "node-1 · Pending"], [`${RS2}-n4pld`, "node-2 · Pending"], ["Argo CD 收到的事件", "MODIFIED Deployment default/web · spec.replicas 5", true]])],
        }),
      ],
    },
    {
      title: "自动纠正手动修改",
      subtitle: "这次自愈发生在同一秒内",
      body: "放大看 node-1。Controller 收到通知后，优先把 web 放回工作队列，准备再次比较期望状态和实际状态。它已经缓存了当前提交，这次不用访问 Git。集群里的 Deployment 要 5 个副本，Git 要 3 个，同步状态变成 OutOfSync。因为开启了 selfHeal，Controller 自动发起同步，用 apply 把副本数改回 3。关闭 selfHeal 后，Argo CD 只报告差异，保留手动修改。有些团队会特意这样配置，方便故障期间手动扩容。",
      facts: [
        ["发现差异", "spec.replicas 为 5，Git 中为 3"],
        ["自愈操作", "立即同步有差异的对象"],
        ["结果", "deployment.apps/web configured · 恢复为 3 个副本"],
        ["关闭自愈", "持续显示 OutOfSync，保留手动修改"],
      ],
      view: "argocd",
      focus: ["ac.ctrl", "ac.api"],
      events: [
        ev({
          id: "ag34", at: 1200150, src: API, dst: CTRL, layer: "control", size: "1.1 KB", title: "收到扩容通知", path: ["ac.api", "ac.ctrl"],
          says: "Controller 通过 watch 收到 Deployment web 的变化，目标副本数已改成 5。",
          info: "WATCH MODIFIED Deployment default/web",
          decoded: [sec("监听到的变更", [["spec.replicas", "3 → 5", true], ["source", "维护集群缓存的同一条 watch 连接"], ["影响", "立即用已缓存的提交重新检查 web"]])],
        }),
        ev({
          id: "ag35", at: 1200200, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "发现配置漂移", path: ["ac.ctrl", "ac.ctrl"],
          says: "集群要求 5 个副本，Git 要求 3 个。一个对象与期望状态不符，应用变为 OutOfSync。",
          info: "spec.replicas 实际为 5 · 期望为 3",
          res: { "web-app": app("OutOfSync") },
          decoded: [sec("差异", [["=====", "apps/Deployment default/web ======"], ["spec.replicas", "5 → 3"], ["其他资源", "ConfigMap · Service · Synced"]])],
        }),
        ev({
          id: "ag36", at: 1200250, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "启动自愈", path: ["ac.ctrl", "ac.ctrl"],
          says: "策略中开启了 selfHeal，Controller 自动发起同步。",
          info: "PUT …/applications/web  spec.operation: sync · resources: Deployment default/web",
          decoded: [sec("自动自愈", [["同步内容", "只同步这一个出现漂移的对象"], ["revision", `${C2}… · Git 中没有变化`], ["首次尝试", "立即"], ["再次出现漂移时", "依次等待 2 秒、6 秒、18 秒，重试间隔最长 5 分钟"]])],
          note: "如果新提交本身同步失败，默认不会靠这套机制反复重试。自动同步通常只为同一版本尝试一次，失败后显示错误，等新提交或手动同步。",
        }),
        ev({
          id: "ag37", at: 1200500, src: CTRL, dst: API, layer: "api", size: "2.6 KB", title: "重新应用清单", path: ["ac.ctrl", "ac.api"],
          says: "一次 apply 就把 Deployment 恢复成 Git 里的样子。新增的两个 Pod 被删除，应用回到 Synced。",
          info: "kubectl apply: PATCH …/deployments/web → 200 OK  ·  deployment.apps/web configured",
          pods: ON_V2,
          res: { "web-deploy": dep("1.9.0 · 3 个副本"), "web-rs2": rs2("3/3 · v1.9.0"), "web-svc": svc("3 个端点"), "web-app": app("Synced · Healthy") },
          decoded: [sec("应用清单", [["spec.replicas", "5 → 3", true], ["ReplicaSet", "删除尚未启动的 t8wck 和 n4pld"], ["从手动修改到恢复", "半秒"], ["Application 事件", "Updated sync status: OutOfSync -> Synced"]])],
        }),
      ],
    },
    {
      title: "清理多余资源",
      subtitle: "从 Git 删除清单后，集群也跟着删除资源",
      body: "为了让集群与 Git 一致，还要处理不再需要的资源。一个功能开关下线后，同事删除 configmap.yaml 并合并。Webhook 通知和拉取流程与之前相同。这次 Git 里只剩 2 个对象，集群中却有 3 个。ConfigMap 还带着 web 的跟踪注解，但 Git 已经不再声明它。这里开启了 prune，同步时就会删除它。默认情况下 prune 关闭，Argo CD 会报告 OutOfSync 并保留资源，降低误删仓库文件导致集群资源也被删除的风险。",
      facts: [
        ["提交", "9b2e4f7 · 删除 apps/web/configmap.yaml"],
        ["多余资源", "ConfigMap default/web-config 只在集群中存在"],
        ["开启 prune", "同步时删除"],
        ["关闭 prune", "保留对象，显示 OutOfSync"],
      ],
      view: "argocd",
      focus: ["ac.git", "ac.server", "ac.ctrl", "ac.repo", "ac.api"],
      events: [
        ev({
          id: "ag38", at: 1800000, src: GITHUB, dst: SERVER, layer: "net", size: "5.9 KB", title: "收到删除通知", path: ["ac.git", "ac.server"],
          says: "main 分支再次收到推送，这次删除了一个文件。",
          info: `POST /api/webhook · push · ${C2}… → ${C3}…`,
          decoded: [sec("Git 提交", [["sha", `${C3}d02c…`, true], ["message", "Retire the checkout flag"], ["commits[0].removed", "apps/web/configmap.yaml"]])],
        }),
        ev({
          id: "ag39", at: 1800040, src: SERVER, dst: API, layer: "api", size: "0.6 KB", title: "刷新应用", path: ["ac.server", "ac.api"],
          says: "argocd-server 把 web 标记为待刷新，Controller 再次请求拉取并生成清单。",
          info: "PATCH …/applications/web → watch → ls-remote → fetch → kustomize build",
          decoded: [sec("渲染结果", [["revision", `${C3}d02c…`, true], ["ConfigMap", "清单中已没有这个对象"], ["Service · Deployment", "没有变化"]])],
        }),
        ev({
          id: "ag40", at: 1801500, src: CTRL, dst: CTRL, layer: "control", size: " - ", title: "多了一个对象", path: ["ac.ctrl", "ac.ctrl"],
          says: "集群里还有一个 ConfigMap，Git 中已经没有对应的清单。",
          info: "sync.status: OutOfSync · 1 个资源待清理",
          res: { "web-app": app("OutOfSync · 1 个待清理") },
          decoded: [
            sec("逐个比较资源", [["Deployment default/web", "Synced"], ["Service default/web", "Synced"], ["ConfigMap default/web-config", "OutOfSync · requiresPruning", true]]),
            sec("两道保护措施", [["关闭 prune", "如果唯一的差异是有资源待清理，就不会自动同步"], ["默认禁止", "删除全部资源的同步，除非显式启用 allowEmpty"]]),
          ],
        }),
        ev({
          id: "ag41", at: 1801600, src: CTRL, dst: API, layer: "api", size: "0.2 KB", title: "删除 ConfigMap", path: ["ac.ctrl", "ac.api"],
          says: "同步过程删除这个 ConfigMap，并将该资源的处理结果记为 Pruned。",
          info: "DELETE /api/v1/namespaces/default/configmaps/web-config → 200 OK",
          res: { "app-cm": null, "web-app": app("Synced · Healthy") },
          decoded: [sec("清理结果", [['configmap "web-config"', "pruned", true], ["syncResult.resources[].status", "Synced · Synced · Pruned"], ["Deployment, Service", "再次应用，结果为 unchanged"], ["propagation", "foreground · 先删除该对象拥有的资源"]])],
        }),
      ],
    },
    {
      title: "同步成功，发布却卡住了",
      subtitle: "Synced 和 Healthy 分别说明什么",
      body: "当天最后一次提交把镜像标签改成了 1.9.1，但 CI 还没把镜像推到仓库。Argo CD 应用了 Git 里的清单，报告 Synced。新 Pod 拉不到镜像，滚动更新停了下来。因为 maxUnavailable 为 0，旧 Pod 都保留着，流量仍由 1.9.0 处理。前十分钟状态是 Synced 和 Progressing。超过 Deployment 的进度期限后，状态变为 Synced 和 Degraded。这个 Application 启用了自动同步，修复时应在 Git 里撤销有问题的提交并推送，剩下的交给 Argo CD。",
      facts: [
        ["提交", "c41d8e26 · 镜像 web:1.9.1 尚未推到仓库"],
        ["Argo CD", "保持 Synced，600 秒后从 Progressing 变为 Degraded"],
        ["流量", "仍由 3 个 1.9.0 的 Pod 处理，不受影响"],
        ["修复", "执行 git revert 后推送"],
      ],
      view: "cluster",
      focus: ["you", "git", "kcm", "node1", "node2", "web-app", "web-deploy", "web-rs2", "web-rs3"],
      events: [
        ev({
          id: "ag42", at: 2400000, src: GITHUB, dst: CTRL, layer: "net", size: "5.8 KB", title: "同步新提交", path: ["git", "node1"],
          says: "Webhook 通知有新提交 c41d8e26。Argo CD 用两秒完成拉取、比较和应用。",
          info: `push ${C3}… → ${C4}…  ·  随后显示 deployment/apps/web configured`,
          res: { "web-deploy": dep("1.9.1 · 发布中"), "web-app": app("Synced") },
          decoded: [sec("Git 提交", [["sha", `${C4}9a51…`, true], ["变更", "…containers[web].image: web:1.9.0 → web:1.9.1"], ["sync", "Synced · 实际 Deployment 与应用 Git 配置后的期望状态一致"]])],
        }),
        ev({
          id: "ag43", at: 2400350, src: "deployment ctrl", dst: API, layer: "api", size: "1.4 KB", title: "增加一个新副本", path: ["web-deploy", "web-rs3"],
          says: "第三个 ReplicaSet 对应 1.9.1 模板，新 Pod 被调度到 node-1。",
          info: `POST …/replicasets  ${RS3} · replicas 1`,
          res: { "web-rs3": rs3("1 个 Pod · v1.9.1", "creating") },
          decoded: [sec("请求体 · ReplicaSet", [["metadata.name", RS3], ["spec.replicas", "1"], ["副本数限制", "3 + 1 个额外副本，最多 4 个 Pod"]])],
        }),
        ev({
          id: "ag44", at: 2409000, src: K1, dst: K1, layer: "drop", size: "0.1 KB", title: "镜像拉取退避", path: ["node1", "node1"],
          says: "镜像还没推到仓库，node-1 无法拉取。Pod 进入 ImagePullBackOff，发布停滞。",
          info: `Failed to pull image "${IMAGE}:1.9.1": not found`,
          pods: { node1: ["other", "other", "v2", "starting"], node2: ["other", "v2", "v2"] },
          res: { "web-rs3": rs3("1 个 Pod · 一直未就绪"), "web-app": app("Synced · Progressing") },
          decoded: [
            sec("node-1", [["事件", "Pulling… → Failed · ErrImagePull"], ["接下来", "ImagePullBackOff · 重试间隔逐渐延长"], ["就绪探测", "一直未通过"]]),
            sec("Argo CD", [["sync", "Synced · 对象与 Git 配置一致"], ["health", "Progressing · Waiting for rollout to finish: 1 out of 3 new replicas have been updated…", true], ["旧 Pod", "3 个 1.9.0 版本的 Pod，继续接收请求"]]),
          ],
          note: "Argo CD 根据 Deployment 的状态判断健康状况，光看这个状态无法知道镜像缺失。要找原因，得查看 Pod 的事件，后面的镜像拉取课程会演示。",
        }),
        ev({
          id: "ag45", at: 3000000, src: "kube-controller-manager", dst: API, layer: "drop", size: "0.4 KB", title: "十分钟后进度超时", path: ["kcm", "api"],
          says: "Deployment Controller 报告发布进度超时，Argo CD 把健康状况改为 Degraded。",
          info: "PATCH …/deployments/web/status  Progressing=False · ProgressDeadlineExceeded",
          res: { "web-app": app("Synced · Degraded") },
          decoded: [
            sec("Deployment Controller", [["progressDeadlineSeconds", "600 · 默认值"], ["Progressing 条件", "False · ProgressDeadlineExceeded", true], ["message", `ReplicaSet "${RS3}" has timed out progressing.`], ["旧 Pod", "仍有 3 个在服务，进度超时本身不会移除它们"]]),
            sec("Argo CD", [["sync", "仍为 Synced"], ["health", 'Degraded · Deployment "web" exceeded its progress deadline', true]]),
          ],
        }),
        ev({
          id: "ag46", at: 3006000, src: "git", dst: GITHUB, layer: "net", size: "0.9 KB", title: "撤销提交", path: ["you", "git"],
          says: "一分钟后，你在 Git 中撤销这次提交并推送，全程没直接操作集群。",
          info: `git revert ${C4} && git push origin main  →  ${C5}`,
          decoded: [sec("Git 提交", [["sha", `${C5}…`, true], ["message", 'Revert "Bump web to 1.9.1"'], ["变更", "…containers[web].image: web:1.9.1 → web:1.9.0"]])],
        }),
        ev({
          id: "ag47", at: 3006600, src: GITHUB, dst: CTRL, layer: "net", size: "5.8 KB", title: "恢复上一版", path: ["git", "node1"],
          says: "Webhook 通知有了撤销提交。Argo CD 应用变更，卡住的 Pod 被移除。",
          info: `push ${C4}… → ${C5}…  ·  随后显示 deployment.apps/web configured`,
          pods: ON_V2,
          res: { "web-deploy": dep("1.9.0 · 3 个副本"), "web-rs3": rs3("0 个 Pod · 保留"), "web-app": app("Synced · Healthy") },
          decoded: [
            sec("应用清单", [["…containers[web].image", "web:1.9.1 → web:1.9.0", true], ["ReplicaSet …c9f6", "仍为 3/3，一直没有移除旧 Pod"], ["ReplicaSet …e7a1", "副本数降到 0，Pod 已删除"]]),
            sec("状态", [["sync", "Synced"], ["health", "Healthy", true], ["Application 事件", "Updated health status: Degraded -> Healthy"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "创建应用到首次同步", layer: "control", start: 0, duration: 2100 },
    { value: "t2", label: "首次部署", layer: "node", start: 2150, duration: 5050 },
    { value: "t3", label: "提交到应用变更", layer: "control", start: 600000, duration: 1300 },
    { value: "t4", label: "更新到 1.9.0", layer: "node", start: 601350, duration: 13850 },
    { value: "t5", label: "手动扩容后自愈", layer: "control", start: 1200000, duration: 500 },
    { value: "t6", label: "清理多余资源", layer: "control", start: 1800000, duration: 1600 },
    { value: "t7", label: "发布停滞到撤销", layer: "drop", start: 2400000, duration: 606600 },
  ],
  timingNote: "图中是一轮示例操作的时间，变更之间相隔十分钟。这里采用两个默认设置。Deployment 的 progressDeadlineSeconds 为 600 秒，持续这么久没有进展就会报告超时。无论是否收到 Webhook，Argo CD 每隔 2 到 3 分钟都会比较一次 Application 对应的集群资源和 Git 配置。",
  summary: {
    title: "以 Git 为准",
    body: "Argo CD 的 Controller 反复检查每个 Application。它先读 Git 中的期望状态，再查集群现状，最后按策略处理差异。提交变更后，Webhook 触发刷新，Controller 拉取并应用清单。手动修改通过 watch 传来，本例的 selfHeal 在一秒内将其撤销。启用 prune 后，删除清单也会清理对应资源。Synced 只说明集群配置与 Git 一致。要判断这次发布是否正常，还得看健康状况。",
    facts: [
      ["期望状态", "repo-server 根据指定提交生成的资源清单"],
      ["实际状态", "Controller 通过 list 和 watch 维护的本地缓存"],
      ["刷新时机", "收到 Webhook 立即刷新，平时每隔 2 到 3 分钟刷新"],
      ["下一课", "安装 Helm Chart"],
    ],
  },
}
