import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const RS_CTRL = "replicaset ctrl"
const AUTHN = "authentication"
const AUTHZ = "authorization"
const MUTATE = "mutating admission"
const SCHEMA = "schema validation"
const VALIDATE = "validating admission"
const ETCD = "etcd"
const PSA_WARNING = `would violate PodSecurity "restricted:latest": allowPrivilegeEscalation != false (container "app" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "app" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "app" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "app" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")`
const QUOTA_ERROR = `exceeded quota: team-a, requested: pods=1, used: pods=5, limited: pods=5`

const quota = (sub: string, state?: Resource["state"]): Resource => ({ kind: "resourcequota", name: "ResourceQuota team-a", sub, state })
const limits = (state?: Resource["state"]): Resource => ({ kind: "limitrange", name: "LimitRange defaults", sub: "100m / 128Mi", state })
const deploy = (sub: string, state?: Resource["state"]): Resource => ({ kind: "deployment", name: "Deployment app", sub, state })
const rs = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet app-6d9f…", sub, state })
const rs2 = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet app-58c7…", sub, state })

export const tenantQuotas: Lesson = {
  id: "tenant-quotas",
  lang: "zh-CN",
  title: "租户的配额与默认值",
  subtitle: "LimitRange、ResourceQuota 与 Pod 安全",
  category: "security",
  seo: {
    title: "Kubernetes 资源配额、默认限制与 Pod 安全准入",
    description: "给团队的 Namespace 设置 LimitRange、ResourceQuota 和 restricted 级别的 Pod 安全策略，跟着第一次部署看这三项检查如何生效。",
  },
  actors: ["you", "cp", "node1", "node2", "team-quota", "team-limits", "team-deploy", "team-rs", "team-rs2"],
  opens: { api: "admission" },
  pods: { node1: ["other"], node2: ["other"] },
  lanes: {
    kubectl: "you",
    [API]: "control plane", [KCM]: "control plane", [RS_CTRL]: "control plane",
    [AUTHN]: "API server", [AUTHZ]: "API server", [MUTATE]: "API server", [SCHEMA]: "API server", [VALIDATE]: "API server",
    [ETCD]: "etcd",
    "kubelet · node-1": "nodes", "kubelet · node-2": "nodes",
  },
  overview: {
    body: "团队 A 在共享集群中获得了自己的 Namespace。API Server 内置三种机制约束它的资源使用和安全设置。LimitRange 为没有明确设置资源的容器填入默认值，ResourceQuota 限制 Namespace 的资源总量，Pod Security Admission 则检查 Pod 是否符合 restricted 级别的安全要求。这些检查无需另装 Webhook 或 Controller。团队部署第一个应用时会依次遇到它们，我们按 API Server 的处理顺序来看。",
    facts: [
      ["Namespace", "team-a · enforce 和 warn 都设为 restricted"],
      ["配额", "requests.cpu 2 · requests.memory 4Gi · pods 5"],
      ["默认值", "请求 100m / 128Mi · 上限 500m / 512Mi"],
      ["实现位置", "API Server 内置的准入插件"],
    ],
  },
  steps: [
    {
      title: "配置租户",
      subtitle: "Namespace 和它的规则",
      body: "你创建 team-a Namespace，加上两个标签，将 Pod 安全准入的 enforce 和 warn 模式都设为 restricted。然后创建 ResourceQuota，限制所有 Pod 的 CPU 请求总量、内存请求总量和 Pod 数量。再添加 LimitRange，给未自行设置资源的容器提供默认请求量和上限。Controller Manager 中的 ResourceQuota Controller 清点现有用量，目前各项都是零。",
      facts: [
        ["标签", "pod-security.kubernetes.io/enforce · /warn: restricted"],
        ["ResourceQuota", "requests.cpu 2 · requests.memory 4Gi · pods 5"],
        ["LimitRange", "default 500m / 512Mi · defaultRequest 100m / 128Mi"],
        ["已使用", "各项都是 0"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "team-quota", "team-limits"],
      events: [
        ev({
          id: "tq1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "创建 Namespace team-a", path: ["you", "api"],
          says: "你创建 team-a，将 Pod 安全级别设为 restricted。",
          info: "POST /api/v1/namespaces  team-a",
          decoded: [sec("标签", [["pod-security.kubernetes.io/enforce", "restricted", true], ["pod-security.kubernetes.io/warn", "restricted"], ["…/enforce-version", "未设置 · 使用 latest"]])],
        }),
        ev({
          id: "tq2", at: 500, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "设置配额和默认值", path: ["you", "api"],
          says: "你为这个 Namespace 添加 ResourceQuota 和 LimitRange。",
          info: "POST …/namespaces/team-a/resourcequotas · …/limitranges",
          res: { "team-quota": quota("Pod 0/5", "creating"), "team-limits": limits("creating") },
          decoded: [
            sec("ResourceQuota team-a", [["hard.requests.cpu", "2"], ["hard.requests.memory", "4Gi"], ["hard.pods", "5", true]]),
            sec("LimitRange 默认值", [["type", "Container"], ["defaultRequest", "CPU 100m · 内存 128Mi", true], ["default (limits)", "CPU 500m · 内存 512Mi"]]),
          ],
        }),
        ev({
          id: "tq3", at: 800, src: KCM, dst: API, layer: "control", size: "0.3 KB", title: "统计已用量", path: ["kcm", "team-quota"],
          says: "ResourceQuota Controller 统计 Namespace 内的用量，把结果写入配额状态。",
          info: "PUT …/resourcequotas/team-a/status",
          res: { "team-quota": quota("Pod 0/5 · CPU 0/2", "active"), "team-limits": limits("active") },
          decoded: [sec("status.used", [["pods", "0", true], ["requests.cpu", "0"], ["requests.memory", "0"]])],
        }),
      ],
    },
    {
      title: "警告后仍能保存",
      subtitle: "Pod 安全准入对 Deployment 只发出警告",
      body: "团队提交了一个名为 app 的 Deployment，既没写 securityContext，也没写 resources。进入 API Server。请求先通过认证和授权，随后在验证准入环节，Pod 安全准入插件检查 Deployment 的 Pod 模板，发现四项不符合 restricted 要求。但 enforce 模式只对 Pod 本身强制执行，检查 Deployment 时只适用 warn 和 audit 模式。于是 Deployment 被保存，kubectl 打印出一条很容易被忽略的警告。",
      facts: [
        ["对象", "Deployment app · 缺少 securityContext"],
        ["enforce", "只对 Pod 强制执行"],
        ["处理 Deployment 时", "warn 和 audit"],
        ["结果", "201 Created · Warning: would violate PodSecurity"],
      ],
      view: "admission",
      focus: ["g.client", "g.authn", "g.authz", "g.mutate", "g.schema", "g.validate", "g.etcd"],
      events: [
        ev({
          id: "tq4", at: 60000, src: "kubectl", dst: AUTHN, layer: "api", size: "1.4 KB", title: "收到 Deployment", path: ["g.client", "g.authn"],
          says: "团队提交的 Deployment 到达 API Server。",
          info: "POST /apis/apps/v1/namespaces/team-a/deployments  app",
          res: { "team-deploy": deploy("3 个副本", "creating") },
          decoded: [sec("Pod 模板", [["image", "registry.example.com/team-a/app:2.0"], ["securityContext", "无", true], ["resources", "无"]])],
        }),
        ev({
          id: "tq5", at: 60002, src: AUTHZ, dst: MUTATE, layer: "api", size: " - ", title: "无需修改", path: ["g.authz", "g.mutate"],
          says: "授权通过。LimitRange 只为 Pod 补全字段，Deployment 原样通过。",
          info: "LimitRanger · 对象类型不是 Pod",
          decoded: [sec("变更准入", [["LimitRanger", "只处理 Pod，跳过 Deployment"], ["Pod 模板", "仍未设置 resources", true]])],
        }),
        ev({
          id: "tq6", at: 60004, src: SCHEMA, dst: VALIDATE, layer: "drop", size: " - ", title: "发现违规项", path: ["g.schema", "g.validate"],
          says: "Pod 安全准入按 restricted 要求检查模板，发现四项违规。对 Deployment 来说，这会产生警告。",
          info: `Warning: ${PSA_WARNING.slice(0, 60)}…`,
          decoded: [
            sec("违反 Restricted 标准的地方", [["allowPrivilegeEscalation", "必须为 false", true], ["capabilities.drop", "必须包含 ALL"], ["runAsNonRoot", "必须为 true"], ["seccompProfile.type", "必须为 RuntimeDefault 或 Localhost"]]),
            sec("模式", [["enforce", "只适用于 Pod · 此处不执行"], ["warn", "→ 通过 Warning 响应头提示客户端", true], ["audit", "如果已配置，会在审计日志中添加注解"]]),
          ],
        }),
        ev({
          id: "tq7", at: 60006, src: VALIDATE, dst: ETCD, layer: "state", size: "2.1 KB", title: "仍然保存", path: ["g.validate", "g.etcd"],
          says: "没有环节拒绝请求，因此尽管有警告，Deployment 还是保存了。",
          info: "201 Created · deployment.apps/app created",
          res: { "team-deploy": deploy("3 个副本", "active") },
          decoded: [sec("kubectl 输出", [["Warning", PSA_WARNING], ["接下来", "deployment.apps/app created", true]])],
        }),
      ],
    },
    {
      title: "创建 Pod 时被拒绝",
      subtitle: "相同的规则对每个 Pod 强制执行",
      body: "Deployment Controller 创建 ReplicaSet，ReplicaSet Controller 尝试创建第一个 Pod。这一次，提交的对象就是 Pod。LimitRange 先补上 requests 和 limits。接下来 Pod 安全准入以 enforce 模式检查，发现同样的四项违规，直接返回 403 Forbidden。ReplicaSet Controller 记录 FailedCreate 事件并不断重试，Deployment 显示 ReplicaFailure。大家习惯先查的 kubectl get pods 里却什么也没有。",
      facts: [
        ["请求方", "ReplicaSet Controller"],
        ["先修改", "LimitRange 补上默认的 requests 和 limits"],
        ["随后", "PodSecurity enforce → 403 Forbidden"],
        ["在哪里查", "kubectl describe rs · 查找 FailedCreate"],
      ],
      view: "admission",
      focus: ["g.client", "g.mutate", "g.validate"],
      events: [
        ev({
          id: "tq8", at: 60500, src: RS_CTRL, dst: AUTHN, layer: "api", size: "1.6 KB", title: "第一个 Pod", path: ["g.client", "g.authn"],
          says: "ReplicaSet Controller 请求创建第一个 Pod。",
          info: "POST /api/v1/namespaces/team-a/pods  app-6d9f…-",
          res: { "team-rs": rs("0/3 个 Pod", "creating") },
          decoded: [sec("客户端", [["用户", "system:serviceaccount:kube-system:replicaset-controller"], ["对象", "从模板创建的 Pod", true]])],
        }),
        ev({
          id: "tq9", at: 60502, src: AUTHZ, dst: MUTATE, layer: "api", size: "0.2 KB", title: "补上默认值", path: ["g.authz", "g.mutate"],
          says: "LimitRanger 准入插件为容器填入 Namespace 配置的默认请求量和资源上限。",
          info: "LimitRanger · 已为容器 app 设置 CPU、内存请求和限制",
          decoded: [sec("容器 app", [["请求量", "CPU 100m · 内存 128Mi", true], ["资源限制", "CPU 500m · 内存 512Mi"], ["注解", "kubernetes.io/limit-ranger: LimitRanger plugin set: cpu, memory request for container app; cpu, memory limit for container app"]])],
        }),
        ev({
          id: "tq10", at: 60504, src: VALIDATE, dst: RS_CTRL, layer: "drop", size: "0.9 KB", title: "403 Forbidden", path: ["g.validate", "g.client"],
          says: "Pod 安全准入对 Pod 强制执行 restricted 规则，拒绝了这个请求。",
          info: `pods "app-6d9f…-" is forbidden: violates PodSecurity "restricted:latest": allowPrivilegeEscalation != false …`,
          res: { "team-rs": rs("0/3 · FailedCreate", "active"), "team-deploy": deploy("ReplicaFailure") },
          decoded: [
            sec("响应", [["状态码", "403", true], ["message", `pods "app-6d9f…-" is forbidden: violates PodSecurity "restricted:latest": …`]]),
            sec("在哪里能看到错误", [["ReplicaSet 事件", "Warning FailedCreate · 显示同一条消息", true], ["Deployment 状况", "ReplicaFailure=True · reason FailedCreate"], ["kubectl get pods", "看不到任何 Pod"]]),
          ],
          note: "这个 Pod 还没到 ResourceQuota 检查环节。前面的 Pod 安全检查已拒绝请求，后续检查就不会继续。",
        }),
      ],
    },
    {
      title: "修复配置",
      subtitle: "补上 securityContext 中的四个字段",
      body: "团队添加了符合 restricted 级别的安全上下文，要求以非 root 用户运行、禁止权限提升、移除所有 Linux 权能，并使用运行时默认的 seccomp 配置。镜像里的程序也必须真的能以非 root 用户运行，必要时还得修改镜像。模板变化后产生了新的 ReplicaSet。这次它创建的 Pod 通过准入，随后得到调度并启动。",
      facts: [
        ["runAsNonRoot", "true"],
        ["allowPrivilegeEscalation", "false"],
        ["capabilities.drop", "[ALL]"],
        ["seccompProfile.type", "RuntimeDefault"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "team-deploy", "team-rs", "team-rs2"],
      events: [
        ev({
          id: "tq11", at: 300000, src: "kubectl", dst: API, layer: "api", size: "1.6 KB", title: "提交合规模板", path: ["you", "api"],
          says: "团队加上 securityContext 后重新提交 Deployment，这次没有出现警告。",
          info: "PATCH …/namespaces/team-a/deployments/app",
          decoded: [sec("securityContext", [["runAsNonRoot", "true", true], ["allowPrivilegeEscalation", "false"], ["capabilities.drop", "[ALL]"], ["seccompProfile.type", "RuntimeDefault"]])],
        }),
        ev({
          id: "tq12", at: 300100, src: RS_CTRL, dst: API, layer: "control", size: "1.8 KB", title: "Pod 获准创建", path: ["kcm", "api"],
          says: "ReplicaSet Controller 按新模板创建 3 个 Pod，这次三个都通过了准入检查。",
          info: "POST …/namespaces/team-a/pods × 3 · 201 Created",
          res: { "team-rs2": rs2("3 个 Pod", "creating"), "team-rs": rs("0 个 Pod · 已缩容"), "team-deploy": deploy("3 个副本") },
          pods: { node1: ["other", "starting", "starting"], node2: ["other", "starting"] },
          decoded: [sec("准入检查", [["LimitRanger", "已填入默认值"], ["PodSecurity", "restricted ✓", true], ["ResourceQuota", "已用 3 个 Pod，配额为 5 个 · 已用 CPU 300m，配额为 2 核"]])],
        }),
      ],
    },
    {
      title: "计入配额",
      subtitle: "每个 Pod 都占用一部分额度",
      body: "跟着其中一个 Pod 走一遍准入流程。LimitRanger 已为它填入 100m CPU 和 128Mi 内存。验证准入阶段，ResourceQuota 插件把这些请求量加到 Namespace 已用量上，与配额上限逐项比较。没有超额，它就先把新总量写入配额状态，再保存 Pod。更新使用配额对象的 resourceVersion，避免两个同时创建的 Pod 重复占用同一份余额。如果配额限制了 requests.cpu，缺少 CPU 请求量的 Pod 会被拒绝。团队之所以能省略这个字段，是因为 LimitRange 帮它填了默认值。",
      facts: [
        ["这个 Pod", "cpu 100m · memory 128Mi · pods 1"],
        ["计入以后", "cpu 300m/2 · memory 384Mi/4Gi · pods 3/5"],
        ["更新时机", "准入过程中，保存 Pod 之前"],
        ["没写请求量时", "若配额限制 requests.cpu 且没有默认值，会被拒绝"],
      ],
      view: "admission",
      focus: ["g.mutate", "g.schema", "g.validate", "g.etcd"],
      events: [
        ev({
          id: "tq14", at: 300101, src: SCHEMA, dst: VALIDATE, layer: "api", size: " - ", title: "检查配额", path: ["g.schema", "g.validate"],
          says: "ResourceQuota 把这个 Pod 的请求量加到 Namespace 总量上，再和上限比较。",
          info: "ResourceQuota team-a: pods 2+1 ≤ 5 · requests.cpu 200m+100m ≤ 2",
          decoded: [sec("规则求值", [["pods", "2 + 1 = 3 ≤ 5 ✓", true], ["requests.cpu", "200m + 100m = 300m ≤ 2 ✓"], ["requests.memory", "256Mi + 128Mi = 384Mi ≤ 4Gi ✓"]])],
        }),
        ev({
          id: "tq15", at: 300102, src: VALIDATE, dst: ETCD, layer: "state", size: "0.4 KB", title: "先扣额度，再保存", path: ["g.validate", "g.etcd"],
          says: "先把更新后的总量写入配额状态，再保存 Pod。",
          info: "PUT /registry/resourcequotas/team-a/team-a · 然后写入 /registry/pods/team-a/app-58c7…",
          res: { "team-quota": quota("Pod 3/5 · CPU 300m/2") },
          decoded: [sec("顺序", [["1", "比对配额的 resourceVersion 后更新 status.used", true], ["2", "写入 Pod 对象"], ["出现冲突时", "另一个 Pod 先占用了配额 · 重新计算后重试"]])],
          note: "后台的 ResourceQuota Controller 会根据实际对象重新计算用量。如果 Pod 被删除，或扣完额度后写入 Pod 失败，计数也能得到纠正。",
        }),
      ],
    },
    {
      title: "超出配额",
      subtitle: "只准五个，却要创建第六个",
      body: "三个 Pod 都启动了。之后团队把 app 扩到六个副本。再增加两个仍符合要求，配额用到了 5/5。轮到第六个，ResourceQuota 插件返回 403，提示 exceeded quota。和 Pod 安全检查失败时一样，收到错误的是 ReplicaSet Controller。ReplicaSet 上出现 FailedCreate 事件，Deployment 上出现 ReplicaFailure 条件，副本数停在 5/6。要等有人提高配额、释放额度或缩小目标副本数，情况才会改变。",
      facts: [
        ["扩容", "3 → 6"],
        ["获准", "第 4、5 个 Pod · 配额用到 5/5"],
        ["第 6 个 Pod", `403 · ${QUOTA_ERROR}`],
        ["Deployment", "5/6 · ReplicaFailure"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "team-quota", "team-deploy", "team-rs2"],
      events: [
        ev({
          id: "tq13", at: 306000, src: "kubelet · node-1", dst: API, layer: "api", size: "1.3 KB", title: "开始运行", path: ["node1", "api"],
          says: "Pod 分别在 node-1 和 node-2 上启动。",
          info: "app-58c7…  3/3 Ready",
          res: { "team-rs2": rs2("3 个 Pod", "active") },
          pods: { node1: ["other", "v2", "v2"], node2: ["other", "v2"] },
          decoded: [sec("就绪情况", [["Pod", "3 个全部就绪", true], ["每个 Pod", "请求 100m CPU、128Mi 内存，来自 LimitRange"]])],
        }),
        ev({
          id: "tq16", at: 900000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "扩到六个副本", path: ["you", "api"],
          says: "团队把 app 扩到六个副本。",
          info: "kubectl -n team-a scale deployment app --replicas=6",
          res: { "team-deploy": deploy("6 个副本") },
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 6", true], ["剩余配额", "2 个 Pod"]])],
        }),
        ev({
          id: "tq17", at: 900200, src: RS_CTRL, dst: API, layer: "control", size: "1.8 KB", title: "还能放两个", path: ["kcm", "api"],
          says: "第 4、5 个 Pod 通过准入，额度刚好用完。",
          info: "POST …/pods × 2 · 201 Created",
          res: { "team-quota": quota("Pod 5/5 · CPU 500m/2") },
          pods: { node1: ["other", "v2", "v2", "starting"], node2: ["other", "v2", "starting"] },
          decoded: [sec("配额", [["pods", "从 3 个增到 5 个，上限 5 个", true], ["requests.cpu", "已用 500m，上限 2 核"], ["requests.memory", "已用 640Mi，上限 4Gi"]])],
        }),
        ev({
          id: "tq18", at: 900300, src: API, dst: RS_CTRL, layer: "drop", size: "0.7 KB", title: "超出配额", path: ["api", "kcm"],
          says: "第 6 个 Pod 会让 Namespace 超过 Pod 数量上限，因此被拒绝。",
          info: `pods "app-58c7…-" is forbidden: ${QUOTA_ERROR}`,
          res: { "team-rs2": rs2("5/6 · FailedCreate"), "team-deploy": deploy("5/6 · ReplicaFailure") },
          decoded: [
            sec("响应", [["状态码", "403", true], ["message", `pods "app-58c7…-" is forbidden: ${QUOTA_ERROR}`]]),
            sec("Deployment app", [["conditions[ReplicaFailure]", "True · FailedCreate", true], ["availableReplicas", "6 个中有 5 个可用"], ["解决办法", "提高配额，或缩减副本数"]]),
          ],
          note: "Pod 安全检查只判断合规性，配额检查还要记账。先执行安全检查很重要，这样提前被拒绝的 Pod 就不会占用配额。",
        }),
        ev({
          id: "tq19", at: 905000, src: "kubelet · node-2", dst: API, layer: "api", size: "1.3 KB", title: "五个 Pod 在运行", path: ["node2", "api"],
          says: "获准的五个 Pod 正常运行。只要条件不变，第六个的创建请求就会继续失败。",
          info: "app  5/6 Ready",
          pods: { node1: ["other", "v2", "v2", "v2"], node2: ["other", "v2", "v2"] },
          decoded: [sec("在 team-a 中", [["Pod", "5 个 · 已达到配额上限", true], ["对应的 ReplicaSet", "退避后重试"]])],
        }),
      ],
    },
    {
      title: "完整的租户隔离",
      subtitle: "Namespace 能隔离什么",
      body: "要把 Namespace 用作租户边界，还要在这三项机制之外加上两项。用 RBAC 限制团队 A 只操作 team-a 的资源，再用 NetworkPolicy 限定 Pod 可以与谁通信。这五项机制限制的是 API 操作和网络通信。各租户的 Pod 仍共享 Node、内核和 Control Plane。需要更强的隔离时，可以为每个租户分配单独的节点池，甚至独立的集群。前面三种准入机制都是 API Server 内置的，能表达的规则范围固定。需要自定义检查时，可以使用 Kyverno。",
      facts: [
        ["Namespace 内", "LimitRange · ResourceQuota · Pod 安全准入 · RBAC · NetworkPolicy"],
        ["仍然共享", "Node、内核和 Control Plane"],
        ["加强隔离", "先为租户独立分配节点池，再考虑独立集群"],
        ["内置规则与 Kyverno", "内置检查范围固定 · Kyverno 支持自定义策略"],
      ],
      view: "cluster",
      focus: ["you", "api", "team-quota", "team-limits", "team-deploy"],
      events: [
        ev({
          id: "tq20", at: 960000, src: "kubectl", dst: API, layer: "api", size: "0.8 KB", title: "补齐租户边界", path: ["you", "api"],
          says: "再加上 RoleBinding 和 NetworkPolicy，限定操作权限和通信范围。",
          info: "POST …/namespaces/team-a/rolebindings · …/networkpolicies",
          decoded: [
            sec("RoleBinding team-a-edit", [["subjects", "用户组 team-a"], ["roleRef", "ClusterRole edit · 仅在 team-a 中生效", true]]),
            sec("NetworkPolicy default-deny", [["podSelector", "{} · team-a 中的每个 Pod"], ["policyTypes", "Ingress"], ["影响", "在其他规则明确允许之前，入站流量都到不了 team-a 的 Pod"]]),
            sec("API Server 的执行顺序", [["变更准入", "先执行 LimitRanger，再调用 Kyverno 等 Webhook"], ["验证准入", "PodSecurity、ResourceQuota，然后是 Webhook"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "Namespace、配额和默认值", layer: "api", start: 0, duration: 800 },
    { value: "t2", label: "Deployment 带警告保存", layer: "api", start: 60000, duration: 6 },
    { value: "t3", label: "Pod 全部被拒", layer: "drop", start: 60500, duration: 239500 },
    { value: "t4", label: "修复后 3 个 Pod 获准并就绪", layer: "node", start: 300000, duration: 6000 },
    { value: "t5", label: "扩到 6 个，5 个运行，1 个被拒", layer: "drop", start: 900000, duration: 5000 },
  ],
  timingNote: "时间来自一次示例运行。准入本身只需要微秒到毫秒，较长的间隔主要是人发现问题和修改配置所用的时间。",
  summary: {
    title: "三个插件，按顺序检查",
    body: "API Server 内置的准入插件按顺序检查 Pod。先在变更准入阶段由 LimitRanger 补全默认值，再在验证准入阶段依次检查 Pod 安全要求和资源配额。Pod 安全准入只对 Pod 强制执行，所以有问题的 Deployment 可能带着警告保存，直到 ReplicaSet Controller 请求创建 Pod 时才失败。配额则在保存 Pod 之前就会扣除。这两类拒绝都会在 ReplicaSet 上留下 FailedCreate 事件。一直看不到新 Pod 时，就从那里查起。",
    facts: [
      ["默认值", "LimitRanger · 变更准入阶段"],
      ["拒绝请求", "先 PodSecurity，再 ResourceQuota · 验证准入阶段"],
      ["排查入口", "kubectl describe rs · 查看 FailedCreate"],
      ["下一课", "用 Falco 发现运行时异常"],
    ],
  },
}
