import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const HPA = "hpa ctrl"
const OP = "keda-operator"
const MS = "keda-metrics-apiserver"
const MQ = "RabbitMQ"
const METRIC = "s0-rabbitmq-jobs"
const QUEUE_URL = "GET /api/queues/%2F/jobs"

const so = (sub: string, state?: Resource["state"]): Resource => ({ kind: "scaledobject", name: "ScaledObject worker", sub, state })
const hpa = (sub: string, state?: Resource["state"]): Resource => ({ kind: "hpa", name: "HPA keda-hpa-worker", sub, state })
const dep = (n: number): Resource => ({ kind: "deployment", name: "Deployment worker", sub: `${n} 个副本` })


export const kedaScaleToZero: Lesson = {
  id: "keda-scale-to-zero",
  lang: "zh-CN",
  title: "用 KEDA 缩容到零",
  subtitle: "队列长度与外部指标",
  category: "app",
  seo: {
    title: "KEDA 如何根据队列长度从零扩容",
    description: "跟随 RabbitMQ 中的 30 个任务，看 KEDA 如何唤醒第一个 Pod，让 HPA 根据外部指标扩容，再经过冷却期回到零副本。",
  },
  actors: ["you", "cp", "node1", "node2", "rabbitmq", "worker-so", "worker-hpa", "worker-deploy"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: { "worker-deploy": dep(1) },
  lanes: {
    kubectl: "you",
    [API]: "control plane", [HPA]: "control plane",
    [OP]: "KEDA", [MS]: "KEDA",
    [MQ]: "RabbitMQ", checkout: "node-2",
    worker: "workers",
    "kubelet · node-2": "node-2",
  },
  overview: {
    body: "名为 worker 的 Deployment 从 RabbitMQ 的 jobs 队列中取任务。夜间大部分时间队列都是空的，默认的 Horizontal Pod Autoscaler（HPA） 却至少要保留一个副本，白白留着一个空闲的 worker。KEDA 能把它缩到零。它自己监看队列，任务到来时先把 Deployment 从零扩到一个副本，再通过外部指标 API 把队列长度提供给普通 HPA，由后者继续扩容。跟着这 30 个任务，看看从任务入队、队列清空到副本数回到零的全过程。",
    facts: [
      ["KEDA", "v2.21 · keda-operator, keda-metrics-apiserver"],
      ["触发器", "rabbitmq · jobs 队列 · 每个 worker 处理 10 条消息"],
      ["范围", "0 到 10 个 worker Pod"],
      ["0 ↔ 1", "由 KEDA 负责 · 1 ↔ N 由 HPA 负责"],
    ],
  },
  steps: [
    {
      title: "ScaledObject",
      subtitle: "KEDA 替你创建 HPA",
      body: "你给 worker 这个 Deployment 提交一份 ScaledObject，要求副本数在 0 到 10 之间，设置一个监听 RabbitMQ 的 jobs 队列的触发器，目标是每个 worker 对应 10 条消息。node-1 上的 KEDA Operator 看到它后，创建一个名为 keda-hpa-worker 的 HPA。这个 HPA 使用队列长度这项外部指标，minReplicas 设为 1。接着 Operator 检查队列，发现没有任务，就亲自把 Deployment 缩到零。",
      facts: [
        ["ScaledObject", "worker · 最少 0 个，最多 10 个"],
        ["触发器", "rabbitmq · 模式 QueueLength · 目标值 10"],
        ["HPA", `keda-hpa-worker · 外部指标 ${METRIC}`],
        ["默认值", "pollingInterval 30 s · cooldownPeriod 300 s"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "worker-so", "worker-hpa", "worker-deploy"],
      events: [
        ev({
          id: "kd1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "创建 ScaledObject", path: ["you", "api"],
          says: "你创建了一个指向 worker 这个 Deployment 的 ScaledObject。",
          info: "POST /apis/keda.sh/v1alpha1/namespaces/default/scaledobjects  worker",
          res: { "worker-so": so("0–10 · 队列 jobs", "creating") },
          decoded: [
            sec("期望配置（spec）", [["scaleTargetRef.name", "worker"], ["minReplicaCount", "0", true], ["maxReplicaCount", "10"], ["pollingInterval · cooldownPeriod", "未显式设置 · 默认 30 秒和 300 秒"]]),
            sec("triggers[0]", [["type", "rabbitmq"], ["queueName", "jobs"], ["mode · value", "QueueLength · 10", true], ["hostFromEnv", "RABBITMQ_URL · 来自 worker 自己的环境变量"]]),
          ],
        }),
        ev({
          id: "kd2", at: 300, src: OP, dst: API, layer: "control", size: "1.2 KB", title: "KEDA 创建 HPA", path: ["node1", "api"],
          says: "node-1 上的 Operator 给 Deployment 创建了一个依据外部指标扩缩容的 HPA。",
          info: "POST /apis/autoscaling/v2/namespaces/default/horizontalpodautoscalers  keda-hpa-worker",
          res: { "worker-so": so("0–10 · 队列 jobs", "active"), "worker-hpa": hpa("minReplicas 1 · 平均 10 条", "creating") },
          decoded: [sec("HPA 的 spec", [["scaleTargetRef", "Deployment worker"], ["minReplicas · maxReplicas", "1 · 10", true], ["metrics[0].type", "External"], ["metric.name", METRIC], ["目标", "AverageValue 10 · 每个 Pod 的目标值"], ["ownerReferences", "ScaledObject worker"]])],
          note: "这个 HPA 的下限是 1，所以 KEDA 自己负责 0 和 1 之间的切换，其余交给 HPA。",
        }),
        ev({
          id: "kd3", at: 800, src: OP, dst: MQ, layer: "net", size: "0.9 KB", title: "有任务吗", path: ["node1", "rabbitmq"],
          says: "Operator 询问 RabbitMQ，jobs 队列里有多少条消息。答案是零。",
          info: `${QUEUE_URL} → messages: 0`,
          decoded: [sec("扩缩器（scaler）", [["查询对象", "RabbitMQ 的管理 API"], ["消息数", "0", true], ["activationValue", "0 · 只有超过该值才激活"], ["结果", "未激活"]])],
        }),
        ev({
          id: "kd4", at: 900, src: OP, dst: API, layer: "api", size: "0.2 KB", title: "缩容到零", path: ["node1", "api"],
          says: "队列为空，Operator 把 Deployment 从一个副本缩到零。",
          info: "PATCH …/deployments/worker/scale  replicas 1 → 0",
          res: { "worker-deploy": dep(0), "worker-hpa": hpa("minReplicas 1 · 空闲", "active") },
          decoded: [sec("调整副本数", [["spec.replicas", "1 → 0", true], ["操作者", "由 keda-operator 负责，HPA 暂不介入"], ["此时的 HPA", "ScalingActive=False · 目标有 0 个副本"]])],
        }),
      ],
    },
    {
      title: "零副本时的轮询",
      subtitle: "worker 全停，KEDA 继续查询",
      body: "所有 worker 都已停下，总得有人留意新任务。KEDA 的 Operator 按 pollingInterval 设置的间隔查询 RabbitMQ 中 jobs 队列的长度，默认每 30 秒一次。只要长度还是 0，触发器就保持未激活，Deployment 也保持零副本。HPA 此时同样不动作，它不会调整当前副本数为零的这个目标。整个夜间，为了监听 worker 的任务，每 30 秒只需发出一个小小的 HTTP 请求。",
      facts: [
        ["轮询", "每 30 秒 · pollingInterval"],
        ["队列", "0 条消息"],
        ["worker", "0 个 Pod"],
        ["HPA", "ScalingActive=False · 暂停扩缩"],
      ],
      view: "cluster",
      focus: ["node1", "node2", "rabbitmq", "worker-deploy", "worker-so", "worker-hpa"],
      events: [
        ev({
          id: "kd5", at: 30800, src: OP, dst: MQ, layer: "net", size: "0.9 KB", title: "队列仍为空", path: ["node1", "rabbitmq"],
          says: "30 秒后，队列里依旧没有任务。",
          info: `${QUEUE_URL} → messages: 0`,
          decoded: [sec("轮询", [["间隔", "30 s", true], ["消息数", "0"], ["决策", "维持 0 个副本"]])],
          note: "pollingInterval 也决定了发现第一个任务最多要等多久。如果任务刚好在轮询后到达，可能要等近 30 秒才会被发现。",
        }),
      ],
    },
    {
      title: "激活工作负载",
      subtitle: "KEDA 负责从 0 到 1",
      body: "06:00，结账服务发布了 30 个任务。下一次轮询时，Operator 看到了 30 条消息。数量超过激活阈值 0，触发器进入活跃状态，Operator 直接把 Deployment 从零扩到一个副本。这一步由 KEDA 完成。Scheduler 把 Pod 放到 node-2，它启动后连接 RabbitMQ，取走第一个任务。",
      facts: [
        ["到达", "30 个任务"],
        ["激活条件", "30 > activationValue 0 → 已激活"],
        ["扩容", "0 → 1 · 由 keda-operator 执行"],
        ["第一个 Pod", "worker-…-6pqzt · node-2"],
      ],
      view: "cluster",
      focus: ["node1", "node2", "rabbitmq", "worker-deploy", "worker-so", "worker-hpa"],
      events: [
        ev({
          id: "kd6", at: 600000, src: "checkout", dst: MQ, layer: "net", size: "30 × 1 KB", title: "30 个任务入队", path: ["node2", "rabbitmq"],
          says: "结账服务向队列发布了 30 个任务。",
          info: "basic.publish × 30 · 交换机 \"\" · 路由键 jobs",
          decoded: [sec("队列 jobs", [["消息数", "0 → 30", true], ["使用方", "0"]])],
        }),
        ev({
          id: "kd7", at: 610800, src: OP, dst: MQ, layer: "net", size: "0.9 KB", title: "发现 30 条消息", path: ["node1", "rabbitmq"],
          says: "下次轮询时，Operator 看到 30 条消息正在等待。",
          info: `${QUEUE_URL} → messages: 30`,
          decoded: [sec("激活", [["消息数", "30", true], ["activationValue", "0"], ["30 > 0", "active"]])],
        }),
        ev({
          id: "kd8", at: 610900, src: OP, dst: API, layer: "api", size: "0.2 KB", title: "0 → 1", path: ["node1", "api"],
          says: "Operator 把 Deployment 从零扩到一个副本。",
          info: "PATCH …/deployments/worker/scale  replicas 0 → 1",
          res: { "worker-deploy": dep(1) },
          decoded: [sec("调整副本数", [["spec.replicas", "0 → 1", true], ["操作者", "keda-operator"], ["HPA", "已有 1 个副本，HPA 开始接管"]])],
        }),
        ev({
          id: "kd9", at: 615000, src: "kubelet · node-2", dst: API, layer: "api", size: "1.3 KB", title: "第一个 worker", path: ["node2", "api"],
          says: "worker 在 node-2 上启动并就绪。",
          info: "PATCH …/pods/worker-…-6pqzt/status  Ready=True",
          pods: { node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("冷启动", [["发现消息", "任务到达 10.8 秒后轮询发现"], ["Pod 启动", "4.1 秒 · node-2 上已有镜像"], ["取走首个任务", "任务发布 15 秒后", true]])],
        }),
      ],
    },
    {
      title: "HPA 接手",
      subtitle: "读取外部指标，算出副本数",
      body: `HPA Controller 每 15 秒向 API Server 查询一次指标 ${METRIC}。external.metrics.k8s.io 由 KEDA 的指标服务器提供，它通过 APIService 注册，API Server 把请求转发给它。KEDA 指标服务器读取队列长度，现在是 28，然后把数字返回。目标是每个 Pod 平均对应 10 条消息，所以 HPA 算出 ceil(28 / 10) = 3，把 Deployment 扩到三个副本。`,
      facts: [
        ["API", "external.metrics.k8s.io/v1beta1 · 通过 APIService 注册"],
        ["提供方", "keda-metrics-apiserver"],
        ["指标", `${METRIC} = 28`],
        ["期望副本数", "ceil(28 / 10) = 3"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2", "rabbitmq", "worker-so", "worker-hpa", "worker-deploy"],
      events: [
        ev({
          id: "kd10", at: 621000, src: HPA, dst: API, layer: "control", size: "0.3 KB", title: "请求指标", path: ["kcm", "api"],
          says: "HPA Controller 像发起其他 API 请求一样，查询队列指标。",
          info: `GET /apis/external.metrics.k8s.io/v1beta1/namespaces/default/${METRIC}?labelSelector=scaledobject.keda.sh/name=worker`,
          decoded: [sec("HPA Controller", [["运行位置", "kube-controller-manager"], ["间隔", "15 s · --horizontal-pod-autoscaler-sync-period"], ["查询对象", "外部指标 API", true]])],
        }),
        ev({
          id: "kd11", at: 621010, src: API, dst: MS, layer: "control", size: "0.3 KB", title: "转发给 KEDA", path: ["api", "node1"],
          says: "API Server 把请求转发到已注册该 API 组的 KEDA 指标服务器。",
          info: "APIService v1beta1.external.metrics.k8s.io → Service keda/keda-metrics-apiserver",
          decoded: [sec("聚合", [["APIService", "v1beta1.external.metrics.k8s.io", true], ["服务", "keda/keda-metrics-apiserver:443"], ["每个集群一个", "只能有一个适配器为 external.metrics.k8s.io 提供服务"]])],
          note: "同一版本的 external.metrics.k8s.io 只能由一个 APIService 提供。如果集群已经运行 Prometheus Adapter 等其他外部指标适配器，就得协调由谁提供这组 API。",
        }),
        ev({
          id: "kd12", at: 621200, src: MS, dst: MQ, layer: "net", size: "0.9 KB", title: "读取队列", path: ["node1", "rabbitmq"],
          says: "第一个 worker 已经取走两个任务。KEDA 读到当前队列长度是 28。",
          info: `${QUEUE_URL} → messages: 28`,
          decoded: [sec("扩缩器（scaler）", [["消息数", "28", true], ["指标", `${METRIC}`]])],
        }),
        ev({
          id: "kd13", at: 621300, src: MS, dst: HPA, layer: "control", size: "0.4 KB", title: "返回 28", path: ["api", "kcm"],
          says: "指标查询结果通过 API Server 回到 HPA。",
          info: `ExternalMetricValueList  ${METRIC} = 28`,
          decoded: [sec("items[0]", [["metricName", METRIC], ["值", "28", true], ["时间戳", "06:00:21"]])],
        }),
        ev({
          id: "kd14", at: 621400, src: HPA, dst: API, layer: "api", size: "0.2 KB", title: "扩到三个副本", path: ["kcm", "api"],
          says: "28 条消息，每个 Pod 对应 10 条，就需要 3 个 Pod。HPA 发起扩容。",
          info: "PATCH …/deployments/worker/scale  replicas 1 → 3",
          res: { "worker-deploy": dep(3), "worker-hpa": hpa("28 条 / 每个 Pod 10 条 → 3 个") },
          pods: { node1: ["other", "v1", "starting", "starting"], node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("用除法计算副本数", [["目标", "AverageValue 10"], ["指标", "28 · 整个队列的消息总数"], ["期望数量", "ceil(28 / 10) = 3", true], ["资源限制", "在 1 到 10 的范围内"]])],
        }),
      ],
    },
    {
      title: "处理剩余任务",
      subtitle: "队列空了，HPA 还在等",
      body: "三个 worker 同时从队列取任务。指标依次降到 18、7，最后是 0。HPA 建议的副本数也随之降低，直到下限 1。不过它没有立刻缩容。默认情况下，它要在 300 秒的稳定窗口内保留最高的建议值，避免两波任务之间短暂的空闲就让 Pod 被删掉。本例中，队列清空五分钟后，HPA 才把 Deployment 缩到一个副本。",
      facts: [
        ["队列", "约 80 秒从 28 降至 0"],
        ["HPA 期望", "1 · 已到下限"],
        ["稳定窗口", "缩容前观察 300 秒"],
        ["随后", "3 → 1"],
      ],
      view: "cluster",
      focus: ["kcm", "node1", "node2", "rabbitmq", "worker-hpa", "worker-deploy", "worker-so"],
      events: [
        ev({
          id: "kd15", at: 626000, src: "worker", dst: MQ, layer: "net", size: "1 KB", title: "worker 领取任务", path: ["node1", "rabbitmq"],
          says: "三个 worker 都在取任务，每完成一个就向 RabbitMQ 发回确认。",
          info: "basic.consume jobs · prefetch 1 · basic.ack",
          pods: { node1: ["other", "v1", "v2", "v2"], node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("队列 jobs", [["使用方", "3", true], ["每个工作进程", "一次处理一个任务 · 预取 1 条"], ["单个任务", "≈ 8 s"]])],
        }),
        ev({
          id: "kd16", at: 700000, src: MQ, dst: MS, layer: "net", size: "0.9 KB", title: "队列再次清空", path: ["rabbitmq", "node1"],
          says: "队列已经空了。HPA 下次计算时认为只需一个 worker。",
          info: `${METRIC} = 0 → 期望 1 个副本（下限）`,
          res: { "worker-hpa": hpa("0 / 10 → 1 · 等待 300 秒") },
          decoded: [sec("HPA", [["指标", "0"], ["期望数量", "ceil(0 / 10) = 0 → 取下限 1", true], ["缩容", "暂缓 · 稳定窗口为 300 秒"]])],
        }),
        ev({
          id: "kd17", at: 1000000, src: HPA, dst: API, layer: "api", size: "0.2 KB", title: "3 → 1", path: ["kcm", "api"],
          says: "建议副本数持续偏低五分钟后，HPA 把 Deployment 缩到一个副本。",
          info: "PATCH …/deployments/worker/scale  replicas 3 → 1",
          res: { "worker-deploy": dep(1), "worker-hpa": hpa("0 / 10 → 1") },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("缩容", [["spec.replicas", "3 → 1", true], ["之后", "behavior.scaleDown.stabilizationWindowSeconds 300"], ["这两个 Pod", "收到 SIGTERM · 工作进程应先完成手头的任务"]])],
          note: "如果 worker 在任务中途被终止，RabbitMQ 没收到完成确认，就会把任务交给其他 worker。耗时较长的任务需要相应调大 terminationGracePeriodSeconds，或改用 ScaledJob。",
        }),
      ],
    },
    {
      title: "回到零副本",
      subtitle: "冷却期与冷启动的代价",
      body: "任务处理完以后，Operator 每次轮询都看到空队列。从触发器最后一次活跃算起，经过 cooldownPeriod 指定的冷却期（默认 300 秒），Operator 把 Deployment 从一个副本缩到零，HPA 再次暂停工作。这样空闲时无需运行 worker，代价是下一批任务里的第一个要等到轮询发现它，再等 Pod 启动。如果这是个模型服务，启动过程还得算上加载模型的时间。",
      facts: [
        ["冷却期", "从最后一次活跃的轮询起算 300 秒"],
        ["缩容", "1 → 0 · 由 keda-operator 执行"],
        ["冷启动", "最多等待 30 秒轮询，再加上 Pod 启动时间"],
        ["长任务", "ScaledJob · 每条消息创建一个 Job"],
      ],
      view: "cluster",
      focus: ["api", "node1", "node2", "rabbitmq", "worker-so", "worker-deploy", "worker-hpa"],
      events: [
        ev({
          id: "kd18", at: 1005800, src: OP, dst: API, layer: "api", size: "0.2 KB", title: "1 → 0", path: ["node1", "api"],
          says: "冷却期已过，队列仍然为空，Operator 把 worker 缩到零副本。",
          info: "PATCH …/deployments/worker/scale  replicas 1 → 0",
          res: { "worker-deploy": dep(0), "worker-hpa": hpa("minReplicas 1 · 空闲") },
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
          decoded: [
            sec("冷却期", [["上次活跃时间", "06:01:40"], ["cooldownPeriod", "300 秒 · 仅在缩到 0 时使用", true], ["当前状态", "06:06:45 · 未激活"]]),
            sec("改用 ScaledJob", [["for", "持续几分钟甚至几个小时的任务"], ["作用", "每条消息创建一个 Kubernetes Job，让它一直跑到完成"], ["避免的问题", "缩容导致任务中途被终止"]]),
          ],
          note: "启用 HPAScaleToZero 特性门控后，Kubernetes 自带的 HPA 在满足条件时也能缩到零，但仍需要一个在没有 Pod 运行时也能上报的指标。本例中这个信息来自 KEDA 对队列的轮询。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "ScaledObject → HPA → 零副本", layer: "control", start: 0, duration: 900 },
    { value: "t2", label: "任务等待轮询", layer: "net", start: 600000, duration: 10800 },
    { value: "t3", label: "第一个 worker 启动", layer: "node", start: 610900, duration: 4100 },
    { value: "t4", label: "HPA 从 1 扩到 3", layer: "control", start: 621000, duration: 400 },
    { value: "t5", label: "队列清空", layer: "net", start: 621400, duration: 78600 },
    { value: "t6", label: "HPA 缩容稳定窗口", layer: "control", start: 700000, duration: 300000 },
    { value: "t7", label: "冷却期结束 → 0", layer: "control", start: 700000, duration: 305800 },
  ],
  timingNote: "时间来自一次示例运行。第一个 worker 要等多久才会启动，取决于任务在轮询间隔中的到达时间，以及 Pod 自身的启动耗时。",
  summary: {
    title: "零和一之间由 KEDA 负责",
    body: "KEDA 把扩缩容分成两段。零到一个副本之间，由 Operator 轮询队列并直接调整 Deployment，这样没有 Pod 运行时也能发现任务。一个副本以上交给普通 HPA。它通过 KEDA 指标服务器提供的外部指标 API 取得队列长度，除以每个 Pod 的目标值，算出副本数。冷却期结束后，KEDA 把副本数降回零。代价是下一轮第一个任务要等一次冷启动。",
    facts: [
      ["0 ↔ 1", "keda-operator · 每 30 秒轮询"],
      ["1 ↔ N", "HPA · external.metrics.k8s.io"],
      ["缩容", "HPA 稳定窗口 300 秒 · KEDA 冷却期 300 秒"],
      ["下一课", "启动模型服务"],
    ],
  },
}
