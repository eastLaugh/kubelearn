import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const POD = "web-…-p8m4z"
const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"

export const probesRestarts: Lesson = {
  id: "probes-restarts",
  lang: "zh-CN",
  title: "探针与重启",
  subtitle: "读懂 CrashLoopBackOff",
  category: "node",
  seo: {
    title: "CrashLoopBackOff 与 Kubernetes 探针",
    description: "Pod 为什么会陷入 CrashLoopBackOff？看看就绪探针、存活探针、重启次数，以及每次翻倍、最长五分钟的重试等待时间。",
  },
  actors: ["you", "cp", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd", [POD]: "Pod p8m4z",
  },
  overview: {
    body: "一个配置错误导致 web Pod 的容器在启动时反复崩溃。我们来观察 kubelet 怎样重试、等待、延长等待时间，以及为什么 Service 不再把流量发给这个 Pod。最后再看配置修好后，Pod 如何恢复服务，重试间隔何时重置。",
    facts: [
      ["Pod", `${POD} · node-2`],
      ["重启策略", "Always · 每次退出都会重试"],
      ["退避间隔", "10 秒 → 20 → 40 → 80 → 160 → 300 秒封顶"],
      ["探针", "就绪探针控制流量 · 存活探针触发重启"],
    ],
  },
  steps: [
    {
      title: "进程退出",
      subtitle: "启动后 400 ms",
      body: `进入 node-2。一次发布给 ${POD} 带来了一个写错的 ConfigMap 值。容器刚启动，就读到 LOG_LEVEL=debugg，立刻报错并以退出码 1 结束，前后只用了 400 ms。containerd 通过 CRI 把退出码和启动时间等信息报告给 kubelet。Pod 对象还在，退出的只是容器里的进程。`,
      facts: [
        ["启动", "t=0 · /app/server --port 8080"],
        ["退出", "t=400 ms · 退出码 1"],
        ["原因", "kubelet 只看到了退出码，无法得知原因"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd", "n2.podB"],
      events: [
        ev({
          id: "pr1", at: 0, src: KUBELET, dst: POD, layer: "node", size: "0.1 KB", title: "启动容器", path: ["n2.kubelet", "n2.podB"],
          says: "容器第一次带着错误配置启动。",
          info: "StartContainer web",
          decoded: [sec("环境变量", [["LOG_LEVEL", "debugg（ConfigMap 中的拼写错误）"], ["应用", "启动时读取配置，发现错误就退出"]])],
        }),
        ev({
          id: "pr2", at: 400, src: POD, dst: CONTAINERD, layer: "drop", size: "0.1 KB", title: "退出码 1", path: ["n2.podB", "n2.containerd"],
          says: "400 ms 后，应用以退出码 1 结束。",
          info: "ExitHandler web · exitCode 1",
          decoded: [sec("CRI · 已退出（EXITED）", [["exitCode", "1", true], ["startedAt", "10:41:22.104"], ["finishedAt", "10:41:22.504"], ["原因", "Error"]])],
          note: "kubelet 不知道应用为什么退出，原因写在应用日志里。用 kubectl logs --previous 可以查看上一次运行的日志。",
        }),
        ev({
          id: "pr3", at: 420, src: CONTAINERD, dst: KUBELET, layer: "node", size: "0.1 KB", title: "kubelet 收到通知", path: ["n2.containerd", "n2.kubelet"],
          says: "kubelet 得知容器退出，开始检查重启策略。",
          info: "ContainerEventsHandler → restartPolicy Always",
          decoded: [sec("如何决定", [["restartPolicy", "Always"], ["首次退出", "等 10 秒再重试", true], ["restartCount", "0 → 1（已计入）"]])],
        }),
      ],
    },
    {
      title: "等待、重试、再等待",
      subtitle: "开始退避",
      body: "kubelet 没有立即重启容器，先设置了 10 秒的退避间隔。容器状态是 Waiting，原因是 CrashLoopBackOff，表示正在等下一次重试。真正导致崩溃的错误要另查。到第 10 秒，容器再次启动，读到同样的错误环境变量，又以退出码 1 结束。下一次等待时间翻倍。",
      facts: [
        ["状态", "Waiting · 原因 CrashLoopBackOff"],
        ["第 1 次重试", "t=10 s · 第 2 次崩溃"],
        ["下次等待", "20 秒"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.podB"],
      events: [
        ev({
          id: "pr4", at: 500, src: KUBELET, dst: API, layer: "api", size: "0.9 KB", title: "等待重试", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 报告容器正在等待，原因栏显示运维人员熟悉的 CrashLoopBackOff。",
          info: `PATCH …/pods/${POD}/status  waiting.reason=CrashLoopBackOff`,
          decoded: [sec("容器状态", [["状态", "waiting", true], ["原因", "CrashLoopBackOff", true], ["restartCount", "1"], ["退避等待", "正在等待 10 秒退避期结束"]])],
        }),
        ev({
          id: "pr5", at: 10400, src: KUBELET, dst: POD, layer: "node", size: "0.1 KB", title: "10 秒后重试", path: ["n2.kubelet", "n2.podB"],
          says: "到了第 10 秒，容器带着相同的环境变量再次启动。",
          info: "StartContainer web（第 2 次尝试）",
          decoded: [sec("第 2 次尝试", [["env", "没有变化 · 还是同一份 ConfigMap"], ["结果", "400 ms 后以退出码 1 退出"], ["当前退避时间", "10 → 20 s", true]])],
        }),
      ],
    },
    {
      title: "等待时间翻倍",
      subtitle: "最长五分钟，然后持续重试",
      body: "每崩溃一次，下次等待时间就翻倍，依次是 10、20、40、80、160 秒，到 300 秒封顶。此后 kubelet 不会因此自动发出告警、驱逐 Pod 或换 Node。只要没人干预，这个 Pod 就会每五分钟重试一次。ReplicaSet 仍把它算作自己管理的副本，Service 则绕过它转发流量。这个例子里，只有修正容器读到的配置才能结束循环。",
      facts: [
        ["间隔（秒）", "10 · 20 · 40 · 80 · 160 · 300 · 300 · …"],
        ["上限", "300 秒 · 第 6 次崩溃时达到"],
        ["持续时间", "没有上限 · 放着不管可以循环好几天"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node2"],
      events: [
        ev({
          id: "pr6", at: 152000, src: API, dst: "kubectl", layer: "api", size: "0.5 KB", title: "从外面看", path: ["api", "api"],
          says: "状态栏反复显示 CrashLoopBackOff，重启计数 restartCount 不断上升。",
          info: "kubectl get pods → CrashLoopBackOff · RESTARTS 4",
          decoded: [sec("崩溃与重启时间表", [["第 1 次崩溃", "t=0.4 s"], ["第 2 次崩溃", "t≈10 s"], ["第 3 次崩溃", "t≈30 s"], ["第 4 次崩溃", "t≈71 s"], ["第 5 次崩溃", "t≈151 s"], ["第 6 次及之后", "每 300 秒一次，达到上限", true]])],
          note: "把名字拆开看，就是进程崩溃、反复启动、延长重试间隔。kubelet 假设故障可能是暂时的，因此会留出越来越长的间隔，持续尝试。",
        }),
        ev({
          id: "pr7", at: 311600, src: "endpointslice ctrl", dst: API, layer: "control", size: "0.7 KB", title: "流量早已绕开", path: ["kcm", "api"],
          says: "Service 早已停止给这个 Pod 分配流量，外部请求看不到它在反复重启。",
          info: "web 的端点为 10.244.1.12、10.244.2.17（不含 p8m4z）",
          decoded: [sec("EndpointSlice", [["10.244.2.18", "首次就绪探测失败时移除", true], ["就绪端点", "3 个端点中有 2 个可用"], ["用户", "未受影响 · 重试弥补了短暂的空缺"]])],
        }),
      ],
    },
    {
      title: "两种探针",
      subtitle: "一个管流量，一个管重启",
      body: "readinessProbe（就绪探针）检查应用能否接收流量，livenessProbe（存活探针）检查容器是否还在正常工作。启动后 300 ms，第一次崩溃之前，就绪探针就失败了，Pod 被排除在可用端点之外，收不到服务流量。容器退出太快，存活探针甚至没来得及运行。如果应用卡住却不退出，连续三次存活检查失败就会让 kubelet 停掉这个容器，重新启动一个。",
      facts: [
        ["就绪探针", "第 300 ms 检查失败 → 端点不可用"],
        ["存活探针", "periodSeconds 10 · failureThreshold 3"],
        ["就绪检查失败", "停止分配流量"],
        ["存活检查连续失败", "终止容器，再按策略重启"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.podB"],
      events: [
        ev({
          id: "pr8", at: 312000, src: KUBELET, dst: POD, layer: "net", size: "0.2 KB", title: "就绪检查", path: ["n2.kubelet", "n2.podB"],
          says: "每次启动，kubelet 都先做就绪检查，一次也没通过。",
          info: "GET http://10.244.2.18:8080/healthz → connection refused",
          decoded: [sec("HTTP 就绪探测", [["结果", "连接被拒绝 · 还没有进程在监听"], ["影响", "conditions.Ready=False"], ["对流量的影响", "端点不在列表中"]])],
        }),
        ev({
          id: "pr9", at: 312100, src: KUBELET, dst: CONTAINERD, layer: "drop", size: " - ", title: "存活检查", path: ["n2.kubelet", "n2.containerd"],
          says: "存活检查连续失败会触发终止和重启，就绪检查没有这个作用。",
          info: "存活探测连续失败 3 次 → StopContainer 并重启",
          decoded: [sec("两者的差别", [["就绪探测失败", "从可用端点中移除", true], ["存活探测失败", "终止容器", true], ["这个 Pod", "还没轮到存活探测，容器就崩溃了"], ["应用卡死时", "由存活探测触发重启"]])],
          note: "混用两种探针很容易引发故障。比如用存活探针检查数据库，数据库短暂异常就可能让所有 Pod 的容器同时重启。就绪检查失败只会暂停向它们分配流量。",
        }),
      ],
    },
    {
      title: "修复配置",
      subtitle: "恢复流量，重置退避时间",
      body: "有人改好了 ConfigMap 中的拼写错误。kubelet 每次创建新容器时，都会重新从 ConfigMap 解析环境变量。这次读到的是 LOG_LEVEL=debug，应用顺利启动。第二次就绪检查通过后，Ready 变为 true，kubelet 上报状态，端点重新可用。等容器连续正常运行 10 分钟，kubelet 才会重置退避时间。这次错误发布让这个 Pod 反复崩溃了约十分钟。",
      facts: [
        ["修正", "LOG_LEVEL debugg → debug"],
        ["退避时间", "连续正常运行 10 分钟后重置"],
        ["就绪", "第 2 次探测返回 200"],
        ["端点", "10.244.2.18 在 EndpointSlice 中恢复可用"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node2"],
      events: [
        ev({
          id: "pr10", at: 600000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "修正 ConfigMap", path: ["you", "api"],
          says: "拼写错误已修正，新配置已提交。",
          info: "PATCH …/configmaps/web-config  LOG_LEVEL=debug",
          decoded: [sec("PATCH 补丁", [["data.LOG_LEVEL", "debugg → debug", true], ["是否传到 Pod", "下次启动容器时"]])],
        }),
        ev({
          id: "pr11", at: 612400, src: KUBELET, dst: POD, layer: "node", size: "0.1 KB", title: "正常启动", path: ["node2", "node2"],
          says: "下次重试时，容器读到正确的环境变量，启动后持续运行。",
          info: "StartContainer web（第 7 次尝试）· 环境变量 LOG_LEVEL=debug",
          decoded: [sec("第 7 次尝试", [["启动", "配置解析成功 ✓"], ["监听地址", "0.0.0.0:8080"], ["退避计时", "连续运行 10 分钟后重置", true]])],
        }),
        ev({
          id: "pr12", at: 614600, src: KUBELET, dst: POD, layer: "net", size: "0.2 KB", title: "就绪检查通过", path: ["node2", "node2"],
          says: "健康检查通过，Pod 可以重新接收 Service 的流量了。",
          info: "GET /healthz → 200 OK",
          decoded: [sec("HTTP 探测", [["尝试次数", "第 2 次（第 1 次探测时应用还在启动）"], ["结果", "200 OK"], ["conditions.Ready", "False → True", true]])],
        }),
        ev({
          id: "pr13", at: 614800, src: "endpointslice ctrl", dst: API, layer: "api", size: "0.7 KB", title: "端点恢复", path: ["kcm", "api"],
          says: "端点重新可用，流量恢复，三个副本再次全部就绪。",
          info: "PUT …/endpointslices/web-7xk2p · 新增就绪端点 10.244.2.18:8080",
          decoded: [sec("EndpointSlice", [["10.244.2.18", "ready=true", true], ["就绪端点", "3 个全部就绪"], ["restartCount", "6 · 只记录历史次数，不能据此判断当前状态"]])],
          note: "退避时间重置时，restartCount 仍保留在这个 Pod 上。它记录重启历史，当前是否健康要看状态。新建 Pod 的计数才从零开始。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "启动 → 退出码 1", layer: "drop", start: 0, duration: 420 },
    { value: "t2", label: "等待 10 秒 → 第 2 次崩溃", layer: "node", start: 500, duration: 9900 },
    { value: "t3", label: "20、40、80、160、300 秒封顶", layer: "node", start: 10400, duration: 301200 },
    { value: "t4", label: "就绪和存活探针的分工", layer: "net", start: 312000, duration: 300 },
    { value: "t5", label: "修复配置 → Ready", layer: "control", start: 600000, duration: 14800 },
  ],
  summary: {
    title: "等待重试的状态",
    body: "CrashLoopBackOff 表示 kubelet 在等下一次重试。容器带着相同的配置反复崩溃，等待间隔翻倍，最长五分钟。期间，就绪探针让流量绕开这个 Pod，存活探针则准备在应用卡死时触发重启。配置修好后，一次正常启动就结束了循环。",
    facts: [
      ["退避", "10 秒起，300 秒封顶 · 正常运行 10 分钟后重置"],
      ["探针", "就绪探针管流量 · 存活探针管重启"],
      ["下一课", "Init Container 和 Sidecar"],
    ],
  },
}
