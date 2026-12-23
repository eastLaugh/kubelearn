import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const NEW_POD = "web-…-t9c3k"

export const theScheduler: Lesson = {
  id: "the-scheduler",
  lang: "zh-CN",
  title: "调度器如何选择节点",
  subtitle: "过滤、打分、绑定",
  category: "control",
  seo: {
    title: "Kubernetes 调度器如何为 Pod 选择节点",
    description: "看调度器怎样根据资源、亲和性和污点过滤节点，给剩下的节点打分，再将 Pod 绑定到最终选中的节点。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {},
  overview: {
    body: "访问量上升，你把 web 扩到四个副本，新增的 Pod 该放到哪里？调度插件会考虑资源、亲和性、污点和副本分布。跟着调度器从两个候选节点中选出一个，看看它最后怎样把这个决定写进集群。",
    facts: [
      ["任务", "一个 Pod，两个节点，一次绑定"],
      ["阶段", "过滤 → 打分 → 预留 → 绑定"],
      ["依据", "资源请求、污点、镜像位置、副本分布"],
      ["耗时", "调度一个 Pod 约 40 ms"],
    ],
  },
  steps: [
    {
      title: "进入队列",
      subtitle: "一个尚未分配节点的 Pod",
      body: `你把 Deployment 扩到四个副本。ReplicaSet 创建了 ${NEW_POD}，它的 spec.nodeName 还是空的。Pod 对象已经存在，但在这个字段填上节点名之前，没有节点会启动它。调度器持续监听 Pod，把尚未分配节点的 Pod 放进活跃队列，按优先级逐个作出调度决定。`,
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
          says: "调度器通过 watch 收到这个尚未分配节点的新 Pod。",
          info: `WATCH ADDED Pod ${NEW_POD} (spec.nodeName "")`,
          decoded: [sec("watch 事件流", [["请求", "GET /api/v1/pods?fieldSelector=status.phase!=Succeeded,status.phase!=Failed&watch=true"], ["type", "ADDED"], ["nodeName", "为空 · 现在轮到调度器处理", true], ["加入队列", "活跃队列，优先级 0"], ["已分配节点的 Pod", "保留在缓存中，用于了解每个节点上有哪些 Pod"]])],
        }),
      ],
    },
    {
      title: "过滤",
      subtitle: "节点能不能运行它",
      body: "过滤插件逐个检查节点，每项只回答能或不能。NodeResourcesFit 把 Pod 申请的 500m CPU 和 256 Mi 内存与节点尚未预留的资源比较。节点是否禁止调度、污点是否被容忍、节点亲和性和主机端口是否满足要求，每一项都可以淘汰节点。这里两个节点都通过了所有检查，候选集合为 {node-1, node-2}。",
      facts: [
        ["资源请求", "cpu 500m · memory 256Mi"],
        ["node-1 剩余", "1.1 CPU · 9.5 Gi → 放得下"],
        ["node-2 剩余", "2.8 CPU · 21 Gi → 放得下"],
        ["可用节点", "2 个，共 2 个"],
      ],
      view: "cluster",
      focus: ["api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "sd3", at: 60, src: SCHED, dst: SCHED, layer: "control", size: " - ", title: "执行过滤", path: ["sched", "sched"],
          says: "每个节点都经过六个过滤插件的检查，两个节点都通过了。",
          info: "NodeResourcesFit · TaintToleration · NodeAffinity · NodePorts · …",
          decoded: [sec("过滤结果", [["NodeResourcesFit", "node-1 ✓ · node-2 ✓"], ["TaintToleration", "没有需要容忍的污点 ✓"], ["NodeAffinity", "没有约束 ✓"], ["NodePorts", "未占用宿主机端口 ✓"], ["可用节点", "node-1, node-2", true]])],
          note: "如果剩余可分配量不够满足 Pod 的 requests，节点在打分前就会被淘汰。因此即使没有设置 limits，requests 也很重要。请求量为零时，这项检查就起不到筛选作用。",
        }),
      ],
    },
    {
      title: "打分",
      subtitle: "哪个候选节点更合适",
      body: "各个打分插件给候选节点打 0 到 100 分，再按权重加总。NodeResourcesFit 偏好分配比例较低的节点，node-2 已分配 41%，node-1 已分配 62%。权重为 2 的 PodTopologySpread 则偏向 web Pod 较少的 node-1。ImageLocality 给出平分，因为两个节点都已有 web:1.4.2 镜像。加总后 node-2 以 337 比 332 险胜，资源更充裕带来的优势刚好超过了分散副本的收益。",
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
          id: "sd4", at: 75, src: SCHED, dst: SCHED, layer: "control", size: " - ", title: "给候选节点打分", path: ["sched", "sched"],
          says: "各插件偏好的节点不同，最后由加权总分决定。",
          info: "node-2: 337 · node-1: 332",
          decoded: [sec("评分表 · 每个插件打 0 到 100 分", [["NodeResourcesFit ×1", "node-2 59 · node-1 38"], ["BalancedAllocation ×1", "node-2 90 · node-1 82"], ["ImageLocality ×1", "node-2 12 · node-1 12 · 两边都有这个镜像"], ["PodTopologySpread ×2", "node-1 100 · node-2 88", true], ["合计", "node-2 337 · node-1 332 → node-2", true]])],
          note: "配置会改变计算结果。比如给拓扑分布约束设置 whenUnsatisfiable: DoNotSchedule，分布要求就成了必须满足的过滤条件。提高资源请求量也会让剩余容量更重要。",
        }),
      ],
    },
    {
      title: "绑定",
      subtitle: "把结果写回一个字段",
      body: `Permit 插件运行的几毫秒里，调度器先在内部为这个 Pod 预留 node-2 上的资源，然后通过 POST 提交 Binding。这个操作会把节点名写入 Pod 的 spec.nodeName。调度器不会直接联系 node-2，也不负责启动容器或通知 kubelet。提交完绑定，它就可以继续处理队列中的下一个 Pod。`,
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
          says: "调度器提交 Binding，写明选中的节点是 node-2。",
          info: `POST …/pods/${NEW_POD}/binding`,
          decoded: [sec("请求体 · Binding", [["target.name", "node-2", true], ["影响", "spec.nodeName: \"\" → \"node-2\""], ["预期", "node-2 上的 kubelet 会让 Pod 运行起来"]])],
        }),
        ev({
          id: "sd6", at: 140, src: API, dst: "kubelet · node-2", layer: "control", size: "2.4 KB", title: "kubelet 接手", path: ["node2", "node2"],
          says: "node-2 的 kubelet 通过自己建立的监听流看到任务分配，无需调度器另行通知。",
          info: `WATCH MODIFIED Pod ${NEW_POD} (nodeName node-2)`,
          decoded: [sec("交接", [["谁通知了 kubelet", "无需专门通知 · kubelet 一直在监听", true], ["下一步", "沙箱、CNI、镜像、容器（前面的课程讲过）"]])],
        }),
      ],
    },
    {
      title: "没有合适的节点",
      subtitle: "保持 Pending，或尝试抢占",
      body: `所有节点都被过滤掉时，调度器会记录条件，让 Pod 暂时等待。Pod 处于 Pending，PodScheduled=False。集群发生可能有帮助的变化时，调度器就会再试，比如某个 Pod 被删除、新节点加入，或者某个禁止调度的节点重新开放。高优先级的 Pod 还有机会通过抢占腾出空间，驱逐优先级较低的 Pod。`,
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
          decoded: [sec("等待调度（Pending）", [["原因", "0/2 nodes are available: 2 Insufficient cpu", true], ["谁来修复", "由集群自动扩缩器添加节点，或由你处理"], ["抢占", "仅在优先级允许且有必要时"], ["事件", "FailedScheduling，可在 describe 中查看"]])],
          note: "抢占会从较低优先级的 Pod 中选出一组，优雅删除它们以腾出足够空间。各自的 ReplicaSet 随后创建替代 Pod，这些新 Pod 又得另找地方运行。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "扩容 → 排队", layer: "control", start: 0, duration: 60 },
    { value: "t2", label: "过滤两个节点", layer: "control", start: 60, duration: 15 },
    { value: "t3", label: "打分并选定节点", layer: "control", start: 75, duration: 15 },
    { value: "t4", label: "绑定 → kubelet 收到变更", layer: "api", start: 90, duration: 60 },
    { value: "t5", label: "没有可用节点时等待", layer: "drop", start: 200, duration: 200 },
  ],
  summary: {
    title: "决定写在哪里",
    body: "先通过过滤找出能运行的节点，再通过打分选出更合适的节点，最后提交绑定，把结果写进 spec.nodeName。每个 kubelet 都在监听这个字段是否出现自己的节点名。调度器的选择取决于插件及其权重，也取决于你配置的资源请求、污点与容忍度、亲和性和拓扑分布约束。",
    facts: [
      ["决策耗时", "约 40 ms · 2 个节点，9 个插件"],
      ["调度结果", "写入 spec.nodeName"],
      ["下一课", "为什么我的 Pod 一直 Pending？"],
    ],
  },
}
