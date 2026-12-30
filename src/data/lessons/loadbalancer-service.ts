import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const CCM = "cloud-controller-manager"
const AWS = "AWS API"
const LB = "load balancer"
const NODEPORT = "31380"
const HC_PORT = "32198"
const LB_NAME = "a8f3c2e1d94b4c7f9a1e5b6d2c3f4a5b"
const HOST = `${LB_NAME.slice(0, 32)}-6f1d2c3b4a5e6f70.elb.eu-west-1.amazonaws.com`
const POD = "web-6f7c9d8b4-x2kqp"
const S = 1000

export const loadbalancerService: Lesson = {
  id: "loadbalancer-service",
  lang: "zh-CN",
  title: "LoadBalancer 类型的 Service",
  subtitle: "云平台如何提供外部入口",
  category: "network",
  seo: {
    title: "Kubernetes 的 LoadBalancer 类型的 Service 如何工作",
    description: "跟随一个 AWS 上的 Service，看看 Cloud Controller Manager 如何创建负载均衡器、配置 NodePort 和健康检查，以及 externalTrafficPolicy 如何影响客户端 IP。",
  },
  actors: ["you", "visitor", "lb", "cloud", "cp", "node1", "node2", "web-svc"],
  pods: { node1: ["other", "v1", "v1", "v1"], node2: ["other", "other"] },
  lanes: {
    "kube-proxy · node-1": "node-1", [POD]: "node-1",
    "kube-proxy · node-2": "node-2",
  },
  overview: {
    body: "ClusterIP 只能从集群内部访问。想让互联网用户也能访问，可以把 Service 的 type 设为 LoadBalancer。几分钟后，Service 就有了公网地址。负载均衡器从哪来？Cloud Controller Manager 向云平台申请一个负载均衡器，让它把流量送往各 Node 上的指定端口，再把地址写回 Service。我们以 AWS 为例，从地址显示 <pending> 开始，跟着访客的数据包走一遍，最后看看删除 Service 时谁来清理资源。",
    facts: [
      ["你填写", "type: LoadBalancer"],
      ["Kubernetes 分配", "一个 ClusterIP 和一个 NodePort"],
      ["向 AWS 申请", "AWS 网络负载均衡器（NLB）"],
      ["流量路径", "负载均衡器 → Node:NodePort → Pod"],
    ],
  },
  steps: [
    {
      title: "指定 LoadBalancer",
      subtitle: "多申请一个外部入口",
      body: "你创建了名为 web 的 Service，把类型设为 LoadBalancer。API Server 照常分配 ClusterIP，还为它分配了一个在每个 Node 上都能用的端口，即 NodePort 31380。每个 Node 上的 kube-proxy 都会添加转发规则，把到达这个端口的流量发往 web 的 Pod。Service 的状态里预留了外部地址的位置，暂时没人填写，所以 kubectl 显示 <pending>。API Server 自己没有负载均衡器可分配。",
      facts: [
        ["ClusterIP", "10.96.0.42:80"],
        ["NodePort", `${NODEPORT} · 每个 Node 都有`],
        ["EXTERNAL-IP", "<pending>"],
        ["谁来填地址", "能调用云平台 API 的 Controller"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "web-svc"],
      events: [
        ev({
          id: "lb1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.5 KB", title: "创建 Service", path: ["you", "api"],
          says: "你创建了 LoadBalancer 类型的 Service web。",
          info: "POST /api/v1/namespaces/default/services",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · <pending>", state: "creating" } },
          decoded: [
            sec("期望配置（spec）", [["type", "LoadBalancer", true], ["selector", "app: web"], ["ports[0]", "80 → targetPort 8080"]]),
            sec("注解 · metadata.annotations", [["service.beta.kubernetes.io/aws-load-balancer-type", "nlb · 网络负载均衡器"]]),
          ],
        }),
        ev({
          id: "lb2", at: 6, src: API, dst: API, layer: "state", size: " - ", title: "分配两个入口", path: ["api", "api"],
          says: "API Server 分配 ClusterIP 和 NodePort，保存 Service，此时状态还是空的。",
          info: "分配 10.96.0.42 · nodePort 31380",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · <pending>" } },
          decoded: [
            sec("保存结果", [["spec.clusterIP", "10.96.0.42"], ["spec.ports[0].nodePort", NODEPORT, true], ["spec.externalTrafficPolicy", "Cluster · 默认值"], ["status.loadBalancer", "{} · 为空", true]]),
            sec("kubectl get svc web", [["TYPE", "LoadBalancer"], ["EXTERNAL-IP", "<pending>"], ["PORT(S)", `80:${NODEPORT}/TCP`]]),
          ],
        }),
        ev({
          id: "lb3", at: 40, src: API, dst: "kube-proxy · node-2", layer: "control", size: "1.4 KB", title: "各 Node 开放端口", path: ["api", "node2"],
          says: "每个 Node 上的 kube-proxy 都看到这个 Service，添加了 31380 端口的转发规则。连没有 web Pod 的 node-2 也一样。",
          info: "WATCH ADDED Service web · EndpointSlice web-x7k2p",
          decoded: [sec("node-2 上的 kube-proxy", [["KUBE-NODEPORTS", `tcp dpt:${NODEPORT} → KUBE-EXT-…`, true], ["端点", "3 个 Pod 都在 node-1 上"], ["数据包到达这里时", "会被转发到 node-1"]])],
          note: "node-1 上的 kube-proxy 也写入了相同的规则。无论本机上有没有这个 Service 的 Pod，每个 Node 都能通过 NodePort 接收流量。",
        }),
      ],
    },
    {
      title: "Cloud Controller Manager",
      subtitle: "谁来调用 AWS API",
      body: "Cloud Controller Manager 负责和云平台打交道。它运行在 Control Plane 上，持有调用 AWS API 的凭据。其中的 Service Controller 一直在监听 Service，发现 web 的类型是 LoadBalancer，状态却是空的。它先给 web 加上 finalizer，保证只要负载均衡器还在，Service 就不会被彻底删除。接着它调用 AWS API，创建网络负载均衡器和指向 Node 31380 端口的目标组，把两个 Node 注册为目标，再添加监听 80 端口的侦听器。",
      facts: [
        ["Controller", "Cloud Controller Manager 中的 Service Controller"],
        ["finalizer", "service.kubernetes.io/load-balancer-cleanup"],
        ["创建", "NLB · 目标组 · 侦听器 :80"],
        ["目标", `node-1 和 node-2 · 端口 ${NODEPORT}`],
      ],
      view: "cluster",
      focus: ["api", "kcm", "cloud", "web-svc"],
      events: [
        ev({
          id: "lb4", at: 300, src: API, dst: CCM, layer: "control", size: "1.4 KB", title: "发现 web", path: ["api", "kcm"],
          says: "Service Controller 发现这个 Service 还没有外部地址。",
          info: "WATCH ADDED Service web · type LoadBalancer",
          decoded: [sec("Service Controller", [["type", "LoadBalancer", true], ["status.loadBalancer", "为空，因此创建一个"], ["运行位置", "Control Plane 上的 cloud-controller-manager"]])],
          note: "这里用 Controller Manager 的图标表示 Cloud Controller Manager。在这个集群里，两者是 Control Plane 上各自独立的进程。",
        }),
        ev({
          id: "lb5", at: 320, src: CCM, dst: API, layer: "api", size: "0.3 KB", title: "先加 finalizer", path: ["kcm", "api"],
          says: "在创建任何云资源前，Controller 先给 Service 添加 finalizer。",
          info: "PATCH services/web · metadata.finalizers",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · <pending> · 有 finalizer" } },
          decoded: [sec("finalizer · metadata.finalizers", [["新增内容", "service.kubernetes.io/load-balancer-cleanup", true], ["原因", "删除 Service 时，要等它的负载均衡器清理完毕"]])],
        }),
        ev({
          id: "lb6", at: 500, src: CCM, dst: AWS, layer: "net", size: "1.8 KB", title: "创建负载均衡器", path: ["kcm", "cloud"],
          says: "Controller 向 AWS 申请一个网络负载均衡器，名称取自 Service 的 UID。",
          info: "elasticloadbalancing:CreateLoadBalancer · Type network",
          decoded: [
            sec("请求", [["Name", LB_NAME, true], ["Type", "network"], ["Scheme", "internet-facing"], ["Subnets", "通过标签查到的集群公有子网"]]),
            sec("标签", [["kubernetes.io/service-name", "default/web"], ["kubernetes.io/cluster/kubelearn", "owned"]]),
          ],
        }),
        ev({
          id: "lb7", at: 1800, src: CCM, dst: AWS, layer: "net", size: "1.2 KB", title: "注册目标并监听", path: ["kcm", "cloud"],
          says: "Controller 为 Node 的 31380 端口创建目标组，注册两个 Node，再添加监听 80 端口的侦听器。",
          info: "CreateTargetGroup · RegisterTargets · CreateListener",
          decoded: [
            sec("目标组", [["协议与端口", `TCP · ${NODEPORT}`, true], ["目标类型", "instance · Node 本身"], ["目标", "i-0a1b… node-1 · i-0c2d… node-2"], ["健康检查", `通过 TCP 连接 ${NODEPORT}`]]),
            sec("监听器", [["端口", "80 · TCP"], ["转发至", "该目标组"]]),
          ],
          note: "负载均衡器只知道 Node 地址和 NodePort。它把 Node 当作目标，接下来由 kube-proxy 的规则找到 Pod。",
        }),
      ],
    },
    {
      title: "写回外部地址",
      subtitle: "告别 <pending>",
      body: "AWS 返回负载均衡器的 DNS 名称。Cloud Controller Manager 把它写进 Service 的状态，运行 kubectl get svc 就能在 EXTERNAL-IP 一栏看到它。与此同时，负载均衡器开始检查目标，每 30 秒向每个 Node 的 31380 端口发起一次 TCP 连接。两个 Node 都能响应，因为 node-2 的规则会把连接转给 node-1 上的 web Pod。创建 Service 一两分钟后，这个地址就能用了。",
      facts: [
        ["状态字段", "loadBalancer.ingress[0].hostname"],
        ["EXTERNAL-IP", `${HOST.slice(0, 18)}…`],
        ["健康检查", `TCP :${NODEPORT} · 每 30 秒一次`],
        ["健康 Node", "node-1 · node-2"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "cloud", "lb", "node1", "node2", "web-svc"],
      events: [
        ev({
          id: "lb8", at: 2400, src: AWS, dst: CCM, layer: "net", size: "0.9 KB", title: "返回 DNS 名称", path: ["cloud", "kcm"],
          says: "AWS 返回新负载均衡器的 DNS 名称。",
          info: `DNSName ${HOST}`,
          decoded: [sec("响应", [["DNSName", HOST, true], ["State", "provisioning"], ["地址", "每个子网一个公网 IP · eu-west-1a 中为 203.0.113.50"]])],
        }),
        ev({
          id: "lb9", at: 2600, src: CCM, dst: API, layer: "api", size: "0.4 KB", title: "更新状态", path: ["kcm", "api"],
          says: "Cloud Controller Manager 把主机名写入 Service 的状态。",
          info: "PATCH services/web/status",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · a8f3c2e1….elb…" } },
          decoded: [
            sec("status.loadBalancer.ingress[0]", [["hostname", HOST, true]]),
            sec("kubectl get svc web", [["EXTERNAL-IP", `${HOST.slice(0, 24)}…`, true]]),
          ],
          note: "AWS 在这里填主机名，因为负载均衡器的 IP 可能会变，名称保持不变。有些云平台则会填写 ip 字段。",
        }),
        ev({
          id: "lb10", at: 95 * S, src: LB, dst: "kube-proxy · node-2", layer: "net", size: "74 B", title: "检查 Node", path: ["lb", "node2"],
          says: "负载均衡器尝试连接每个 Node 的 TCP 端口 31380。node-2 也通过了检查。",
          info: `TCP SYN → 10.0.1.12:${NODEPORT} · SYN-ACK`,
          decoded: [sec("目标健康状况", [["node-1", "健康"], ["node-2", "健康 · 本机没有 web Pod，但规则会把检查转给其他 Node 上的 web Pod", true], ["检查结果", "每 30 秒一次 · 连续 3 次结果一致才改变状态"]])],
        }),
      ],
    },
    {
      title: "访客的数据包",
      subtitle: "经过一个 Node，再转到另一个",
      body: "访客连接这个地址。负载均衡器选了一个健康 Node，这次是 node-2，把数据包发往它的 31380 端口，保留访客 IP 作为源地址。node-2 上的 kube-proxy 规则选中了一个 web Pod。所有 web Pod 都在 node-1 上。为让回复也经过 node-2，规则还把源地址换成了 node-2 的地址。因此，Pod 看到的请求来自 node-2，访客的 IP 被隐藏了。",
      facts: [
        ["负载均衡器选择", "node-2 · 健康目标"],
        ["node-2 执行 DNAT", `:${NODEPORT} → 10.244.1.12:8080`],
        ["node-2 执行 SNAT", "源地址 → 10.0.1.12"],
        ["Pod 看到", "node-2 的地址"],
      ],
      view: "cluster",
      focus: ["visitor", "lb", "node1", "node2"],
      events: [
        ev({
          id: "lb11", at: 120 * S, src: "visitor", dst: LB, layer: "net", size: "74 B", title: "连接外部地址", path: ["visitor", "lb"],
          says: "访客解析域名，连接 80 端口。",
          info: "198.51.100.7:51544 → 203.0.113.50:80 · SYN",
          decoded: [sec("数据包", [["源地址", "198.51.100.7:51544"], ["目标地址", "203.0.113.50:80", true]])],
        }),
        ev({
          id: "lb12", at: 120 * S + 2, src: LB, dst: "kube-proxy · node-2", layer: "net", size: "74 B", title: "转给 Node", path: ["lb", "node2"],
          says: "负载均衡器选中 node-2，把数据包转到它的 NodePort，源地址不变。",
          info: `198.51.100.7:51544 → 10.0.1.12:${NODEPORT}`,
          decoded: [sec("数据包", [["源地址", "198.51.100.7:51544 · 保留", true], ["目标地址", `10.0.1.12:${NODEPORT} · node-2`, true], ["选择方", "根据连接双方的地址和端口计算哈希值"]])],
        }),
        ev({
          id: "lb13", at: 120 * S + 3, src: "kube-proxy · node-2", dst: POD, layer: "net", size: "74 B", title: "改写目标和源地址", path: ["node2", "node1"],
          says: "node-2 的规则把数据包发给 node-1 上的 web Pod，同时把源地址改成 node-2 自己的地址。",
          info: `10.0.1.12:41022 → 10.244.1.12:8080`,
          decoded: [
            sec("在 node-2 上", [["DNAT", `10.0.1.12:${NODEPORT} → 10.244.1.12:8080`, true], ["SNAT", "198.51.100.7 → 10.0.1.12", true], ["SNAT 的原因", "让回包仍经过 node-2，由它撤销 DNAT"]]),
          ],
          note: "externalTrafficPolicy: Cluster 允许任意 Node 接收流量。代价是有时要跨 Node 多走一跳，Pod 也可能看不到访客的真实地址。",
        }),
        ev({
          id: "lb14", at: 120 * S + 5, src: POD, dst: "kube-proxy · node-2", layer: "net", size: "1.6 KB", title: "回复 node-2", path: ["node1", "node2"],
          says: "Pod 看到的源地址是 node-2，就把回复发回那里。",
          info: "10.244.1.12:8080 → 10.0.1.12:41022",
          decoded: [sec("应用访问日志", [["客户端", "10.0.1.12 · 这是 node-2 的地址，访客地址已被替换", true], ["X-Forwarded-For", "无 · 网络负载均衡器不解析 HTTP"]])],
        }),
        ev({
          id: "lb15", at: 120 * S + 6, src: "kube-proxy · node-2", dst: "visitor", layer: "net", size: "1.6 KB", title: "原路返回", path: ["node2", "lb"],
          says: "node-2 还原两处地址改写，回复经负载均衡器返回访客。",
          info: "10.0.1.12 → 198.51.100.7:51544 · 经由负载均衡器",
          decoded: [sec("在 node-2 上", [["撤销 SNAT", "10.0.1.12:41022 → 198.51.100.7:51544", true], ["撤销 DNAT", `10.244.1.12:8080 → 10.0.1.12:${NODEPORT}`], ["访客看到的内容", "203.0.113.50:80"]])],
        }),
      ],
    },
    {
      title: "只发给有 Pod 的 Node",
      subtitle: "externalTrafficPolicy: Local",
      body: "要让 Pod 看到访客的真实地址，你把 externalTrafficPolicy 设为 Local。现在各 Node 只把 NodePort 流量发给本机 Pod，无需跨 Node 转发，也不用做 SNAT。没有本地 Pod 的 Node 会丢弃流量，因此 API Server 还给 Service 分配了健康检查端口 32198。Node 有已就绪的 web Pod 时，kube-proxy 在这个端口返回 200，否则返回 503。Cloud Controller Manager 让负载均衡器改查这个端口，node-2 就退出了流量分配。",
      facts: [
        ["策略", "externalTrafficPolicy: Local"],
        ["健康检查", `HTTP :${HC_PORT}/healthz · kube-proxy 应答`],
        ["node-2", "503 · 本地端点为 0 · 不健康"],
        ["Pod 看到", "198.51.100.7 · 访客的地址"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "cloud", "lb", "node1", "node2", "web-svc"],
      events: [
        ev({
          id: "lb16", at: 600 * S, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "改为 Local", path: ["you", "api"],
          says: "你把 Service 的 externalTrafficPolicy 改成 Local。API Server 分配一个健康检查端口。",
          info: "PATCH services/web · externalTrafficPolicy: Local",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · Local" } },
          decoded: [sec("期望配置（spec）", [["externalTrafficPolicy", "Cluster → Local", true], ["healthCheckNodePort", `${HC_PORT} · 已分配`, true]])],
        }),
        ev({
          id: "lb17", at: 600 * S + 400, src: CCM, dst: AWS, layer: "net", size: "0.6 KB", title: "更换检查端口", path: ["kcm", "cloud"],
          says: "Cloud Controller Manager 把目标组的健康检查指向新端口。",
          info: "elasticloadbalancing:ModifyTargetGroup",
          decoded: [sec("健康检查", [["之前", `TCP :${NODEPORT}`], ["之后", `HTTP :${HC_PORT} /healthz`, true]])],
        }),
        ev({
          id: "lb18", at: 630 * S, src: LB, dst: "kube-proxy · node-2", layer: "drop", size: "0.2 KB", title: "node-2 返回 503", path: ["lb", "node2"],
          says: "node-2 没有 web Pod，kube-proxy 返回 503。负载均衡器停止向 node-2 发送流量。",
          info: `GET 10.0.1.12:${HC_PORT}/healthz → 503`,
          decoded: [
            sec("node-2 上的 kube-proxy", [["localEndpoints", "0", true], ["状态", "503 Service Unavailable"]]),
            sec("node-1 上的 kube-proxy", [["localEndpoints", "3"], ["状态", "200 OK"]]),
            sec("目标健康状况", [["node-1", "健康"], ["node-2", "不健康 · 停止接收流量", true]]),
          ],
        }),
        ev({
          id: "lb19", at: 700 * S, src: LB, dst: POD, layer: "net", size: "74 B", title: "直达 node-1", path: ["lb", "node1"],
          says: "现在所有连接都到达 node-1，再由本机的 Pod 接收。Pod 能看到访客自己的地址。",
          info: `198.51.100.7:51602 → 10.0.1.11:${NODEPORT} → 10.244.1.12:8080`,
          decoded: [sec("在 node-1 上", [["DNAT", `:${NODEPORT} → 本机的 web Pod`], ["SNAT", "无", true], ["应用日志", "客户端 198.51.100.7", true]])],
          note: "Local 按 Node 分配流量。假如一个 Node 上有 2 个 Pod，另一个只有 1 个，负载均衡器仍给两个 Node 各分一半。单独的那个 Pod 就要处理一半流量。",
        }),
      ],
    },
    {
      title: "删除并清理",
      subtitle: "finalizer 有什么用",
      body: "你删除 Service。因为有 finalizer，API Server 只给它标上删除时间 deletionTimestamp。Cloud Controller Manager 看到这个标记，就去 AWS 清理之前创建的资源，先删除负载均衡器，连同侦听器一起删掉，再删除目标组。确认资源都清理完毕后，Controller 才移除 finalizer，Service 随之消失。如果缺少 finalizer，恰好在 Controller 停机时删除 Service，集群里就可能找不到这台负载均衡器的记录了，它却还在运行和计费。",
      facts: [
        ["删除请求", "给 Service 标上 deletionTimestamp"],
        ["Cloud Controller Manager", "先删 NLB，再删目标组"],
        ["随后", "移除 finalizer"],
        ["没有 finalizer", "可能留下无人管理、持续计费的负载均衡器"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "cloud", "web-svc"],
      events: [
        ev({
          id: "lb20", at: 3600 * S, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "删除 Service", path: ["you", "api"],
          says: "你发出删除请求。Service 有 finalizer，所以暂时只做标记。",
          info: "DELETE /api/v1/namespaces/default/services/web",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "删除中 · 有 finalizer" } },
          decoded: [sec("Service", [["metadata.deletionTimestamp", "已设置", true], ["metadata.finalizers", "[service.kubernetes.io/load-balancer-cleanup]"], ["NodePort 和 ClusterIP", "暂时仍被占用"]])],
        }),
        ev({
          id: "lb21", at: 3600 * S + 300, src: CCM, dst: AWS, layer: "net", size: "0.8 KB", title: "清理云资源", path: ["kcm", "cloud"],
          says: "Cloud Controller Manager 发现删除标记，移除它在 AWS 创建的资源。",
          info: "DeleteLoadBalancer · DeleteTargetGroup",
          decoded: [sec("AWS", [["负载均衡器", `${LB_NAME} · 已删除`, true], ["监听器 :80", "随负载均衡器一同删除"], ["目标组", "之后再删除 · 仍被引用时无法删除"]])],
        }),
        ev({
          id: "lb22", at: 3600 * S + 9000, src: CCM, dst: API, layer: "api", size: "0.3 KB", title: "移除 finalizer", path: ["kcm", "api"],
          says: "AWS 上的相关资源已清理完毕。Controller 移除 finalizer，API Server 删除 Service。",
          info: "PATCH services/web · finalizers []",
          res: { "web-svc": null },
          decoded: [sec("Service web", [["finalizers", "[] · 已移除", true], ["接下来", "已删除 · 释放 ClusterIP 和 NodePort"]])],
          note: "如果 Cloud Controller Manager 停机了，Service 会一直处于 Terminating，直到它恢复。保留 Service，Controller 回来后才知道还有一台负载均衡器要清理。",
        }),
      ],
    },
  ],
  timingNote: "时间标记用来表示先后顺序和大致耗时。云平台创建负载均衡器的时间各不相同，通常需要一到三分钟。",
  timing: [
    { value: "t1", label: "保存 Service，地址待分配", layer: "api", start: 0, duration: 40 },
    { value: "t2", label: "在 AWS 创建 NLB", layer: "net", start: 300, duration: 2300 },
    { value: "t3", label: "目标通过健康检查", layer: "net", start: 2600, duration: 92400 },
    { value: "t4", label: "访客发来请求", layer: "net", start: 120 * S, duration: 5 },
    { value: "t5", label: "改为 Local，排除 node-2", layer: "drop", start: 600 * S, duration: 30 * S },
    { value: "t6", label: "删除服务，清理负载均衡器", layer: "api", start: 3600 * S, duration: 9000 },
  ],
  summary: {
    title: "谁持有云平台凭据",
    body: "type: LoadBalancer 向 Kubernetes 提出申请。API Server 分配 ClusterIP 和各 Node 通用的 NodePort。Cloud Controller Manager 用自己的凭据在云平台创建负载均衡器，把流量指向各 Node 的 NodePort，再将地址写回 Service。流量进入 Node 后，kube-proxy 的规则会找到 Pod，它可能在另一个 Node 上。设为 externalTrafficPolicy: Local 能省去跨 Node 的一跳并保留客户端地址，代价是各 Pod 的流量可能不均。删除 Service 时，finalizer 确保云资源也得到清理。",
    facts: [
      ["地址", "来自云平台 · 写回 status"],
      ["路径", "负载均衡器 → Node:NodePort → kube-proxy → Pod"],
      ["Local 策略", "保留客户端 IP · 只发给有 Pod 的 Node"],
      ["下一课", "Ingress 与 Gateway API"],
    ],
  },
}
