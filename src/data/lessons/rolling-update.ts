import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const OLD = "web-6f7c9d8b4"
const NEW = "web-7b5d4c9f6"

export const rollingUpdate: Lesson = {
  id: "rolling-update",
  lang: "zh-CN",
  title: "滚动更新",
  subtitle: "发布新版本时持续提供服务",
  category: "app",
  seo: {
    title: "Kubernetes 如何滚动更新应用",
    description: "逐步查看 Deployment 如何借助两个 ReplicaSet 逐个替换 Pod，以及 maxSurge 和 maxUnavailable 为什么能让本例始终保有 3 个可用副本。",
  },
  actors: ["you", "cp", "node1", "node2", "web-deploy", "web-rs", "web-rs2", "web-svc"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: {
    "web-deploy": { kind: "deployment", name: "Deployment web", sub: "1.4.2 · 3 个副本" },
    "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3/3 · v1.4.2" },
    "web-svc": { kind: "service", name: "Service web", sub: "3 个端点" },
  },
  lanes: {
    "kubelet · node-1": "node-1", "containerd · node-1": "node-1", [`${NEW}-h4vzn`]: "node-1",
    "kubelet · node-2": "node-2", "containerd · node-2": "node-2", [`${OLD}-p8m4z`]: "node-2",
  },
  overview: {
    body: "修改正在运行的 Deployment 的镜像，看两个 ReplicaSet 如何逐个替换 Pod。本例始终有至少 3 个就绪的 Pod 可以接收流量。要避免请求中断，还需要应用能优雅退出，客户端能在必要时重试。",
    facts: [
      ["命令", "kubectl set image deployment/web web=…:1.5.0"],
      ["副本数", "3"],
      ["更新策略", "RollingUpdate · maxSurge 25% · maxUnavailable 25%"],
      ["数量限制", "最多 4 个未进入终止流程的 Pod，至少 3 个就绪"],
    ],
  },
  steps: [
    {
      title: "更换镜像",
      subtitle: "Pod 模板变化，哈希值也跟着变",
      body: "kubectl 提交补丁，只改容器镜像这一个字段，把版本从 1.4.2 升到 1.5.0。Pod 模板变了，Deployment 的 generation 递增，模板也有了新的哈希值。Deployment Controller 发现现有的 ReplicaSet 都和新模板不匹配。",
      facts: [
        ["镜像版本", "1.4.2 → 1.5.0"],
        ["generation", "1 → 2"],
        ["模板哈希", "6f7c9d8b4 → 7b5d4c9f6"],
      ],
      view: "cluster",
      focus: ["you", "api"],
      events: [
        ev({
          id: "u1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "修改 Deployment", path: ["you", "api"],
          says: "kubectl 只修改了 Deployment 中的镜像版本。",
          info: "PATCH /apis/apps/v1/namespaces/default/deployments/web",
          res: { "web-deploy": { kind: "deployment", name: "Deployment web", sub: "1.5.0 · 3 个副本" } },
          decoded: [
            sec("HTTP/2 请求", [["method", "PATCH"], ["content-type", "application/strategic-merge-patch+json"]]),
            sec("变更内容", [["…containers[web].image", "…/web:1.4.2 → …/web:1.5.0", true], ["metadata.generation", "1 → 2", true]]),
          ],
        }),
        ev({
          id: "u2", at: 6, src: API, dst: "deployment ctrl", layer: "control", size: "1.3 KB", title: "模板发生变化", path: ["api", "web-deploy"],
          says: "Deployment Controller 发现 Pod 模板有变，需要创建新的 Pod。",
          info: "WATCH MODIFIED Deployment web · 新哈希 7b5d4c9f6",
          decoded: [sec("Deployment Controller", [["pod-template-hash", "6f7c9d8b4 → 7b5d4c9f6", true], ["匹配的 ReplicaSet", "暂无"], ["旧 ReplicaSet", `${OLD} · 3 个 Pod`]])],
        }),
      ],
    },
    {
      title: "先多建一个副本",
      subtitle: "第二个 ReplicaSet 出现了",
      body: "Deployment Controller 为新模板创建 ReplicaSet。能一次换几个 Pod，取决于更新策略。3 个副本的 25% 是 0.75。maxSurge 向上取整为 1，允许额外运行 1 个 Pod。正在终止的 Pod 不计入这个上限。maxUnavailable 向下取整为 0，要等新 Pod 就绪后才能移除旧 Pod。第一个新 Pod 被调度到 node-1。",
      facts: [
        ["maxSurge", "3 × 25%，向上取整为 1"],
        ["maxUnavailable", "3 × 25%，向下取整为 0"],
        ["新 ReplicaSet", `${NEW} · 1 个 Pod`],
        ["调度到", "node-1"],
      ],
      view: "cluster",
      focus: ["web-deploy", "web-rs", "web-rs2", "node1"],
      pods: { node1: ["other", "v1", "starting"] },
      events: [
        ev({
          id: "u3", at: 10, src: "deployment ctrl", dst: API, layer: "api", size: "1.4 KB", title: "新建 ReplicaSet", path: ["web-deploy", "web-rs2"],
          says: "Deployment Controller 为新版本创建第二个 ReplicaSet，先把副本数设为 1。",
          info: `POST …/replicasets  ${NEW} replicas=1`,
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "期望 1 个 · v1.5.0", state: "creating" } },
          decoded: [sec("请求体 · ReplicaSet", [["metadata.name", NEW], ["spec.replicas", "1", true], ["labels.pod-template-hash", "7b5d4c9f6"]]), sec("副本数限制", [["Pod 数量上限", "3 + 1 个额外副本 = 4"], ["最少就绪数", "3 − 0 = 3"]])],
        }),
        ev({
          id: "u4", at: 15, src: "replicaset ctrl", dst: API, layer: "api", size: "2.3 KB", title: "创建 Pod", path: ["web-rs2", "web-rs2"],
          says: "ReplicaSet Controller 据此创建 1 个新 Pod。",
          info: `POST …/pods  ${NEW}-h4vzn`,
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "1 个 Pod · v1.5" } },
          decoded: [sec("请求体 · Pod", [["metadata.name", `${NEW}-h4vzn`], ["image", "…/web:1.5.0"], ["status.phase", "Pending"]])],
        }),
        ev({
          id: "u5", at: 40, src: "kube-scheduler", dst: API, layer: "api", size: "0.3 KB", title: "绑定 Node", path: ["sched", "api"],
          says: "Scheduler 将新 Pod 分配给 node-1。",
          info: `POST …/pods/${NEW}-h4vzn/binding → node-1`,
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "1 个 Pod · 位于 node-1" } },
          decoded: [sec("请求体 · Binding", [["target.name", "node-1", true], ["原因", "node-1 上的 web Pod 较少"]])],
        }),
      ],
    },
    {
      title: "等待就绪",
      subtitle: "两个版本会短暂地同时提供服务",
      body: "node-1 拉取 1.5.0 镜像。5 个镜像层中有 3 个已随 1.4.2 下载过，所以这次拉取得很快。容器启动后，更新流程还要等就绪探针通过。新 Pod 随后加入 Service 的可用端点。短时间内两个版本都会响应请求，应用需要兼容这种情况。",
      facts: [
        ["镜像拉取", "2 个新层，共 6 MB"],
        ["探测延迟", "initialDelaySeconds: 10"],
        ["可用端点", "4 个，其中 3 个 v1，1 个 v2"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1"],
      pods: { node1: ["other", "v1", "v2"] },
      events: [
        ev({
          id: "u6", at: 300, src: "kubelet · node-1", dst: "containerd · node-1", layer: "node", size: "6 MB", title: "拉取新镜像", path: ["node1", "node1"],
          says: "node-1 拉取新镜像。大部分层在本地已有缓存，很快就能拉完。",
          info: "PullImage registry.example.com/shop/web:1.5.0",
          decoded: [sec("镜像层", [["与 1.4.2 共用", "3 层（本地已有）"], ["新下载", "2 层 · 6.1 MB", true], ["耗时", "0.7 s"]])],
        }),
        ev({
          id: "u7", at: 11100, src: "kubelet · node-1", dst: `${NEW}-h4vzn`, layer: "net", size: "0.2 KB", title: "就绪探测", path: ["node1", "node1"],
          says: "新 Pod 通过健康检查。",
          info: "GET http://10.244.1.13:8080/healthz → 200 OK",
          decoded: [sec("HTTP 探测", [["首次探测延迟", "initialDelaySeconds: 10"], ["结果", "200 OK"]])],
        }),
        ev({
          id: "u8", at: 11110, src: "kubelet · node-1", dst: API, layer: "api", size: "0.9 KB", title: "新 Pod 就绪", path: ["node1", "api"],
          says: "kubelet 上报新 Pod 已就绪。",
          info: `PATCH …/pods/${NEW}-h4vzn/status  Ready=True`,
          decoded: [sec("状态补丁", [["conditions.Ready", "False → True", true]])],
        }),
        ev({
          id: "u9", at: 11125, src: "endpointslice ctrl", dst: API, layer: "api", size: "0.8 KB", title: "加入可用端点", path: ["kcm", "web-svc"],
          says: "新 Pod 加入 Service 的可用端点，新旧版本同时开始接收流量。",
          info: "PUT …/endpointslices/web-7xk2p  +10.244.1.13:8080",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "4 个端点 · 3×v1 + 1×v2" } },
          decoded: [sec("服务端点", [["10.244.1.12", "v1 · 已就绪"], ["10.244.2.17", "v1 · 已就绪"], ["10.244.2.18", "v1 · 已就绪"], ["10.244.1.13", "v2 · 已就绪", true]])],
        }),
      ],
    },
    {
      title: "移除一个旧副本",
      subtitle: "旧 ReplicaSet 开始缩容",
      body: "新 Pod 就绪后，共有 4 个就绪的 Pod，超出目标 1 个。Deployment Controller 把旧 ReplicaSet 从 3 个副本缩到 2 个。ReplicaSet Controller 挑选要删除的 Pod，优先选未就绪的，再看哪个 Node 上的 web Pod 更集中，然后优先选刚刚就绪的。这次选中了 node-2 上的一个 Pod。它被标记为待删除，随即从可用端点中移除。",
      facts: [
        ["旧副本数", "3 → 2"],
        ["删除对象", `node-2 上的 ${OLD}-p8m4z`],
        ["宽限期", "30 s"],
      ],
      view: "cluster",
      focus: ["web-deploy", "web-rs", "node2"],
      pods: { node2: ["other", "v1", "terminating"] },
      events: [
        ev({
          id: "u10", at: 11130, src: "deployment ctrl", dst: API, layer: "api", size: "0.2 KB", title: "旧版本缩容", path: ["web-deploy", "web-rs"],
          says: "多了 1 个就绪的 Pod，旧 ReplicaSet 可以从 3 个副本缩到 2 个。",
          info: `PATCH …/replicasets/${OLD}  replicas 3 → 2`,
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3 → 2 个 Pod" } },
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 2", true]]), sec("此时能缩容的原因", [["已就绪的 Pod", "4"], ["所需数量", "3 − maxUnavailable 0 = 3"]])],
        }),
        ev({
          id: "u11", at: 11140, src: "replicaset ctrl", dst: API, layer: "api", size: "0.2 KB", title: "删除 Pod", path: ["web-rs", "node2"],
          says: "ReplicaSet Controller 请求删除 node-2 上的一个旧 Pod。",
          info: `DELETE …/pods/${OLD}-p8m4z`,
          decoded: [sec("产生的变化", [["metadata.deletionTimestamp", "已设置", true], ["deletionGracePeriodSeconds", "30", true]])],
          note: "这里的删除分两步。API Server 先给 Pod 加上删除标记，等 kubelet 确认容器已经停止后，Pod 对象才会消失。",
        }),
        ev({
          id: "u12", at: 11152, src: "endpointslice ctrl", dst: API, layer: "api", size: "0.8 KB", title: "停止转发流量", path: ["kcm", "web-svc"],
          says: "这个 Pod 从可用端点中移除，转发规则更新后就不会再收到新连接。",
          info: "PUT …/endpointslices/web-7xk2p  10.244.2.18 terminating",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "3 个就绪 · 1 个退出中" } },
          decoded: [sec("端点 10.244.2.18", [["conditions.ready", "true → false", true], ["conditions.terminating", "true", true]])],
        }),
      ],
    },
    {
      title: "优雅终止",
      subtitle: "执行 preStop、接收 SIGTERM，最后退出",
      body: "放大看 node-2。kubelet 发现删除标记，开始关闭 Pod。与此同时，各 Node 上的 kube-proxy 也在移除相应的转发规则。两件事没有固定的完成顺序。这里的 preStop 钩子先等 5 秒，给规则更新留出时间，但不会确认更新是否完成。随后 kubelet 让运行时发出 SIGTERM，应用处理完手头的请求后退出。如果应用一直忽略信号，30 秒的宽限期用完后就会收到 SIGKILL。",
      facts: [
        ["preStop", "sleep 5"],
        ["随后", "向 PID 1 发送 SIGTERM"],
        ["截止时间", "总计 30 秒，超时发送 SIGKILL"],
        ["退出耗时", "6.8 s"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.kubelet", "n2.containerd", "n2.podB"],
      pods: { node2: ["other", "v1"] },
      events: [
        ev({
          id: "u13", at: 11160, src: API, dst: "kubelet · node-2", layer: "control", size: "2.4 KB", title: "kubelet 发现删除标记", path: ["n2.api", "n2.kubelet"],
          says: "node-2 上的 kubelet 发现 Pod 将被删除，开始关闭它。",
          info: `WATCH MODIFIED Pod ${OLD}-p8m4z（已设置 deletionTimestamp）`,
          decoded: [sec("watch 事件流", [["type", "MODIFIED"], ["deletionTimestamp", "已设置"], ["宽限期", "30 s"]])],
        }),
        ev({
          id: "u14", at: 11170, src: "kubelet · node-2", dst: `${OLD}-p8m4z`, layer: "node", size: " - ", title: "运行 preStop", path: ["n2.kubelet", "n2.podB"],
          says: "先等 5 秒，给各 Node 留出停止转发流量的时间。这里没有确认机制。",
          info: "preStop: exec sleep 5",
          decoded: [sec("lifecycle.preStop", [["exec", "sleep 5"], ["原因", "给各 Node 留出时间，从转发规则中移除 10.244.2.18"], ["能否确认更新", "无法确认，只是定时等待"]])],
        }),
        ev({
          id: "u15", at: 16170, src: "kubelet · node-2", dst: "containerd · node-2", layer: "node", size: "0.1 KB", title: "发送 SIGTERM", path: ["n2.kubelet", "n2.containerd"],
          says: "应用收到 SIGTERM 信号，开始收尾并准备退出。",
          info: "StopContainer web timeout=25s → SIGTERM",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["method", "StopContainer"], ["timeout", "25 秒（总共 30 秒，preStop 已用 5 秒）", true], ["信号", "向 PID 1 发送 SIGTERM"]])],
        }),
        ev({
          id: "u16", at: 17970, src: `${OLD}-p8m4z`, dst: "containerd · node-2", layer: "node", size: " - ", title: "应用退出", path: ["n2.podB", "n2.containerd"],
          says: "应用处理完最后几个请求，正常退出。",
          info: "web 处理完 2 个请求后退出，退出码 0（1.8 秒）",
          decoded: [sec("容器进程", [["退出码", "0"], ["处理完的请求", "2 个进行中的请求"], ["需要 SIGKILL", "否"]])],
        }),
        ev({
          id: "u17", at: 18000, src: "kubelet · node-2", dst: "containerd · node-2", layer: "net", size: "0.2 KB", title: "清理网络", path: ["n2.containerd", "n2.cni0"],
          says: "运行时清理 Pod 的网络，释放 IP 地址。",
          info: "StopPodSandbox → CNI DEL 10.244.2.18",
          decoded: [sec("CNI DEL · 清理网络", [["释放的 IP", "10.244.2.18", true], ["veth", "已从 cni0 移除"]])],
        }),
        ev({
          id: "u18", at: 18020, src: "kubelet · node-2", dst: API, layer: "api", size: "0.2 KB", title: "Pod 删除完成", path: ["n2.kubelet", "n2.api"],
          says: "集群中不再有这个 Pod 对象。",
          info: `DELETE …/pods/${OLD}-p8m4z  gracePeriodSeconds=0`,
          decoded: [sec("最终删除", [["gracePeriodSeconds", "0"], ["结果", "对象已从 etcd 删除", true]])],
        }),
      ],
    },
    {
      title: "再替换两轮",
      subtitle: "剩余两个旧 Pod 依次退出",
      body: "同样的过程再走两遍。每轮多建 1 个新 Pod，等它就绪，再移除 1 个旧 Pod。每轮约 11 秒，大部分时间在等就绪探测。新 ReplicaSet 有了 3 个就绪副本后，旧 ReplicaSet 的副本数降到 0。保留这个对象，执行 kubectl rollout undo 时就能把它重新扩容。",
      facts: [
        ["轮数", "3"],
        ["总耗时", "≈ 33.5 s"],
        ["旧 ReplicaSet", `${OLD} · 保留对象，副本数为 0`],
        ["回滚命令", "kubectl rollout undo deployment/web"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "web-deploy", "web-rs", "web-rs2", "web-svc", "node1", "node2"],
      events: [
        ev({
          id: "u19", at: 22300, src: "deployment ctrl", dst: API, layer: "control", size: " - ", title: "第 2 轮", path: ["kcm", "node2"],
          says: "又有 1 个新 Pod 就绪，随后移除 1 个旧 Pod。",
          info: `+${NEW}-m2xbd 在 node-2 就绪 · −${OLD}-kq9tw`,
          res: {
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "1 个 Pod · v1" },
            "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "2 个 Pod · v1.5.0" },
          },
          decoded: [sec("第 2 轮", [["新 Pod", `${NEW}-m2xbd · node-2`, true], ["被移除的 Pod", `${OLD}-kq9tw · node-1`], ["新旧副本数", "新版 2 个 · 旧版 1 个"]])],
          pods: { node1: ["other", "v2"], node2: ["other", "v1", "v2"] },
        }),
        ev({
          id: "u20", at: 33500, src: "deployment ctrl", dst: API, layer: "control", size: " - ", title: "第 3 轮", path: ["kcm", "node2"],
          says: "最后一个旧 Pod 被替换。",
          info: `+${NEW}-zq7wd 在 node-2 就绪 · −${OLD}-x2kqp`,
          res: {
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "0 个 Pod" },
            "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "3/3 · v1.5.0" },
          },
          decoded: [sec("第 3 轮", [["新 Pod", `${NEW}-zq7wd · node-2`, true], ["选择 node-2 的原因", "本地已有 1.5.0 镜像"], ["被移除的 Pod", `${OLD}-x2kqp · node-2`], ["新旧副本数", "新版 3 个 · 旧版 0 个"]])],
          pods: { node2: ["other", "v2", "v2"] },
        }),
        ev({
          id: "u21", at: 33520, src: "deployment ctrl", dst: API, layer: "api", size: "0.4 KB", title: "更新完成", path: ["web-rs2", "web-rs2"],
          says: "3 个 Pod 全部运行新版本。旧 ReplicaSet 的副本数为 0，留作回滚之用。",
          info: "Deployment web · 已更新 3 个 · 就绪 3 个 · 可用 3 个",
          res: {
            "web-deploy": { kind: "deployment", name: "Deployment web", sub: "1.5.0 · 已发布" },
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "0 个 · 保留以备回滚" },
            "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "3/3 个 Pod · v1.5.0" },
          },
          decoded: [sec("状态", [["updatedReplicas", "3", true], ["availableReplicas", "3"], ["conditions.Progressing", "NewReplicaSetAvailable"]]), sec("历史记录", [["revisionHistoryLimit", "10"], [OLD, "保留 0 个副本，以备回滚"]])],
        }),
        ev({
          id: "u22", at: 33530, src: API, dst: "kubectl", layer: "api", size: "0.2 KB", title: "查看发布状态", path: ["api", "you"],
          says: "kubectl rollout status 报告更新成功。",
          info: "deployment \"web\" successfully rolled out",
          decoded: [sec("kubectl rollout status", [["监听对象", "Deployment web"], ["结果", "发布成功", true]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "提交变更并创建新 ReplicaSet", layer: "api", start: 0, duration: 40 },
    { value: "t2", label: "第 1 轮 · 新 Pod 启动", layer: "node", start: 40, duration: 1060 },
    { value: "t3", label: "第 1 轮 · 等待就绪", layer: "node", start: 1100, duration: 10010 },
    { value: "t4", label: "旧 Pod 关闭", layer: "drop", start: 11140, duration: 6880 },
    { value: "t5", label: "第 2 轮", layer: "control", start: 11140, duration: 11160 },
    { value: "t6", label: "第 3 轮", layer: "control", start: 22300, duration: 11200 },
  ],
  summary: {
    title: "新版本已上线",
    body: "经过三轮新建、等待和移除，就绪的 Pod 始终不少于 3 个。最费时的是等待就绪，这样才能保证每次替换前都有新 Pod 通过检查。要让请求不中断，应用还得处理 SIGTERM，并给端点更新留出时间。就绪只能说明探针通过，无法证明新版本的业务行为正确。下一课会用真实流量检验这一点。",
    facts: [
      ["就绪 Pod", "始终不少于 3 个"],
      ["主要耗时", "每轮等待 10 秒再探测就绪情况"],
      ["下一课", "金丝雀发布"],
    ],
  },
}
