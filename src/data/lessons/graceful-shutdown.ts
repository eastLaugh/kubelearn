import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const PROXY = "kube-proxy · node-1"
const POD = "web-…-p8m4z"
const CLIENT = "198.51.100.7"

export const gracefulShutdown: Lesson = {
  id: "graceful-shutdown",
  lang: "zh-CN",
  title: "优雅关闭",
  subtitle: "SIGTERM 和端点更新的时间差",
  category: "app",
  seo: {
    title: "Kubernetes 如何用 SIGTERM 优雅关闭 Pod",
    description: "了解 preStop、SIGTERM 和 30 秒终止宽限期的关系，看看为什么 Pod 开始关闭后仍会收到请求，以及怎样减少请求中断。",
  },
  actors: ["cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "node-2", "containerd · node-2": "node-2", [PROXY]: "kube-proxy",
    [POD]: "Pod p8m4z", "web-…-x2kqp": "Pod x2kqp", [CLIENT]: "client",
  },
  overview: {
    body: "删除 Pod 时，两件事同时开始。Control Plane 要把它从 Service 的可用端点中移除，kubelet 则要停止容器。两边进度不同步，所以应用开始关闭后仍可能收到请求。优雅关闭的关键，是在转发规则更新期间让应用再服务一会儿。这里的时间取自一次示例运行，Kubernetes 并不保证变更会在这些时间内传播完毕。",
    facts: [
      ["Pod", `${POD} · 删除时每分钟处理 12 个请求`],
      ["宽限期", "terminationGracePeriodSeconds 30"],
      ["preStop", "sleep 5 · 本例的选择"],
      ["时间差", "端点更新到 iptables 生效 · 无固定上限"],
      ["耗时", "仅为一次示例，并非保证值"],
    ],
  },
  steps: [
    {
      title: "两边同时开始",
      subtitle: "没有组件负责同步进度",
      body: `删除请求到达后，两个流程并行推进。在 Control Plane，EndpointSlice Controller 将 10.244.2.18 从 Service web 的可用端点中移除。在 Node 上，kubelet 开始 30 秒的终止倒计时。问题出在两者之间。各 Node 上的 kube-proxy 都要收到端点变化并改写 iptables 规则，新连接才不会再被送到这里。这段时间取决于 watch 传递事件的延迟、kube-proxy 等待下一次同步的时间，以及实际写入规则的耗时。minSyncPeriod 只影响其中第二项。`,
      facts: [
        ["流程一", "端点从可用列表中移除"],
        ["流程二", "kubelet 开始 30 秒倒计时"],
        ["中间环节", "各 Node 的 kube-proxy 都要更新规则"],
        ["时间差", "事件传递 + 等待同步 + 写入规则 · 无固定上限"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2"],
      pods: { node2: ["other", "v1", "terminating"] },
      events: [
        ev({
          id: "gs1", at: 0, src: "endpointslice ctrl", dst: API, layer: "api", size: "0.7 KB", title: "移除可用端点", path: ["kcm", "api"],
          says: "这个 Pod 在服务端点列表中被标为未就绪，按新状态它不该再接收新流量。",
          info: "PUT …/endpointslices/web-7xk2p · 10.244.2.18 正在终止",
          decoded: [sec("EndpointSlice", [["10.244.2.18", "ready=true → false · terminating=true", true], ["就绪端点", "3 个中有 2 个已就绪"]])],
        }),
        ev({
          id: "gs2", at: 10, src: API, dst: KUBELET, layer: "control", size: "2.4 KB", title: "倒计时开始", path: ["node2", "node2"],
          says: "kubelet 启动 30 秒倒计时，网络转发规则还没收到变化。",
          info: `WATCH MODIFIED Pod ${POD} (deletionTimestamp)`,
          decoded: [sec("开始关闭", [["gracePeriod", "30 s", true], ["先执行", "preStop 钩子（如果有）"], ["再执行", "SIGTERM"], ["当前网络状态", "流量仍会发往 10.244.2.18 · 两边进度不同步"]])],
        }),
        ev({
          id: "gs3", at: 25, src: PROXY, dst: PROXY, layer: "net", size: " - ", title: "收到通知，尚未生效", path: ["node1", "node1"],
          says: "本例中 node-1 上的 kube-proxy 在 25 ms 内就收到了事件，但规则还没有改写。其他 Node 也可能晚些才收到。",
          info: "EndpointSlice 变更已入队，尚未更新 iptables",
          decoded: [sec("变更传播", [["watch 推送", "这里约为 15 ms · 没有固定上限"], ["minSyncPeriod", "1 秒 · 两次同步的最短间隔，实际可能更长", true], ["写入规则", "开始同步后，写入规则本身也需要时间"], ["每个 Node", "各自按自己的节奏同步"], ["在此之前", "DNAT 仍可能选中正在终止的 Pod"]])],
          note: "minSyncPeriod 控制两次规则同步的最小间隔，无法限制 watch 事件多晚到达，或写规则要花多久。所以设置 1 秒不代表 1 秒内一定能更新。很多通过 Service 提供服务的 Pod 会用 preStop 延迟关闭，就是因为有这段时间差。",
        }),
      ],
    },
    {
      title: "请求撞上了时间差",
      subtitle: "没有 preStop 钩子时",
      body: `先看默认情况，没有 preStop 钩子。kubelet 立即请求发送 SIGTERM，应用随即关闭监听端口，而 node-1 的转发规则还指向它。有个请求恰好赶上了。旧规则通过 DNAT 把它送往 10.244.2.18，那里的监听端口却已开始关闭。结果可能是连接被拒绝，甚至请求进行到一半连接就被重置。本例中客户端库自动重试，恰好选到健康端点，用户只感觉慢了约 40 ms，没有看到错误页。不过在 node-1 更新规则之前，重试仍可能再次选中正在关闭的 Pod。`,
      facts: [
        ["请求", `GET /cart · ${CLIENT}`],
        ["DNAT", "→ 10.244.2.18:8080（旧规则）"],
        ["结果", "连接被重置"],
        ["重试", "→ 10.244.2.17 · 200 OK · +38 ms"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "gs4", at: 60, src: CLIENT, dst: POD, layer: "net", size: "0.4 KB", title: "请求撞上旧规则", path: ["node1", "node2"],
          says: "没有钩子时，一个请求被旧规则转发给已经收到 SIGTERM 的 Pod。",
          info: "SYN → DNAT 10.244.2.18:8080（旧规则仍在生效）",
          decoded: [sec("请求为什么还会到这里", [["规则状态", "变更前的快照"], ["连接跟踪", "新连接 · 没有旧记录"]])],
        }),
        ev({
          id: "gs5", at: 80, src: POD, dst: CLIENT, layer: "drop", size: "0.1 KB", title: "连接重置", path: ["node2", "node1"],
          says: "Pod 正在关闭监听端口，连接被重置。",
          info: "RST 10.244.2.18:8080 → 客户端",
          decoded: [sec("故障", [["type", "ECONNRESET"], ["应用看到的内容", "t=0 时收到 SIGTERM · 监听套接字已经关闭"]])],
        }),
        ev({
          id: "gs6", at: 118, src: CLIENT, dst: "web-…-x2kqp", layer: "net", size: "0.4 KB", title: "重试成功", path: ["node1", "node2"],
          says: "这次重试选到了健康端点，请求最终多花了 38 ms。",
          info: "重试 → 10.244.2.17:8080 · 200 OK",
          decoded: [sec("恢复过程", [["重试策略", "客户端库 · 最多尝试 3 次"], ["选中", "10.244.2.17 · 重新随机选择"], ["是否有保证", "没有保证 · 旧规则可能再次选中正在终止的 Pod"], ["用户感知到的额外开销", "本次约 38 ms", true]])],
          note: "要减少服务中断，平台需要尽快更新规则，客户端也要能在安全的前提下重试请求。两边都得配合。",
        }),
      ],
    },
    {
      title: "preStop 钩子",
      subtitle: "给规则更新留出时间",
      body: `现在看这个 Pod 实际使用的配置。回到 node-2，kubelet 在发出终止信号前先运行 preStop 钩子 sleep 5。这五秒钟内，应用照常接收请求，先前的端点变化有时间传到各 Node。不过 kubelet 不会逐个询问 kube-proxy 是否已经更新规则。时间一到，即使还有 Node 落后，也会继续发送 SIGTERM。等待本身要占用宽限期。总共 30 秒，preStop 用去 5 秒，就剩 25 秒给应用处理 SIGTERM 和在途请求。`,
      facts: [
        ["钩子", "exec sleep 5"],
        ["等待时能否服务", "可以 · 监听端口仍然打开"],
        ["时间分配", "30 秒 = 5 秒 preStop + 25 秒处理剩余请求"],
        ["确认了什么", "没有确认 · Node 不会回报规则进度"],
        ["没有钩子时", "t=0 即发送 SIGTERM，此时可能仍是旧规则"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.podB"],
      events: [
        ev({
          id: "gs7", at: 200, src: KUBELET, dst: POD, layer: "node", size: " - ", title: "运行钩子", path: ["n2.kubelet", "n2.podB"],
          says: "发出信号前，kubelet 先运行 preStop，给端点变化留出五秒传播时间。",
          info: "lifecycle.preStop.exec: sleep 5",
          decoded: [sec("生命周期配置", [["preStop.exec", "sleep 5", true], ["执行顺序", "在 SIGTERM 之前执行，二者按顺序进行"], ["为什么是 5 秒", "估出来的缓冲时间 · 需要在自己的集群测量"], ["容器状态", "仍在接收请求"]])],
        }),
        ev({
          id: "gs8", at: 5200, src: KUBELET, dst: POD, layer: "node", size: "0.1 KB", title: "钩子执行完毕", path: ["n2.kubelet", "n2.podB"],
          says: "等待结束。kubelet 继续关闭流程，不会检查每个 Node 的规则是否已经改变。",
          info: "preStop 执行完毕 · 宽限期还剩约 25 秒",
          decoded: [sec("当前进展", [["争取到的时间", "5 s", true], ["所有 Node 上的规则", "假定已经更新 · 未实际检查"], ["更新较慢的 Node", "仍然能把新连接发到这里"], ["剩余宽限时间", "≈ 25 s"], ["下一步", "无论哪种情况都会发送 SIGTERM"]])],
          note: "sleep 结束只能说明过去了五秒。应根据实测延迟选择等待时间，给后面的收尾工作留足宽限期，并让客户端通过重试应对遗漏的情况。",
        }),
      ],
    },
    {
      title: "SIGTERM",
      subtitle: "接下来要靠 PID 1 处理",
      body: `kubelet 请 containerd 停止容器，运行时向 PID 1 发送 SIGTERM。如果使用 exec 方式启动，PID 1 就是应用本身。能优雅退出的服务器会先关闭监听端口，不再接新请求，再处理完正在进行的请求，刷新缓冲区并以退出码 0 结束。常见的问题包括外层 shell 脚本没有转发信号，应用收到信号就中途退出，或在转发规则生效前过早关闭，导致刚才的连接重置再次发生。`,
      facts: [
        ["信号", "SIGTERM → PID 1"],
        ["理想处理", "关闭监听 · 处理剩余请求 · 退出码 0"],
        ["问题一", "外层 shell 脚本截住了 SIGTERM"],
        ["问题二", "捕获后一直忽略，直到超时"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd", "n2.podB"],
      events: [
        ev({
          id: "gs9", at: 5300, src: KUBELET, dst: "containerd · node-2", layer: "node", size: "0.1 KB", title: "请求停止容器", path: ["n2.kubelet", "n2.containerd"],
          says: "kubelet 让 containerd 通知应用退出，并给它一段收尾时间。",
          info: "StopContainer web · 超时约 25 秒",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["请求方法", "StopContainer"], ["信号", "向 PID 1 发送 SIGTERM"], ["超时", "宽限期减去 preStop 所用时间", true]])],
        }),
        ev({
          id: "gs10", at: 5350, src: POD, dst: POD, layer: "node", size: " - ", title: "关闭、收尾、退出", path: ["n2.podB", "n2.podB"],
          says: "应用关闭监听端口，处理完两个正在执行的请求，正常退出。",
          info: "关闭监听套接字 · 1.6 秒处理完两个在途请求 · 退出码 0",
          decoded: [sec("配合优雅关闭的应用", [["1 · 关闭监听套接字 close(l)", "停止接收新连接"], ["2 · 等待在途请求完成", "两个在途请求 → 均返回 200", true], ["3 · 刷新缓冲区并 exit(0)", "日志发送完毕，以退出码 0 结束"]])],
          note: "Dockerfile 中可以使用 exec 形式的 CMD [\"/app/server\"]，或者在启动脚本末尾执行 exec /app/server。两种方式都能让应用成为 PID 1，直接收到信号。",
        }),
      ],
    },
    {
      title: "到达截止时间",
      subtitle: "30 秒后强制终止",
      body: `如果应用卡住了，结局就不同。宽限期耗尽后，运行时会发出无法捕获的 SIGKILL。尚未结束的请求被切断，文件可能只写了一半，进程的退出码是 137。平台留给应用的退出时间有限。需要刷新大量数据或完成长时间上传的工作负载，应根据实际需求调大 terminationGracePeriodSeconds。`,
      facts: [
        ["若应用卡住", "本例在第 30 秒发送 SIGKILL"],
        ["退出码", "137 · 在途请求被中断"],
        ["配置字段", "terminationGracePeriodSeconds"],
        ["时间约束", "平台只在宽限期内等待"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "gs11", at: 7100, src: POD, dst: "containerd · node-2", layer: "node", size: " - ", title: "正常退出", path: ["n2.podB", "n2.containerd"],
          says: "本例的应用在第 7 秒以退出码 0 结束，因此没有收到 SIGKILL。",
          info: "web 以退出码 0 结束 · 销毁沙箱 · 释放 IP 10.244.2.18",
          decoded: [sec("正常退出", [["exitCode", "0"], ["需要 SIGKILL", "否"], ["30 秒中已用时间", "约 7 秒（钩子 5 秒，处理剩余请求 2 秒）"]])],
        }),
        ev({
          id: "gs12", at: 30000, src: KUBELET, dst: POD, layer: "drop", size: " - ", title: "另一种结局", path: ["n2.kubelet", "n2.podB"],
          says: "假如应用卡住了，到了第 30 秒就会收到 SIGKILL。",
          info: "宽限期结束 → SIGKILL（另一种结局）",
          decoded: [sec("强制终止的后果", [["信号", "SIGKILL · 来不及执行任何信号处理函数"], ["在途请求", "连接被切断", true], ["退出", "137"], ["解决办法", "延长宽限期，或解决进程卡死的问题"]])],
        }),
      ],
    },
  ],
  timingNote: "图中的时间是本例的假设值。watch 事件传递和写入规则都没有固定耗时上限。等待结束取决于定时器，和各 Node 是否已经完成更新无关。",
  timing: [
    { value: "t1", label: "端点移除 → kube-proxy 收到事件", layer: "net", start: 0, duration: 25 },
    { value: "t2", label: "没有钩子时，连接重置后重试", layer: "drop", start: 60, duration: 60 },
    { value: "t3", label: "preStop 等待 5 秒", layer: "node", start: 200, duration: 5000 },
    { value: "t4", label: "SIGTERM → 收尾 → 退出码 0", layer: "node", start: 5300, duration: 1800 },
    { value: "t5", label: "若卡住，宽限期到期", layer: "drop", start: 30000, duration: 50 },
  ],
  summary: {
    title: "给两边留出重叠时间",
    body: "Control Plane 撤下端点，各 Node 按自己的进度更新转发规则，应用进程也按自己的进度处理剩余请求。preStop 给规则传播留出时间，却无法确认是否全部更新。SIGTERM 请进程开始收尾，30 秒宽限期则规定可用时间。这些措施能降低连接被重置的概率，仍无法完全消除它，所以客户端还需要能安全地重试。",
    facts: [
      ["用时", "本例共 30 秒，实际约用 7 秒"],
      ["preStop", "留出传播时间，无法确认完成"],
      ["没有 preStop 时", "1 次连接重置 · 重试后成功"],
      ["下一课", "用 Prometheus 采集指标"],
    ],
  },
}
