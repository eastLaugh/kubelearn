import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const NEW_POD = "web-…-t9c3k"

export const theScheduler: Lesson = {
  id: "the-scheduler",
  lang: "zh-CN",
  title: "Scheduler 如何选择 Node",
  subtitle: "过滤、打分、绑定",
  category: "control",
  seo: {
    title: "Kubernetes Scheduler 如何为 Pod 选择 Node",
    description: "为什么新 Pod 被分到了副本更多的那台机器？看 kube-scheduler 怎样筛选 Node、按权重打分，再把结果交给 API Server。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {},
  overview: {
    body: "web 已经有 3 个 Pod，node-1 上有 1 个，node-2 上有 2 个。现在把副本数改成 4，你猜新 Pod 会去哪台机器？这次 Scheduler 选中了已经有 2 个 web Pod 的 node-2。看看过滤和打分的过程，就知道为什么了。",
    facts: [
      ["调度组件", "kube-scheduler"],
      ["阶段", "过滤 → 打分 → 预留 → 绑定"],
      ["依据", "资源请求、污点、镜像位置、副本分布"],
      ["耗时", "调度一个 Pod 约 40 ms"],
    ],
  },
  steps: [
    {
      title: "进入队列",
      subtitle: "谁把新 Pod 放进调度队列",
      body: `你把 Deployment 的副本数改成 4，Deployment Controller 随之调整 ReplicaSet。ReplicaSet Controller 接着创建 Pod ${NEW_POD}。Scheduler 通过 watch 发现新 Pod 的 spec.nodeName 还是空的，就把它放进调度队列，按优先级处理。`,
      facts: [
        ["Pod", `${NEW_POD} · Pending`],
        ["入队条件", "spec.nodeName=\"\" 的 Pod"],
        ["队列", "活跃队列 · 优先级 0"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched"],
      events: [
        ev({
          id: "sd1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "扩到四个副本", path: ["you", "api"],
          says: "你请求再增加一个 web Pod，凑齐四个。",
          info: "PATCH …/deployments/web  replicas 3 → 4",
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 4", true], ["级联变化", "ReplicaSet → 新 Pod（前面的课程讲过）"]])],
        }),
        ev({
          id: "sd2", at: 40, src: API, dst: SCHED, layer: "control", size: "2.3 KB", title: "发现待调度 Pod", path: ["api", "sched"],
          says: "Scheduler 通过 watch 收到这个尚未分配 Node 的新 Pod。",
          info: `WATCH ADDED Pod ${NEW_POD} (spec.nodeName "")`,
          decoded: [sec("watch 事件流", [["请求", "GET /api/v1/pods?fieldSelector=status.phase!=Succeeded,status.phase!=Failed&watch=true"], ["type", "ADDED"], ["nodeName", "为空 · 现在轮到 Scheduler 处理", true], ["加入队列", "活跃队列，优先级 0"], ["已分配 Node 的 Pod", "保留在缓存中，用于了解每个 Node 上有哪些 Pod"]])],
        }),
      ],
    },
    {
      title: "过滤",
      subtitle: "Filter 先排除无法运行这个 Pod 的 Node",
      body: "Scheduler 先用 Filter 插件逐个检查 Node。比如 NodeResourcesFit 会看剩余可分配资源能否满足 Pod 申请的 500m CPU 和 256 Mi 内存。其他插件还会检查能否调度、Pod 能否容忍污点、亲和性要求是否满足、主机端口是否空闲。node-1 和 node-2 都通过了检查。",
      facts: [
        ["资源请求", "cpu 500m · memory 256Mi"],
        ["node-1 剩余", "1.1 CPU · 9.5 Gi → 放得下"],
        ["node-2 剩余", "2.8 CPU · 21 Gi → 放得下"],
        ["可用 Node", "2 个，共 2 个"],
      ],
      view: "cluster",
      focus: ["api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "sd3", at: 60, src: SCHED, dst: SCHED, layer: "control", size: " - ", title: "执行过滤", path: ["sched", "sched"],
          says: "node-1 和 node-2 都通过了 6 个 Filter 插件的检查。",
          info: "NodeResourcesFit · TaintToleration · NodeAffinity · NodePorts · …",
          decoded: [sec("过滤结果", [["NodeResourcesFit", "node-1 ✓ · node-2 ✓"], ["TaintToleration", "没有需要容忍的污点 ✓"], ["NodeAffinity", "没有约束 ✓"], ["NodePorts", "未占用宿主机端口 ✓"], ["可用 Node", "node-1, node-2", true]])],
          note: "如果剩余可分配量不够满足 Pod 的 requests，Node 在打分前就会被淘汰。因此即使没有设置 limits，requests 也很重要。请求量为零时，这项检查就起不到筛选作用。",
        }),
      ],
    },
    {
      title: "打分",
      subtitle: "Score 怎样权衡空闲资源和副本分布",
      body: "Score 插件分别打出 0 到 100 分，Scheduler 再按权重求和。node-2 已分配的资源占 41%，低于 node-1 的 62%，所以 NodeResourcesFit 更看好 node-2。权重为 2 的 PodTopologySpread 给 web Pod 较少的 node-1 加了分。两台机器都缓存了 web:1.4.2，ImageLocality 给了相同的分数。算上 BalancedAllocation，node-2 最终以 337 比 332 胜出。",
      facts: [
        ["分配比例较低", "node-2 41% · node-1 62%"],
        ["分散副本 ×2", "node-1 有 1 个 web Pod，node-2 有 2 个"],
        ["镜像位置", "平分 · 两边都有 web:1.4.2"],
        ["胜出", "node-2 · 337 比 332"],
      ],
      view: "cluster",
      focus: ["api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "sd4", at: 75, src: SCHED, dst: SCHED, layer: "control", size: " - ", title: "给候选 Node 打分", path: ["sched", "sched"],
          says: "各插件打分后，node-2 的加权总分比 node-1 高了 5 分。",
          info: "node-2: 337 · node-1: 332",
          decoded: [sec("评分表 · 每个插件打 0 到 100 分", [["NodeResourcesFit ×1", "node-2 59 · node-1 38"], ["BalancedAllocation ×1", "node-2 90 · node-1 82"], ["ImageLocality ×1", "node-2 12 · node-1 12 · 两边都有这个镜像"], ["PodTopologySpread ×2", "node-1 100 · node-2 88", true], ["合计", "node-2 337 · node-1 332 → node-2", true]])],
          note: "配置会改变计算结果。比如给拓扑分布约束设置 whenUnsatisfiable: DoNotSchedule，分布要求就成了必须满足的过滤条件。提高资源请求量也会让剩余容量更重要。",
        }),
      ],
    },
    {
      title: "绑定",
      subtitle: "把结果写回一个字段",
      body: `Scheduler 先在自己的缓存里为这个 Pod 预留资源。等 Permit 插件放行后，它向 API Server 提交 Binding，API Server 把 node-2 写入 Pod 的 spec.nodeName。node-2 上的 kubelet 一直在监听分配给本机的 Pod，因此能收到这次变更，接手启动容器。Scheduler 可以继续处理下一个 Pod 了。`,
      facts: [
        ["预留", "在缓存中暂定 node-2 · 约 10 ms"],
        ["写入", `POST …/pods/${NEW_POD}/binding`],
        ["结果", "spec.nodeName = node-2"],
        ["随后", "node-2 的 kubelet 通过 watch 看到变更"],
      ],
      view: "cluster",
      focus: ["api", "sched", "node2"],
      pods: { node2: ["other", "v1", "v1", "starting"] },
      events: [
        ev({
          id: "sd5", at: 90, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-2", path: ["sched", "api"],
          says: "Scheduler 提交 Binding，写明选中的 Node 是 node-2。",
          info: `POST …/pods/${NEW_POD}/binding`,
          decoded: [sec("请求体 · Binding", [["target.name", "node-2", true], ["影响", "spec.nodeName: \"\" → \"node-2\""], ["预期", "node-2 上的 kubelet 会让 Pod 运行起来"]])],
        }),
        ev({
          id: "sd6", at: 140, src: API, dst: "kubelet · node-2", layer: "control", size: "2.4 KB", title: "kubelet 接手", path: ["node2", "node2"],
          says: "API Server 通过 watch 把这个 Pod 的分配结果发给 node-2 上的 kubelet。",
          info: `WATCH MODIFIED Pod ${NEW_POD} (nodeName node-2)`,
          decoded: [sec("交接", [["谁通知了 kubelet", "API Server 通过 watch 推送变更", true], ["下一步", "沙箱、CNI、镜像、容器（前面的课程讲过）"]])],
        }),
      ],
    },
    {
      title: "没有合适的 Node",
      subtitle: "保持 Pending，或尝试抢占",
      body: `如果所有 Node 都被过滤掉，Pod 就会停在 Pending，Scheduler 会写入 PodScheduled=False 并记录原因。等其他 Pod 被删除、新 Node 加入，或原先禁止调度的 Node 重新开放时，Scheduler 可以再试。优先级高的 Pod 也可能通过抢占，驱逐优先级较低的 Pod 来腾出资源。`,
      facts: [
        ["阶段", "Pending · PodScheduled=False"],
        ["重试时机", "集群发生变化时，或 5 分钟后"],
        ["抢占", "高优先级 Pod 驱逐低优先级 Pod"],
        ["常见原因", "Insufficient cpu/memory · 污点 · 亲和性"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "sd7", at: 200, src: SCHED, dst: API, layer: "drop", size: "0.4 KB", title: "另一种结果", path: ["sched", "api"],
          says: "集群满载时，同一个调度流程可能停在这里。Pod 保持 Pending，状态中会记录原因。",
          info: "PodStatus conditions.PodScheduled=False (Unschedulable)",
          decoded: [sec("等待调度（Pending）", [["原因", "0/2 nodes are available: 2 Insufficient cpu", true], ["谁来修复", "由 Cluster Autoscaler 添加 Node，或由你处理"], ["抢占", "仅在优先级允许且有必要时"], ["事件", "FailedScheduling，可在 describe 中查看"]])],
          note: "抢占会从较低优先级的 Pod 中选出一组，优雅删除它们以腾出足够空间。ReplicaSet Controller 随后按各自的期望副本数补建 Pod，这些新 Pod 又得另找地方运行。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "扩容 → 排队", layer: "control", start: 0, duration: 60 },
    { value: "t2", label: "过滤两个 Node", layer: "control", start: 60, duration: 15 },
    { value: "t3", label: "打分并选定 Node", layer: "control", start: 75, duration: 15 },
    { value: "t4", label: "绑定 → kubelet 收到变更", layer: "api", start: 90, duration: 60 },
    { value: "t5", label: "没有可用 Node 时等待", layer: "drop", start: 200, duration: 200 },
  ],
  summary: {
    title: "为什么选中 node-2",
    body: "你指定的是 4 个副本。第 4 个去哪台机器，由 Scheduler 根据调度规则决定。本例中两个 Node 都满足硬性条件。把资源余量和副本分布等因素一起打分后，node-2 高了 5 分。你可以用资源请求、污点与容忍度、亲和性和拓扑分布约束来影响这个决定。",
    facts: [
      ["决策耗时", "约 40 ms · 2 个 Node，9 个插件"],
      ["调度结果", "写入 spec.nodeName"],
      ["下一课", "为什么我的 Pod 一直 Pending？"],
    ],
  },
}
