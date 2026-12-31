import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const K2 = "kubelet · node-2"
const LEASE = "kube-node-lease/node-2"

export const nodeGoesDark: Lesson = {
  id: "node-goes-dark",
  lang: "zh-CN",
  title: "Node 失联之后",
  subtitle: "心跳和驱逐",
  category: "control",
  seo: {
    title: "Kubernetes Node 故障后会发生什么",
    description: "node-2 突然断电，Lease 停止续约，Node 进入 NotReady。看看污点如何触发倒计时，丢失的 Pod 又何时在其他 Node 重建。",
  },
  actors: ["cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [K2]: "node-2", "kubelet · node-1": "node-1", "node-lifecycle ctrl": "controllers", "taint-eviction ctrl": "controllers",
  },
  overview: {
    body: "上午，node-2 突然断电。Control Plane 没有收到故障通知，只是发现 Node 的 Lease 不再续约。等过两个时间窗口，Node 先变为 NotReady，接着 Pod 对污点的容忍时间到期。集群这才在 node-1 上补齐缺少的 web 副本。",
    facts: [
      ["心跳", "每 10 秒续约一次 Lease"],
      ["检测", "40 秒没收到续约 → NotReady"],
      ["容忍时间", "本例各 Pod 的 tolerationSeconds 为 300"],
      ["重建位置", "node-1 · 约 5 分 40 秒后开始"],
    ],
  },
  steps: [
    {
      title: "Node 心跳",
      subtitle: "不断续约的小对象",
      body: "node-2 的 kubelet 每 10 秒更新一次 kube-node-lease Namespace 中的小对象 Lease，表明自己还在运行。写入 Lease 的开销很低。过去上报心跳要更新整个 Node 对象，大集群里的 etcd 压力很大。现在完整的 Node 状态通常只在有变化时或每五分钟上报一次，更频繁的心跳由 Lease 负责。",
      facts: [
        ["对象", LEASE],
        ["续约频率", "每 10 秒"],
        ["本例超时", "40 秒内未续约就判定失联"],
        ["分别上报", "状态变化时或每 5 分钟上报 · Lease 每 10 秒续约"],
      ],
      view: "cluster",
      focus: ["api", "node2"],
      events: [
        ev({
          id: "dk1", at: 0, src: K2, dst: API, layer: "api", size: "0.2 KB", title: "续约成功", path: ["node2", "api"],
          says: "node-2 正常续约，和整个上午一样健康。",
          info: `PUT ${LEASE}  renewTime 10:41:20Z`,
          decoded: [sec("请求体 · Lease", [["spec.holderIdentity", "node-2"], ["spec.renewTime", "10:41:20Z", true], ["leaseDurationSeconds", "40"], ["开销", "每 10 秒约 200 B"]])],
        }),
        ev({
          id: "dk2", at: 10000, src: K2, dst: K2, layer: "node", size: " - ", title: "突然断电", path: ["node2", "node2"],
          says: "两次心跳之间，node-2 断电了。它没能发出任何通知，下一次续约再也没有到来。",
          info: "node-2 停机 · 两个 web Pod 和 Node 工具一起停止",
          decoded: [sec("随 Node 一起停止的 Pod", [["web-…-x2kqp", "10.244.2.17"], ["web-…-p8m4z", "10.244.2.18"], ["仍在运行的内容", "那台机器上已没有进程在运行"]])],
          note: "没有组件会直接接到断电通知。Control Plane 只能从最后一次成功续约开始计时，看下一次心跳是否如期到达。",
        }),
      ],
    },
    {
      title: "等待心跳超时",
      subtitle: "40 秒后变为 NotReady",
      body: "Node Lifecycle Controller 定期检查每个 Node 的 Lease，计算距离上次续约过了多久。本例中，40 秒没有收到心跳，它就把 node-2 的 Ready 条件改为 Unknown，并给 Node 添加 node.kubernetes.io/unreachable:NoExecute 污点。同时还会把 node-2 上的 Pod 标为未就绪。node-2 已经断电，它的 kubelet 自然无法再上报新状态。",
      facts: [
        ["错过的心跳", "第 10、20、30 秒均未续约"],
        ["第 40 秒", "Ready=Unknown · 加上 unreachable 污点"],
        ["判断者", "Node Lifecycle Controller"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node2"],
      events: [
        ev({
          id: "dk3", at: 40000, src: "node-lifecycle ctrl", dst: API, layer: "control", size: "0.5 KB", title: "Node 未就绪", path: ["kcm", "node2"],
          says: "最后一次续约 40 秒后，Controller 判定 node-2 已经 NotReady。",
          info: "PATCH …/nodes/node-2 · Ready=Unknown，新增 unreachable 污点",
          decoded: [sec("Node 状态更新", [["conditions.Ready", "True → Unknown", true], ["新增的污点", "node.kubernetes.io/unreachable:NoExecute", true], ["对照项", "租约的 renewTime + 40 秒"], ["计时器", "node-monitor-grace-period · 本集群设为 40 秒"]])],
        }),
        ev({
          id: "dk4", at: 41000, src: "endpointslice ctrl", dst: API, layer: "control", size: "0.7 KB", title: "停止分配流量", path: ["kcm", "api"],
          says: "失联 Node 上的 Pod 被标为未就绪，Service 停止给它们分配新流量。",
          info: "web 的端点 10.244.2.17、10.244.2.18 → ready=false",
          decoded: [sec("EndpointSlice", [["10.244.2.17", "ready=true → false", true], ["10.244.2.18", "ready=true → false"], ["原因", "Node Lifecycle Controller 把这些 Pod 标记为 Ready=False"], ["仍在提供服务的端点", "3 个只剩 1 个 · 服务仍可用，处理能力下降"]])],
        }),
      ],
    },
    {
      title: "等待容忍时间到期",
      subtitle: "为什么集群还要等五分钟",
      body: "NoExecute 污点要求不容忍它的 Pod 离开这个 Node。不过本例中的普通 Pod 默认都带有对 unreachable 污点的容忍度，持续 300 秒。很多 Node 故障只是暂时的，把整台 Node 上的工作负载转移到其余 Node 也需要代价。因此集群会等五分钟。如果 Node 及时恢复，这些 Pod 就不必被驱逐重建。",
      facts: [
        ["默认容忍", "unreachable:NoExecute · 300 s"],
        ["另一项容忍", "not-ready:NoExecute · 300 s"],
        ["等待原因", "许多 Node 故障持续时间很短"],
        ["可调整", "按 Pod 设置 tolerationSeconds"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node2"],
      events: [
        ev({
          id: "dk5", at: 41500, src: "node-lifecycle ctrl", dst: "node-lifecycle ctrl", layer: "control", size: " - ", title: "开始倒计时", path: ["kcm", "kcm"],
          says: "这五分钟里，系统有意等待，暂不驱逐失联 Node 上的 Pod。",
          info: "容忍时间在 10:47:40Z 到期（加污点后 300 秒）",
          decoded: [sec("等待过程", [["污点", "从 10:42:40 起不可达"], ["tolerationSeconds", "300（Pod 的默认值）", true], ["到期时间", "10:47:40"], ["原因", "短暂中断时，贸然重新调度数据库或繁忙 Node 上的负载，代价比等待更高"]])],
        }),
      ],
    },
    {
      title: "驱逐和重建",
      subtitle: "旧 Pod 等待删除，新 Pod 开始创建",
      body: `容忍时间到期，Taint Eviction Controller 请求删除这些 Pod。它走的是普通的优雅删除流程，先设置 deletionTimestamp，再等 kubelet 确认。Node 已经断电，确认无法到达，旧对象就停在 Terminating。对 ReplicaSet Controller 来说，这已经足够了，它不统计正在终止的 Pod。期望 3 个，实际只剩 1 个，它就像上一课那样新建两个 Pod，Scheduler 把它们放到 node-1 上。检测用了 40 秒，等待容忍时间用了 300 秒，重建约需 7 秒。`,
      facts: [
        ["第 340 秒", "发出删除请求 · 停在 Terminating"],
        ["替代 Pod", "node-1 上新建 2 个 web Pod"],
        ["卡住原因", "没有 kubelet 确认"],
        ["时间分解", "40 + 300 + 7 秒"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1"],
      pods: { node2: ["other", "terminating", "terminating"] },
      events: [
        ev({
          id: "dk6", at: 340000, src: "taint-eviction ctrl", dst: API, layer: "drop", size: "0.4 KB", title: "驱逐 Pod", path: ["kcm", "api"],
          says: "容忍时间耗尽，开始删除 Pod。没有 kubelet 确认，它们一直处于 Terminating。",
          info: "DELETE …/pods web-…-x2kqp、web-…-p8m4z（宽限期 30 秒）",
          decoded: [sec("驱逐", [["deletionTimestamp", "已设置", true], ["确认", "需要 node-2 的 kubelet 确认，但机器已关机"], ["状态", "保持 Terminating，直到 node-2 恢复或有人强制删除", true]])],
          note: "StatefulSet 要等旧 Pod 真正消失后才能复用相同名称，所以相应副本可能一直不可用。应等待 Node 恢复，或确认旧实例已彻底停止后再考虑强制删除。",
        }),
        ev({
          id: "dk7", at: 340100, src: "replicaset ctrl", dst: API, layer: "control", size: "2.3 KB", title: "重建两个副本", path: ["kcm", "api"],
          says: "ReplicaSet 还是做同一道算术题，期望 3 个，现有 1 个，因此创建 2 个。",
          info: "POST …/pods ×2（Scheduler → node-1）",
          decoded: [sec("重新清点副本", [["现有数量", "1 个（node-1）· 正在终止的 Pod 不计入"], ["创建内容", "web-…-t4c8e, web-…-v7m2kp", true], ["调度位置", "node-1 · 唯一仍在运行的 Node"]])],
          pods: { node2: ["other"], node1: ["other", "v1", "starting", "starting"] },
        }),
        ev({
          id: "dk8", at: 347000, src: "kubelet · node-1", dst: API, layer: "api", size: "0.9 KB", title: "恢复到三个", path: ["node1", "api"],
          says: "7 秒后，三个 web Pod 再次全部就绪，这次都在 node-1 上。",
          info: "PATCH …/pods/…/status Ready=True (×2)",
          decoded: [sec("恢复后", [["提供服务的 web Pod", "3 个全部就绪", true], ["断电后经过的时间", "约 5 分 47 秒"], ["没有迁移原来的 Pod", "这些都是新建的 Pod"]])],
          pods: { node1: ["other", "v1", "v1", "v1"] },
          note: "运行中的 Pod 不会直接从一个 Node 搬到另一个 Node。这里说的重新调度，是在可用 Node 上新建 Pod。它有新的 IP，也不保留原来进程的内存。",
        }),
      ],
    },
    {
      title: "Node 恢复",
      subtitle: "重新供电，清理旧对象",
      body: "供电恢复。node-2 上的 kubelet 重新启动，恢复续约并上报 Ready。Node Lifecycle Controller 随即移除污点。kubelet 首先清理遗留状态。它看到两个处于 Terminating 的 Pod，确认容器已经不存在，旧对象终于被删除。Scheduler 以后可以再使用 node-2。原来的两个 web Pod 在四分钟前就已经由 node-1 上的新副本替代。Node 回归增加了可用容量，旧工作负载不会自动迁回。",
      facts: [
        ["Lease", "kubelet 启动时续约"],
        ["Ready", "Unknown → True · 移除污点"],
        ["旧 Pod", "已删除 · 已在其他 Node 重建"],
        ["负载分布", "以后调度新 Pod 时再平衡"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2"],
      events: [
        ev({
          id: "dk9", at: 600000, src: K2, dst: API, layer: "api", size: "0.2 KB", title: "恢复心跳", path: ["node2", "api"],
          says: "node-2 上的 kubelet 启动，照常续约。",
          info: `PUT ${LEASE}  renewTime 10:51:20Z`,
          decoded: [sec("续约", [["spec.renewTime", "10:51:20Z", true], ["持有者", "node-2 · 身份不变"], ["无法调度的 Pod", "确认 x2kqp 和 p8m4z 已不存在，移除对应对象", true]])],
        }),
        ev({
          id: "dk10", at: 600100, src: "node-lifecycle ctrl", dst: API, layer: "control", size: "0.5 KB", title: "重新就绪", path: ["kcm", "node2"],
          says: "Node 状态更新为 Ready，可以接收新 Pod，目前仍是空的。",
          info: "PATCH …/nodes/node-2 · Ready=True，移除污点",
          decoded: [sec("重新加入", [["conditions.Ready", "Unknown → True", true], ["污点", "已移除"], ["node-2 上的 Pod", "只接收 Scheduler 之后派来的 Pod"], ["集群", "恢复到 2 个 Node 的容量"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "最后一次续约 → 断电", layer: "api", start: 0, duration: 10000 },
    { value: "t2", label: "心跳超时 → NotReady", layer: "control", start: 10000, duration: 30000 },
    { value: "t3", label: "容忍时间倒计时", layer: "control", start: 40000, duration: 300000 },
    { value: "t4", label: "驱逐，在 node-1 重建", layer: "drop", start: 340000, duration: 7000 },
    { value: "t5", label: "node-2 恢复 Ready", layer: "control", start: 600000, duration: 200 },
  ],
  summary: {
    title: "从心跳缺失到恢复",
    body: "Control Plane 通过缺失的心跳发现 Node 失联。集群暂时少了一部分可用容量，等容忍时间到期，ReplicaSet Controller 就会补齐副本。本例用了 40 秒发现故障，300 秒等待恢复，7 秒重建。缩短前两个时间窗口可以更快切换，延长它们则能避免短暂波动引发频繁的驱逐和重建。",
    facts: [
      ["检测时间", "40 秒（本例的心跳超时）"],
      ["容忍时间", "300 秒（tolerationSeconds）"],
      ["下一课", "Node 如何加入集群"],
    ],
  },
}
