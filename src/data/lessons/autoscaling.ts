import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const MS = "metrics-server"
const HPA = "hpa ctrl"
const RS = "web-6f7c9d8b4"

export const autoscaling: Lesson = {
  id: "autoscaling",
  lang: "zh-CN",
  title: "自动扩缩容",
  subtitle: "HPA 与 metrics-server",
  category: "app",
  seo: {
    title: "Kubernetes 的 HPA 如何决定副本数",
    description: "从 cAdvisor 到 metrics-server，跟着 CPU 指标进入 HPA，看它怎样算出需要多少副本并触发扩容。",
  },
  actors: ["you", "cp", "node1", "node2", "web-hpa", "web-deploy", "web-rs"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: {
    "web-hpa": { kind: "hpa", name: "HPA web", sub: "目标 60% · 2–10 个" },
    "web-deploy": { kind: "deployment", name: "Deployment web", sub: "3 个副本" },
    "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3/3 个 Pod" },
  },
  lanes: {
    [MS]: "metrics-server", [HPA]: "HPA",
    "kubelet · node-1": "node-1", "kubelet · node-2": "node-2",
  },
  overview: {
    body: "促销活动让 web 服务的流量翻倍，CPU 用量上升。Horizontal Pod Autoscaler（HPA） 算出需要的副本数，新的 Pod 随之出现。不过在 HPA 作出决定前，得先有人统计每个 Pod 用了多少 CPU。我们从各 Node kubelet 内置的 cAdvisor 讲起，看看这些数据最后怎样变成一道除法题。",
    facts: [
      ["触发条件", "每个 Pod 申请 500m CPU，实际用了 600m"],
      ["目标", "请求量的 60%"],
      ["公式", "期望副本数 = ceil(3 × 120% / 60%) = 6"],
      ["来源", "metrics.k8s.io · 每 15 秒采集一次"],
    ],
  },
  steps: [
    {
      title: "数据从哪来",
      subtitle: "从 cAdvisor 到 metrics-server",
      body: "Pod 的 CPU 用量分散记录在各 Node 的 /sys/fs/cgroup 下。每个 kubelet 内置的 cAdvisor 读取本机 cgroup 计数器，kubelet 再通过 /metrics/resource 接口提供这些数字。集群插件 metrics-server 每 15 秒抓取一次所有 Node 上的这个接口，通过 API Server 的聚合层，把结果以额外的 API 组 metrics.k8s.io 提供出来。",
      facts: [
        ["读取", "各 Node 的 cgroup 计数器"],
        ["抓取", "kubelet 的 /metrics/resource · 每 15 秒"],
        ["提供方式", "通过聚合层提供 metrics.k8s.io"],
        ["延迟", "指标通常反映约 15 到 45 秒前的状态"],
      ],
      view: "cluster",
      focus: ["api", "node1", "node2"],
      events: [
        ev({
          id: "hp1", at: 0, src: "kubelet · node-1", dst: MS, layer: "control", size: "38 KB", title: "采集 node-1", path: ["node1", "api"],
          says: "metrics-server 向各 Node 的 kubelet 拉取本机 Pod 的资源指标。",
          info: "GET https://10.0.1.11:10250/metrics/resource",
          decoded: [sec("抓取资源指标", [["来源", "kubelet 内的 cAdvisor"], ["每个 Pod", "CPU 使用量（累计秒数）与内存工作集"], ["间隔", "15 s", true]])],
        }),
        ev({
          id: "hp2", at: 15, src: "kubelet · node-2", dst: MS, layer: "control", size: "52 KB", title: "采集 node-2", path: ["node2", "api"],
          says: "node-2 响应同样的请求，这里有两个 web Pod。",
          info: "GET https://10.0.1.12:10250/metrics/resource",
          decoded: [sec("收到的内容", [["web-…-x2kqp", "CPU 612m · 内存 231Mi"], ["web-…-p8m4z", "CPU 588m · 内存 226Mi"], ["数据滞后时间", "< 15 s"]])],
        }),
        ev({
          id: "hp3", at: 100, src: MS, dst: API, layer: "api", size: "1.8 KB", title: "发布指标", path: ["api", "api"],
          says: "汇总后的指标和其他资源一样，可以通过 API Server 查询。",
          info: "GET /apis/metrics.k8s.io/v1beta1/namespaces/default/pods",
          decoded: [sec("聚合层", [["APIService", "v1beta1.metrics.k8s.io → metrics-server"], ["后端", "在内存中，不写入 etcd"], ["使用方", "HPA, kubectl top"]])],
        }),
      ],
    },
    {
      title: "计算副本数",
      subtitle: "相除后向上取整",
      body: `HPA Controller 读取 HPA 对象中的 CPU 目标利用率 60%，再取最新指标。每个 Pod 实际使用 600m，申请了 500m，利用率就是 120%。期望副本数等于当前副本数乘以当前利用率，再除以目标利用率，结果向上取整。这里是 3 × 120 / 60 = 6。关键是利用率的分母来自 requests。如果缺少 CPU 请求量，就无法算出对应的利用率，也就无法据此正确扩缩容。`,
      facts: [
        ["用量", "平均每个 Pod 600m"],
        ["请求量", "500m → 利用率 120%"],
        ["期望副本数", "ceil(3 × 120 / 60) = 6"],
        ["范围", "minReplicas 2 · maxReplicas 10"],
      ],
      view: "cluster",
      focus: ["web-hpa", "web-deploy", "web-rs"],
      events: [
        ev({
          id: "hp4", at: 200, src: HPA, dst: HPA, layer: "control", size: " - ", title: "计算结果", path: ["web-hpa", "web-hpa"],
          says: "HPA 读取指标和目标值，算出需要六个副本。",
          info: "3 × (600m / 500m) / 0.6 → 6",
          res: { "web-hpa": { kind: "hpa", name: "HPA web", sub: "120% → 期望 6 个" } },
          decoded: [sec("计算目标副本数", [["当前值", "3 个副本"], ["利用率", "600m / 500m = 120%", true], ["目标", "60%"], ["期望数量", "ceil(3 × 120/60) = 6", true], ["限制在范围内", "2 ≤ 6 ≤ 10"]])],
          note: "requests 直接决定分母。同样使用 600m，若申请的是 1000m，利用率就只有 60%，刚好达标，无需扩容。HPA 根据负载与声明需求的比例做决定。",
        }),
      ],
    },
    {
      title: "执行扩容",
      subtitle: "修改副本数，其他组件接手",
      body: `HPA 能调整的是一个数字。它向 web 这个 Deployment 提交补丁，把副本数从 3 改为 6。后面的步骤我们都见过。Deployment Controller 调高 ReplicaSet 的副本数，ReplicaSet Controller 再创建 3 个 Pod，Scheduler 把两个放到 node-1，一个放到 node-2，再由各自的 kubelet 启动。HPA 不直接创建或调度 Pod，它只需要写入目标副本数。`,
      facts: [
        ["补丁", "spec.replicas 3 → 6"],
        ["后续动作", "Deployment → ReplicaSet → 3 个 Pod"],
        ["调度结果", "node-1 新增 2 个 · node-2 新增 1 个"],
        ["就绪耗时", "约 12 秒（已有镜像缓存）"],
      ],
      view: "cluster",
      focus: ["web-hpa", "web-deploy", "web-rs", "node1", "node2"],
      pods: { node1: ["other", "v1", "starting", "starting"], node2: ["other", "v1", "v1", "starting"] },
      events: [
        ev({
          id: "hp5", at: 300, src: HPA, dst: API, layer: "api", size: "0.2 KB", title: "扩到六个副本", path: ["web-hpa", "web-deploy"],
          says: "HPA 写入计算出来的数字，副本数改为 6。",
          info: "PATCH …/deployments/web  replicas 3 → 6",
          res: { "web-deploy": { kind: "deployment", name: "Deployment web", sub: "副本数 3 → 6" } },
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 6", true], ["依据", "autoscaling/web（HPA 对象）"], ["后续机制", "和部署应用那节课的流程完全一样"]])],
        }),
        ev({
          id: "hp6", at: 380, src: "deployment ctrl", dst: API, layer: "control", size: "2.3 KB", title: "三个新 Pod", path: ["web-deploy", "web-rs"],
          says: "Controller 依次响应变化，三个新 Pod 创建出来，Scheduler 将它们分散放置。",
          info: `PATCH …/replicasets/${RS} replicas=6 · 发送 3 次 POST 并绑定 Node`,
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "6 个 Pod · 3 个启动中" } },
          decoded: [sec("后续连锁变化", [["调整后的 ReplicaSet", "3 → 6"], ["已创建", "web-…-m8x4t, -q2k7v, -z9h3n"], ["调度位置", "node-1, node-1, node-2", true]])],
        }),
      ],
    },
    {
      title: "负载趋于稳定",
      subtitle: "新 Pod 带来新的计算结果",
      body: `三个新 Pod 已经处于 Running，但还没有可直接使用的指标。第一批数据可能要等 15 到 45 秒，而且启动初期的 CPU 用量接近零。等指标到齐，平均利用率降了下来。六个 Pod 分担促销流量，每个约为 58%。虽然略低于目标值，却仍在 54% 到 66% 的容忍区间内。HPA 有意保持副本数不变，以免为了微小偏差反复扩缩。`,
      facts: [
        ["新 Pod", "约 40 秒后才有指标"],
        ["平均利用率下降", "120% → 58%"],
        ["容忍度", "目标值的 ±10% 以内不调整"],
        ["容忍区间", "54% 到 66% · 保持不变"],
      ],
      view: "cluster",
      focus: ["web-hpa", "web-deploy", "web-rs", "node1", "node2"],
      pods: { node1: ["other", "v1", "v1", "v1"], node2: ["other", "v1", "v1", "v1"] },
      events: [
        ev({
          id: "hp7", at: 60000, src: MS, dst: HPA, layer: "control", size: "3.4 KB", title: "重新计算", path: ["web-hpa", "web-hpa"],
          says: "六个 Pod 的数据都到齐后，利用率略低于目标值。",
          info: "6 个 Pod · 平均 290m / 500m = 58%",
          res: {
            "web-hpa": { kind: "hpa", name: "HPA web", sub: "58% · 容忍范围内，保持不变" },
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "6/6 个 Pod" },
          },
          decoded: [sec("稳定后", [["每个 Pod 的平均值", "≈ 290m"], ["利用率", "58%", true], ["目标", "60% ± 10% 的相对容差 → 54% 至 66%"], ["决策", "不调整副本数"]])],
          note: "59.5% 和 60.5% 反映的负载几乎一样。如果没有容忍区间，HPA 可能因为轻微波动不停地增加和减少副本。",
        }),
      ],
    },
    {
      title: "慢慢缩容",
      subtitle: "缩容前多观察一段时间",
      body: `凌晨两点，促销结束，平均利用率降到 30%。公式给出 ceil(6 × 30/60) = 3，但 HPA 会谨慎地缩容。它使用一个默认 300 秒的稳定窗口，取窗口内建议副本数的最大值。等此前较高的建议值移出窗口，才会减少副本。本例中优先删除较新的 Pod。这样负载突增时能及时扩容，短暂回落时也不会立刻撤掉刚增加的容量。`,
      facts: [
        ["夜间负载", "平均 30% → 期望 3 个副本"],
        ["稳定窗口", "300 秒 · 取窗口内最大值"],
        ["删除顺序", "本例优先删除较新的 Pod"],
        ["策略", "及时扩容 · 谨慎缩容"],
      ],
      view: "cluster",
      focus: ["web-hpa", "web-deploy", "web-rs", "node1", "node2"],
      events: [
        ev({
          id: "hp8", at: 120000, src: HPA, dst: HPA, layer: "control", size: " - ", title: "考虑缩容", path: ["web-hpa", "web-hpa"],
          says: "负载下降，算出来只需三个副本，但这次缩容还要等五分钟。",
          info: "期望 3 个副本 · 进入缩容稳定窗口",
          res: { "web-hpa": { kind: "hpa", name: "HPA web", sub: "30% → 期望 3 个 · 等待中" } },
          decoded: [sec("缩容策略", [["利用率", "30%"], ["期望数量", "ceil(6 × 30/60) = 3", true], ["时间窗口", "过去 300 秒的历史记录"], ["选择", "取窗口内最大的期望副本数，避免过快缩容"]])],
        }),
        ev({
          id: "hp9", at: 420300, src: HPA, dst: API, layer: "api", size: "0.2 KB", title: "缩回三个副本", path: ["web-hpa", "web-deploy"],
          says: "稳定窗口内已经没有更高的建议值，于是缩回三个副本，较新的 Pod 先被移除。",
          info: "PATCH …/deployments/web  replicas 6 → 3",
          res: {
            "web-hpa": { kind: "hpa", name: "HPA web", sub: "稳定在 3 个副本" },
            "web-deploy": { kind: "deployment", name: "Deployment web", sub: "3 个副本" },
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3/3 个 Pod" },
          },
          decoded: [sec("300 秒后", [["决策", "采用 3 个副本的建议"], ["已移除", "之前扩容时增加的 3 个 Pod", true], ["每次退出", "见优雅关闭那节课"]])],
          note: "HPA 只能调整副本数，不能为集群增加机器。这里两台 Node 放得下六个 Pod。再扩下去如果超出 Node 容量，新 Pod 就会保持 Pending，要等 Cluster Autoscaler 单独决定是否添加 Node。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "采集并提供指标", layer: "control", start: 0, duration: 100 },
    { value: "t2", label: "计算副本数", layer: "control", start: 200, duration: 100 },
    { value: "t3", label: "提交补丁 → 3 个新 Pod 就绪", layer: "control", start: 300, duration: 11700 },
    { value: "t4", label: "新指标 58% → 保持不变", layer: "control", start: 60000, duration: 300 },
    { value: "t5", label: "夜间等待窗口结束后缩容", layer: "control", start: 120000, duration: 300300 },
  ],
  summary: {
    title: "HPA 怎样算出副本数",
    body: "HPA Controller 会反复检查 Pod 的 CPU 利用率，计算需要多少个副本。采集组件把内核 cgroup 计数器转换成可以查询的 API 指标，HPA 用请求量计算利用率，代入公式并向上取整，最终只修改 Deployment 上的一个整数。创建 Pod、调度和更新端点，都由前几课介绍过的组件接手。",
    facts: [
      ["调整对象", "一个整数 · spec.replicas"],
      ["为什么要设置 requests", "它是利用率的分母"],
      ["下一课", "用 KEDA 缩容到零"],
    ],
  },
}
