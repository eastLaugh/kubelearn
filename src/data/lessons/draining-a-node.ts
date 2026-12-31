import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const KCM = "kube-controller-manager"
const K1 = "kubelet · node-1"
const K2 = "kubelet · node-2"
const FIRST = "web-…-x2kqp"
const SECOND = "web-…-p8m4z"
const NEW1 = "web-…-h7c2d"
const NEW2 = "web-…-m3w9f"
const BLOCKED = "Cannot evict pod as it would violate the pod's disruption budget."

const pdb = (healthy: number, allowed: number, state?: Resource["state"]): Resource => ({
  kind: "pdb", name: "PDB web-pdb", sub: `${healthy} 个健康 · 允许中断 ${allowed} 个`, state,
})
const rs = (sub: string): Resource => ({ kind: "replicaset", name: "ReplicaSet …d8b4", sub })

export const drainingANode: Lesson = {
  id: "draining-a-node",
  lang: "zh-CN",
  title: "排空 Node",
  subtitle: "禁止调度、驱逐与 PodDisruptionBudget",
  category: "control",
  seo: {
    title: "kubectl drain 与 PodDisruptionBudget",
    description: "看看 kubectl drain 如何禁止新 Pod 调度到 Node，通过驱逐 API 逐个迁出 Pod，在中断预算不足时等待，最后只留下 DaemonSet。",
  },
  actors: ["you", "cp", "node1", "node2", "web-rs", "web-pdb"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: { "web-rs": rs("3 个 Pod") },
  lanes: {
    kubectl: "you",
    [API]: "control plane", [SCHED]: "control plane", [KCM]: "control plane",
    [K1]: "node-1", [K2]: "node-2",
  },
  overview: {
    body: "node-2 要更新内核。重启之前，得让它上面的应用 Pod 在其他 Node 补齐，同时保证 web 有足够的副本提供服务。kubectl drain 先把 Node 标为不可调度，阻止新 Pod 进来，再通过驱逐 API 逐个请求驱逐。每次驱逐都要检查 web 的 Pod 中断预算（PodDisruptionBudget，简称 PDB）。它要求三个 Pod 中至少有两个保持健康。node-2 上正好有两个，因此其中一个必须等一等。",
    facts: [
      ["Node", "node-2 · web 的 3 个 Pod 中有 2 个在这里"],
      ["中断预算", "web-pdb · minAvailable 2"],
      ["命令", "kubectl drain node-2 --ignore-daemonsets"],
      ["排空耗时", "本例约 10 秒"],
    ],
  },
  steps: [
    {
      title: "设置中断预算",
      subtitle: "至少要有几个 Pod 正常运行",
      body: "你为 web 配置 PodDisruptionBudget，要求匹配 app=web 的 Pod 至少有两个健康，也就是处于 Ready 状态。Controller Manager 中的 Disruption Controller 负责清点并更新预算状态。现在有三个健康，至少需要两个，因此允许中断一个。预算只限制通过驱逐 API 发起的主动驱逐。Node 故障、直接删除 Pod 或进程因内存不足被终止，都不会先来检查这份预算。",
      facts: [
        ["选择器", "app=web"],
        ["最少可用", "2"],
        ["状态", "3 个健康 · 允许中断 1 个"],
        ["约束范围", "仅限驱逐 · 不拦截崩溃或直接删除"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "web-pdb", "web-rs"],
      events: [
        ev({
          id: "dr1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "创建中断预算", path: ["you", "api"],
          says: "你创建 web-pdb，要求至少两个 web Pod 保持健康。",
          info: "POST /apis/policy/v1/namespaces/default/poddisruptionbudgets  web-pdb",
          res: { "web-pdb": pdb(0, 0, "creating") },
          decoded: [sec("请求体 · PodDisruptionBudget", [["apiVersion", "policy/v1"], ["spec.selector.matchLabels", "app: web"], ["spec.minAvailable", "2", true], ["spec.unhealthyPodEvictionPolicy", "未设置 · 使用 IfHealthyBudget"]])],
        }),
        ev({
          id: "dr2", at: 60, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "清点健康副本", path: ["kcm", "web-pdb"],
          says: "Disruption Controller 统计处于 Ready 状态的 web Pod，将结果写入预算的状态。",
          info: "PUT …/poddisruptionbudgets/web-pdb/status",
          res: { "web-pdb": pdb(3, 1, "active") },
          decoded: [sec("状态", [["expectedPods", "3 · 来自 ReplicaSet 的副本数"], ["currentHealthy", "3 · Ready=True 的 Pod 数量"], ["desiredHealthy", "2"], ["disruptionsAllowed", "1 · 3 − 2", true]])],
        }),
      ],
    },
    {
      title: "禁止调度",
      subtitle: "先别让新 Pod 进来",
      body: "你运行 kubectl drain node-2 --ignore-daemonsets。它首先执行 cordon，把 Node 的 spec.unschedulable 设为 true。Node Lifecycle Controller 据此加上 node.kubernetes.io/unschedulable:NoSchedule 污点，Scheduler 的 NodeUnschedulable 过滤插件在为新应用 Pod 选 Node 时就会排除 node-2。已经运行的 Pod 完全不受影响。单独执行 cordon 只会改变新 Pod 能调度到哪里。",
      facts: [
        ["字段", "spec.unschedulable: true"],
        ["污点", "node.kubernetes.io/unschedulable:NoSchedule"],
        ["运行中的 Pod", "不受影响"],
        ["撤销命令", "kubectl uncordon node-2"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node2"],
      events: [
        ev({
          id: "dr3", at: 60000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "禁止调度到 node-2", path: ["you", "api"],
          says: "kubectl drain 先将 node-2 标为不可调度。",
          info: "PATCH /api/v1/nodes/node-2  spec.unschedulable=true",
          decoded: [sec("PATCH 补丁", [["spec.unschedulable", "false → true", true]]), sec("kubectl", [["输出", "node/node-2 cordoned"]])],
        }),
        ev({
          id: "dr4", at: 60100, src: KCM, dst: API, layer: "control", size: "0.3 KB", title: "添加禁止调度的污点", path: ["kcm", "api"],
          says: "Node Lifecycle Controller 加上对应的污点。",
          info: "PATCH /api/v1/nodes/node-2  taints +node.kubernetes.io/unschedulable:NoSchedule",
          decoded: [sec("node-2", [["spec.taints", "node.kubernetes.io/unschedulable:NoSchedule", true], ["kubectl get nodes", "Ready,SchedulingDisabled"]]), sec("Scheduler", [["NodeUnschedulable", "为每个新 Pod 筛选 Node 时都排除 node-2"], ["DaemonSet 管理的 Pod", "容忍这个污点"]])],
        }),
      ],
    },
    {
      title: "清点 Node 上的 Pod",
      subtitle: "哪些会被 drain 跳过",
      body: "kubectl 列出所有 spec.nodeName 为 node-2 的 Pod，再分类处理。kube-proxy 和 kube-flannel 由 DaemonSet 管理，驱逐后 Controller 还会立刻补回来，所以 --ignore-daemonsets 会保留它们。不加这个参数，drain 就会停下。遇到没有 Controller 管理、删除后无人重建的 Pod，除非加 --force，否则也会停下。遇到使用 emptyDir 的 Pod，删除会丢失其中的数据，除非指定 --delete-emptydir-data，否则同样不会继续。筛选后只剩两个 web Pod 待驱逐。",
      facts: [
        ["node-2 上", "2 个 web Pod · kube-proxy · kube-flannel"],
        ["跳过", "DaemonSet Pod · --ignore-daemonsets"],
        ["不加 --force 会拒绝", "没有 Controller 管理的 Pod"],
        ["待驱逐", `${FIRST} · ${SECOND}`],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      events: [
        ev({
          id: "dr5", at: 60200, src: "kubectl", dst: API, layer: "api", size: "6.8 KB", title: "列出 node-2 上的 Pod", path: ["you", "api"],
          says: "kubectl 查询所有 Namespace 中运行在 node-2 上的 Pod。",
          info: "GET /api/v1/pods?fieldSelector=spec.nodeName=node-2",
          decoded: [sec("结果", [["default", `${FIRST} · ${SECOND} · 属主为 ReplicaSet`, true], ["kube-system", "kube-proxy-b8x4n · 属主为 DaemonSet"], ["kube-flannel", "kube-flannel-ds-l2v7k · 属主为 DaemonSet"]])],
        }),
        ev({
          id: "dr6", at: 60210, src: "kubectl", dst: "kubectl", layer: "control", size: " - ", title: "筛选", path: ["you", "you"],
          says: "kubectl 发出警告，跳过 DaemonSet Pod。两个 web Pod 将被驱逐。",
          info: "Warning: ignoring DaemonSet-managed Pods: kube-flannel/kube-flannel-ds-l2v7k, kube-system/kube-proxy-b8x4n",
          decoded: [
            sec("过滤条件", [["由 DaemonSet 管理的 Pod", "跳过 · 已指定 --ignore-daemonsets"], ["静态 Pod 的镜像 Pod", "跳过 · API 不能删除静态 Pod"], ["没有 Controller 的 Pod", "本例没有 · 否则需要 --force"], ["emptyDir", "本例没有 · 否则需要 --delete-emptydir-data"]]),
            sec("未加该参数时", [["错误", "cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore)"]]),
          ],
        }),
      ],
    },
    {
      title: "第一次驱逐",
      subtitle: "预算允许中断一个",
      body: "kubectl 同时为两个 web Pod 发起驱逐，分别向各自的 eviction 子资源发送 POST 请求。处理第一个请求时，API Server 找到 web-pdb，读到还允许中断一个 Pod。它先把可中断数降到 0，并把 Pod 名称记入预算的 disruptedPods。这样即使第二次驱逐同时到来，也无法重复使用同一个名额。随后 API Server 按正常的宽限期删除 Pod，node-2 的 kubelet 开始关闭它。",
      facts: [
        ["请求", `POST …/pods/${FIRST}/eviction`],
        ["预算", "允许中断 1 个 → 0 个"],
        ["响应", "200 OK · 开始优雅删除 Pod"],
        ["宽限期", "terminationGracePeriodSeconds 30"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2", "web-pdb"],
      events: [
        ev({
          id: "dr7", at: 60300, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "驱逐第一个 Pod", path: ["you", "api"],
          says: "kubectl 请求 API Server 驱逐第一个 web Pod。",
          info: `POST /api/v1/namespaces/default/pods/${FIRST}/eviction`,
          decoded: [sec("请求体 · Eviction", [["apiVersion", "policy/v1"], ["类型", "Eviction"], ["metadata.name", FIRST, true], ["deleteOptions", "未指定 · 使用 Pod 自己的宽限期"]])],
        }),
        ev({
          id: "dr8", at: 60310, src: API, dst: API, layer: "state", size: "0.5 KB", title: "用掉一个中断名额", path: ["api", "web-pdb"],
          says: "API Server 扣除唯一可用的中断名额，把 Pod 记入预算。",
          info: "PUT …/poddisruptionbudgets/web-pdb/status  disruptionsAllowed 1 → 0",
          res: { "web-pdb": pdb(3, 0) },
          decoded: [sec("PDB 状态", [["disruptionsAllowed", "1 → 0", true], [`disruptedPods.${FIRST}`, "本次驱逐的时间"], ["为什么先做这一步", "并发的驱逐请求此时读到的额度是 0"]])],
          note: "更新状态时要带上 PDB 的 resourceVersion。两次驱逐如果同时更新，一个请求会因为版本冲突失败，随后要重新检查预算。",
        }),
        ev({
          id: "dr9", at: 60320, src: API, dst: K2, layer: "control", size: "2.4 KB", title: "优雅删除", path: ["api", "node2"],
          says: "API Server 标记删除 Pod。node-2 的 kubelet 发现后，开始关闭容器。",
          info: `200 OK · WATCH MODIFIED Pod ${FIRST} (deletionTimestamp)`,
          pods: { node2: ["other", "terminating", "v1"] },
          res: { "web-rs": rs("2 个 Pod · 还差 1 个") },
          decoded: [sec("Pod", [["deletionTimestamp", "已设置", true], ["deletionGracePeriodSeconds", "30"], ["EndpointSlice", "10.244.2.17 · ready=false, terminating=true"], ["kubelet", "和优雅关闭那节课一样，向 web 发送 SIGTERM"]])],
        }),
      ],
    },
    {
      title: "返回 429",
      subtitle: "第二个 Pod 必须等",
      body: "第二个 Pod 的驱逐请求紧接着到达。预算现在允许中断 0 个，API Server 返回 429 Too Many Requests，什么也没删除。这里的 429 表示稍后再试，和 API Server 负载过高无关。kubectl 打印错误，每五秒重试一次相同的驱逐请求，默认会一直等下去，除非你为 drain 指定了 --timeout。",
      facts: [
        ["请求", `POST …/pods/${SECOND}/eviction`],
        ["响应", "429 Too Many Requests"],
        ["消息", BLOCKED],
        ["kubectl", "每 5 秒重试 · 默认无超时"],
      ],
      view: "cluster",
      focus: ["you", "api", "web-pdb"],
      events: [
        ev({
          id: "dr10", at: 60330, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "驱逐第二个 Pod", path: ["you", "api"],
          says: "kubectl 请求驱逐第二个 web Pod。",
          info: `POST /api/v1/namespaces/default/pods/${SECOND}/eviction`,
          decoded: [sec("请求体 · Eviction", [["metadata.name", SECOND, true]]), sec("web-pdb 的当前情况", [["disruptionsAllowed", "0", true]])],
        }),
        ev({
          id: "dr11", at: 60335, src: API, dst: "kubectl", layer: "drop", size: "0.4 KB", title: "429 Too Many Requests", path: ["api", "you"],
          says: "请求被拒。如果再驱逐一个，web 的健康 Pod 就会少于预算规定的下限。",
          info: `429 · ${BLOCKED}`,
          decoded: [
            sec("状态", [["状态码", "429", true], ["原因", "TooManyRequests"], ["message", BLOCKED]]),
            sec("web-pdb 状态", [["disruptionsAllowed", "0 · 第一次驱逐已用完额度", true], ["currentHealthy", "仍是 3 · Controller 还没有重新统计"]]),
            sec("kubectl 输出", [["标准错误输出", `error when evicting pods/"${SECOND}" -n "default" (will retry after 5s): ${BLOCKED}`]]),
          ],
          note: "API Server 直接读取预算状态中的 disruptionsAllowed。第一次驱逐已把它设为 0，所以即使 Disruption Controller 还没重新清点，API Server 也会拒绝这次请求。",
        }),
      ],
    },
    {
      title: "创建替代 Pod",
      subtitle: "node-2 已禁止调度，只能去 node-1",
      body: "与此同时，ReplicaSet Controller 发现期望有 3 个 Pod，现在只剩 2 个，于是创建一个替代 Pod。Scheduler 的 NodeUnschedulable 插件排除了 node-2，新 Pod 就落在 node-1。它启动的同时，第一个旧 Pod 完成了关闭。等新 Pod 进入 Ready 状态，Disruption Controller 再次数到三个健康副本，预算又允许中断一个。",
      facts: [
        ["新 Pod", `${NEW1} · node-1`],
        ["node-2", "被过滤 · 不可调度"],
        ["第一个旧 Pod", "关闭后已删除"],
        ["预算", "3 个健康 · 又允许中断 1 个"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "sched", "node1", "node2", "web-rs", "web-pdb"],
      events: [
        ev({
          id: "dr12", at: 60360, src: KCM, dst: API, layer: "control", size: "2.1 KB", title: "补一个 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 创建一个 Pod，把副本数补回三个。",
          info: `POST …/pods  ${NEW1}`,
          decoded: [sec("ReplicaSet", [["spec.replicas", "3"], ["计入的数量", "2 · 正在删除的 Pod 不计入", true], ["创建内容", NEW1]])],
        }),
        ev({
          id: "dr13", at: 60400, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-1", path: ["sched", "api"],
          says: "node-2 已禁止调度，Scheduler 将替代 Pod 放到 node-1。",
          info: `POST …/pods/${NEW1}/binding · 目标 node-1`,
          pods: { node1: ["other", "v1", "starting"] },
          decoded: [sec("过滤", [["node-2", "✗ NodeUnschedulable", true], ["node-1", "✓"]])],
        }),
        ev({
          id: "dr14", at: 62500, src: K2, dst: API, layer: "api", size: "0.6 KB", title: "第一个旧 Pod 消失", path: ["node2", "api"],
          says: "web 收到 SIGTERM 后退出，kubelet 完成 Pod 删除。",
          info: `DELETE …/pods/${FIRST}  gracePeriodSeconds=0`,
          pods: { node2: ["other", "v1"] },
          decoded: [sec("关闭", [["SIGTERM 到退出", "2.2 秒 · 远低于 30 秒"], ["kubelet", "执行最后一次删除，确认已退出", true], ["Pod 对象", "已移除"]])],
        }),
        ev({
          id: "dr15", at: 64000, src: K1, dst: API, layer: "api", size: "1.3 KB", title: "替代 Pod 就绪", path: ["node1", "api"],
          says: "node-1 上的新 Pod 通过了就绪探针检查。",
          info: `PATCH …/pods/${NEW1}/status  Ready=True`,
          pods: { node1: ["other", "v1", "v1"] },
          res: { "web-rs": rs("3 个 Pod") },
          decoded: [sec("状态", [["Ready", "True", true], ["EndpointSlice", "已添加 10.244.1.14"]])],
        }),
        ev({
          id: "dr16", at: 64050, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "又有一个中断名额", path: ["kcm", "web-pdb"],
          says: "Disruption Controller 数到三个健康 Pod，预算再次允许中断一个。",
          info: "PUT …/poddisruptionbudgets/web-pdb/status  disruptionsAllowed 0 → 1",
          res: { "web-pdb": pdb(3, 1) },
          decoded: [
            sec("两次操作之间", [["首次删除后", "2 个健康，允许驱逐 0 个 · 正在删除的 Pod 不计入"]]),
            sec("状态", [["currentHealthy", "3 · kq9tw, p8m4z, h7c2d", true], ["desiredHealthy", "2"], ["disruptionsAllowed", "0 → 1", true], [`disruptedPods.${FIRST}`, "已移除 · Pod 已经不存在"]]),
          ],
        }),
      ],
    },
    {
      title: "第二次驱逐",
      subtitle: "重试成功",
      body: "kubectl 再次尝试时，预算正好允许中断一个。API Server 扣除名额，删除第二个 Pod。它的关闭过程与第一个相同。EndpointSlice 将它标为正在终止，Service 停止给它分配新连接，kubelet 发出 SIGTERM，容器最多有 30 秒完成退出。ReplicaSet 再建一个替代 Pod，也被调度到 node-1。",
      facts: [
        ["重试时间", "收到 429 后 5 秒"],
        ["响应", "200 OK · 已接受删除"],
        ["替代 Pod", `${NEW2} · node-1`],
        ["web", "就绪 Pod 始终不少于 2 个"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "web-pdb"],
      events: [
        ev({
          id: "dr17", at: 65335, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "重试驱逐", path: ["you", "api"],
          says: "五秒后，kubectl 再次请求驱逐第二个 Pod。",
          info: `POST /api/v1/namespaces/default/pods/${SECOND}/eviction`,
          decoded: [sec("web-pdb", [["disruptionsAllowed", "1", true]])],
        }),
        ev({
          id: "dr18", at: 65345, src: API, dst: K2, layer: "control", size: "2.4 KB", title: "优雅删除", path: ["api", "node2"],
          says: "这次预算允许。Pod 被标记删除，关闭流程开始。",
          info: `200 OK · WATCH MODIFIED Pod ${SECOND} (deletionTimestamp)`,
          pods: { node2: ["other", "terminating"] },
          res: { "web-pdb": pdb(3, 0), "web-rs": rs("2 个 Pod · 还差 1 个") },
          decoded: [sec("PDB 状态", [["disruptionsAllowed", "1 → 0", true], [`disruptedPods.${SECOND}`, "已记录"]]), sec("Pod", [["EndpointSlice", "10.244.2.18 · 正在终止"], ["kubelet", "SIGTERM · 最长 30 秒"]])],
        }),
        ev({
          id: "dr19", at: 65400, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "再补一个副本", path: ["sched", "api"],
          says: "ReplicaSet Controller 又补了一个 Pod，Scheduler 同样把它放到 node-1。",
          info: `POST …/pods/${NEW2}/binding · 目标 node-1`,
          pods: { node1: ["other", "v1", "v1", "starting"] },
          decoded: [sec("过滤", [["node-2", "✗ NodeUnschedulable"], ["node-1", "✓", true]])],
        }),
        ev({
          id: "dr20", at: 69000, src: K1, dst: API, layer: "api", size: "1.3 KB", title: "全部就绪", path: ["node1", "api"],
          says: "第二个替代 Pod 已经就绪，第二个旧 Pod 也已消失。web 的三个 Pod 现在全在 node-1 上。",
          info: `PATCH …/pods/${NEW2}/status  Ready=True`,
          pods: { node1: ["other", "v1", "v1", "v1"], node2: ["other"] },
          res: { "web-rs": rs("3 个 Pod"), "web-pdb": pdb(3, 1) },
          decoded: [sec("web", [["node-1", `kq9tw · ${NEW1.slice(-5)} · ${NEW2.slice(-5)}`, true], ["node-2", "无"], ["全程处于 Ready 状态的 Pod", "始终至少有 2 个"]])],
        }),
      ],
    },
    {
      title: "排空完成",
      subtitle: "维护后再恢复调度",
      body: "所有需要驱逐的 Pod 都已离开，kubectl 打印 node/node-2 drained 后退出。Node 上只剩 DaemonSet Pod，可以重启了。node-2 恢复后，执行 kubectl uncordon 解除禁止调度的标记，对应污点也会被移除。应用 Pod 不会自动迁回，要等有新 Pod 被调度到这里。还要留意两种情况。minAvailable 等于副本数时，没有任何中断名额，drain 可能一直等待。如果应用只有一个副本，一旦成功驱逐，就会产生服务中断。",
      facts: [
        ["node-2 剩余", "kube-proxy · kube-flannel"],
        ["维护后执行", "kubectl uncordon node-2"],
        ["Pod 自动迁回？", "不会 · 只接受新调度的 Pod"],
        ["常见陷阱", "minAvailable = replicas → 排空可能一直等待"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node2", "web-pdb"],
      events: [
        ev({
          id: "dr21", at: 69500, src: "kubectl", dst: "kubectl", layer: "control", size: " - ", title: "已排空", path: ["you", "you"],
          says: "两次驱逐都已完成，kubectl drain 退出。",
          info: "node/node-2 drained",
          decoded: [
            sec("输出", [["evicting pod", `default/${FIRST} · default/${SECOND}`], ["接下来", "出现一次 429 错误"], ["evicted", `pod/${FIRST} · pod/${SECOND}`], ["最后一行", "node/node-2 drained", true]]),
            sec("耗时", [["从禁止调度到腾空", "本次用时 9.5 秒", true]]),
          ],
          note: "可以用 --timeout 限制整个排空过程的等待时间，默认会一直等。--disable-eviction 会改为直接删除 Pod，完全跳过 PodDisruptionBudget 检查。",
        }),
        ev({
          id: "dr22", at: 1800000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "恢复调度", path: ["you", "api"],
          says: "重启完成后，你让 node-2 重新接受调度。",
          info: "kubectl uncordon node-2  · PATCH spec.unschedulable=false",
          decoded: [sec("PATCH 补丁", [["spec.unschedulable", "true → false", true]]), sec("接下来", [["污点", "由 Node Lifecycle Controller 移除"], ["运行中的 Pod", "留在原来的 Node"]])],
        }),
        ev({
          id: "dr23", at: 1800100, src: KCM, dst: API, layer: "control", size: "0.3 KB", title: "移除污点", path: ["kcm", "api"],
          says: "禁止调度的污点已经移除，node-2 可以再次接收新 Pod。",
          info: "PATCH /api/v1/nodes/node-2  taints −node.kubernetes.io/unschedulable",
          decoded: [
            sec("node-2", [["spec.taints", "无", true], ["kubectl get nodes", "Ready"]]),
            sec("哪些预算会阻止驱逐", [["3 个副本且 minAvailable 为 3", "可驱逐数始终为 0 · 每次驱逐都返回 429"], ["只有 1 个副本", "驱逐后会剩 0 个 · 可用 maxUnavailable: 1 接受中断，或运行两个副本"], ["未就绪的 Pod", "设置 unhealthyPodEvictionPolicy: AlwaysAllow 后可驱逐未就绪的 Pod"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "禁止调度并清点 Pod", layer: "api", start: 60000, duration: 210 },
    { value: "t2", label: "第一次驱逐", layer: "api", start: 60300, duration: 20 },
    { value: "t3", label: "429 → 等待重试", layer: "drop", start: 60335, duration: 5000 },
    { value: "t4", label: "替代 Pod 就绪", layer: "node", start: 60360, duration: 3640 },
    { value: "t5", label: "第二次驱逐 → 就绪", layer: "node", start: 65335, duration: 3665 },
  ],
  timingNote: "时间来自一次示例运行。排空耗时取决于替代 Pod 多快就绪，以及原 Pod 需要多长时间才能退出。",
  summary: {
    title: "为什么一次只能走一个",
    body: "排空 Node 包括禁止调度和一系列驱逐请求。禁止调度只拦住新 Pod。每次驱逐都要经过 API Server 检查 PodDisruptionBudget，先扣除允许中断的名额，再删除对象。名额用完就返回 429，kubectl 会继续重试。其他 Node 上的替代 Pod 多快就绪，决定了排空能推进多快。如果预算永远不允许中断，Node 也就无法排空。",
    facts: [
      ["禁止调度", "spec.unschedulable · NoSchedule 污点"],
      ["驱逐", "POST …/eviction · 返回 200 或 429"],
      ["预算", "删除前扣除 · 新 Pod 就绪后恢复"],
      ["下一课", "升级集群"],
    ],
  },
}
