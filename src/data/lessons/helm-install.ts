import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const REG = "registry.example.com"
const CHART = `oci://${REG}/charts/web`
const K2 = "kubelet · node-2"
const MIN = 60_000

const release = (v: number, sub: string, state?: Resource["state"]): Resource => ({ kind: "secret", name: `sh.helm.release.v1.web.v${v}`, sub, state })
const dep = (sub: string, state?: Resource["state"]): Resource => ({ kind: "deployment", name: "Deployment web", sub, state })
const rs = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet …d8b4", sub, state })
const rs2 = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet …c9f6", sub, state })
const svc = (sub: string, state?: Resource["state"]): Resource => ({ kind: "service", name: "Service web", sub, state })
const cm = (sub: string, state?: Resource["state"]): Resource => ({ kind: "configmap", name: "ConfigMap web-config", sub, state })
const job = (sub: string, state?: Resource["state"]): Resource => ({ kind: "job", name: "Job web-migrate", sub, state })

export const helmInstall: Lesson = {
  id: "helm-install",
  lang: "zh-CN",
  title: "安装 Helm Chart",
  subtitle: "渲染模板、提交资源、保存发布记录",
  category: "app",
  seo: {
    title: "Helm 怎样安装、升级和回滚应用",
    description: "跟着 helm install 从仓库下载 Chart，在本机生成清单，提交给集群并用 Secret 保存发布记录。再看升级前的迁移钩子和版本回滚如何生效。",
  },
  actors: ["you", "cp", "node1", "node2", "charts", "helm-release", "app-cm", "web-svc", "web-deploy", "web-rs", "web-rs2", "backup-job"],
  pods: { node1: ["other"], node2: ["other"] },
  lanes: {
    helm: "you", kubectl: "you",
    [REG]: "chart registry",
    [API]: "API server", etcd: "API server",
    [KCM]: "controllers",
    "kubelet · node-1": "nodes", [K2]: "nodes",
  },
  overview: {
    body: "《部署应用》里只用一份文件就能执行 kubectl apply。实际应用可能有十几份文件，名称和标签反复出现，某些值还要随环境变化。Helm 把模板和默认值打包成 Chart。本机的 helm 命令负责下载 Chart、填充模板、向 Kubernetes API 提交资源，并为每次修订保存一份 Secret。集群里不用安装 Helm 服务端。本课先安装 web Chart，查看 Secret 记录了什么，再看 Helm 如何在升级前迁移数据库，以及如何回滚应用。",
    facts: [
      ["Helm", "版本 4 · 在本机运行，集群内无需服务端"],
      ["Chart", `${CHART} · 版本 1.4.0`],
      ["发布实例", "web · 位于 default Namespace"],
      ["存储位置", "Secret sh.helm.release.v1.web.v<revision>"],
    ],
  },
  steps: [
    {
      title: "下载 Chart",
      subtitle: "OCI 仓库里的压缩包",
      body: "执行下面的 helm install 命令。Helm 先用与拉取容器镜像相同的 OCI 协议，从仓库获取 Chart，此时还没有访问集群。它先下载 OCI 清单，再根据清单下载存放 Chart 的那一层，也就是一个 tar.gz 压缩包。其中，Chart.yaml 记录名称和版本，values.yaml 提供默认值，templates 目录存放带占位符的 YAML 模板。",
      facts: [
        ["命令", `helm install web ${CHART} --version 1.4.0 -f values-prod.yaml`],
        ["下载内容", "先取清单，再取一层数据 · application/vnd.cncf.helm.chart.content.v1.tar+gzip"],
        ["Chart 内容", "Chart.yaml、values.yaml 和 templates/ 中的文件，共 7 个"],
        ["集群", "尚未访问"],
      ],
      view: "cluster",
      focus: ["you", "charts"],
      events: [
        ev({
          id: "hm1", at: 0, src: "helm", dst: REG, layer: "net", size: "0.4 KB", title: "获取 OCI 清单", path: ["you", "charts"],
          says: "Helm 向仓库请求 web 这个 Chart 的 1.4.0 版本。",
          info: `GET https://${REG}/v2/charts/web/manifests/1.4.0`,
          decoded: [
            sec("请求", [["Accept", "application/vnd.oci.image.manifest.v1+json"], ["tag", "1.4.0 · Chart 版本", true]]),
            sec("OCI 清单", [["config.mediaType", "application/vnd.cncf.helm.config.v1+json · JSON 格式的 Chart.yaml"], ["layers[0].mediaType", "application/vnd.cncf.helm.chart.content.v1.tar+gzip"], ["layers[0].digest", "sha256:7d1e9a… · 6.2 KB"]]),
          ],
        }),
        ev({
          id: "hm2", at: 300, src: REG, dst: "helm", layer: "net", size: "6.2 KB", title: "下载压缩包", path: ["charts", "you"],
          says: "Helm 下载包含模板和默认值的 tar.gz 压缩包。",
          info: `GET https://${REG}/v2/charts/web/blobs/sha256:7d1e9a…`,
          decoded: [
            sec("web-1.4.0.tgz", [["Chart.yaml", "name web · version 1.4.0 · appVersion 1.8.2"], ["values.yaml", "replicaCount 3 · image.tag \"\" · migrate.enabled true"], ["templates/", "deployment.yaml · service.yaml · configmap.yaml · migrate-job.yaml · _helpers.tpl"]]),
            sec("完整性检查", [["digest", "下载内容的 SHA-256 与清单中的摘要相同，传输中内容未变", true]]),
          ],
        }),
      ],
    },
    {
      title: "在本机渲染模板",
      subtitle: "把配置值填进模板，生成 YAML",
      body: "模板可能依赖集群能力，所以 Helm 先查询 Kubernetes 版本和可用的 API 组，再在本机渲染。配置先读 Chart 自带的 values.yaml，再读 values-prod.yaml，最后读命令行里的 --set，后面的值覆盖前面的同名配置。Go 模板引擎据此生成 ConfigMap、Service 和 Deployment 的 YAML。每个对象都有标明由 Helm 管理的标签，以及记录发布实例名称的注解。写入前，Helm 还会查有没有同名对象，以免误接管其他工具创建的资源。",
      facts: [
        ["查询集群", "GET /version 以及集群提供的 API 组"],
        ["配置优先级", "values.yaml < values-prod.yaml < --set"],
        ["输出", "ConfigMap、Service、Deployment，另有一个留待升级时运行的钩子 Job"],
        ["管理标记", "app.kubernetes.io/managed-by: Helm · meta.helm.sh/release-name: web"],
      ],
      view: "cluster",
      focus: ["you", "api"],
      events: [
        ev({
          id: "hm3", at: 400, src: "helm", dst: API, layer: "api", size: "24 KB", title: "查询集群能力", path: ["you", "api"],
          says: "Helm 向 API Server 查询 Kubernetes 版本和可用的 API 组。",
          info: "GET /version · GET /api · GET /apis",
          decoded: [sec("集群能力", [["KubeVersion", "v1.35.0"], ["APIVersions", "apps/v1, batch/v1, networking.k8s.io/v1, … · 61 个 API 组和版本组合"], ["使用方", "检查 .Capabilities 的模板，以及 Chart 的 kubeVersion 约束 >=1.30"]])],
        }),
        ev({
          id: "hm4", at: 600, src: "helm", dst: "helm", layer: "control", size: " - ", title: "渲染清单", path: ["you", "you"],
          says: "Helm 把合并后的配置值填进模板，生成普通的 Kubernetes YAML。",
          info: "templates/*.yaml × values → 4 份清单",
          decoded: [
            sec("逐层合并配置", [["values.yaml", "replicaCount: 3 · image.tag: \"\"（使用 appVersion）"], ["values-prod.yaml", "resources.requests.cpu: 250m · ingress.enabled: false"], ["最终的 .Values.image.tag", "\"\" → appVersion 1.8.2", true]]),
            sec("deployment.yaml 中的一行", [["模板", "image: \"{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}\""], ["渲染结果", "image: \"registry.example.com/shop/web:1.8.2\"", true]]),
            sec("渲染结果", [["ConfigMap web-config · Service web · Deployment web", "本次安装要提交的对象"], ["Job web-migrate", "钩子 · helm.sh/hook: pre-upgrade · 留待升级前运行"]]),
          ],
          note: "运行 helm template 就能在本机查看渲染结果。想预览 Chart 会创建什么，或 Argo CD 渲染同一份 Chart 时会看到什么，可以先用这个命令。",
        }),
        ev({
          id: "hm5", at: 650, src: "helm", dst: API, layer: "api", size: "0.6 KB", title: "检查资源归属", path: ["you", "api"],
          says: "Helm 检查集群中是否已有同名对象。这次都没有，可以创建。",
          info: "GET configmaps/web-config · services/web · deployments/web  →  404 · 404 · 404",
          decoded: [sec("资源归属检查", [["三个对象", "404 Not Found · 可以创建", true], ["已存在但没有 Helm 管理标记时", 'Error: … exists and cannot be imported into the current release: invalid ownership metadata'], ["如需接管资源", "手动补上 managed-by 标签和发布实例的注解"]])],
        }),
      ],
    },
    {
      title: "提交资源并记录结果",
      subtitle: "先记录安装中，再提交对象，最后更新为已部署",
      body: "Helm 先创建 Secret，记下发布实例 web 的第 1 次修订，状态为 pending-install。然后按依赖顺序提交 ConfigMap、Service 和 Deployment。Helm 4 使用服务端应用（Server-Side Apply），由 API Server 记录 Helm 设置了哪些字段。接下来，Deployment Controller 创建 ReplicaSet，ReplicaSet Controller 创建 3 个 Pod。如果给第 1 步的安装命令加上 --wait，就会看到动画里的等待过程。Helm 持续监听资源，等它们就绪后才把记录更新为 deployed。",
      facts: [
        ["先写记录", "Secret sh.helm.release.v1.web.v1 · pending-install"],
        ["提交顺序", "ConfigMap → Service → Deployment"],
        ["提交方式", "服务端应用，字段管理者为 helm"],
        ["--wait", "等所有资源就绪后再标为 deployed"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "helm-release", "app-cm", "web-svc", "web-deploy", "web-rs"],
      events: [
        ev({
          id: "hm6", at: 700, src: "helm", dst: API, layer: "api", size: "9.8 KB", title: "记录安装中", path: ["you", "api"],
          says: "Helm 写入第 1 次修订的发布记录，状态为 pending-install。",
          info: "POST /api/v1/namespaces/default/secrets  sh.helm.release.v1.web.v1",
          res: { "helm-release": release(1, "pending-install", "creating") },
          decoded: [sec("发布记录 Secret", [["type", "helm.sh/release.v1"], ["labels", "owner=helm · name=web · version=1 · status=pending-install", true], ["data.release", "完整的发布记录，经 gzip 压缩 · 9.4 KB"]])],
          note: "先写记录能让中途崩溃的安装留下线索。如果发布一直停在 pending-install，后续升级可能会因上次操作仍在进行而被拒绝，需要先处理这条记录。",
        }),
        ev({
          id: "hm7", at: 750, src: "helm", dst: API, layer: "api", size: "4.6 KB", title: "服务端应用", path: ["you", "api"],
          says: "Helm 依次提交 ConfigMap、Service 和 Deployment。",
          info: "PATCH …/configmaps/web-config · …/services/web · …/deployments/web  Content-Type: application/apply-patch+yaml  ?fieldManager=helm",
          res: { "app-cm": cm("第 1 次修订", "creating"), "web-svc": svc("10.96.120.15:80", "creating"), "web-deploy": dep("3 个副本", "creating") },
          decoded: [
            sec("每个对象的元数据", [["labels", "app.kubernetes.io/managed-by: Helm · helm.sh/chart: web-1.4.0"], ["annotations", "meta.helm.sh/release-name: web · meta.helm.sh/release-namespace: default", true], ["managedFields", "manager helm · operation Apply"]]),
            sec("按此顺序创建的原因", [["Namespace … ServiceAccount … ConfigMap", "优先创建，其他对象需要引用它们"], ["Service · Deployment", "随后创建"], ["Ingress", "靠后创建"]]),
          ],
          note: "Helm 3 主要在客户端做三方合并。Helm 4 为新发布默认使用服务端应用。如果其他管理者也通过这种方式修改 Helm 管理的字段，API Server 会检查字段归属冲突。",
        }),
        ev({
          id: "hm8", at: 900, src: KCM, dst: API, layer: "control", size: "2.3 KB", title: "集群启动工作负载", path: ["kcm", "api"],
          says: "接下来和普通部署一样，Controller 创建 ReplicaSet 和 3 个 Pod，Scheduler 分配 Node，kubelet 启动容器。",
          info: "POST replicasets · POST pods ×3",
          res: { "web-deploy": dep("3 个副本"), "web-rs": rs("3 个 Pod", "creating"), "app-cm": cm("第 1 次修订"), "web-svc": svc("10.96.120.15:80") },
          pods: { node1: ["other", "starting"], node2: ["other", "starting", "starting"] },
          decoded: [sec("集群的常规处理", [["Deployment Controller", "创建 ReplicaSet web-6f7c9d8b4"], ["ReplicaSet Controller", "创建 3 个 Pod"], ["helm", "在本机等待，集群内不需要 Helm 服务端"]])],
        }),
        ev({
          id: "hm9", at: 9000, src: API, dst: "helm", layer: "api", size: "1.1 KB", title: "资源就绪", path: ["api", "you"],
          says: "Helm 监听到 Deployment 已可用，3 个 Pod 都已就绪。",
          info: "WATCH MODIFIED deployments/web  ·  status: Current",
          res: { "web-rs": rs("3 个 Pod") },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
          decoded: [sec("--wait", [["Deployment web", "3/3 可用 · 状态为 Current", true], ["Service web", "已有端点"], ["--timeout", "默认 5 分钟，超时后发布标记为 failed"]])],
        }),
        ev({
          id: "hm10", at: 9100, src: "helm", dst: API, layer: "api", size: "9.8 KB", title: "记录部署成功", path: ["you", "api"],
          says: "Helm 把发布记录改成 deployed，并输出 Chart 提供的说明。",
          info: "PUT /api/v1/namespaces/default/secrets/sh.helm.release.v1.web.v1",
          res: { "helm-release": release(1, "deployed") },
          decoded: [sec("发布记录", [["labels.status", "pending-install → deployed", true], ["Helm 输出", "NAME: web · STATUS: deployed · REVISION: 1 · 随后输出渲染后的 templates/NOTES.txt"]])],
        }),
      ],
    },
    {
      title: "查看发布记录",
      subtitle: "Helm 记下了什么，存在哪里",
      body: "Helm 把 web 这次发布的信息都放在了 Secret 里。helm list 通过 owner=helm 标签查找记录。Helm 先将发布数据转成 JSON，用 gzip 压缩后做一次 Base64 编码。读取 Secret 的 JSON 时，data.release 又有一层 Base64 编码。解开后能看到含模板的完整 Chart、你传入的配置、当时实际提交的清单和发布状态。即使原始 Chart 文件不在了，helm rollback 也能据此回滚。如果配置里有密码，能读取这份 Secret 的人也能看到，因此要限制读取权限。",
      facts: [
        ["查找方式", "helm list → GET secrets?labelSelector=owner=helm"],
        ["解包顺序", "base64 -d | base64 -d | gunzip"],
        ["记录内容", "Chart、传入的配置、渲染后的清单和状态"],
        ["保留历史", "默认保留最近 10 次修订，可用 --history-max 调整"],
      ],
      view: "cluster",
      focus: ["you", "api", "helm-release"],
      events: [
        ev({
          id: "hm11", at: 30 * MIN, src: "helm", dst: API, layer: "api", size: "10 KB", title: "列出发布实例", path: ["you", "api"],
          says: "helm list 查询当前 Namespace 内所有带 owner=helm 标签的 Secret。",
          info: "GET /api/v1/namespaces/default/secrets?labelSelector=owner%3Dhelm",
          decoded: [sec("发布实例", [["NAME · REVISION", "web · 1"], ["STATUS", "deployed"], ["CHART · APP VERSION", "web-1.4.0 · 1.8.2"]])],
        }),
        ev({
          id: "hm12", at: 31 * MIN, src: "kubectl", dst: API, layer: "api", size: "10 KB", title: "解开 Secret", path: ["you", "api"],
          says: "手动解包后，可以看到 Chart、你传入的配置和当时提交的完整清单。",
          info: "kubectl get secret sh.helm.release.v1.web.v1 -o jsonpath='{.data.release}' | base64 -d | base64 -d | gunzip",
          decoded: [
            sec("发布记录中的 JSON", [["name · namespace · version", "web · default · 1"], ["info.status", "deployed"], ["chart", "Chart.yaml、values.yaml 和所有模板"], ["config", "原样保存的 values-prod.yaml 配置", true], ["manifest", "3 个渲染后实际提交的对象"]]),
            sec("这意味着什么", [["helm get manifest web", "输出 .manifest"], ["helm get values web", "输出 .config"], ["能读取 Secret 的人", "也能读到你传入的配置值"]]),
          ],
        }),
      ],
    },
    {
      title: "带钩子的升级",
      subtitle: "先迁移数据库，再滚动更新",
      body: "Chart 1.5.0 指定的 web 镜像版本是 1.9.0。新代码运行前需要先迁移数据库。为此，Chart 定义了一个带 helm.sh/hook: pre-upgrade 注解的 Job。helm upgrade 读取第 1 次修订的记录，渲染新 Chart，再写入状态为 pending-upgrade 的第 2 次修订。更新 Deployment 前，Helm 先创建这个 Job 并等它完成，然后才提交新清单。镜像变化触发滚动更新。完成后，第 2 次修订标为 deployed，第 1 次标为 superseded，表示已被替代。",
      facts: [
        ["命令", "helm upgrade web … --version 1.5.0 --wait"],
        ["钩子", "Job web-migrate · pre-upgrade · 成功后删除"],
        ["随后", "镜像从 1.8.2 升到 1.9.0，触发滚动更新"],
        ["记录", "v1 superseded · v2 deployed"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "helm-release", "backup-job", "web-deploy", "web-rs", "web-rs2"],
      events: [
        ev({
          id: "hm13", at: 60 * MIN, src: "helm", dst: API, layer: "api", size: "11 KB", title: "记录第 2 次修订", path: ["you", "api"],
          says: "Helm 读取上次记录，渲染 1.5.0 版 Chart，再把第 2 次修订记为 pending-upgrade。",
          info: "GET secrets?labelSelector=name=web,owner=helm  ·  POST secrets  sh.helm.release.v1.web.v2",
          res: { "helm-release": release(2, "pending-upgrade", "creating") },
          decoded: [sec("升级", [["来源", "第 1 次修订 · web-1.4.0 · 应用 1.8.2"], ["升级到", "第 2 次修订 · web-1.5.0 · 应用 1.9.0", true], ["values", "再传入 -f values-prod.yaml。默认情况下，不传新值会沿用上次提供的值，传了则以本次为准"]])],
        }),
        ev({
          id: "hm14", at: 60 * MIN + 200, src: "helm", dst: API, layer: "api", size: "1.9 KB", title: "执行升级前钩子", path: ["you", "api"],
          says: "更新其他资源之前，Helm 先创建钩子 Job，并等待它完成。",
          info: "POST /apis/batch/v1/namespaces/default/jobs  web-migrate",
          res: { "backup-job": job("运行中", "creating") },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1", "starting"] },
          decoded: [sec("Job web-migrate", [["annotations", "helm.sh/hook: pre-upgrade · helm.sh/hook-delete-policy: before-hook-creation,hook-succeeded", true], ["command", "./migrate up"], ["helm", "等待 Job 完成，Job 失败会导致升级失败"]])],
        }),
        ev({
          id: "hm15", at: 60 * MIN + 41000, src: K2, dst: API, layer: "api", size: "0.8 KB", title: "迁移成功", path: ["node2", "api"],
          says: "数据库迁移完成。Job 运行成功，Helm 按钩子的删除策略将其删除。",
          info: "PATCH jobs/web-migrate/status · succeeded 1  ·  DELETE jobs/web-migrate",
          res: { "backup-job": null },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
          decoded: [sec("钩子", [["Job", "Complete · 1/1 · 40 s", true], ["hook-succeeded", "因此 Helm 会删除这个 Job"], ["hooks", "不属于发布实例的常规清单，Helm 不会像管理普通资源那样跟踪或升级它们"]])],
        }),
        ev({
          id: "hm16", at: 60 * MIN + 41200, src: "helm", dst: API, layer: "api", size: "4.7 KB", title: "应用新版清单", path: ["you", "api"],
          says: "Helm 提交 Chart 1.5.0 生成的清单。Deployment 的镜像变化触发滚动更新。",
          info: "PATCH configmaps/web-config · services/web · deployments/web（服务端应用）",
          res: { "web-deploy": dep("镜像 1.9.0"), "app-cm": cm("第 2 次修订"), "web-rs2": rs2("1 个 Pod", "creating") },
          pods: { node1: ["other", "v1", "starting"], node2: ["other", "v1", "v1"] },
          decoded: [sec("变更字段", [["Deployment web", "镜像 …/web:1.8.2 → 1.9.0", true], ["ConfigMap web-config", "新增一个键 FEATURE_CART_V2"], ["Service web", "没有变化，本次 apply 未修改它"]])],
        }),
        ev({
          id: "hm17", at: 60 * MIN + 75000, src: "helm", dst: API, layer: "api", size: "21 KB", title: "更新两条记录", path: ["you", "api"],
          says: "滚动更新完成。Helm 将第 2 次修订标为 deployed，第 1 次标为 superseded。",
          info: "PUT secrets/sh.helm.release.v1.web.v2 · PUT secrets/sh.helm.release.v1.web.v1",
          res: { "helm-release": release(2, "deployed"), "web-rs": null, "web-rs2": rs2("3 个 Pod") },
          pods: { node1: ["other", "v2"], node2: ["other", "v2", "v2"] },
          decoded: [sec("发布记录", [["v2", "pending-upgrade → deployed", true], ["v1", "deployed → superseded"], ["helm history web", "1 superseded · 2 deployed"]])],
        }),
      ],
    },
    {
      title: "回滚到旧版本",
      subtitle: "用旧清单创建一条新记录",
      body: "应用 1.9.0 有缺陷。执行 helm rollback web 1 时，无需找回旧 Chart，第 1 次修订的记录中已经保存了当时提交的清单。Helm 重新应用它，Deployment 的镜像回到 1.8.2，Kubernetes 像正向更新一样逐步扩容旧 ReplicaSet。回滚不会改写历史。这次操作成为第 3 次修订，状态为 deployed，描述为 Rollback to 1，第 2 次修订则被标为 superseded。数据库迁移仍然生效，因为这个 Chart 没有定义回滚前执行的 pre-rollback 钩子。",
      facts: [
        ["命令", "helm rollback web 1 --wait"],
        ["应用内容", "第 1 次修订中保存的清单"],
        ["新记录", "v3 · deployed · Rollback to 1"],
        ["未撤销的操作", "数据库迁移，Chart 没有 pre-rollback 钩子"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "helm-release", "web-deploy", "web-rs", "web-rs2"],
      events: [
        ev({
          id: "hm18", at: 120 * MIN, src: "helm", dst: API, layer: "api", size: "4.6 KB", title: "重新应用旧清单", path: ["you", "api"],
          says: "Helm 读取第 1 次修订的记录，重新提交其中的清单。",
          info: "GET secrets/sh.helm.release.v1.web.v1  ·  PATCH deployments/web · configmaps/web-config",
          res: { "helm-release": release(3, "pending-rollback", "creating"), "web-deploy": dep("镜像 1.8.2"), "app-cm": cm("第 3 次修订"), "web-rs": rs("扩容中", "creating") },
          pods: { node1: ["other", "v2", "starting"], node2: ["other", "v2", "v2"] },
          decoded: [sec("回滚", [["source", "第 1 次修订保存的清单，无需下载 Chart"], ["Deployment web", "镜像 1.9.0 → 1.8.2", true], ["Deployment Controller", "通过模板哈希找到旧 ReplicaSet 并重新扩容"]])],
        }),
        ev({
          id: "hm19", at: 120 * MIN + 34000, src: "helm", dst: API, layer: "api", size: "21 KB", title: "记录第 3 次修订", path: ["you", "api"],
          says: "滚动更新完成后，回滚被记为第 3 次修订，第 2 次修订被替代。",
          info: "PUT secrets/sh.helm.release.v1.web.v3 · PUT secrets/sh.helm.release.v1.web.v2",
          res: { "helm-release": release(3, "deployed"), "web-rs": rs("3 个 Pod"), "web-rs2": null },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
          decoded: [sec("helm history web", [["1", "superseded · Install complete"], ["2", "superseded · Upgrade complete"], ["3", "deployed · Rollback to 1", true]])],
          note: "helm uninstall web 会删除发布清单列出的资源，然后删除发布记录。钩子创建的对象、StatefulSet 创建的 PVC 和来自 Chart 的 crds/ 目录的 CRD 不会随这份清单一起清理。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "本机下载并渲染", layer: "net", start: 0, duration: 650 },
    { value: "t2", label: "提交资源，等待就绪", layer: "api", start: 700, duration: 8400 },
    { value: "t3", label: "升级 · 执行钩子 Job", layer: "control", start: 60 * MIN + 200, duration: 40800 },
    { value: "t4", label: "升级 · 滚动更新", layer: "node", start: 60 * MIN + 41200, duration: 33800 },
  ],
  timingNote: "时间来自一次示例运行。使用 --wait 时，Helm 需要等最慢的 Pod 也就绪后才能完成。",
  summary: {
    title: "Helm 如何记住每次发布",
    body: "Helm 在本机下载 Chart，用你提供的配置覆盖默认值，把模板渲染成 YAML，再像 kubectl 一样向 API Server 提交请求。资源创建后，由 Kubernetes 照常管理。Helm 还会为每次修订保存一个 Secret，里面有 Chart、配置和实际提交的清单。helm list、helm upgrade 和 helm rollback 都会读取这些记录。Chart 还可以通过钩子让 Job 在指定时机运行，例如升级前迁移数据库。钩子不属于常规资源清单，只在指定阶段执行。",
    facts: [
      ["运行位置", "你的电脑，集群中无需 Helm 服务端"],
      ["提交方式", "按资源类型排序，使用服务端应用"],
      ["保留内容", "sh.helm.release.v1.<name>.v<n> · 每次修订一个 Secret"],
      ["下一课", "同一 Node 上的 Pod 如何通信"],
    ],
  },
}
