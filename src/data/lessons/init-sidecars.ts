import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CRI = "containerd"
const POD = "orders-7d4b9c6f5-r7k2m"
const DB = "db"

export const initSidecars: Lesson = {
  id: "init-sidecars",
  lang: "zh-CN",
  title: "Init Container 和 Sidecar",
  subtitle: "谁先启动，谁最后退出",
  category: "node",
  seo: {
    title: "Kubernetes 的 Init Container 和 Sidecar",
    description: "跟着 kubelet 看一个 Pod 里的容器如何依次启动。普通 Init Container 逐个运行到结束，原生 Sidecar 启动后常驻，应用最后启动，关闭时顺序反过来。",
  },
  actors: ["you", "cp", "node1", "node2"],
  opens: { node2: "initpod" },
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    "wait-for-db": "containers", migrate: "containers", "log-shipper": "containers", orders: "containers",
  },
  overview: {
    body: "同一 Pod 里的容器不一定同时启动。有些工作必须先做完，比如等待数据库、执行迁移、下载文件。有些程序则要一直陪着应用运行，比如日志采集器或代理。跟着 node-2 上的 kubelet 看看它如何启动一个 Pod。前两个 Init Container 依次运行，每个都要等它结束。原生 Sidecar 先于应用启动，并保持运行。最后才启动应用。关闭时，仍在运行的容器按相反顺序退出。",
    facts: [
      ["Init Container", "逐个运行，完成一个再启动下一个"],
      ["原生 Sidecar", "设置了 restartPolicy: Always 的 Init Container"],
      ["应用", "最后启动 · 最先停止"],
      ["支持版本", "原生 Sidecar 在 Kubernetes 1.33 进入稳定阶段"],
    ],
  },
  steps: [
    {
      title: "一个 Pod，四个容器",
      subtitle: "其中三个写在 initContainers 里",
      body: "你部署了一个新应用 orders。它的 Pod 模板在 initContainers 下列了三个容器，在 containers 下列了一个。wait-for-db 和 migrate 是普通 Init Container，各自完成一次任务后必须以退出码 0 结束。log-shipper 也列在 initContainers 里，但它设置了 restartPolicy: Always，因此是一个 Sidecar。Scheduler 算好 Pod 需要的资源，把它放到 node-2，接下来就由 kubelet 负责。",
      facts: [
        ["initContainers", "wait-for-db · migrate · log-shipper"],
        ["containers", "orders"],
        ["Sidecar", "log-shipper · restartPolicy: Always"],
        ["调度到", "node-2"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "kcm", "node2"],
      events: [
        ev({
          id: "is1", at: 0, src: "kubectl", dst: API, layer: "api", size: "2.6 KB", title: "部署 orders", path: ["you", "api"],
          says: "你提交了一个 Deployment。它的 Pod 包含三个 Init Container 和一个应用容器。",
          info: "POST /apis/apps/v1/namespaces/default/deployments",
          decoded: [
            sec("spec.template.spec.initContainers", [["[0] wait-for-db", "busybox · until nc -z db 5432; do sleep 2; done"], ["[1] migrate", "orders:2.4.0 · ./orders migrate up"], ["[2] log-shipper", "fluent-bit:4.0 · restartPolicy: Always", true]]),
            sec("spec.template.spec.containers", [["[0] orders", "orders:2.4.0 · :8080 · 写入 /var/log/app/orders.log"]]),
            sec("存储卷", [["app-logs", "emptyDir · 由 orders 和 log-shipper 挂载"]]),
          ],
        }),
        ev({
          id: "is2", at: 300, src: "replicaset ctrl", dst: API, layer: "api", size: "3.1 KB", title: "创建 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 创建了这个 Pod。",
          info: `POST /api/v1/namespaces/default/pods  ${POD}`,
          decoded: [sec("Pod", [["status.phase", "Pending"], ["Init Container", "3 个 · 按列出的顺序启动"], ["containers", "1"]])],
        }),
        ev({
          id: "is3", at: 420, src: "kube-scheduler", dst: API, layer: "control", size: "0.4 KB", title: "调度到 node-2", path: ["sched", "api"],
          says: "Scheduler 计算资源需求时把 Sidecar 和应用的请求量加在一起，将 Pod 放到了 node-2。",
          info: `POST pods/${POD}/binding · node-2`,
          decoded: [sec("资源请求", [["orders", "CPU 250m · 内存 256Mi"], ["log-shipper", "CPU 50m · 内存 64Mi · 全程运行，因此要加上它的用量", true], ["wait-for-db · migrate", "先运行，只在其中的最大请求量超过常驻容器之和时采用它"], ["Pod 所需资源", "CPU 300m · 内存 320Mi"]])],
          note: "本例中，会退出的 Init Container 和应用不会同时运行，Scheduler 只需为各阶段需求的最大值预留空间。Sidecar 和应用同时运行，因此它们的请求量要相加。",
        }),
        ev({
          id: "is4", at: 520, src: API, dst: KUBELET, layer: "node", size: "3.4 KB", title: "kubelet 收到通知", path: ["api", "node2"],
          says: "node-2 上的 kubelet 发现有 Pod 绑定到本机，开始启动它。",
          info: `WATCH ADDED Pod ${POD} · nodeName node-2`,
          pods: { node2: ["other", "v1", "v1", "starting"] },
          decoded: [sec("kubectl get pod", [["STATUS", "Init:0/3"], ["READY", "0/2 · 统计 orders 和 log-shipper"]])],
        }),
      ],
    },
    {
      title: "逐个启动",
      subtitle: "第一个 Init Container",
      body: "进入 node-2。kubelet 先让 containerd 创建 Pod 沙箱，准备网络命名空间和 pause 进程。随后只启动第一个 Init Container。wait-for-db 每两秒尝试连接一次数据库端口。数据库还在启动，前几次连接都被拒绝。八秒后端口有了回应，循环结束，容器以退出码 0 结束。此时 kubelet 才会考虑启动下一个容器。",
      facts: [
        ["沙箱", "网络命名空间 · pause · Pod IP 10.244.2.31"],
        ["正在运行", "只有 wait-for-db"],
        ["连接被拒", "共 4 次，间隔 2 秒"],
        ["退出码", "0 · Init:1/3"],
      ],
      view: "initpod",
      focus: ["ip.api", "ip.kubelet", "ip.cri", "ip.wait", "ip.db"],
      events: [
        ev({
          id: "is5", at: 600, src: KUBELET, dst: CRI, layer: "node", size: "1.2 KB", title: "先建沙箱", path: ["ip.kubelet", "ip.cri"],
          says: "在任何业务容器启动前，kubelet 先请 containerd 创建 Pod 沙箱，准备网络命名空间。",
          info: "gRPC RuntimeService/RunPodSandbox",
          decoded: [sec("Pod 沙箱", [["pause", "维持命名空间的生命周期"], ["CNI", "Pod IP 10.244.2.31"], ["存储卷", "app-logs，一个空目录"]])],
        }),
        ev({
          id: "is6", at: 900, src: CRI, dst: "wait-for-db", layer: "node", size: " - ", title: "启动第 1 个 Init Container", path: ["ip.cri", "ip.wait"],
          says: "containerd 启动 wait-for-db。Pod 中其他容器都还没运行。",
          info: "CreateContainer · StartContainer  wait-for-db",
          decoded: [sec("顺序", [["当前状态", "wait-for-db", true], ["等待中", "migrate · log-shipper · orders"], ["规则", "这个容器以退出码 0 结束后，下一个 Init Container 才启动"]])],
        }),
        ev({
          id: "is7", at: 1000, src: "wait-for-db", dst: DB, layer: "drop", size: "74 B", title: "连接被拒绝", path: ["ip.wait", "ip.db"],
          says: "数据库还没开始监听。连接被拒后，循环暂停两秒。",
          info: "nc -z db 5432 → connection refused",
          decoded: [sec("第 1 次尝试", [["db", "10.96.40.12:5432 → 仍在启动的 Postgres Pod"], ["结果", "RST · 连接被拒绝", true], ["循环", "执行 sleep 2，随后重试"]])],
          note: "重试循环在容器内部进行，此时 Init Container 本身并未失败。如果它以非零退出码结束，kubelet 才会在逐渐延长的等待后重启它。",
        }),
        ev({
          id: "is8", at: 9000, src: "wait-for-db", dst: DB, layer: "net", size: "74 B", title: "端口有响应", path: ["ip.wait", "ip.db"],
          says: "第五次尝试时，端口终于有了回应。",
          info: "nc -z db 5432 → 端口已开放",
          decoded: [sec("第 5 次尝试", [["SYN · SYN-ACK", "端口已开放", true], ["循环", "结束"]])],
        }),
        ev({
          id: "is9", at: 9050, src: "wait-for-db", dst: CRI, layer: "node", size: " - ", title: "退出码 0", path: ["ip.wait", "ip.cri"],
          says: "wait-for-db 以退出码 0 结束，containerd 通知 kubelet。",
          info: "容器 wait-for-db 已退出 · 退出码 0",
          decoded: [sec("状态", [["wait-for-db", "Terminated · Completed · 退出码 0", true], ["仅在这种情况下才会再运行", "整个 Pod 沙箱被重新创建"]])],
        }),
        ev({
          id: "is10", at: 9150, src: KUBELET, dst: API, layer: "api", size: "1.1 KB", title: "Init:1/3", path: ["ip.kubelet", "ip.api"],
          says: "kubelet 上报进度，现在运行 kubectl get pod 会看到 Init:1/3。",
          info: `PATCH pods/${POD}/status`,
          decoded: [sec("status.initContainerStatuses", [["wait-for-db", "terminated · Completed", true], ["migrate", "waiting · PodInitializing"], ["log-shipper", "waiting"]])],
        }),
      ],
    },
    {
      title: "Init Container 失败",
      subtitle: "重启，直到成功",
      body: "接下来启动 migrate。端口虽然开了，但 Postgres 仍在重放日志，拒绝登录，所以 migrate 以退出码 1 结束。Init Container 失败后，kubelet 等一段时间再启动它。间隔从 10 秒开始，逐次翻倍。等待期间，排在它后面的容器都不能启动。Pod 显示 Init:Error，持续失败时会显示 Init:CrashLoopBackOff。第二次尝试时，数据库已就绪，迁移顺利完成，migrate 以退出码 0 结束。既然迁移可能执行两次，就得确保重复执行也安全。",
      facts: [
        ["第 1 次", "退出码 1 · 数据库系统仍在启动"],
        ["退避", "从 10 秒开始翻倍 · 最长 5 分钟"],
        ["第 2 次", "已应用迁移 0042 · 退出码 0"],
        ["要求", "幂等 · 重复执行也安全"],
      ],
      view: "initpod",
      focus: ["ip.api", "ip.kubelet", "ip.cri", "ip.migrate", "ip.db"],
      events: [
        ev({
          id: "is11", at: 9250, src: CRI, dst: "migrate", layer: "node", size: " - ", title: "启动第 2 个 Init Container", path: ["ip.cri", "ip.migrate"],
          says: "wait-for-db 完成后，containerd 启动 migrate。",
          info: "CreateContainer · StartContainer  migrate",
          decoded: [sec("顺序", [["已完成", "wait-for-db"], ["当前状态", "migrate", true], ["等待中", "log-shipper · orders"]])],
        }),
        ev({
          id: "is12", at: 9700, src: "migrate", dst: DB, layer: "drop", size: "0.2 KB", title: "数据库还没准备好", path: ["ip.migrate", "ip.db"],
          says: "端口已开放，但 Postgres 正在恢复，仍拒绝登录。migrate 以退出码 1 结束。",
          info: "FATAL: the database system is starting up → 退出码 1",
          decoded: [sec("迁移容器 migrate", [["连接", "TCP 连接成功"], ["登录", "FATAL 57P03 · the database system is starting up", true], ["退出", "1"]])],
          note: "端口能连通并不代表数据库已经可用。如果前面的循环实际尝试登录，此时它还会继续等。",
        }),
        ev({
          id: "is13", at: 9800, src: KUBELET, dst: API, layer: "drop", size: "1.0 KB", title: "Init:Error", path: ["ip.kubelet", "ip.api"],
          says: "kubelet 记录失败，等 10 秒再试。",
          info: `PATCH pods/${POD}/status · Init:Error`,
          decoded: [sec("迁移容器 migrate", [["lastState", "terminated · Error · 退出码 1", true], ["restartCount", "1"], ["下次尝试", "10 秒后，之后依次等待 20、40 秒……最长 5 分钟"]])],
          note: "是否重试由 Pod 的 restartPolicy 决定。Deployment 创建的 Pod 使用 Always，所以会重试 Init Container。若 Pod 使用 Never，一次初始化失败就会让整个 Pod 失败。",
        }),
        ev({
          id: "is14", at: 19800, src: CRI, dst: "migrate", layer: "node", size: " - ", title: "再次尝试", path: ["ip.cri", "ip.migrate"],
          says: "10 秒后，migrate 又从头开始运行。",
          info: "StartContainer migrate · 第 2 次尝试",
          decoded: [sec("第 2 次尝试", [["镜像和命令都不变", "一个新容器"], ["wait-for-db", "已成功，不再运行"]])],
        }),
        ev({
          id: "is15", at: 26000, src: "migrate", dst: CRI, layer: "node", size: " - ", title: "迁移成功", path: ["ip.migrate", "ip.cri"],
          says: "这次登录成功，应用迁移 0042，随后以退出码 0 结束。",
          info: "已执行 0042_add_order_status · 退出码 0",
          decoded: [sec("迁移容器 migrate", [["本次执行", "0042_add_order_status", true], ["已执行过", "0001–0041 · 已查过 schema_migrations，跳过这些版本"], ["退出", "0"]])],
        }),
        ev({
          id: "is16", at: 26100, src: KUBELET, dst: API, layer: "api", size: "1.1 KB", title: "Init:2/3", path: ["ip.kubelet", "ip.api"],
          says: "三个 Init Container 中已有两个完成。",
          info: `PATCH pods/${POD}/status · Init:2/3`,
          decoded: [sec("status.initContainerStatuses", [["wait-for-db", "Completed"], ["migrate", "Completed · restartCount 1", true], ["log-shipper", "waiting"]])],
        }),
      ],
    },
    {
      title: "常驻的 Sidecar",
      subtitle: "启动成功就能继续",
      body: "第三个 Init Container 叫 log-shipper，它的 restartPolicy: Always 改变了等待条件。kubelet 只等它成功启动，无需等它退出。它会一直运行。接着应用容器 orders 启动。二者都挂载了同一个 emptyDir 卷，orders 往里面写日志文件，log-shipper 读取文件，逐行转发。Sidecar 先于应用启动，因此能从第一行日志开始采集。",
      facts: [
        ["log-shipper", "已启动 · 持续运行"],
        ["kubelet 等待", "启动成功 · 若配置了 startupProbe，就等探针通过"],
        ["接下来", "启动应用 orders"],
        ["共享目录", "/var/log/app · emptyDir"],
      ],
      view: "initpod",
      focus: ["ip.kubelet", "ip.cri", "ip.side", "ip.web", "ip.logs"],
      events: [
        ev({
          id: "is17", at: 26200, src: CRI, dst: "log-shipper", layer: "node", size: " - ", title: "启动 Sidecar", path: ["ip.cri", "ip.side"],
          says: "containerd 启动第三个 Init Container log-shipper。",
          info: "CreateContainer · StartContainer  log-shipper",
          decoded: [sec("initContainers[2]", [["restartPolicy", "Always", true], ["相当于", "Sidecar · 按顺序启动，之后持续运行"], ["startupProbe", "无 · 启动成功就足够了"]])],
        }),
        ev({
          id: "is18", at: 26600, src: "log-shipper", dst: CRI, layer: "node", size: " - ", title: "已启动就够了", path: ["ip.side", "ip.cri"],
          says: "Sidecar 已经运行。对这个 Sidecar 来说，kubelet 的等待条件已经满足。",
          info: "容器 log-shipper · 运行中",
          decoded: [sec("两者的差别", [["Init Container", "等到容器以退出码 0 结束"], ["Sidecar", "等到容器启动成功", true], ["Pod 状态", "Init:3/3 → PodInitializing"]])],
          note: "在原生 Sidecar 普及之前，Sidecar 通常只是另一个普通容器。应用和 Sidecar 启动顺序没有保证，代理或日志采集器可能错过应用刚启动时的流量或日志。",
        }),
        ev({
          id: "is19", at: 26700, src: CRI, dst: "orders", layer: "node", size: " - ", title: "轮到应用", path: ["ip.cri", "ip.web"],
          says: "普通 Init Container 都已完成，Sidecar 也已启动。containerd 启动 orders。",
          info: "CreateContainer · StartContainer  orders",
          decoded: [sec("顺序", [["wait-for-db · migrate", "completed"], ["log-shipper", "running", true], ["orders", "starting", true]])],
        }),
        ev({
          id: "is20", at: 28000, src: "orders", dst: "app-logs", layer: "state", size: "0.2 KB", title: "应用写日志", path: ["ip.web", "ip.logs"],
          says: "orders 把第一行日志写入共享卷。",
          info: "/var/log/app/orders.log · 监听 :8080",
          decoded: [sec("写入", [["文件", "/var/log/app/orders.log"], ["卷", "app-logs · node-2 磁盘上的 emptyDir"]])],
        }),
        ev({
          id: "is21", at: 28200, src: "log-shipper", dst: "app-logs", layer: "state", size: "0.2 KB", title: "Sidecar 读日志", path: ["ip.side", "ip.logs"],
          says: "已在运行的 log-shipper 持续读取同一文件的新内容，逐行发送。",
          info: "tail /var/log/app/orders.log → 转发日志",
          decoded: [sec("日志转发容器 log-shipper", [["读取", "/var/log/app/*.log", true], ["第一行", "没有漏掉 · orders 启动前它就已经在运行"]])],
        }),
      ],
    },
    {
      title: "并肩运行",
      subtitle: "两个容器可以各自重启",
      body: "orders 通过就绪检查，Pod 进入 Ready 状态。kubectl 显示 2/2，因为 Sidecar 也算作运行中的容器，如果配置了就绪探针，结果也会计入。后来 log-shipper 用尽内存，被内核终止。kubelet 按照 restartPolicy: Always 单独重启 Sidecar。orders 无需重启，本例中应用仍能提供服务。Sidecar 只是启动得更早，重启方式和普通容器一样。",
      facts: [
        ["就绪", "2/2 · orders 和 log-shipper"],
        ["Sidecar 退出", "OOMKilled · 单独重启"],
        ["应用", "无需重启 · 仍然就绪"],
        ["重启计数", "log-shipper 1 · orders 0"],
      ],
      view: "initpod",
      focus: ["ip.api", "ip.kubelet", "ip.cri", "ip.side", "ip.web"],
      events: [
        ev({
          id: "is22", at: 33000, src: KUBELET, dst: API, layer: "api", size: "1.2 KB", title: "就绪", path: ["ip.kubelet", "ip.api"],
          says: "orders 通过就绪检查。Pod 状态变为 Ready，加入 Service 的可用端点。",
          info: `PATCH pods/${POD}/status · Ready=True`,
          pods: { node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("kubectl get pod", [["READY", "2/2", true], ["STATUS", "Running"], ["RESTARTS", "1 · 包含 migrate 的那次重试"]])],
        }),
        ev({
          id: "is23", at: 5 * 60000, src: "log-shipper", dst: CRI, layer: "drop", size: " - ", title: "Sidecar 被终止", path: ["ip.side", "ip.cri"],
          says: "日志量突增，log-shipper 超过内存上限，内核将它终止。",
          info: "容器 log-shipper 已退出 · 137 · OOMKilled",
          decoded: [sec("日志转发容器 log-shipper", [["上限", "64Mi"], ["原因", "OOMKilled", true], ["orders", "未受影响 · 有独立的 cgroup 和内存限制"]])],
        }),
        ev({
          id: "is24", at: 5 * 60000 + 300, src: CRI, dst: "log-shipper", layer: "node", size: " - ", title: "单独重启 Sidecar", path: ["ip.cri", "ip.side"],
          says: "kubelet 重新启动 Sidecar。应用仍在运行，继续提供服务。",
          info: "StartContainer  log-shipper · restartCount 1",
          decoded: [sec("重启", [["log-shipper", "restartCount 1", true], ["orders", "未受影响 · Ready"], ["停机期间写入的行", "仍在文件里，恢复后继续读取"]])],
          note: "应用已经启动后，Sidecar 退出仍会被重启。普通 Init Container 正常完成后就不会这样重启。这就是在 Init Container 上设置 restartPolicy: Always 带来的区别。",
        }),
      ],
    },
    {
      title: "按相反顺序停止",
      subtitle: "应用先停，Sidecar 最后退出",
      body: "之后这个 Pod 被删除。kubelet 按启动的相反顺序停止仍在运行的容器。orders 最先收到 SIGTERM，处理完手里的请求后退出。等它结束，log-shipper 才收到 SIGTERM，这样它就能在退出前发完应用的最后几行日志。旧式 Sidecar 和应用可能同时收到 SIGTERM，导致日志采集器在应用写完日志前就退出。相同的机制也让 Job 可以正常结束，主容器完成后，它的 Sidecar 也会被停止。",
      facts: [
        ["先停止", "orders · 收到 SIGTERM · 4 秒后退出"],
        ["再停止", "log-shipper · 收到 SIGTERM · 发完剩余日志后退出"],
        ["宽限期", "两个容器共用 30 秒"],
        ["用于 Job 时", "主容器完成后停止 Sidecar"],
      ],
      view: "initpod",
      focus: ["ip.api", "ip.kubelet", "ip.cri", "ip.side", "ip.web", "ip.logs"],
      events: [
        ev({
          id: "is25", at: 60 * 60000, src: API, dst: KUBELET, layer: "control", size: "1.3 KB", title: "删除 Pod", path: ["ip.api", "ip.kubelet"],
          says: "Pod 被标上 deletionTimestamp，kubelet 开始关闭它。",
          info: `WATCH MODIFIED Pod ${POD} · deletionGracePeriodSeconds 30`,
          pods: { node2: ["other", "v1", "v1", "terminating"] },
          decoded: [sec("关闭", [["宽限期", "30 s"], ["顺序", "先关闭应用容器，再按逆序关闭 Sidecar", true]])],
        }),
        ev({
          id: "is26", at: 60 * 60000 + 100, src: CRI, dst: "orders", layer: "node", size: " - ", title: "给应用发 SIGTERM", path: ["ip.cri", "ip.web"],
          says: "orders 先收到 SIGTERM。log-shipper 继续运行。",
          info: "StopContainer  orders · SIGTERM",
          decoded: [sec("当前状态", [["orders", "SIGTERM · 正在处理剩余请求", true], ["log-shipper", "running · 继续读取文件"]])],
        }),
        ev({
          id: "is27", at: 60 * 60000 + 4100, src: "orders", dst: "app-logs", layer: "state", size: "0.1 KB", title: "最后一行日志", path: ["ip.web", "ip.logs"],
          says: "orders 写完最后一行日志，以退出码 0 结束。",
          info: "/var/log/app/orders.log · shutdown complete → 退出码 0",
          decoded: [sec("orders 容器", [["最后一行", "shutdown complete"], ["退出", "0 · 用时 4 秒"]])],
        }),
        ev({
          id: "is28", at: 60 * 60000 + 4200, src: CRI, dst: "log-shipper", layer: "node", size: " - ", title: "轮到 Sidecar", path: ["ip.cri", "ip.side"],
          says: "应用已经退出，kubelet 这才给 log-shipper 发送 SIGTERM。它已读完所有日志。",
          info: "StopContainer  log-shipper · SIGTERM",
          decoded: [sec("日志转发容器 log-shipper", [["已发送", "每一行都发出去了，包括 shutdown complete", true], ["剩余时间", "宽限期还剩 26 秒"]])],
        }),
        ev({
          id: "is29", at: 60 * 60000 + 4900, src: KUBELET, dst: API, layer: "api", size: "0.3 KB", title: "Pod 已删除", path: ["ip.kubelet", "ip.api"],
          says: "两个容器都已退出。kubelet 移除沙箱，彻底删除 Pod。",
          info: `DELETE pods/${POD} · gracePeriodSeconds=0`,
          pods: { node2: ["other", "v1", "v1"] },
          decoded: [sec("已移除", [["containers", "先停 orders，再停 log-shipper"], ["沙箱", "pause 已停止 · Pod IP 已释放"], ["emptyDir", "随 Pod 一起删除"]])],
          note: "对 Job 来说，这个顺序能让任务顺利完成。旧式 Sidecar 如果一直不自行退出，整个 Pod 也无法结束。",
        }),
      ],
    },
  ],
  timingNote: "时间标记表示先后顺序和大致耗时。实际等待时间取决于数据库、镜像和重试间隔。",
  timing: [
    { value: "t1", label: "调度到 node-2", layer: "control", start: 0, duration: 520 },
    { value: "t2", label: "wait-for-db 循环等待", layer: "node", start: 900, duration: 8150 },
    { value: "t3", label: "migrate 失败、等待、成功", layer: "drop", start: 9250, duration: 16750 },
    { value: "t4", label: "先启动 Sidecar，再启动应用", layer: "node", start: 26200, duration: 6800 },
    { value: "t5", label: "单独重启 Sidecar", layer: "node", start: 5 * 60000, duration: 300 },
    { value: "t6", label: "按相反顺序退出", layer: "node", start: 60 * 60000, duration: 4900 },
  ],
  summary: {
    title: "可以依赖的启动顺序",
    body: "kubelet 先创建沙箱，再按顺序启动 Init Container。这里每个普通 Init Container 都必须以退出码 0 结束，失败了就重试。原生 Sidecar 是常驻的 Init Container，kubelet 等它启动成功就继续，Sidecar 意外退出时会单独重启，关闭 Pod 时则等应用退出后才停止它。应用最后启动，最先停止。启动应用前必须做完的事，交给能安全重试的 Init Container。需要陪伴应用整个运行过程的工作，交给 Sidecar。",
    facts: [
      ["Init Container", "按顺序运行到完成 · 失败时按策略重试"],
      ["Sidecar", "restartPolicy: Always · 先于应用启动"],
      ["关闭", "应用先停 · Sidecar 随后按逆序停止"],
      ["下一课", "内存超限与 OOMKilled"],
    ],
  },
}
