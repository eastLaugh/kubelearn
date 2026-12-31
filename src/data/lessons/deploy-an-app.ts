import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const POD = "web-6f7c9d8b4-x2kqp"
const RS = "web-6f7c9d8b4"
const API = "kube-apiserver"

export const deployAnApp: Lesson = {
  id: "deploy-an-app",
  lang: "zh-CN",
  title: "部署应用",
  subtitle: "从 kubectl apply 到 Pod 开始运行",
  category: "control",
  seo: {
    title: "执行 kubectl apply 之后会发生什么",
    description: "执行 kubectl apply 后，哪些 Controller 会创建 ReplicaSet 和 Pod？Scheduler 如何选择 Node？跟着一次部署看应用怎样开始接收流量。",
  },
  actors: ["you", "cp", "node1", "node2", "web-deploy", "web-rs", "web-svc"],
  pods: { node1: ["other"], node2: ["other"] },
  res: { "web-svc": { kind: "service", name: "Service web", sub: "暂无端点" } },
  lanes: { [POD]: "Pod x2kqp", "CNI plugin": "CNI" },
  overview: {
    body: "你在 web.yaml 里把副本数设成了 3。敲下 kubectl apply 后，谁来创建这 3 个 Pod？谁决定它们在哪台机器上运行？沿着图里的请求看一遍，看看这 10 个组件怎样通过 API Server 配合，让应用开始接收流量。",
    facts: [
      ["命令", "kubectl apply -f web.yaml"],
      ["涉及的对象", "Deployment、ReplicaSet、Pod、Binding、EndpointSlice"],
      ["参与的组件", "kubectl、API Server、etcd、Controller Manager、Scheduler、kubelet、containerd、CNI"],
      ["就绪耗时", "约 4.2 秒，大部分时间用来拉取镜像"],
    ],
  },
  steps: [
    {
      title: "提交清单",
      subtitle: "kubectl 向 API Server 提交 JSON",
      body: "kubectl 读取 web.yaml，把内容转成 JSON，再向 API Server 查询名为 web 的 Deployment。返回 404，说明这个对象还不存在，kubectl 于是提交创建请求。整个过程只需访问 API Server，无需连接 Node 或 etcd。",
      facts: [
        ["来源", "192.168.1.10（你的电脑）"],
        ["目标", "通过 HTTPS 访问 10.0.0.10:6443"],
        ["身份凭证", "kubeconfig 中的客户端证书"],
      ],
      view: "cluster",
      focus: ["you", "api"],
      events: [
        ev({
          id: "e1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "检查对象是否存在", path: ["you", "api"],
          says: "kubectl 向 API Server 查询名为 web 的 Deployment，得到 404。",
          info: "GET /apis/apps/v1/namespaces/default/deployments/web",
          decoded: [
            sec("HTTP/2 请求", [["method", "GET"], ["path", "/apis/apps/v1/namespaces/default/deployments/web"], ["host", "10.0.0.10:6443"]]),
            sec("响应", [["status", "404 Not Found"]]),
          ],
          note: "这里使用的是客户端 apply。查不到对象就请求创建，已有对象则用 PATCH 提交变更。",
        }),
        ev({
          id: "e2", at: 9, src: "kubectl", dst: API, layer: "api", size: "1.1 KB", title: "创建 Deployment", path: ["you", "api"],
          says: "kubectl 把完整的 Deployment 转成 JSON，发给 API Server 请求创建。",
          info: "POST /apis/apps/v1/namespaces/default/deployments",
          res: { "web-deploy": { kind: "deployment", name: "Deployment web", sub: "期望 3 个副本", state: "creating" } },
          decoded: [
            sec("HTTP/2 请求", [["method", "POST"], ["path", "/apis/apps/v1/namespaces/default/deployments"], ["content-type", "application/json"]]),
            sec("请求体 · Deployment", [["metadata.name", "\"web\""], ["spec.replicas", "3"], ["…containers[0].image", "registry.example.com/shop/web:1.4.2"], ["annotation", "last-applied-configuration（提交的 YAML）"]]),
          ],
        }),
      ],
    },
    {
      title: "请求通过哪些检查",
      subtitle: "确认身份、检查权限，再执行准入检查",
      body: "API Server 先检查客户端证书，确认你是谁，再按 RBAC 规则判断你能否在 default 这个 Namespace 里创建 Deployment。解析请求时，它会补上默认值，比如把更新策略设为 RollingUpdate。随后，准入插件还可以修改对象或拒绝请求。",
      facts: [
        ["身份", "用户 you，所属组 developers"],
        ["授权依据", "RoleBinding developers-edit"],
        ["处理顺序", "认证 → 鉴权 → 解码并填入默认值 → 变更准入 → 对象校验 → 验证准入"],
      ],
      view: "cluster",
      focus: ["api"],
      events: [
        ev({
          id: "e3", at: 10, src: API, dst: API, layer: "api", size: " - ", title: "认证", path: ["api", "api"],
          says: "API Server 读取客户端证书，确认请求者的用户名是 you。",
          info: "认证 · 客户端证书 CN=you O=developers",
          decoded: [sec("认证结果", [["method", "X.509 客户端证书"], ["user", "you"], ["groups", "developers, system:authenticated"]])],
        }),
        ev({
          id: "e4", at: 10, src: API, dst: API, layer: "api", size: " - ", title: "RBAC 鉴权", path: ["api", "api"],
          says: "API Server 检查 RBAC 授权规则，确认你有权在这里创建 Deployment。",
          info: "鉴权 · RBAC 允许在 default 中执行 create deployments.apps",
          decoded: [sec("授权检查", [["verb", "create"], ["resource", "deployments.apps"], ["namespace", "default"], ["decision", "allow"], ["授权依据", "RoleBinding developers-edit → ClusterRole edit"]])],
        }),
        ev({
          id: "e5", at: 11, src: API, dst: API, layer: "api", size: " - ", title: "默认值与准入检查", path: ["api", "api"],
          says: "API Server 补上默认值，准入插件再检查这个对象。",
          info: "已补齐默认值，准入检查通过",
          decoded: [
            sec("自动填入的默认值", [["spec.strategy.type", "RollingUpdate", true], ["…rollingUpdate.maxSurge", "25%", true], ["…rollingUpdate.maxUnavailable", "25%", true], ["spec.revisionHistoryLimit", "10", true]]),
            sec("准入检查", [["变更准入", "未修改"], ["对象校验", "通过"], ["验证准入", "通过"]]),
          ],
        }),
      ],
    },
    {
      title: "写入 etcd",
      subtitle: "先把你想要的状态保存下来",
      body: "API Server 把 Deployment 写入 etcd，向 kubectl 返回 201 Created。此时 kubectl 就退出了。你要求的 3 个副本已经记下，但 Pod 还没创建。接下来，API Server 会把变化通知给正在监听 Deployment 的组件。",
      facts: [
        ["存储键", "/registry/deployments/default/web"],
        ["格式", "protobuf"],
        ["修订号", "48211"],
      ],
      view: "cluster",
      focus: ["api", "etcd", "you"],
      events: [
        ev({
          id: "e6", at: 13, src: API, dst: "etcd", layer: "state", size: "0.9 KB", title: "写入 etcd", path: ["api", "etcd"],
          says: "API Server 把 Deployment 存进 etcd，此时还没有容器在运行。",
          info: "Txn put /registry/deployments/default/web",
          res: { "web-deploy": { kind: "deployment", name: "Deployment web", sub: "已保存 · 修订号 48211" } },
          decoded: [
            sec("gRPC · etcdserverpb.KV/Txn", [["compare", "mod_revision = 0（仅在键不存在时写入）"], ["success", "put"], ["key", "/registry/deployments/default/web"], ["value", "protobuf，以 k8s\\0 开头"]]),
            sec("写入结果", [["revision", "48211"]]),
          ],
        }),
        ev({
          id: "e7", at: 15, src: API, dst: "kubectl", layer: "api", size: "1.6 KB", title: "返回 201 Created", path: ["api", "you"],
          says: "kubectl 收到 201 Created 后退出，集群继续完成部署。",
          info: "201 Created deployment.apps/web",
          decoded: [sec("HTTP/2 响应", [["status", "201 Created"], ["metadata.resourceVersion", "\"48211\"", true], ["metadata.uid", "3c1f6b2e-…"]])],
          note: "此时 kubectl 打印「deployment.apps/web created」并退出，后续步骤都由集群自行完成。",
        }),
      ],
    },
    {
      title: "Controller 创建 Pod",
      subtitle: "Controller Manager 里的分工",
      body: "Deployment Controller 通过 watch 收到通知，得知你创建了 Deployment web。它按这份配置创建 ReplicaSet，把副本数设为 3。接着，ReplicaSet Controller 发现目标是 3 个 Pod，当前却是 0 个，于是向 API Server 请求创建 3 个。此时 Pod 还没分配到任何 Node。",
      facts: [
        ["所在进程", "kube-controller-manager"],
        ["工作方式", "监听变化 → 比较 → 调整"],
        ["新建对象", `ReplicaSet ${RS} 和 3 个 Pod`],
      ],
      view: "cluster",
      focus: ["api", "kcm", "web-deploy", "web-rs"],
      events: [
        ev({
          id: "e8", at: 17, src: API, dst: "deployment ctrl", layer: "control", size: "1.2 KB", title: "收到 Deployment 变更", path: ["api", "web-deploy"],
          says: "API Server 通知 Deployment Controller，新增了一个名叫 web 的 Deployment。",
          info: "WATCH ADDED Deployment default/web",
          decoded: [sec("watch 事件流", [["请求", "GET /apis/apps/v1/deployments?watch=true"], ["type", "ADDED"], ["object", "Deployment default/web"], ["resourceVersion", "48211"]])],
          note: "Controller 通过 watch 订阅变化。API Server 会沿着这条连接推送新事件。",
        }),
        ev({
          id: "e9", at: 21, src: "deployment ctrl", dst: API, layer: "api", size: "1.4 KB", title: "创建 ReplicaSet", path: ["kcm", "web-rs"],
          says: "Deployment Controller 创建 ReplicaSet，写入 Pod 模板和目标副本数 3。",
          info: `POST …/replicasets  ${RS}`,
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "期望 3 个 Pod", state: "creating" } },
          decoded: [sec("请求体 · ReplicaSet", [["metadata.name", RS], ["ownerReferences", "Deployment/web"], ["labels.pod-template-hash", "6f7c9d8b4"], ["spec.replicas", "3"]])],
        }),
        ev({
          id: "e10", at: 24, src: API, dst: "replicaset ctrl", layer: "control", size: "1.4 KB", title: "收到 ReplicaSet 变更", path: ["api", "web-rs"],
          says: "ReplicaSet Controller 收到通知。目标是 3 个 Pod，当前是 0 个。",
          info: `WATCH ADDED ReplicaSet ${RS}`,
          decoded: [sec("watch 事件流", [["type", "ADDED"], ["object", `ReplicaSet ${RS}`], ["期望数量", "3 个 Pod"], ["实际数量", "0 个 Pod"]])],
        }),
        ev({
          id: "e11", at: 28, src: "replicaset ctrl", dst: API, layer: "api", size: "2.3 KB", title: "创建第 1 个 Pod", path: ["web-rs", "web-rs"],
          says: "ReplicaSet Controller 请求创建 3 个 Pod。它们还没分配到任何 Node。",
          info: `POST /api/v1/namespaces/default/pods  ${POD} (+2)`,
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3 个 Pod · 尚未调度" } },
          decoded: [sec("请求体 · Pod", [["metadata.generateName", `${RS}-`], ["metadata.name", POD], ["spec.nodeName", "\"\"（尚未分配 Node）"], ["status.phase", "Pending"]])],
        }),
      ],
    },
    {
      title: "调度 Pod",
      subtitle: "Scheduler 为 Pod 选择 Node",
      body: "先看其中一个 Pod。它的 spec.nodeName 还是空的，Scheduler 就把它放进调度队列。它先排除 CPU 或内存不足的 Node，再给剩下的候选者打分。这里 node-2 得分更高，Scheduler 通过 Binding 把结果提交给 API Server。另外两个 Pod 也走同样的流程，分别分到 node-1 和 node-2。",
      facts: [
        ["Scheduler", "kube-scheduler 进程"],
        ["候选 Node", "node-1 和 node-2 都满足要求"],
        ["评分结果", "node-2 剩余资源更多，得分更高"],
        ["提交结果", "Binding → API Server"],
      ],
      view: "cluster",
      focus: ["api", "sched", "web-rs", "node1", "node2"],
      pods: { node1: ["other", "starting"], node2: ["other", "starting", "starting"] },
      events: [
        ev({
          id: "e12", at: 31, src: API, dst: "kube-scheduler", layer: "control", size: "2.3 KB", title: "Pod 等待调度", path: ["api", "sched"],
          says: "Scheduler 发现这个 Pod 还没分配 Node，把它放进调度队列。",
          info: `WATCH ADDED Pod ${POD}（尚未分配 Node）`,
          decoded: [sec("watch 事件流", [["请求", "GET /api/v1/pods?fieldSelector=status.phase!=Succeeded,status.phase!=Failed&watch=true"], ["type", "ADDED"], ["spec.nodeName", "\"\" → 进入调度队列", true]])],
        }),
        ev({
          id: "e13", at: 52, src: "kube-scheduler", dst: API, layer: "api", size: "0.3 KB", title: "绑定到 Node", path: ["sched", "api"],
          says: "Scheduler 选中 node-2，向 API Server 提交 Binding。它不会直接联系 node-2。",
          info: `POST …/pods/${POD}/binding  → node-2`,
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3 个 Pod · 1 个在 node-2" } },
          decoded: [
            sec("HTTP/2 请求", [["method", "POST"], ["path", `/api/v1/namespaces/default/pods/${POD}/binding`], ["编码格式", "protobuf（这里按 JSON 展示）"]]),
            sec("请求体 · Binding", [["kind", "Binding"], ["metadata.name", POD], ["target.kind", "Node"], ["target.name", "node-2", true]]),
            sec("Pod 的变化", [["spec.nodeName", "\"\" → \"node-2\"", true], ["conditions.PodScheduled", "True"]]),
          ],
        }),
      ],
    },
    {
      title: "kubelet 启动容器",
      subtitle: "准备沙箱、分配 IP、拉取镜像，再启动容器",
      body: "放大看 node-2。这里的 kubelet 一直在监听分配给本机的 Pod。收到 API Server 的通知后，它让 containerd 创建沙箱。一个很小的 pause 容器维持着 Pod 的网络命名空间，CNI 插件把它接入 cni0 网桥并分配 IP。随后 containerd 拉取镜像，在沙箱内启动应用容器。",
      facts: [
        ["Node", "node-2 · 10.0.1.12"],
        ["容器运行时", "通过 CRI（gRPC）调用 containerd"],
        ["Pod IP", "10.244.2.17"],
        ["最耗时的环节", "拉取镜像，用了 2.6 秒"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.kubelet", "n2.containerd", "n2.cni0", "n2.podA"],
      events: [
        ev({
          id: "e14", at: 56, src: API, dst: "kubelet", layer: "control", size: "2.4 KB", title: "kubelet 收到通知", path: ["n2.api", "n2.kubelet"],
          says: "node-2 上的 kubelet 监听分配到本机的 Pod，现在收到了这个 Pod 的信息。",
          info: `WATCH MODIFIED Pod ${POD}`,
          decoded: [sec("watch 事件流", [["请求", "GET /api/v1/pods?fieldSelector=spec.nodeName=node-2&watch=true"], ["type", "MODIFIED"], ["spec.nodeName", "node-2"]])],
          note: "kubelet 通过 spec.nodeName 筛选分配给本机的 Pod。",
        }),
        ev({
          id: "e15", at: 68, src: "kubelet", dst: "containerd", layer: "node", size: "0.6 KB", title: "创建沙箱", path: ["n2.kubelet", "n2.containerd"],
          says: "kubelet 请 containerd 创建沙箱，为 Pod 准备运行环境。",
          info: `RunPodSandbox ${POD}`,
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["method", "RunPodSandbox"], ["socket", "unix:///run/containerd/containerd.sock"], ["创建内容", "pause 容器和网络命名空间"]])],
        }),
        ev({
          id: "e16", at: 201, src: "containerd", dst: "CNI plugin", layer: "net", size: "0.4 KB", title: "分配 Pod IP", path: ["n2.containerd", "n2.cni0"],
          says: "containerd 调用网络插件，将 Pod 接入网桥并为它分配 IP。",
          info: "ADD eth0 → 10.244.2.17/24",
          decoded: [sec("CNI ADD · 配置网络", [["CNI_IFNAME", "eth0"], ["CNI_NETNS", "/var/run/netns/cni-4f1c…"], ["ip", "10.244.2.17/24", true], ["gateway", "10.244.2.1（cni0 网桥）"], ["veth", "veth3b1c ⇄ eth0"]])],
        }),
        ev({
          id: "e17", at: 250, src: "kubelet", dst: "containerd", layer: "node", size: "48 MB", title: "拉取镜像", path: ["n2.kubelet", "n2.containerd"],
          says: "kubelet 请求拉取应用镜像。下载这 48 MB 数据耗时最长。",
          info: "PullImage registry.example.com/shop/web:1.4.2",
          decoded: [sec("gRPC · runtime.v1.ImageService", [["method", "PullImage"], ["镜像层数", "5"], ["大小", "48.3 MB"], ["耗时", "2.6 s"]])],
          note: "从执行 apply 到 Pod 就绪，大部分时间都花在这次调用上。可以打开「耗时」查看。",
        }),
        ev({
          id: "e18", at: 2850, src: "kubelet", dst: "containerd", layer: "node", size: "1.0 KB", title: "创建容器", path: ["n2.kubelet", "n2.containerd"],
          says: "containerd 在沙箱内创建应用容器。",
          info: "CreateContainer web（在沙箱内）",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["method", "CreateContainer"], ["image", "registry.example.com/shop/web:1.4.2"], ["limits", "cpu 500m, memory 256Mi (cgroups)"]])],
        }),
        ev({
          id: "e19", at: 2930, src: "containerd", dst: POD, layer: "node", size: "0.1 KB", title: "启动容器", path: ["n2.containerd", "n2.podA"],
          says: "containerd 启动容器，应用开始运行。",
          info: "StartContainer web",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["method", "StartContainer"], ["进程", "/app/server --port 8080"]])],
        }),
        ev({
          id: "e20", at: 2960, src: "kubelet", dst: API, layer: "api", size: "1.8 KB", title: "上报状态", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 向 API Server 报告 Pod 正在运行，IP 是 10.244.2.17。",
          info: `PATCH …/pods/${POD}/status  phase=Running`,
          decoded: [sec("状态补丁", [["status.phase", "Pending → Running", true], ["status.podIP", "10.244.2.17", true], ["conditions.Ready", "False（探针尚未通过）"]])],
        }),
      ],
    },
    {
      title: "准备接收流量",
      subtitle: "就绪探针通过，EndpointSlice 随之更新",
      body: "Pod 已经是 Running，应用还可能在初始化。kubelet 按 readinessProbe 的配置发起 HTTP 请求，收到 200–399 的响应后，把 Ready 状态上报给 API Server。EndpointSlice Controller 收到通知，把 10.244.2.17:8080 标为 Service web 的可用端点。转发规则更新后，请求就能到达这个 Pod。",
      facts: [
        ["就绪探针", "GET :8080/healthz → 200"],
        ["Service", "web · 10.96.120.15:80"],
        ["新增端点", "10.244.2.17:8080"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "web-svc", "node1", "node2"],
      pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
      events: [
        ev({
          id: "e21", at: 4200, src: "kubelet", dst: POD, layer: "net", size: "0.2 KB", title: "就绪探测", path: ["node2", "node2"],
          says: "kubelet 请求应用的健康检查接口，收到 200，说明应用已就绪。",
          info: "GET http://10.244.2.17:8080/healthz → 200 OK",
          decoded: [sec("HTTP 探测", [["type", "readiness"], ["请求", "GET http://10.244.2.17:8080/healthz"], ["来源", "node-2 上的 kubelet"], ["结果", "200 OK"]])],
        }),
        ev({
          id: "e22", at: 4210, src: "kubelet", dst: API, layer: "api", size: "0.9 KB", title: "上报 Pod 就绪", path: ["node2", "api"],
          says: "kubelet 向 API Server 报告 Pod 已就绪。",
          info: `PATCH …/pods/${POD}/status  Ready=True`,
          decoded: [sec("状态补丁", [["conditions.Ready", "False → True", true], ["conditions.ContainersReady", "True"]])],
        }),
        ev({
          id: "e23", at: 4224, src: "endpointslice ctrl", dst: API, layer: "api", size: "0.7 KB", title: "更新 EndpointSlice", path: ["kcm", "web-svc"],
          says: "EndpointSlice Controller 把这个 Pod 标为可接收流量的后端。",
          info: "PUT …/endpointslices/web-7xk2p  +10.244.2.17:8080",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "1 个端点 · 10.244.2.17" } },
          decoded: [sec("请求体 · EndpointSlice", [["labels.kubernetes.io/service-name", "web"], ["endpoints[+]", "10.244.2.17", true], ["conditions.ready", "true", true], ["ports", "8080/TCP"]])],
          note: "每个 Node 上的 kube-proxy 会监听 EndpointSlice 并更新转发规则。下一课就来看这个过程。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "kubectl → API → etcd", layer: "api", start: 0, duration: 15 },
    { value: "t2", label: "Controller 创建 Pod", layer: "control", start: 17, duration: 14 },
    { value: "t3", label: "调度", layer: "control", start: 31, duration: 21 },
    { value: "t4", label: "沙箱和 Pod IP", layer: "net", start: 68, duration: 172 },
    { value: "t5", label: "拉取 48 MB 镜像", layer: "node", start: 250, duration: 2600 },
    { value: "t6", label: "创建并启动容器", layer: "node", start: 2850, duration: 110 },
    { value: "t7", label: "等待就绪", layer: "node", start: 2960, duration: 1250 },
    { value: "t8", label: "更新端点", layer: "control", start: 4210, duration: 14 },
  ],
  summary: {
    title: "Pod 已运行并就绪",
    body: "从执行 kubectl apply 到应用就绪，这次部署用了约 4.2 秒，涉及 10 个组件、23 个事件。Deployment Controller 创建 ReplicaSet，ReplicaSet Controller 补齐 Pod，Scheduler 选定 Node，最后由各台机器上的 kubelet 启动容器。它们通过 API Server 读到上一步的结果。",
    facts: [
      ["最耗时的环节", "共 4.2 秒，拉取镜像用了 2.6 秒"],
      ["Pod 分布", "3 个运行中，node-1 上 1 个，node-2 上 2 个"],
      ["下一课", "请求如何到达 Pod"],
    ],
  },
}
