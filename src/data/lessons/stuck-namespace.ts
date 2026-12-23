import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const NSC = "namespace controller"
const GC = "garbage collector"
const PVCP = "pvc-protection controller"
const K2 = "kubelet · node-2"
const NS = "preview-42"
const FIN = "db.example.com/drop-database"
const MIN = 60_000

const ns = (sub: string, state?: Resource["state"]): Resource => ({ kind: "namespace", name: `Namespace ${NS}`, sub, state })
const db = (sub: string, state?: Resource["state"]): Resource => ({ kind: "database", name: "Database preview-db", sub, state })
const dep = (sub: string, state?: Resource["state"]): Resource => ({ kind: "deployment", name: "Deployment web", sub, state })
const rs = (sub: string, state?: Resource["state"]): Resource => ({ kind: "replicaset", name: "ReplicaSet web-…", sub, state })
const svc = (sub: string, state?: Resource["state"]): Resource => ({ kind: "service", name: "Service web", sub, state })
const pvc = (sub: string, state?: Resource["state"]): Resource => ({ kind: "pvc", name: "PVC data", sub, state })

export const stuckNamespace: Lesson = {
  id: "stuck-namespace",
  lang: "zh-CN",
  title: "为什么命名空间删不掉？",
  subtitle: "终结器和命名空间控制器",
  category: "control",
  seo: {
    title: "Kubernetes 命名空间一直处于 Terminating 怎么办",
    description: "删除命名空间时，哪些对象会被清空，哪些会被终结器拦住？通过状态条件定位阻塞删除的资源，安全处理卡在 Terminating 的命名空间。",
  },
  actors: ["you", "cp", "node1", "node2", "ns-preview", "web-deploy", "web-rs", "web-svc", "uploads-pvc", "preview-db"],
  pods: { node1: ["other", "other"], node2: ["other", "v1"] },
  res: {
    "ns-preview": ns("Active"),
    "web-deploy": dep("1 个副本"),
    "web-rs": rs("1 个 Pod"),
    "web-svc": svc("10.96.44.7:80"),
    "uploads-pvc": pvc("1Gi · Bound"),
    "preview-db": db("Ready · 位于 db.internal"),
  },
  lanes: {
    kubectl: "you",
    [API]: "API server", etcd: "etcd",
    [NSC]: "controller manager", [GC]: "controller manager", [PVCP]: "controller manager",
    [K2]: "node-2",
  },
  overview: {
    body: "一个预览环境单独放在 preview-42 命名空间里，包含 web 应用的 Deployment、一个 Service、一个卷和一个 Database 自定义资源。运维程序 db-operator 会根据这个 Database 在集群外的服务器上创建真实数据库。你删除命名空间，kubectl 打印出已经删除的消息，随后却停在那里。十分钟后，kubectl get namespace 仍显示 Terminating。我们看看删除命名空间到底触发了什么，为什么大部分对象立即消失，有些却要等，以及如何找到那个永远等不完的对象，清理干净所有资源。",
    facts: [
      ["命名空间", `${NS} · web、Service、PVC、Database`],
      ["管理程序", "db-operator · 上周已卸载"],
      ["现象", "一直处于 Terminating"],
      ["原因", `一个终结器 ${FIN}`],
    ],
  },
  steps: [
    {
      title: "删除是一项请求",
      subtitle: "先标上时间戳",
      body: "kubectl delete namespace preview-42 向 API 服务器发送一条 DELETE 请求。命名空间仍然存在，因为它的 spec 中有一个名为 kubernetes 的终结器。只要终结器列表还没清空，对象就不能彻底删除。API 服务器先设置 metadata.deletionTimestamp，把阶段改为 Terminating 并保存。从此该命名空间不再接受新对象。kubectl 收到处于 Terminating 的命名空间，打印出已删除的消息，随后等待它真正消失。",
      facts: [
        ["请求", `DELETE /api/v1/namespaces/${NS}`],
        ["保存的状态", "设置 deletionTimestamp · 阶段为 Terminating"],
        ["阻止删除的字段", "spec.finalizers: [kubernetes]"],
        ["kubectl", "默认等到对象真正消失才返回"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd", "ns-preview"],
      events: [
        ev({
          id: "sn1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "删除命名空间", path: ["you", "api"],
          says: "你提交删除命名空间的请求。",
          info: `kubectl delete namespace ${NS}  →  DELETE /api/v1/namespaces/${NS}`,
          decoded: [sec("HTTP/2 请求", [["请求方法", "DELETE"], ["路径", `/api/v1/namespaces/${NS}`], ["propagationPolicy", "Background · 默认值"]])],
        }),
        ev({
          id: "sn2", at: 4, src: API, dst: "etcd", layer: "state", size: "0.9 KB", title: "先标记待删除", path: ["api", "etcd"],
          says: "命名空间有终结器，API 服务器先给它打上删除标记。",
          info: `Txn put /registry/namespaces/${NS}`,
          res: { "ns-preview": ns("Terminating", "terminating") },
          decoded: [
            sec(`命名空间 ${NS}`, [["metadata.deletionTimestamp", "10:00:00", true], ["status.phase", "Active → Terminating", true], ["spec.finalizers", "[kubernetes]"]]),
            sec("规则", [["终结器列表非空", "对象仍保留，带有 deletionTimestamp"], ["终结器列表为空", "由 API 服务器移除对象"], ["谁来清空列表", "谁添加的终结器，就由谁在完成工作后将它移除"]]),
          ],
        }),
        ev({
          id: "sn3", at: 8, src: API, dst: "kubectl", layer: "api", size: "0.8 KB", title: "kubectl 显示已删除", path: ["api", "you"],
          says: "kubectl 打印出命名空间已删除的消息，随后开始等待。",
          info: `200 OK · namespace "${NS}" deleted`,
          decoded: [sec("响应", [["状态", "200 OK · 返回处于 Terminating 状态的对象"], ["kubectl 输出", `namespace "${NS}" deleted`], ["接下来", "监听命名空间，直到它消失 · 默认 --wait=true"]])],
          note: "请求一被接受，kubectl 就会打印这条消息。对于带终结器的对象，从接受请求到对象真正消失，中间可能隔很久。",
        }),
      ],
    },
    {
      title: "清空命名空间",
      subtitle: "控制器逐类删除资源",
      body: "kubernetes 终结器由命名空间控制器管理。这个控制器是 kube-controller-manager 里的一个调谐循环。它通过 watch 发现处于 Terminating 的命名空间，先向 API 服务器查询所有属于命名空间的资源类型，包括内置资源和自定义资源。接着逐类删除 preview-42 中的所有对象，包括 Deployment、ReplicaSet、Pod、Service、EndpointSlice、PVC、ConfigMap、ServiceAccount 和 Database。只有每一类都查不到剩余对象，它才会移除命名空间上的终结器。垃圾回收器也参与其中。它发现 Deployment 消失，就会清理该 Deployment 拥有的对象，命名空间控制器本来也打算删除它们。",
      facts: [
        ["控制器", "kube-controller-manager 中的命名空间控制器"],
        ["先做", "资源发现 · 包括命名空间内的自定义资源类型"],
        ["再做", "在该命名空间内按资源类型批量删除"],
        ["同时参与", "垃圾回收器 · 根据 ownerReferences 查找从属对象"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "ns-preview", "web-deploy", "web-rs", "web-svc", "uploads-pvc", "preview-db"],
      events: [
        ev({
          id: "sn4", at: 30, src: API, dst: NSC, layer: "control", size: "0.9 KB", title: "监听到 Terminating", path: ["api", "kcm"],
          says: "命名空间控制器通过 watch 收到更新，命名空间已经有了 deletionTimestamp。",
          info: `WATCH MODIFIED Namespace ${NS}`,
          decoded: [sec("可以看到的内容", [["deletionTimestamp", "已设置", true], ["spec.finalizers", "[kubernetes] · 由它自己负责"], ["职责", "清空命名空间，然后移除这个终结器"]])],
        }),
        ev({
          id: "sn5", at: 60, src: NSC, dst: API, layer: "api", size: "38 KB", title: "有哪些资源类型", path: ["kcm", "api"],
          says: "控制器查询 API 服务器支持的所有命名空间级资源类型，包括自定义资源。",
          info: "GET /api · GET /apis（资源发现）",
          decoded: [
            sec("资源发现", [["内置资源", "pods、services、deployments、replicasets、persistentvolumeclaims、configmaps 等，共 40 种"], ["自定义资源", "databases.db.example.com · 来自仍在集群中的 CRD", true], ["保留的内容", "有命名空间且允许删除的资源"]]),
            sec("无法读取某个 API 组时", [["例如", "metrics.k8s.io，此时 metrics-server 不可用"], ["状况", "NamespaceDeletionDiscoveryFailure"], ["结果", "控制器无法确认命名空间已清空，因此无法完成删除"]]),
          ],
        }),
        ev({
          id: "sn6", at: 120, src: NSC, dst: API, layer: "api", size: "4.2 KB", title: "逐类删除", path: ["kcm", "api"],
          says: "控制器按类型发出批量删除请求，清理这个命名空间中的对象。",
          info: `DELETE /apis/apps/v1/namespaces/${NS}/deployments · …/replicasets · /api/v1/…/pods · … · /apis/db.example.com/v1/…/databases`,
          res: {
            "web-deploy": dep("删除中", "terminating"),
            "web-rs": rs("删除中", "terminating"),
            "web-svc": svc("删除中", "terminating"),
            "uploads-pvc": pvc("删除中", "terminating"),
            "preview-db": db("删除中", "terminating"),
          },
          decoded: [
            sec("每种资源各发一次 DeleteCollection 请求", [["deployments · replicasets · pods", "3 个对象"], ["services · endpointslices", "2"], ["persistentvolumeclaims", "1"], ["configmaps · serviceaccounts", "kube-root-ca.crt · default"], ["databases.db.example.com", "1", true]]),
            sec("每个对象", [["没有终结器时", "立即删除"], ["finalizers", "标上 deletionTimestamp，暂时保留"]]),
          ],
        }),
        ev({
          id: "sn7", at: 140, src: GC, dst: API, layer: "control", size: "0.6 KB", title: "清理从属对象", path: ["kcm", "api"],
          says: "垃圾回收器发现 Deployment 被删除，开始清理它拥有的对象。",
          info: `DELETE replicaset web-… · ownerReferences → Deployment web`,
          decoded: [sec("垃圾回收器", [["沿着什么关系查找", "沿 metadata.ownerReferences 从从属对象找到属主"], ["属主已删除", "Deployment web → 它的 ReplicaSet → 对应的 Pod"], ["本例中", "两边同时清理相同对象 · 先到的删除成功，后到的收到 404"]])],
          note: "单独执行 kubectl delete deployment 时也是这样清理的。如果加上 --cascade=foreground，Deployment 会带上 foregroundDeletion 终结器，等从属对象全部删除后才消失。",
        }),
      ],
    },
    {
      title: "哪些对象需要等",
      subtitle: "普通对象立即删除，Pod 和 PVC 要等",
      body: "没有终结器的 Deployment、ReplicaSet 和 Service 立即消失。再看两个需要等待的对象。Pod 有终止宽限期，node-2 上的 kubelet 先给容器发送 SIGTERM，等进程退出后才彻底删除 Pod。PVC 带着 kubernetes.io/pvc-protection 终结器，避免 Pod 还在使用卷时卷就被删除。pvc-protection 控制器看到 Pod 已经消失，移除终结器。随后 PVC 被删除，本例的磁盘也按回收策略一同删除。每个终结器都对应一项要由控制器在删除前完成的工作。",
      facts: [
        ["立即删除", "Deployment · ReplicaSet · Service"],
        ["Pod", "宽限期最长 30 秒 · 由 kubelet 完成删除"],
        ["PVC", "kubernetes.io/pvc-protection · 等到没有 Pod 再使用"],
        ["一般规则", "负责终结器的控制器完成工作后将它移除"],
      ],
      view: "cluster",
      focus: ["api", "etcd", "kcm", "node2", "web-deploy", "web-rs", "web-svc", "uploads-pvc"],
      events: [
        ev({
          id: "sn8", at: 200, src: API, dst: "etcd", layer: "state", size: "0.4 KB", title: "无需等待", path: ["api", "etcd"],
          says: "Deployment、ReplicaSet 和 Service 都没有终结器，直接删除。",
          info: `Txn delete /registry/deployments/${NS}/web · …/replicasets/… · …/services/specs/${NS}/web`,
          res: { "web-deploy": null, "web-rs": null, "web-svc": null },
          decoded: [sec("已移除", [["Deployment web", "metadata.finalizers · 无", true], ["ReplicaSet web-…", "无"], ["Service web", "无"]])],
        }),
        ev({
          id: "sn9", at: 240, src: API, dst: K2, layer: "control", size: "3.1 KB", title: "停止 Pod", path: ["api", "node2"],
          says: "Pod 有终止宽限期。node-2 上的 kubelet 看到 deletionTimestamp，开始停止容器。",
          info: "WATCH MODIFIED Pod web-… · deletionGracePeriodSeconds 30",
          pods: { node2: ["other", "terminating"] },
          decoded: [sec("Pod", [["deletionTimestamp", "当前时间 + 30 秒", true], ["kubelet", "向容器发送 SIGTERM，宽限期结束仍未退出就发 SIGKILL"], ["存储卷", "data 卷仍处于挂载状态"]])],
        }),
        ev({
          id: "sn10", at: 3300, src: K2, dst: API, layer: "api", size: "0.3 KB", title: "Pod 已删除", path: ["node2", "api"],
          says: "容器在 3 秒后退出。kubelet 卸载卷，彻底删除 Pod。",
          info: "DELETE /api/v1/namespaces/preview-42/pods/web-…  gracePeriodSeconds=0",
          pods: { node2: ["other"] },
          decoded: [sec("kubelet", [["容器", "收到 SIGTERM 后 3.0 秒以退出码 0 结束"], ["卷 data", "已从 node-2 卸载", true], ["接下来", "最终删除，宽限期已用完"]])],
        }),
        ev({
          id: "sn11", at: 3400, src: PVCP, dst: API, layer: "api", size: "0.5 KB", title: "解除 PVC 保护", path: ["kcm", "api"],
          says: "已经没有 Pod 使用这个 PVC。pvc-protection 控制器移除终结器，PVC 随即被删除。",
          info: "PATCH /api/v1/namespaces/preview-42/persistentvolumeclaims/data · finalizers [] ",
          res: { "uploads-pvc": null },
          decoded: [
            sec("PVC data", [["finalizers", "[kubernetes.io/pvc-protection] → []", true], ["使用它的 Pod", "最近一次检查时已经没有 Pod 使用"], ["接下来", "由 API 服务器移除"]]),
            sec("对应的存储卷", [["PV pvc-8c1f…", "reclaimPolicy 为 Delete · 云盘一并删除"], ["PV 自身的终结器", "kubernetes.io/pv-protection，原理相同"]]),
          ],
        }),
      ],
    },
    {
      title: "还剩一个对象",
      subtitle: "没人来移除它的终结器",
      body: "Database 还在。它和其他对象一样收到了 deletionTimestamp，却还带着 db-operator 添加的终结器 db.example.com/drop-database。它要求先删除 db.internal 上的真实数据库，才能放行这个对象。偏偏 db-operator 上周就卸载了，它的 Deployment 已经消失，CRD 却保留着。集群里不再有控制器会移除这个终结器。命名空间控制器再次列出资源，发现还有一个对象，就把情况写进命名空间状态，稍后再试。你电脑上的 kubectl delete 此时还在等待。",
      facts: [
        ["剩余对象", "databases.db.example.com/preview-db"],
        ["终结器", FIN],
        ["负责的控制器", "db-operator · 已卸载，保留了 CRD"],
        ["命名空间", "Terminating · 逐渐延长重试间隔"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "ns-preview", "preview-db"],
      events: [
        ev({
          id: "sn12", at: 3500, src: NSC, dst: API, layer: "api", size: "1.2 KB", title: "还剩什么", path: ["kcm", "api"],
          says: "命名空间控制器再次逐类查询，发现还剩一个带终结器的 Database。",
          info: `GET /apis/db.example.com/v1/namespaces/${NS}/databases`,
          res: { "preview-db": db("Terminating · 有终结器") },
          decoded: [
            sec("Database preview-db", [["metadata.deletionTimestamp", "10:00:00"], ["metadata.finalizers", `[${FIN}]`, true], ["状态", "Ready · 上次由 Operator 写入，距今一周"]]),
            sec("谁负责移除它", [["db-operator", "Deployment 已随 Helm 发布实例一同删除 · 0 个 Pod"], ["对应的 CRD", "保留 · Helm 卸载时不会删除 CRD"]]),
          ],
        }),
        ev({
          id: "sn13", at: 3600, src: NSC, dst: API, layer: "api", size: "1.0 KB", title: "记下原因", path: ["kcm", "api"],
          says: "控制器把剩余对象和阻塞原因写入命名空间状态，随后等待并重试。",
          info: `PUT /api/v1/namespaces/${NS}/status`,
          res: { "ns-preview": ns("Terminating · 剩 1 个", "terminating") },
          decoded: [
            sec("status.conditions", [["NamespaceContentRemaining", "True · Some resources are remaining: databases.db.example.com has 1 resource instances", true], ["NamespaceFinalizersRemaining", `True · Some content in the namespace has finalizers remaining: ${FIN} in 1 resource instances`, true], ["NamespaceDeletionDiscoveryFailure", "False · 已成功发现所有资源"]]),
            sec("接下来", [["重新入队", "每次等待更久"], ["spec.finalizers", "[kubernetes] · 仍然保留"]]),
          ],
        }),
        ev({
          id: "sn14", at: 10 * MIN, src: NSC, dst: API, layer: "api", size: "1.2 KB", title: "十分钟后", path: ["kcm", "api"],
          says: "十分钟后结果还是一样。只要没人处理，等上一年也不会变。",
          info: `GET …/databases → 1 个对象 · preview-db`,
          decoded: [sec("状态仍未改变", [["Database preview-db", "Terminating"], ["命名空间", "Terminating"], ["kubectl delete", "仍在等待，或早已被手动中断"]])],
        }),
      ],
    },
    {
      title: "读命名空间的状态",
      subtitle: "它已经写明了原因",
      body: "先看命名空间自己的状态。用 kubectl get namespace -o yaml 查看控制器写入的条件，找出剩下的资源类型和阻止删除的终结器。再去定位具体对象。kubectl get all 不会列出全部自定义资源，因此要查询每一种支持列表操作的命名空间级资源。这样就能找到 preview-db，看到它的 deletionTimestamp 和终结器。最后要确认最关键的一点，管理这个终结器的控制器是否还在运行？本例中它早就不在了。",
      facts: [
        ["1", `kubectl get namespace ${NS} -o yaml · 查看 status.conditions`],
        ["2", "kubectl api-resources --verbs=list --namespaced -o name"],
        ["3", "kubectl get <each> -n preview-42 · 找到 preview-db"],
        ["4", "控制器还在运行吗？db-operator 已卸载"],
      ],
      view: "cluster",
      focus: ["you", "api", "ns-preview", "preview-db"],
      events: [
        ev({
          id: "sn15", at: 12 * MIN, src: "kubectl", dst: API, layer: "api", size: "1.4 KB", title: "查看状态条件", path: ["you", "api"],
          says: "你读取命名空间，状态条件列出了剩余资源的类型和阻止删除的终结器。",
          info: `kubectl get namespace ${NS} -o yaml`,
          decoded: [sec("状态", [["phase", "Terminating"], ["NamespaceContentRemaining", "databases.db.example.com has 1 resource instances", true], ["NamespaceFinalizersRemaining", `${FIN} in 1 resource instances`, true]])],
        }),
        ev({
          id: "sn16", at: 12 * MIN + 2000, src: "kubectl", dst: API, layer: "api", size: "2.6 KB", title: "找出具体对象", path: ["you", "api"],
          says: "你逐类列出命名空间里的资源，找到了带终结器的 Database。",
          info: `kubectl api-resources --verbs=list --namespaced -o name | xargs -n 1 kubectl get -n ${NS} --ignore-not-found`,
          decoded: [
            sec("找到的资源", [["databases.db.example.com/preview-db", "deletionTimestamp 10:00:00", true], ["finalizers", `[${FIN}]`]]),
            sec("为什么不用 kubectl get all", [["all 所含资源", "少数几种内置资源"], ["自定义资源", "不包含自定义资源"]]),
          ],
        }),
        ev({
          id: "sn17", at: 12 * MIN + 4000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "谁负责这个终结器", path: ["you", "api"],
          says: "你去查找对应的 Operator，发现它已经不在了。",
          info: "kubectl get deployments -A -l app.kubernetes.io/name=db-operator  →  No resources found",
          decoded: [sec("结果", [["db-operator", "集群中没有任何实例在运行", true], ["结果", "没有控制器会自动移除这个终结器"], ["实际的数据库", "已在 db.internal 核实，preview_42 已被夜间清理任务删除"]])],
        }),
      ],
    },
    {
      title: "如何解除阻塞",
      subtitle: "处理卡住的资源对象",
      body: "有两种可靠的处理办法。优先重新安装 Operator，让它完成自己的清理工作，删除真实数据库，再移除终结器。如果已经确认终结器负责的工作全部完成，比如这里 db.internal 上的数据库已经删除，也可以手动移除 Database 对象上的这个终结器。此时 Database 已有 deletionTimestamp，又没有剩余终结器，API 服务器就会删除它。命名空间控制器下次检查发现里面已经空了，就通过命名空间的 finalize 子资源移除自己的 kubernetes 终结器，命名空间随之消失。不要手动清空命名空间自身的终结器。那样做可能把 Database 留在 etcd 里，日后有人再创建名为 preview-42 的命名空间时，它又会出现。",
      facts: [
        ["首选", "重新安装 Operator，让它完成清理"],
        ["另一种方式", "确认清理完成后，移除 Database 上对应的终结器"],
        ["随后", "命名空间控制器自动完成删除"],
        ["避免", "对命名空间 PUT /finalize 并传入空列表 · 可能在 etcd 遗留对象"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd", "kcm", "ns-preview", "preview-db"],
      events: [
        ev({
          id: "sn18", at: 14 * MIN, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "移除终结器", path: ["you", "api"],
          says: "你已确认真实数据库被删除，于是手动移除 Database 对象上的终结器。",
          info: `kubectl patch database preview-db -n ${NS} --type=merge -p '{"metadata":{"finalizers":null}}'`,
          decoded: [sec("合并补丁", [["metadata.finalizers", `[${FIN}] → null`, true], ["允许操作的对象", "正在删除的对象 · 只能移除终结器，不能再新增"], ["首先", "先确认终结器所保护的工作已经完成 · 本例要查 db.internal 上的数据库"]])],
        }),
        ev({
          id: "sn19", at: 14 * MIN + 5, src: API, dst: "etcd", layer: "state", size: "0.3 KB", title: "现在可以删除了", path: ["api", "etcd"],
          says: "Database 已标记删除，终结器列表也已清空，API 服务器将它删除。",
          info: `Txn delete /registry/db.example.com/databases/${NS}/preview-db`,
          res: { "preview-db": null },
          decoded: [sec("Database preview-db", [["deletionTimestamp", "已设置"], ["finalizers", "[]"], ["结果", "已移除", true]])],
        }),
        ev({
          id: "sn20", at: 14 * MIN + 2000, src: NSC, dst: API, layer: "api", size: "0.5 KB", title: "已清空，执行收尾", path: ["kcm", "api"],
          says: "命名空间控制器再次检查，发现没有剩余对象，移除自己管理的终结器。",
          info: `PUT /api/v1/namespaces/${NS}/finalize · spec.finalizers []`,
          res: { "ns-preview": null },
          decoded: [
            sec("命名空间控制器", [["每种资源", "已列出 · 0 个对象"], ["spec.finalizers", "[kubernetes] → []", true], ["接下来", "API 服务器移除命名空间"]]),
            sec("为什么不建议跳过清理", [["如果提前手动提交相同的 PUT 请求", "命名空间里还有对象时就把它删掉"], ["残留的对象", "继续留在 etcd 中，外部看不到"], ["新建同名命名空间 preview-42", "那些对象会重新出现"]]),
          ],
        }),
        ev({
          id: "sn21", at: 14 * MIN + 2100, src: API, dst: "kubectl", layer: "api", size: "0.2 KB", title: "真正删除", path: ["api", "you"],
          says: "命名空间消失了。kubectl get namespace 也不再列出它。",
          info: `WATCH DELETED Namespace ${NS}  ·  kubectl get ns ${NS} → NotFound`,
          decoded: [sec("从请求删除到彻底消失", [["发起删除", "10:00:00"], ["彻底删除", "10:14:02", true], ["延迟原因", "一个终结器，负责它的控制器已经不在了"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "接受删除请求", layer: "api", start: 0, duration: 8 },
    { value: "t2", label: "无终结器的对象消失", layer: "control", start: 30, duration: 170 },
    { value: "t3", label: "等待 Pod 退出，再删除 PVC", layer: "node", start: 240, duration: 3160 },
    { value: "t4", label: "卡在 Database 的终结器上", layer: "drop", start: 3500, duration: 14 * MIN - 3500 },
  ],
  timingNote: "时间来自一次示例运行。最后一段等待不会自行结束，必须有人完成清理并移除那个终结器。",
  summary: {
    title: "删除是一个过程",
    body: "删除带终结器的对象时，API 服务器先做标记。每个终结器都代表控制器要先完成的一项工作，最后一个终结器移除后，对象才真正消失。命名空间就是典型例子。命名空间控制器负责删除其中各类对象，并等它们各自的终结器清空。命名空间一直处于 Terminating 时，先读状态条件，里面常会写明是哪类资源、哪个终结器还在等待。找到对应的对象，恢复负责它的控制器，或者在确认清理工作已完成后移除该对象上的终结器。不要为了让命名空间消失就强行清空它自己的终结器。",
    facts: [
      ["规则", "已有 deletionTimestamp，仍有终结器就保留，清空后删除"],
      ["命名空间", "其终结器要等内部对象全部清理完"],
      ["排查", "先看 status.conditions，再逐类列出命名空间资源"],
      ["下一课", "控制器的调谐循环"],
    ],
  },
}
