import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const POD = "web-…-p8m4z"
const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const SCOPE = "cri-containerd-9c2f7a….scope"

export const oomKilled: Lesson = {
  id: "oom-killed",
  lang: "zh-CN",
  title: "内存超限与 OOMKilled",
  subtitle: "内存限制如何生效",
  category: "node",
  seo: {
    title: "Kubernetes 中的 OOMKilled 与退出码 137",
    description: "容器超过内存限制时会发生什么？查看 cgroup 中的内存上限、内核发出的 SIGKILL，以及退出码 137 如何与 OOMKilled 联系起来。",
  },
  actors: ["you", "cp", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd", [POD]: "Pod p8m4z",
  },
  overview: {
    body: "容器触及内存上限，内核终止了进程。上限写在哪个 cgroup 文件里？谁做出终止决定，又是谁上报结果？这个 web Pod 的内存上限是 256 Mi，却要加载一份 300 MB 的报表。我们跟着它从申请内存、计入用量、触及上限，一直看到 SIGKILL 和退出码 137。",
    facts: [
      ["Pod", `${POD} · node-2 · 上限 256Mi`],
      ["限制文件", `/sys/fs/cgroup/…/${SCOPE}/memory.max`],
      ["终止进程", "内核的 OOM 终止机制 · 范围限于该 cgroup"],
      ["退出码", "137 = 128 + SIGKILL(9)"],
    ],
  },
  steps: [
    {
      title: "上限写在哪",
      subtitle: "启动时写入一个文件",
      body: `256 Mi 的上限是容器 cgroup 中的一个字节数，由 runc 在容器启动时写入。内核每为这个进程计入一页内存，用量计数就会增加。如果再计入一页就要超过 memory.max，内核会先尝试在这个 cgroup 内回收内存。只有回收后仍然不足，才会启动内存不足时的进程终止机制，也就是 OOM killer。`,
      facts: [
        ["cgroup", `/sys/fs/cgroup/kubepods.slice/…/${SCOPE}`],
        ["memory.max", "268435456 字节"],
        ["执行者", "内核的内存控制器"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "om1", at: 0, src: CONTAINERD, dst: "kernel", layer: "node", size: " - ", title: "限制文件", path: ["n2.containerd", "n2.containerd"],
          says: "内存上限在容器启动时写入 cgroup 的一个文件，之后一直由内核按这个值执行。",
          info: `…/${SCOPE}/memory.max = 268435456`,
          decoded: [sec("cgroup v2", [["memory.max", "268435456 (256 Mi)", true], ["memory.current", "从 0 开始，每计入一页就增加"], ["检查方", "内核在每次计入用量时检查"], ["写入方", "runc 根据 containerd 从 resources.limits 生成的配置写入"]])],
          note: "没有程序轮询这个文件。内存控制器在分配内存的过程中直接检查上限，因此一旦决定终止进程，应用来不及干预。",
        }),
      ],
    },
    {
      title: "用量持续上升",
      subtitle: "内存页、缓存和上限",
      body: "应用正在生成月报。数据不断读入，堆内存随之增长。报表处理到一半时用了 180 Mi，几秒后涨到 240 Mi。文件缓存也算在内，读取报表中的图片占用的缓存同样计入这个 cgroup。当可用内存紧张时，内核会优先尝试回收缓存。用量达到约 255 Mi 并继续逼近上限时，应用又申请了一页，这次再计入就要超过 268435456 字节。",
      facts: [
        ["第 1 秒的堆", "约 180 Mi"],
        ["第 6 秒的堆", "约 240 Mi"],
        ["缓存也计入", "文件页计入同一 cgroup"],
        ["触发时间", "7.2 秒 · 又申请一页"],
      ],
      view: "node2",
      focus: ["n2.containerd", "n2.podB"],
      events: [
        ev({
          id: "om2", at: 1000, src: POD, dst: "kernel", layer: "node", size: " - ", title: "已用 180 Mi", path: ["n2.podB", "n2.podB"],
          says: "报表处理到一半，容器已计入 180 Mi 的内存用量。",
          info: "memory.current = 188743680",
          decoded: [sec("计入的内存用量", [["匿名内存（堆）", "162 Mi"], ["文件缓存", "18 Mi"], ["memory.current", "已用 180 Mi，上限 256 Mi", true]])],
        }),
        ev({
          id: "om3", at: 6000, src: POD, dst: "kernel", layer: "node", size: " - ", title: "达到 240 Mi", path: ["n2.podB", "n2.podB"],
          says: "堆继续增长，应用并不知道自己快碰到上限了。",
          info: "memory.current = 251658240",
          decoded: [sec("计入的内存用量", [["匿名内存（堆）", "228 Mi"], ["文件缓存", "12 Mi"], ["memory.current", "已用 240 Mi，上限 256 Mi", true], ["应用看到的内容", "没有警告 · malloc 仍然成功"]])],
          note: "运行时未必会在每次分配内存时检查 cgroup。JVM 可以根据容器上限设置初始堆参数，Go 可用 GOMEMLIMIT 设置软上限，Python 应用通常也不会主动检查。不要指望进程被终止前会收到预警。",
        }),
      ],
    },
    {
      title: "进程被终止",
      subtitle: "来自内核的 SIGKILL",
      body: "再申请一页，空间就不够了。内核回收了能回收的文件缓存，但堆属于匿名内存，这里又没有可用的交换空间。于是内核启动 OOM killer，选择范围限于触发超限的 cgroup，无需在整个 Node 上挑选。这个 cgroup 里只有应用进程可选。SIGKILL 无法捕获、阻塞或忽略，进程在分配内存的途中就消失了，来不及刷新缓冲区、记录日志或收尾。",
      facts: [
        ["触发条件", "计入用量后将超过 memory.max"],
        ["范围", "仅限此 cgroup 中的进程"],
        ["信号", "SIGKILL · 无法捕获"],
        ["来不及做", "写日志、执行 atexit、处理剩余请求"],
      ],
      view: "node2",
      focus: ["n2.containerd", "n2.podB"],
      events: [
        ev({
          id: "om4", at: 7200, src: "kernel", dst: POD, layer: "drop", size: " - ", title: "内核终止进程", path: ["n2.podB", "n2.podB"],
          says: "应用还在申请内存，内核就立即终止了它。",
          info: `oom_kill=1 · target=web（${SCOPE} 中内存占用最多的进程）`,
          decoded: [sec("内核的 OOM 终止机制", [["memory.events oom_kill", "0 → 1", true], ["被终止的进程", "应用 · 这个 cgroup 中唯一的进程"], ["信号", "SIGKILL"], ["Node 上的其他 Pod", "未受影响 · 仅在这个 cgroup 内处理"], ["memory.oom.group", "1 · kubelet 在 cgroup v2 上设置，容器内所有进程一起终止"]])],
          note: "Node 整体内存紧张是另一种情况。kubelet 可能会驱逐整个 Pod，判断时会考虑用量是否超过请求量、Pod 优先级等因素。这里则是内核在不到一毫秒内终止了一个进程。",
        }),
      ],
    },
    {
      title: "谁来报告",
      subtitle: "从内核计数器到 kubectl",
      body: `containerd 发现进程退出，退出码为 137。按惯例，进程因信号终止时，退出码是 128 加信号编号，SIGKILL 的编号是 9。containerd 还监听 cgroup 的 memory.events，发现 oom_kill 计数增加，就把原因标为 OOMKilled。这样 kubelet 才知道应用并非主动退出。查看 Pod 状态，可以在 lastState.terminated 下看到 reason 为 OOMKilled、exitCode 为 137。kubectl 显示的这个词，背后有内核计数器作证。`,
      facts: [
        ["退出码", "137 · 由 containerd 上报"],
        ["依据", "memory.events: oom_kill 1"],
        ["状态", "lastState OOMKilled"],
        ["还可查看", "dmesg · 完整的 OOM 报告"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "om5", at: 7250, src: CONTAINERD, dst: KUBELET, layer: "drop", size: "0.1 KB", title: "退出码 137", path: ["n2.containerd", "n2.kubelet"],
          says: "containerd 上报退出码 137，并根据 cgroup 的 oom_kill 计数将原因标为 OOMKilled。",
          info: "ExitHandler web · exitCode 137 · oom_kill=1",
          decoded: [sec("综合判断", [["exitCode", "137 (128 + SIGKILL 9)", true], ["memory.events", "oom_kill 1 · 内核已记录一次 OOM 终止"], ["诊断", "reason OOMKilled · containerd 写入，kubelet 转录"]])],
        }),
        ev({
          id: "om6", at: 7400, src: KUBELET, dst: API, layer: "api", size: "0.9 KB", title: "上报 OOMKilled", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 报告容器因 OOMKilled 退出，开始计算重启等待时间。",
          info: `PATCH …/pods/${POD}/status  reason=OOMKilled`,
          decoded: [sec("状态补丁", [["lastState.terminated.reason", "OOMKilled", true], ["lastState.terminated.exitCode", "137"], ["状态", "waiting（探针课里讲过的退避等待）"], ["node-2 上的 dmesg", "内核报告的完整进程终止信息"]])],
        }),
      ],
    },
    {
      title: "反复重启怎么办",
      subtitle: "上限太低，还是程序用得太多",
      body: `重启策略是 Always，10 秒后容器再次启动，又去加载同一份报表。如果任务确实需要 300 Mi，每次都会以 OOMKilled 告终。两次运行之间，Pod 显示 CrashLoopBackOff，和其他崩溃一样逐步延长重试间隔。可以按任务需求提高上限，也可以修复内存泄漏或降低峰值用量。比如把整份加载改成流式处理，峰值就能降到 90 Mi，原来的 256 Mi 已经足够。`,
      facts: [
        ["重启", "和其他崩溃采用相同的退避机制"],
        ["每次退出原因", "OOMKilled · 退出码 137"],
        ["方法一", "limits.memory 256Mi → 384Mi"],
        ["方法二", "流式处理报表 · 峰值 90 Mi"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      events: [
        ev({
          id: "om7", at: 17400, src: KUBELET, dst: POD, layer: "node", size: "0.1 KB", title: "重启后又会超限", path: ["node2", "node2"],
          says: "10 秒后，应用重启，又申请加载同一份报表。",
          info: "StartContainer web（第 2 次尝试）· 生成 11 月报表",
          decoded: [sec("重复发生的过程", [["第 2 次尝试", "再次加载 11 月的数据"], ["预计峰值", "≈ 311 Mi > 256"], ["结果", "读到同一页时再次 OOMKilled"]])],
        }),
        ev({
          id: "om8", at: 25000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "提高上限", path: ["you", "api"],
          says: "为了满足任务的实际需要，你像平时发布配置变更一样调高内存上限。",
          info: "kubectl set resources … --limits=memory=384Mi",
          decoded: [sec("另一种办法，修改任务", [["limits.memory", "256Mi → 384Mi", true], ["新 Pod", "模板哈希已更新，重新调度"], ["调整后的峰值", "311 Mi · 终于低于上限"], ["若是内存泄漏", "改为流式处理 · 峰值 90 Mi，无需提高上限"]])],
          note: "Scheduler 根据 requests 放置 Pod。只提高 limits 却不调整 requests，Node 承载的实际需求就可能超过容量。可以按真实峰值合理设置请求量，让 Scheduler 预留足够空间。",
        }),
        ev({
          id: "om9", at: 33000, src: KUBELET, dst: API, layer: "api", size: "0.9 KB", title: "恢复就绪", path: ["node2", "api"],
          says: "替换后的 Pod 完成了报表任务，上报 Ready。",
          info: "PATCH …/pods/web-…-r5m8n/status  Ready=True",
          decoded: [sec("恢复后", [["报表", "报表已写入 · 峰值 311 Mi"], ["conditions.Ready", "True", true], ["端点", "重新加入 EndpointSlice"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "已写入内存上限", layer: "node", start: 0, duration: 1000 },
    { value: "t2", label: "加载报表 · 180 → 240 Mi", layer: "node", start: 1000, duration: 6200 },
    { value: "t3", label: "用量超限 → SIGKILL", layer: "drop", start: 7200, duration: 50 },
    { value: "t4", label: "137 → OOMKilled 状态", layer: "api", start: 7250, duration: 150 },
    { value: "t5", label: "重启、循环、修复", layer: "control", start: 17400, duration: 15600 },
  ],
  summary: {
    title: "读懂退出码 137",
    body: "上限是 cgroup 文件里的一个数字。内核在分配内存时执行限制，必要时从这个 cgroup 里挑选进程终止。containerd 再根据内核计数器上报退出原因。退出码 137 说明进程收到了 SIGKILL，结合 OOMKilled 才能判断这次与内存不足有关。Kubernetes 负责展示结果和安排重启。",
    facts: [
      ["执行机制", "cgroup 的 memory.max → 内核 OOM killer"],
      ["判断依据", "退出码 137 · 原因 OOMKilled"],
      ["下一课", "日志、exec 与端口转发"],
    ],
  },
}
