import type { ActorId, Level, NodeId, PodLayout, Resource, ResourceKind } from "../data/types"
import { apiServer, chip, controllerManager, etcd, iso, laptop, loadBalancer, pod, rack, resourceCard, scheduler, workerNode, type Point } from "../iso/iso"

export const WORLD = { width: 1000, height: 640 }

export type Anchor = "start" | "middle" | "end"

export interface Actor {
  id: ActorId
  level: Level
  /** where it stands on its level's floor, in ground units: x runs to the lower right, y to the lower left */
  g: Point
  /** screen position, worked out from g */
  pos: Point
  /** half the footprint along x and y, in screen pixels: where a cable disappears under it */
  foot: [number, number]
  name: string
  sub: string
  about: string
  /** label position relative to pos */
  label: [dx: number, dy: number, anchor: Anchor]
  /** what the camera must keep in view, relative to pos: [left, top, right, bottom] */
  box: [number, number, number, number]
  art: (slots?: PodLayout[NodeId]) => string
  /** the level this actor opens when clicked */
  opens?: Level
  /** set for Kubernetes-object cards: they render only while a lesson's events have them on screen */
  kind?: ResourceKind
  /** set for a node that joins the cluster during a lesson: it is drawn once the lesson's Pod layout lists it */
  joins?: boolean
  /** set for an actor inside a node or Pod that only some lessons need: drawn only when a lesson lists it in extras */
  optional?: boolean
}

const S = 4.6
const below = (dy: number): Actor["label"] => [0, dy, "middle"]

const memo = (markup: string) => () => markup

type Def = Omit<Actor, "pos">

/** How each level's ground maps onto the screen: where ground (0, 0) lands, and the scale. */
const GEOMETRY: Record<Level, { origin: Point; k: number }> = {
  cluster: { origin: [460, 230], k: 1 },
  node1: { origin: [500, 320], k: 0.78 },
  node2: { origin: [500, 320], k: 0.78 },
  pod: { origin: [500, 320], k: 0.8 },
  mesh: { origin: [500, 320], k: 0.78 },
  ambient: { origin: [500, 320], k: 0.78 },
  admission: { origin: [500, 320], k: 0.78 },
  falco: { origin: [500, 320], k: 0.78 },
  gpu: { origin: [500, 320], k: 0.78 },
  vault: { origin: [500, 320], k: 0.78 },
  argocd: { origin: [500, 320], k: 0.78 },
  certmanager: { origin: [500, 320], k: 0.78 },
  prom: { origin: [500, 320], k: 0.78 },
  initpod: { origin: [500, 320], k: 0.78 },
  streams: { origin: [500, 320], k: 0.78 },
}

export const toScreen = (level: Level, [x, y]: Point): Point => {
  const { origin, k } = GEOMETRY[level]
  const p = iso(x, y, 0, S * k)
  return [origin[0] + p[0], origin[1] + p[1]]
}

/** The SVG matrix that draws ground units flat on a level's floor, for text lying on it. */
export const floorMatrix = (level: Level, at: Point) => {
  const { k } = GEOMETRY[level]
  const [ox, oy] = toScreen(level, at)
  const c = Math.cos(Math.PI / 6) * S * k
  const h = 0.5 * S * k
  return `matrix(${c.toFixed(3)} ${h.toFixed(3)} ${(-c).toFixed(3)} ${h.toFixed(3)} ${ox.toFixed(1)} ${oy.toFixed(1)})`
}

const CLUSTER: Def[] = [
  {
    id: "resolver", level: "cluster", g: [80, 55], foot: [18, 18], name: "DNS 解析器", sub: "198.51.100.53",
    about: "集群外的公共 DNS 服务器，负责把 shop.example.com 解析成 IP 地址。",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.85, "DNS")),
  },
  {
    id: "visitor", level: "cluster", g: [80, 31], foot: [23, 28], name: "访客", sub: "198.51.100.7",
    about: "通过浏览器访问商店网站的互联网用户。",
    label: below(46), box: [-80, -75, 80, 85], art: memo(laptop(S, "browser")),
  },
  {
    id: "lb", level: "cluster", g: [80, -8], foot: [28, 28], name: "负载均衡器", sub: "203.0.113.50",
    about: "由 LoadBalancer 类型的 Service 申请的云负载均衡器。这里它把流量转发到健康 Node 的 NodePort。",
    label: below(50), box: [-80, -55, 80, 90], art: memo(loadBalancer(S)),
  },
  {
    id: "you", level: "cluster", g: [0, 50], foot: [23, 28], name: "你的电脑 · kubectl", sub: "192.168.1.10",
    about: "kubectl 使用 kubeconfig 中的地址和凭证，与集群的 API Server 通信。",
    label: below(46), box: [-80, -75, 80, 85], art: memo(laptop(S)),
  },
  {
    id: "sched", level: "cluster", g: [-28, 0], foot: [20, 20], name: "Scheduler", sub: "10.0.0.10:10259",
    about: "kube-scheduler 为每个待调度的 Pod 选择一个 Node，再把决定交给 API Server。选中的机器上，kubelet 会接手启动容器。",
    label: below(38), box: [-80, -50, 60, 70], art: memo(scheduler(S)),
  },
  {
    id: "kcm", level: "cluster", g: [-28, -24], foot: [20, 20], name: "Controller Manager", sub: "10.0.0.10:10257",
    about: "kube-controller-manager 在同一个进程里运行多个 Controller。比如 Deployment Controller 创建 ReplicaSet，ReplicaSet Controller 则负责补齐 Pod。",
    label: [0, -62, "middle"], box: [-90, -85, 90, 40], art: memo(controllerManager(S)),
  },
  {
    id: "etcd", level: "cluster", g: [0, -24], foot: [21, 21], name: "etcd", sub: "10.0.0.10:2379",
    about: "保存集群状态的键值数据库。图中只有 API Server 直接读写 etcd。",
    label: [34, -14, "start"], box: [-40, -60, 160, 30], art: memo(etcd(S)),
  },
  {
    id: "api", level: "cluster", g: [0, 0], foot: [23, 23], name: "API Server", sub: "10.0.0.10:6443",
    about: "kube-apiserver 是集群的入口。kubectl 和集群里的组件都通过它读写对象、监听变化。它把数据存入 etcd。",
    label: below(48), box: [-80, -70, 80, 80], art: memo(apiServer(S)),
  },
  {
    id: "node1", level: "cluster", g: [36, 10], foot: [37, 37], name: "node-1", sub: "10.0.1.11 · Pod 网段 10.244.1.0/24", opens: "node1",
    about: "这台 Worker Node 上运行着 Pod、kubelet 和容器运行时。点击查看内部结构。",
    label: below(58), box: [-90, -60, 90, 95], art: (slots) => workerNode(S, slots),
  },
  {
    id: "node2", level: "cluster", g: [36, -26], foot: [37, 37], name: "node-2", sub: "10.0.1.12 · Pod 网段 10.244.2.0/24", opens: "node2",
    about: "这台 Worker Node 上运行着 Pod、kubelet 和容器运行时。点击查看内部结构。",
    label: [76, -2, "start"], box: [-90, -60, 250, 60], art: (slots) => workerNode(S, slots),
  },
  {
    id: "node3", level: "cluster", g: [36, -62], foot: [37, 37], name: "node-3", sub: "10.0.1.13 · Pod 网段 10.244.3.0/24", joins: true,
    about: "本课中途加入集群的 Worker Node。这台机器刚加入时，还没有运行任何 Pod。",
    label: [76, -2, "start"], box: [-90, -60, 250, 60], art: (slots) => workerNode(S, slots),
  },
  {
    id: "rabbitmq", level: "cluster", g: [84, -8], foot: [18, 18], name: "RabbitMQ", sub: "队列 jobs · :5671",
    about: "集群外的消息代理。生产者把任务发送到 jobs 队列，工作进程一次取出一个任务来处理。",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.85, "MQ")),
  },
  {
    id: "vault", level: "cluster", g: [84, -8], foot: [18, 18], name: "Vault", sub: "vault.kubelearn.internal:8200",
    about: "集群外的密钥管理服务。访问者必须出示 Vault 签发的令牌，且只能读取令牌关联的策略所允许的路径。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "VLT")),
  },
  {
    id: "git", level: "cluster", g: [84, -8], foot: [18, 18], name: "GitHub", sub: "kubelearn/demo-config",
    about: "存放应用清单的 Git 仓库，位于集群外。Argo CD 以这里的配置为准，将变更同步到集群。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GIT")),
  },
  {
    id: "letsencrypt", level: "cluster", g: [96, -40], foot: [18, 18], name: "Let's Encrypt", sub: "acme-v02.api.letsencrypt.org",
    about: "支持 ACME 协议的公共证书颁发机构。申请者要先证明自己控制着这个域名，才能拿到对应的证书。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "ACME")),
  },
  {
    id: "registry", level: "cluster", g: [84, -8], foot: [18, 18], name: "镜像仓库", sub: "registry.example.com",
    about: "集群外的容器镜像仓库。它按摘要存储镜像，同时保存指向各个摘要的标签和 cosign 生成的签名。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OCI")),
  },
  {
    id: "ci", level: "cluster", g: [84, 34], foot: [18, 18], name: "GitHub Actions", sub: "shop/web · release.yml",
    about: "发布流水线负责构建、推送镜像，并用 cosign 为镜像摘要签名。本例中，集群只应信任这条流水线生成的签名。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "CI")),
  },
  {
    id: "sigstore", level: "cluster", g: [120, 34], foot: [18, 18], name: "Sigstore", sub: "Fulcio · Rekor",
    about: "公共签名服务。Rekor 提供只能追加、可公开查询的签名日志。Fulcio 为通过身份验证的 CI 任务签发短期证书。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "SIG")),
  },
  {
    id: "charts", level: "cluster", g: [-40, 50], foot: [18, 18], name: "Chart 仓库", sub: "registry.example.com · OCI",
    about: "这种 OCI 仓库也能存放容器镜像。这里存放 Helm Chart，每个版本都是包含模板和默认值的 tar.gz 压缩包。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OCI")),
  },
  {
    id: "oidc", level: "cluster", g: [78, -70], foot: [18, 18], name: "OIDC 签发者", sub: "kubelearn-oidc.s3…amazonaws.com",
    about: "集群在这里发布令牌签发者的发现文档和公钥。其他服务拿到公钥后就能验证 ServiceAccount 令牌的签名，无需逐次询问集群。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OIDC")),
  },
  {
    id: "sts", level: "cluster", g: [96, -28], foot: [18, 18], name: "AWS STS", sub: "sts.eu-west-1.amazonaws.com",
    about: "AWS 安全令牌服务。持有可信身份令牌的调用方可以在这里换取某个角色的临时 AWS 凭证。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "STS")),
  },
  {
    id: "s3", level: "cluster", g: [96, 8], foot: [18, 18], name: "S3", sub: "存储桶 kubelearn-uploads",
    about: "uploader 应用要写入的存储桶。请求需要用角色凭证签名，且该角色必须有权向存储桶写入数据。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "S3")),
  },
  {
    id: "cloud", level: "cluster", g: [84, -62], foot: [18, 18], name: "云平台 API", sub: "AWS · eu-west-1",
    about: "云服务商提供的自动扩缩组和 EC2 接口，负责创建和移除虚拟机。它只管理机器，无需了解机器上的 Pod。",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.85, "AWS")),
  },
  {
    id: "gke", level: "cluster", g: [-40, 50], foot: [18, 18], name: "GKE API", sub: "container.googleapis.com",
    about: "Google Kubernetes Engine 在集群外提供的 API。它在 Google 的项目中创建并运行 Control Plane，向 Compute Engine 申请 Worker Node。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GKE")),
  },
  {
    id: "gce", level: "cluster", g: [84, -62], foot: [18, 18], name: "Compute Engine", sub: "compute.googleapis.com",
    about: "Google Cloud 用来管理虚拟机、实例组、负载均衡器和防火墙规则的 API。它管理的每个 Node 都是一台虚拟机，Pod 由 Kubernetes 管理。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GCE")),
  },
]

interface NodeInfo {
  level: "node1" | "node2"
  prefix: "n1" | "n2"
  ip: string
  podCidrGateway: string
  flannelIp: string
  podA: [name: string, ip: string]
  podB: [name: string, ip: string]
}

function nodeActors(n: NodeInfo): Def[] {
  const id = (part: string) => `${n.prefix}.${part}`
  const L = n.level
  return [
    {
      id: id("api"), level: L, g: [-90, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
      about: "Node 与 Control Plane 的通信入口。kubelet 通过它监听分配给本机的 Pod，并上报运行状态。",
      label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
    },
    {
      id: id("kubelet"), level: L, g: [-24, -44], foot: [21, 16], name: "kubelet", sub: "节点代理",
      about: "每个 Worker Node 都运行 kubelet。它监听分配给本机的 Pod，并调用容器运行时启动容器。",
      label: below(36), box: [-70, -50, 70, 60], art: memo(chip(S, 9, 7, 3, "kubelet")),
    },
    {
      id: id("containerd"), level: L, g: [16, -44], foot: [25, 16], name: "containerd", sub: "容器运行时 · CRI",
      about: "kubelet 通过 CRI 的 gRPC 接口请求 containerd 拉取镜像、启动容器。containerd 调用 CNI 插件配置网络。",
      label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
    },
    {
      id: id("eth0"), level: L, g: [-60, 8], foot: [14, 12], name: "eth0", sub: `${n.ip} · 节点网卡`,
      about: "Node 的网卡。这个示例中，从 Node 外部发来的包都从这里进入。",
      label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
    },
    {
      id: id("iptables"), level: L, g: [-24, 8], foot: [21, 14], name: "iptables", sub: "由 kube-proxy 写入规则",
      about: "kube-proxy 预先写好 Linux 网络规则。内核按规则处理数据包，把服务地址改写为后端 Pod 的地址。",
      label: below(34), box: [-80, -45, 80, 60], art: memo(chip(S, 9, 6, 2.2, "iptables")),
    },
    {
      id: id("flannel"), level: L, g: [-24, 48], foot: [21, 14], name: "flannel.1", sub: `VXLAN 设备 · ${n.flannelIp}`,
      about: "flannel 创建的虚拟网络设备。跨 Node 发送时，它把数据包封装进 UDP 包，收到包时再解封装。",
      label: below(34), box: [-80, -45, 80, 60], art: memo(chip(S, 9, 6, 2.2, "flannel.1")),
    },
    {
      id: id("cni0"), level: L, g: [16, 8], foot: [35, 12], name: "cni0", sub: `网桥 · ${n.podCidrGateway}`,
      about: "Linux 网桥相当于虚拟交换机。本例中每个 Pod 都通过一对 veth 接口接到它上面。",
      label: below(30), box: [-90, -40, 90, 55], art: memo(chip(S, 15, 5, 1.4, "cni0")),
    },
    {
      id: id("podA"), level: L, g: [52, -20], foot: [20, 20], name: n.podA[0], sub: n.podA[1], opens: n.level === "node2" ? "pod" : undefined,
      about: n.level === "node2" ? "这个 Pod 有独立的网络命名空间。点击查看内部结构。" : "这个 Pod 有独立的网络命名空间和 IP 地址。",
      label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
    },
    {
      id: id("podB"), level: L, g: [52, 36], foot: [20, 20], name: n.podB[0], sub: n.podB[1],
      about: "同一 Node 上的另一个 Pod，也接入这座网桥。",
      label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
    },
  ]
}

const POD: Def[] = [
  {
    id: "p.veth", level: "pod", g: [-44, 24], foot: [16, 12], name: "veth3b1c", sub: "节点端 · 接入 cni0",
    about: "一对虚拟网络接口中的一端，接在 Node 的网桥上。另一端是 Pod 中的 eth0。",
    label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 7, 5, 1.6, "veth")),
  },
  {
    id: "p.eth0", level: "pod", g: [0, 24], foot: [14, 12], name: "eth0", sub: "10.244.2.17",
    about: "Pod 的网络命名空间中负责收发数据包的网卡。",
    label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 6, 5, 1.6, "eth0", "hot")),
  },
  {
    id: "p.pause", level: "pod", g: [0, -12], foot: [14, 14], name: "pause", sub: "维持命名空间",
    about: "这个小容器负责维持 Pod 的网络命名空间。即使应用容器重启，Pod 仍能保留原来的 IP。",
    label: below(36), box: [-70, -50, 70, 60], art: memo(chip(S, 6, 6, 3, "pause")),
  },
  {
    id: "p.app", level: "pod", g: [40, -12], foot: [21, 18], name: "web", sub: "应用 · :8080",
    about: "你的应用容器和 pause 共享网络命名空间，使用同一个 eth0 和 localhost。",
    label: below(40), box: [-80, -80, 80, 60], art: memo(chip(S, 9, 8, 6, "web :8080", "hot")),
  },
]

/** Two Pods with a proxy beside each app, and the control plane that configures both proxies. */
const MESH: Def[] = [
  {
    id: "m.istiod", level: "mesh", g: [0, -54], foot: [23, 18], name: "istiod", sub: "Control Plane · :15012",
    about: "Istio 的 Control Plane，负责给新 Pod 注入代理、签发证书、推送配置。应用之间的请求不经过它。",
    label: [52, -12, "start"], box: [-60, -60, 220, 40], art: memo(chip(S, 10, 8, 5, "istiod")),
  },
  {
    id: "m.web", level: "mesh", g: [-60, 16], foot: [18, 16], name: "web", sub: "应用",
    about: "web 容器照常通过明文 HTTP 调用 api。加入服务网格后，应用的调用方式不变。",
    label: below(34), box: [-60, -55, 60, 60], art: memo(chip(S, 8, 7, 5, "web", "hot")),
  },
  {
    id: "m.wipt", level: "mesh", g: [-60, -16], foot: [18, 14], name: "iptables", sub: "Pod 网络命名空间内",
    about: "Pod 自己的网络命名空间中的规则，把应用发起的 TCP 连接重定向到代理。",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "iptables")),
  },
  {
    id: "m.wproxy", level: "mesh", g: [-24, -16], foot: [23, 16], name: "istio-proxy", sub: "Envoy · 出站 :15001",
    about: "与 web 运行在同一个 Pod 中的 Envoy Sidecar 代理。它选择每次调用的目的地并加密流量。",
    label: [0, -60, "middle"], box: [-70, -85, 70, 30], art: memo(chip(S, 10, 7, 4, "istio-proxy")),
  },
  {
    id: "m.weth0", level: "mesh", g: [-24, 16], foot: [14, 12], name: "eth0", sub: "10.244.1.40",
    about: "web Pod 的网络接口。本例中，发往 api 的流量经过加密后才离开这个接口。",
    label: below(30), box: [-60, -35, 60, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
  },
  {
    id: "m.aeth0", level: "mesh", g: [24, 16], foot: [14, 12], name: "eth0", sub: "10.244.2.40",
    about: "api Pod 的网络接口。",
    label: below(30), box: [-60, -35, 60, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
  },
  {
    id: "m.aipt", level: "mesh", g: [24, -16], foot: [18, 14], name: "iptables", sub: "Pod 网络命名空间内",
    about: "Pod 自己的网络命名空间中的规则，把进入 Pod 的 TCP 连接重定向到代理。",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "iptables")),
  },
  {
    id: "m.aproxy", level: "mesh", g: [60, -16], foot: [23, 16], name: "istio-proxy", sub: "Envoy · 入站 :15006",
    about: "api Pod 内的 Sidecar 代理。它先检查调用方的身份和访问权限，再把请求交给 api。",
    label: [0, -60, "middle"], box: [-70, -85, 70, 30], art: memo(chip(S, 10, 7, 4, "istio-proxy")),
  },
  {
    id: "m.api", level: "mesh", g: [60, 16], foot: [18, 16], name: "api", sub: "应用 · :8080",
    about: "api 容器从本 Pod 的代理收到明文 HTTP 请求。",
    label: below(34), box: [-60, -55, 60, 60], art: memo(chip(S, 8, 7, 5, "api", "hot")),
  },
  {
    id: "m.busybox", level: "mesh", g: [-44, 54], foot: [18, 18], name: "busybox-…-c4t2m", sub: "10.244.1.30",
    about: "这个 Pod 没有调用 api 的权限。",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
  {
    id: "m.v1b", level: "mesh", g: [20, 54], foot: [18, 18], name: "api-v1-…-m9x2t", sub: "10.244.1.42",
    about: "另一个同版本的 api Pod，也有自己的 Sidecar 代理。",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
  {
    id: "m.v2", level: "mesh", g: [62, 54], foot: [18, 18], name: "api-v2-…-q7zr5", sub: "10.244.2.43",
    about: "新版本的 api Pod，有自己的 Sidecar 代理。",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
]

/** The same two Pods in ambient mode: no sidecars, one ztunnel per node and an optional waypoint. */
const AMBIENT: Def[] = [
  {
    id: "a.cni", level: "ambient", g: [-54, -22], foot: [18, 14], name: "istio-cni", sub: "每个 Node 一个",
    about: "由 DaemonSet 部署到每个 Node。它从 Node 进入各个 Pod 的网络命名空间，设置流量重定向规则。",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "istio-cni")),
  },
  {
    id: "a.web", level: "ambient", g: [-54, 10], foot: [20, 20], name: "web-…-mv5tz", sub: "单容器",
    about: "web Pod，里面没有新增容器。",
    label: below(44), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
  {
    id: "a.zt1", level: "ambient", g: [-22, 10], foot: [20, 16], name: "ztunnel", sub: "每个 Node 一个",
    about: "同一 Node 上的 Pod 共用这个轻量代理。它负责加密、身份验证和连接级策略，不解析 HTTP。",
    label: below(38), box: [-70, -50, 70, 65], art: memo(chip(S, 9, 7, 3, "ztunnel", "hot")),
  },
  {
    id: "a.waypoint", level: "ambient", g: [0, -44], foot: [23, 16], name: "waypoint", sub: "Envoy · 可选",
    about: "通过独立的 Deployment 运行的 Envoy 代理。某个 Service 或 Namespace 需要 HTTP 路由、重试或访问规则时，可以为它添加一个 waypoint。",
    label: [0, -60, "middle"], box: [-80, -85, 80, 30], art: memo(chip(S, 10, 7, 4, "waypoint")),
  },
  {
    id: "a.zt2", level: "ambient", g: [22, 10], foot: [20, 16], name: "ztunnel", sub: "每个 Node 一个",
    about: "api 所在 Node 的代理。加密隧道到这里结束，代理解密后把数据交给 api。",
    label: below(38), box: [-70, -50, 70, 65], art: memo(chip(S, 9, 7, 3, "ztunnel", "hot")),
  },
  {
    id: "a.api", level: "ambient", g: [54, 10], foot: [20, 20], name: "api-v1-…-d4k8w", sub: "单容器",
    about: "api Pod，里面没有新增容器。",
    label: below(44), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
]

/** A write's way through the API server, and the admission webhook it can stop at. */
const ADMISSION: Def[] = [
  {
    id: "g.client", level: "admission", g: [-116, 14], foot: [18, 22], name: "你的电脑 · kubectl", sub: "或其他客户端",
    about: "发起请求的客户端。无论是 kubectl、Controller 还是 CI 任务，请求都要经过同样的检查。",
    label: below(40), box: [-70, -60, 70, 70], art: memo(laptop(S * 0.8)),
  },
  {
    id: "g.authn", level: "admission", g: [-60, 14], foot: [18, 16], name: "身份认证", sub: "谁发的请求？",
    about: "根据客户端证书或令牌，确认发起请求的是谁。",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "authn")),
  },
  {
    id: "g.authz", level: "admission", g: [-32, 14], foot: [18, 16], name: "鉴权", sub: "有权限吗？",
    about: "通过 RBAC 判断这个用户能否对指定资源执行这项操作。此时还不检查对象内部的内容。",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "authz")),
  },
  {
    id: "g.mutate", level: "admission", g: [-4, 14], foot: [18, 16], name: "变更准入", sub: "需要修改吗？",
    about: "变更准入阶段。依次调用注册为修改这类对象的插件和 Webhook，把它们返回的补丁应用到对象上。",
    label: below(34), box: [-70, -45, 70, 60], art: memo(chip(S, 8, 7, 4, "mutate", "hot")),
  },
  {
    id: "g.schema", level: "admission", g: [24, 14], foot: [18, 16], name: "模式校验", sub: "字段合法吗？",
    about: "依据资源定义检查字段类型、必填值和取值范围。",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "schema")),
  },
  {
    id: "g.validate", level: "admission", g: [52, 14], foot: [18, 16], name: "验证准入", sub: "允许通过吗？",
    about: "验证准入阶段。调用所有与这类对象匹配的验证插件和 Webhook。它们只能允许或拒绝，只要有一个拒绝，请求就会失败。",
    label: below(34), box: [-70, -45, 70, 60], art: memo(chip(S, 8, 7, 4, "validate", "hot")),
  },
  {
    id: "g.etcd", level: "admission", g: [92, 14], foot: [18, 18], name: "etcd", sub: "已保存",
    about: "保存集群状态的数据库。对象存入这里之后，Controller 才能通过 API Server 感知它。",
    label: below(36), box: [-60, -50, 60, 60], art: memo(etcd(S * 0.85)),
  },
  {
    id: "g.kyverno", level: "admission", g: [16, -30], optional: true, foot: [23, 18], name: "Admission Controller", sub: "HTTPS :9443",
    about: "Kyverno 的 Webhook 服务端。API Server 把对象发给它，然后等待处理结果。",
    label: [0, -56, "middle"], box: [-80, -80, 80, 40], art: memo(chip(S, 10, 8, 4, "webhook")),
  },
  {
    id: "g.engine", level: "admission", g: [52, -30], optional: true, foot: [20, 16], name: "CEL 引擎", sub: "你的策略",
    about: "对收到的对象执行策略中的 CEL 表达式。这些表达式已经提前编译好。",
    label: [0, -50, "middle"], box: [-70, -75, 70, 40], art: memo(chip(S, 9, 7, 3, "CEL")),
  },
  {
    id: "g.registry", level: "admission", g: [92, -30], optional: true, foot: [18, 18], name: "镜像仓库", sub: "registry.example.com",
    about: "集群外的镜像仓库。Kyverno 在这里查询标签指向的镜像摘要，再按摘要读取签名。",
    label: below(38), box: [-80, -60, 80, 70], art: memo(rack(S * 0.7, "OCI")),
  },
]

/** node-2 as Falco watches it: a Pod and the kernel under it, Falco's parts, and where its alerts go. */
const FALCO: Def[] = [
  {
    id: "f.web", level: "falco", g: [-88, -28], foot: [20, 20], name: "web-…-x2kqp", sub: "10.244.2.17",
    about: "一个普通的 web Pod。容器里的进程使用 Node 的内核，每次启动程序都会经过这个内核。",
    label: [-38, -8, "end"], box: [-140, -65, 60, 45], art: memo(pod(S * 0.85)),
  },
  {
    id: "f.containerd", level: "falco", g: [-44, -28], foot: [21, 14], name: "containerd", sub: "容器运行时",
    about: "容器运行时。Falco 把容器 ID 交给它，查询对应的镜像和 Pod。",
    label: [0, -42, "middle"], box: [-80, -70, 80, 30], art: memo(chip(S, 9, 6, 2.6, "containerd")),
  },
  {
    id: "f.sys", level: "falco", g: [-88, 40], foot: [21, 14], name: "跟踪点", sub: "挂接探针的位置",
    about: "Linux 内核预留给监控工具的挂接点。例如，进程成功启动新程序时就会触发 sched_process_exec。",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2, "tracepoint")),
  },
  {
    id: "f.probe", level: "falco", g: [-44, 40], foot: [21, 14], name: "eBPF 探针", sub: "Falco 加载的程序",
    about: "Falco 加载到内核的小程序。它们复制事件详情，不改变或阻止事件本身。",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2.6, "eBPF", "hot")),
  },
  {
    id: "f.ring", level: "falco", g: [0, 40], foot: [21, 14], name: "环形缓冲区", sub: "每 2 个 CPU 共用 8 MB",
    about: "内核和 Falco 共用的一块内存。探针从一端写入事件，Falco 从另一端读取。",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2, "ring buffer")),
  },
  {
    id: "f.libs", level: "falco", g: [0, 4], foot: [18, 14], name: "Falco 库", sub: "进程表",
    about: "libscap 和 libsinsp 读取原始事件，维护 Node 进程表。这样每个事件都可以关联到父进程、用户和终端。",
    label: below(32), box: [-70, -40, 70, 55], art: memo(chip(S, 8, 6, 2.6, "libs")),
  },
  {
    id: "f.meta", level: "falco", g: [0, -28], foot: [18, 14], name: "容器插件", sub: "容器 ID → Pod",
    about: "Falco 插件，在本地缓存 Node 上各个容器的名称、镜像、所属 Pod 和 Namespace。",
    label: [0, -42, "middle"], box: [-70, -70, 70, 30], art: memo(chip(S, 8, 6, 2.6, "plugin")),
  },
  {
    id: "f.rules", level: "falco", g: [40, 4], foot: [21, 16], name: "规则引擎", sub: "25 条默认规则",
    about: "将每个事件与已加载规则的条件逐一比较。匹配时生成告警。",
    label: [36, 0, "start"], box: [-40, -45, 170, 40], art: memo(chip(S, 9, 7, 4, "rules", "hot")),
  },
  {
    id: "f.out", level: "falco", g: [40, -28], foot: [18, 14], name: "告警输出", sub: "stdout · syslog · HTTP",
    about: "告警从这里发出。每条告警都会送到所有已启用的输出端。",
    label: [0, -42, "middle"], box: [-70, -70, 70, 30], art: memo(chip(S, 8, 6, 2.6, "outputs")),
  },
  {
    id: "f.sidekick", level: "falco", g: [92, -28], foot: [23, 16], name: "Falcosidekick", sub: "Service :2801",
    about: "一个小型 Deployment，收集各 Node 的告警，并转发给聊天工具、值班通知系统、存储服务或响应引擎。每个目标可以单独设置最低告警级别。",
    label: below(36), box: [-80, -45, 80, 60], art: memo(chip(S, 10, 7, 4, "sidekick", "hot")),
  },
  {
    id: "f.slack", level: "falco", g: [132, -28], foot: [18, 14], name: "Slack", sub: "hooks.slack.com",
    about: "团队在这里查看告警。也可以换成 PagerDuty、Alertmanager、Loki 或电子邮件。",
    label: below(32), box: [-70, -40, 70, 55], art: memo(chip(S, 8, 6, 2.6, "Slack")),
  },
  {
    id: "f.talon", level: "falco", g: [92, 14], foot: [18, 14], name: "Falco Talon", sub: "响应引擎 · :2803",
    about: "根据告警匹配响应动作，例如给 Pod 添加标签、断开它的网络或删除它。Falco 本身只负责检测和告警。",
    label: below(32), box: [-80, -40, 80, 55], art: memo(chip(S, 8, 6, 2.6, "Talon")),
  },
]

/** node-2 with its GPU: the kubelet and the device plugin it talks to, the runtime, and the card under the driver. */
const GPU: Def[] = [
  {
    id: "gp.api", level: "gpu", g: [-90, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "Node 访问 Control Plane 的入口。kubelet 向它报告 Node 上的 GPU，并监听分配给本机的 Pod。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "gp.kubelet", level: "gpu", g: [-30, -44], foot: [21, 16], name: "kubelet", sub: "设备管理器 · kubelet.sock",
    about: "节点代理。它的设备管理器通过套接字接受插件注册，维护各插件上报的设备列表，并为申请设备的容器选择设备。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet")),
  },
  {
    id: "gp.containerd", level: "gpu", g: [16, -44], foot: [25, 16], name: "containerd", sub: "CRI · 读取 CDI 配置",
    about: "容器运行时。收到 CDI 设备名后，它在配置文件中查找对应条目，再把列出的设备、库等加入容器。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "gp.llm", level: "gpu", g: [56, -10], foot: [20, 20], name: "llm", sub: "nvidia.com/gpu: 1",
    about: "这个 Pod 申请了一块 GPU。容器可以访问分到的 /dev/nvidia0 和驱动库，看不到 Node 上未分配给它的 GPU。",
    label: below(46), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
  {
    id: "gp.registry", level: "gpu", g: [16, -92], foot: [18, 18], name: "镜像仓库", sub: "docker.io/vllm/vllm-openai", optional: true,
    about: "存放容器镜像的仓库。containerd 从这里下载 Node 上还没有的镜像层。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.75, "OCI")),
  },
  {
    id: "gp.hf", level: "gpu", g: [102, -44], foot: [18, 18], name: "Hugging Face", sub: "huggingface.co", optional: true,
    about: "模型权重的发布地址。vLLM 启动时会在缓存目录中查找权重，找不到才会下载。",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.75, "HF")),
  },
  {
    id: "gp.cache", level: "gpu", g: [102, -10], foot: [16, 12], name: "model-cache", sub: "PVC · /root/.cache/huggingface", optional: true,
    about: "这个 PVC 绑定的卷挂载在 vLLM 缓存模型权重的目录上。首次下载完成后，Pod 重启时就能从卷中读取权重，无需重新联网下载。",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 5, 1.6, "cache")),
  },
  {
    id: "gp.plugin", level: "gpu", g: [-30, 6], foot: [21, 16], name: "nvidia-device-plugin", sub: "独立 Pod · 专用 gRPC 套接字",
    about: "NVIDIA 的设备插件，每个 GPU Node 运行一个 Pod。它通过驱动发现 GPU，向 kubelet 报告，并告诉它如何把指定 GPU 交给容器。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 4, "plugin", "hot")),
  },
  {
    id: "gp.cdi", level: "gpu", g: [16, 6], foot: [16, 12], name: "CDI 配置", sub: "/var/run/cdi/*.json",
    about: "容器设备接口（CDI）配置文件。它为每个设备名列出容器使用该设备所需的设备文件、库和环境变量。",
    label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 7, 5, 1.6, "CDI")),
  },
  {
    id: "gp.driver", level: "gpu", g: [-30, 38], foot: [21, 14], name: "NVIDIA 驱动", sub: "内核模块 · 580.95",
    about: "包括 nvidia、nvidia-uvm 和 nvidia-modeset 内核模块及配套的用户空间库。容器需要这些组件才能使用 GPU。",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2.2, "nvidia.ko")),
  },
  {
    id: "gp.gpu", level: "gpu", g: [16, 38], foot: [25, 16], name: "NVIDIA L4", sub: "/dev/nvidia0 · 24 GB",
    about: "一块通过 PCIe 连接的 GPU。驱动加载后，Linux 用设备文件 /dev/nvidia0 表示它。",
    label: below(36), box: [-80, -45, 80, 60], art: memo(chip(S, 11, 7, 2, "L4", "hot")),
  },
]

/** A Pod with Vault's agent injected: the init container and the sidecar around the app, the token they log in with,
 *  the file they render into, and the two servers they talk to. */
const VAULT: Def[] = [
  {
    id: "v.api", level: "vault", g: [-110, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443 · TokenReview",
    about: "集群的 API Server。Vault 通过 TokenReview 向它确认代理提交的令牌是否真实有效。",
    label: below(36), box: [-90, -60, 90, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "v.token", level: "vault", g: [-48, -44], foot: [19, 13], name: "serviceaccount/token", sub: "Pod 默认挂载的 JWT",
    about: "kubelet 为 Pod 使用的 ServiceAccount web 挂载的令牌。应用访问 API Server 时也能使用这种令牌。本例中，代理用它向 Vault 证明 Pod 的身份。",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 6, 2.2, "token")),
  },
  {
    id: "v.init", level: "vault", g: [0, -44], foot: [23, 16], name: "vault-agent-init", sub: "Init Container · 完成后退出",
    about: "注入器添加的 Init Container。它登录 Vault、读取密钥、写入文件，然后退出。等它成功完成，应用容器才能启动。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "init", "hot")),
  },
  {
    id: "v.vault", level: "vault", g: [52, -44], foot: [18, 18], name: "Vault", sub: "vault.kubelearn.internal:8200",
    about: "密钥管理服务。它向集群核实代理出示的令牌，再签发一枚自己的令牌，有效期一小时，只允许访问一个路径。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "VLT")),
  },
  {
    id: "v.web", level: "vault", g: [-72, -4], foot: [21, 16], name: "web", sub: "应用 · 读取文件",
    about: "你的应用容器。它像读取普通文件一样读取 /vault/secrets/db-config。它不持有 Vault 令牌，应用代码也无需知道 Vault 的存在。",
    label: [0, -52, "middle"], box: [-70, -70, 70, 40], art: memo(chip(S, 9, 7, 5, "web", "hot")),
  },
  {
    id: "v.file", level: "vault", g: [-24, -4], foot: [19, 13], name: "db-config", sub: "/vault/secrets · 位于内存",
    about: "密钥按模板渲染后写入这个 Pod 的内存卷。Pod 内的容器可以挂载此卷，内容不会写入磁盘或 etcd。",
    label: below(30), box: [-90, -40, 90, 55], art: memo(chip(S, 8, 6, 2, "file")),
  },
  {
    id: "v.side", level: "vault", g: [24, -4], foot: [23, 16], name: "vault-agent", sub: "Sidecar · 持续运行",
    about: "常驻的 Sidecar。它独立登录 Vault，定期续签令牌，每五分钟重新获取一次密钥，把 Vault 中的变化同步到文件里。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "sidecar")),
  },
]

/** node-1 with Argo CD on it: the three Pods that do the work, the repository they read, and the API server they both serve and deploy to. */
const ARGOCD: Def[] = [
  {
    id: "ac.api", level: "argocd", g: [-96, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "这个 Kubernetes API Server 既提供 Argo CD 监听的 Application 对象，也接收 Argo CD 提交的资源清单。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "ac.ctrl", level: "argocd", g: [-44, -44], foot: [23, 16], name: "application-controller", sub: "检查每个 Application 的状态",
    about: "Argo CD 的 Application Controller。它逐个读取 Application 的期望状态和集群现状，比较差异，再按策略决定是否同步。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "controller", "hot")),
  },
  {
    id: "ac.repo", level: "argocd", g: [4, -44], foot: [23, 16], name: "repo-server", sub: "拉取代码并生成清单",
    about: "仓库服务在本地保留 Git 仓库的副本，读取 Application 指定的内容，生成标准的 Kubernetes 清单。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "repo-server")),
  },
  {
    id: "ac.git", level: "argocd", g: [56, -44], foot: [18, 18], name: "GitHub", sub: "kubelearn/demo-config",
    about: "repo-server 从这里拉取代码。main 分支有新提交时，GitHub 通过 Webhook 通知 Argo CD 的 API Server。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GIT")),
  },
  {
    id: "ac.server", level: "argocd", g: [-24, 4], foot: [23, 16], name: "argocd-server", sub: "网页、命令行和 Webhook",
    about: "这是 Argo CD 自己的 API Server，为网页和 argocd 命令提供接口，也接收 GitHub 发来的 Webhook。同步由 Application Controller 负责。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "server")),
  },
]

/** node-1 as cert-manager uses it: the controller that drives ACME, the ingress controller that serves
 *  the challenge, the solver Pod that answers it, and the two things outside the node they talk to. */
const CERTMANAGER: Def[] = [
  {
    id: "cm.api", level: "certmanager", g: [-96, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "集群的 API Server。cert-manager 把签发流程各阶段的状态保存在这里，对应的对象有 Certificate、CertificateRequest、Order 和 Challenge。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "cm.ctrl", level: "certmanager", g: [-44, -44], foot: [23, 16], name: "cert-manager", sub: "Controller · cert-manager Namespace",
    about: "cert-manager Controller 负责监听 Certificate。使用 ACME 签发者时，它还充当 ACME 客户端，用账号密钥为发往 Let's Encrypt 的请求签名。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "cert-manager", "hot")),
  },
  {
    id: "cm.le", level: "certmanager", g: [56, -56], foot: [18, 18], name: "Let's Encrypt", sub: "acme-v02.api.letsencrypt.org",
    about: "集群外的证书颁发机构。它先发出质询令牌，再通过明文 HTTP 访问申请证书的域名。只有质询应答正确，它才会签发证书。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "ACME")),
  },
  {
    id: "cm.lb", level: "certmanager", g: [56, 4], foot: [22, 22], name: "负载均衡器", sub: "203.0.113.50 · :80 :443",
    about: "ingress-nginx 前面的云负载均衡器。shop.example.com 解析到它的地址，外部对这个域名的访问从这里进入集群。",
    label: below(42), box: [-80, -50, 80, 80], art: memo(loadBalancer(S * 0.78)),
  },
  {
    id: "cm.nginx", level: "certmanager", g: [4, 4], foot: [23, 16], name: "ingress-nginx", sub: "Controller · 10.244.1.20",
    about: "Ingress Controller。它把 Ingress 转换成 nginx 规则，临时应答组件只含一条路径的 Ingress 也一样。握手时，它使用各 Ingress 指定的 TLS Secret 中的证书。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "ingress-nginx")),
  },
  {
    id: "cm.solver", level: "certmanager", g: [-44, 4], foot: [21, 16], name: "ACME 应答组件", sub: "cm-acme-http-solver-x7k9d · :8089",
    about: "cert-manager 为一次质询启动的临时 Pod。它只在指定 URL 上返回一段字符串，质询结束后就会被删除。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 9, 7, 3, "solver", "hot")),
  },
]

/** node-1 with the Prometheus stack on it: the operator that writes the config, the sidecar that reloads it,
 *  the server that scrapes and stores, Alertmanager, and one of web's Pods as a target. */
const PROM: Def[] = [
  {
    id: "pr.api", level: "prom", g: [-96, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "集群的 API Server。Operator 从这里读取 ServiceMonitor，写回 Prometheus 配置。Prometheus 通过监听这里的资源变化发现抓取目标。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "pr.op", level: "prom", g: [-44, -44], foot: [23, 16], name: "prometheus-operator", sub: "根据自定义资源生成配置",
    about: "监听 ServiceMonitor 和 PrometheusRule 的 Controller。它把这些对象合并成 Prometheus 配置，写入 Secret。实际抓取由 Prometheus 执行。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "operator")),
  },
  {
    id: "pr.reload", level: "prom", g: [4, -44], foot: [21, 16], name: "config-reloader", sub: "Prometheus Pod 中的 Sidecar",
    about: "Prometheus 旁边的 Sidecar。它监听挂载进来的配置文件，发现变化后解压文件，通知 Prometheus 重新加载。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "reloader")),
  },
  {
    id: "pr.am", level: "prom", g: [56, -44], foot: [21, 16], name: "Alertmanager", sub: "10.244.1.31:9093",
    about: "接收 Prometheus 的告警，进行分组、按规则静默并发送通知。Prometheus 判断何时告警，Alertmanager 决定通知谁。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "alertmanager")),
  },
  {
    id: "pr.tsdb", level: "prom", g: [-44, 4], foot: [21, 16], name: "TSDB", sub: "/prometheus · 挂载的 PVC",
    about: "Prometheus 存在卷上的时序数据库。最近约两小时的数据在内存中，磁盘上有预写日志。更早的数据最初按两小时一个块存放。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "tsdb")),
  },
  {
    id: "pr.prom", level: "prom", g: [4, 4], foot: [23, 18], name: "prometheus", sub: "10.244.1.30:9090",
    about: "Prometheus 服务端通过 API Server 发现抓取目标，每 30 秒拉取并存储一次指标，同时处理 PromQL 查询和告警规则求值。",
    label: below(40), box: [-90, -60, 90, 60], art: memo(chip(S, 10, 8, 5, "prometheus", "hot")),
  },
  {
    id: "pr.web", level: "prom", g: [56, 4], foot: [20, 20], name: "web-…-kq9tw", sub: "10.244.1.12:8081/metrics",
    about: "web 的三个 Pod 中位于 node-1 的那一个。它的 HTTP 库在内存中维护计数器，每次有人访问 /metrics 时就以文本形式输出数值。",
    label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
  },
]

/** node-2 as kubectl logs, exec and port-forward reach it: the kubelet's port, the runtime's streaming server,
 *  the log files on disk, and the Pod at the end of every stream. */
const STREAMS: Def[] = [
  {
    id: "sx.api", level: "streams", g: [-96, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "集群的 API Server。kubectl 的 logs、exec 和 port-forward 请求都先到达这里。它完成检查后，再单独建立到 kubelet 的连接。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "sx.kubelet", level: "streams", g: [-44, -44], foot: [21, 16], name: "kubelet", sub: "10.0.1.12:10250 · HTTPS",
    about: "节点代理，在 10250 端口提供 HTTPS 服务。它读取文件来响应日志请求，把 exec 和 port-forward 转交给容器运行时。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet", "hot")),
  },
  {
    id: "sx.cri", level: "streams", g: [4, -44], foot: [25, 16], name: "containerd", sub: "CRI · 127.0.0.1 上的流式服务",
    about: "容器运行时。处理 exec 和 port-forward 时，它在 Node 的回环地址上开放一个短期流式端点，把 URL 交给 kubelet。它还负责将容器输出写入日志文件。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "sx.logs", level: "streams", g: [-20, 8], foot: [19, 13], name: "/var/log/pods/…", sub: "容器每次启动新建一个文件",
    about: "容器的标准输出和标准错误最终写入 node-2 磁盘上的普通文件。每行记录都有时间戳，并标明来自哪个输出流。",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 6, 2, "0.log")),
  },
  {
    id: "sx.web", level: "streams", g: [52, -12], foot: [20, 20], name: "web-…-x2kqp", sub: "10.244.2.17 · web :8080",
    about: "web Pod。应用把日志写入标准输出。exec 启动的进程进入容器的命名空间，port-forward 则从 Pod 内部访问应用监听的 8080 端口。",
    label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
  },
]

/** node-2 as one Pod starts: the kubelet and containerd above it, its containers in the order they start,
 *  the volume two of them share, and the database the init containers wait for. */
const INITPOD: Def[] = [
  {
    id: "ip.api", level: "initpod", g: [-110, -44], foot: [14, 14], name: "API Server", sub: "10.0.0.10:6443",
    about: "集群的 API Server。kubelet 把每个容器的状态上报到这里，kubectl get pod 展示的就是这些信息。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "ip.kubelet", level: "initpod", g: [-58, -44], foot: [21, 16], name: "kubelet", sub: "node-2",
    about: "节点代理，决定各容器的启动时机。这里先逐个运行普通 Init Container，再启动 Sidecar，最后启动应用。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet", "hot")),
  },
  {
    id: "ip.cri", level: "initpod", g: [-6, -44], foot: [25, 16], name: "containerd", sub: "CRI",
    about: "容器运行时，按 kubelet 的要求创建并启动各个容器，在容器退出时通知 kubelet。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "ip.wait", level: "initpod", g: [-72, 2], foot: [21, 16], name: "wait-for-db", sub: "初始化 1 · 完成后退出",
    about: "第一个 Init Container。它反复尝试连接数据库端口，收到响应后以退出码 0 结束。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "init 1")),
  },
  {
    id: "ip.migrate", level: "initpod", g: [-30, 2], foot: [21, 16], name: "migrate", sub: "初始化 2 · 完成后退出",
    about: "第二个 Init Container。它执行新版本需要的数据库结构变更，成功后以退出码 0 结束。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "init 2")),
  },
  {
    id: "ip.side", level: "initpod", g: [12, 2], foot: [23, 16], name: "log-shipper", sub: "初始化 3 · 常驻 Sidecar",
    about: "原生 Sidecar，写在 initContainers 中，设置了 restartPolicy: Always。它比应用先启动，之后持续运行，负责读取并转发应用日志。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "sidecar")),
  },
  {
    id: "ip.web", level: "initpod", g: [54, 2], foot: [21, 16], name: "orders", sub: "应用",
    about: "应用本身。普通 Init Container 全部成功结束、Sidecar 也已启动后，它才开始运行。",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 5, "orders", "hot")),
  },
  {
    id: "ip.logs", level: "initpod", g: [33, 32], foot: [19, 13], name: "/var/log/app", sub: "共享卷 · emptyDir",
    about: "这个卷与 Pod 同寿命。应用把日志写到这里，Sidecar 挂载同一个卷并读取日志。",
    label: below(30), box: [-90, -40, 90, 55], art: memo(chip(S, 8, 6, 2, "logs")),
  },
  {
    id: "ip.db", level: "initpod", g: [-51, 66], foot: [18, 18], name: "Service db", sub: "10.96.40.12:5432 · Postgres",
    about: "应用通过 Service 访问的数据库。Init Container 先等待数据库可用，再更新表结构，之后应用才能启动。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.8, "DB")),
  },
]

const place = (d: Def): Actor => ({ ...d, pos: toScreen(d.level, d.g) })

export const ACTORS: Actor[] = [
  ...CLUSTER,
  ...nodeActors({ level: "node1", prefix: "n1", ip: "10.0.1.11", podCidrGateway: "10.244.1.1", flannelIp: "10.244.1.0", podA: ["web-…-kq9tw", "10.244.1.12"], podB: ["coredns-…-7fx2q", "10.244.1.3"] }),
  ...nodeActors({ level: "node2", prefix: "n2", ip: "10.0.1.12", podCidrGateway: "10.244.2.1", flannelIp: "10.244.2.0", podA: ["web-…-x2kqp", "10.244.2.17"], podB: ["web-…-p8m4z", "10.244.2.18"] }),
  ...POD,
  ...MESH,
  ...AMBIENT,
  ...ADMISSION,
  ...FALCO,
  ...GPU,
  ...VAULT,
  ...ARGOCD,
  ...CERTMANAGER,
  ...PROM,
  ...INITPOD,
  ...STREAMS,
].map(place)

const BADGE: Record<ResourceKind, string> = {
  deployment: "DEP", replicaset: "RS", service: "SVC", hpa: "HPA", statefulset: "STS",
  job: "JOB", cronjob: "CJ", configmap: "CM", secret: "SEC", ingress: "ING",
  pvc: "PVC", pv: "PV", daemonset: "DS", policy: "POL", policyreport: "REP", networkpolicy: "NP", csr: "CSR", pdb: "PDB", scaledobject: "SO", resourcequota: "RQ", limitrange: "LR", pod: "POD",
  application: "APP", rollout: "RO", analysistemplate: "AT", analysisrun: "AR", servicemonitor: "SM", prometheusrule: "RUL", namespace: "NS", database: "DB", issuer: "ISS", certificate: "CRT", certificaterequest: "CR", order: "ORD", challenge: "CHL",
}

const resource = (id: string, kind: ResourceKind, name: string, sub: string, about: string, g: Point, label?: Actor["label"]): Actor =>
  place({
    id, level: "cluster", kind, g, foot: [23, 16], name, sub, about, label: label ?? below(42), box: [-80, -28, 80, 50],
    art: memo(resourceCard(S * 0.85, BADGE[kind])),
  })

/** Kubernetes objects, standing on the ground around the cluster. They only draw while a lesson's
 *  events put them on screen, and no lesson shows two groups at once, so groups may share a spot. */
const RESOURCES: Actor[] = [
  // workloads: a row behind the control plane, on the left
  resource("web-hpa", "hpa", "HPA web", "CPU 目标利用率 60%", "HPA（Horizontal Pod Autoscaler）根据 Pod 指标与目标值的比例，算出所需的副本数，再调整 Deployment。", [-66, 24]),
  resource("web-app", "application", "Application web", "Synced · Healthy", "Argo CD 的 Application 指定了 Git 仓库和路径、部署目标集群和 Namespace，以及同步策略。Controller 将比较结果写入它的状态。", [-66, 24]),
  resource("web-deploy", "deployment", "Deployment web", "3 个副本", "你在 Deployment 里写明应用镜像和副本数。Deployment Controller 读到这份配置后，创建或更新对应的 ReplicaSet。", [-66, -12]),
  resource("web-rs", "replicaset", "ReplicaSet …d8b4", "3 个 Pod", "ReplicaSet 记录一版 Pod 模板和期望的副本数。ReplicaSet Controller 会清点它管理的 Pod，少了就补，多了就删。", [-66, -54]),
  resource("web-pdb", "pdb", "PDB web-pdb", "minAvailable 2", "Pod 中断预算，规定主动驱逐时 web 至少要保留多少个健康 Pod。API Server 会在每次驱逐前检查预算。", [-98, -54]),
  resource("worker-so", "scaledobject", "ScaledObject worker", "0–10 · 队列 jobs", "KEDA 的 ScaledObject 指定要伸缩哪个 Deployment、副本数范围以及依据的指标。KEDA 据此创建 HPA，自己负责缩到零和从零启动。", [-98, 24]),
  resource("worker-hpa", "hpa", "HPA keda-hpa-worker", "由 KEDA 创建", "KEDA 创建和管理的普通 HPA。当副本数至少为 1 时，它根据队列长度调整副本数。", [-66, 24]),
  resource("worker-deploy", "deployment", "Deployment worker", "0 个副本", "这些工作进程从队列里领取任务。本例中，只有 KEDA 和 HPA 会调整它们的副本数。", [-66, -12]),
  resource("team-deploy", "deployment", "Deployment app", "team-a", "团队的应用。ReplicaSet Controller 每次按模板创建 Pod，准入组件都会对新 Pod 做一次检查。", [-66, -12]),
  resource("team-rs", "replicaset", "ReplicaSet app-6d9f…", "team-a", "ReplicaSet Controller 负责创建 Pod。如果请求未通过准入检查，这个 ReplicaSet 上会出现 FailedCreate 事件。", [-66, -54]),
  resource("team-rs2", "replicaset", "ReplicaSet app-58c7…", "team-a", "修正 Pod 模板后创建的新 ReplicaSet。", [-98, -12]),
  resource("web-rs2", "replicaset", "ReplicaSet …c9f6", "1 个 Pod", "新模板对应的 ReplicaSet。滚动更新期间，新 ReplicaSet 逐渐扩容，旧 ReplicaSet 逐渐缩容。", [-98, -12]),
  resource("web-rs3", "replicaset", "ReplicaSet …e7a1", "1 个 Pod", "第三个版本的模板对应第三个 ReplicaSet。新版本未通过检查，上一版的 3 个副本继续提供服务。", [-78, -96]),
  // traffic: in front of the nodes
  // Argo Rollouts: the Rollout that replaces web's Deployment, its canary Service and Ingress, and the analysis that gates it
  resource("web-ro", "rollout", "Rollout web", "金丝雀版", "Argo Rollouts 的自定义资源，包含 Pod 模板和金丝雀发布步骤。它的 Controller 让两个 ReplicaSet 并行运行，逐步切换流量。", [-66, -12]),
  resource("web-at", "analysistemplate", "AnalysisTemplate success-rate", "Prometheus", "金丝雀发布的评估标准，包括向 Prometheus 查询什么、多久查一次、什么结果算通过。", [-4, -68], [0, -52, "middle"]),
  resource("web-ar", "analysisrun", "AnalysisRun", "Running", "Rollout Controller 在分析阶段根据模板创建的一次分析任务。测量结果决定发布继续还是中止。", [28, -68]),
  resource("web-canary-svc", "service", "Service web-canary", "金丝雀版", "新版本使用的 Service。Rollout Controller 调整它的选择器，让它选中金丝雀 ReplicaSet 的 Pod。", [36, 112]),
  resource("shop-ing-canary", "ingress", "Ingress web-shop-canary", "权重 0", "Rollout Controller 复制 Ingress shop 并加上 ingress-nginx 的金丝雀注解。权重决定请求转发到 web-canary 的概率。", [4, 112]),
  resource("web-svc", "service", "Service web", "10.96.120.15:80", "Service 提供稳定的虚拟 IP 和 DNS 名称。相应的 EndpointSlice 记录后端 Pod 的地址和就绪状态。", [44, 56]),
  resource("shop-ing", "ingress", "Ingress shop", "shop.example.com", "七层路由规则，把域名和路径映射到 Service。负载均衡器后面的 Ingress Controller 负责执行规则。", [44, 84]),
  // everything else: a row behind node-2, one lesson at a time
  resource("gpu-plugin-ds", "daemonset", "nvidia-device-plugin", "DaemonSet · gpu-operator", "只在带有 NVIDIA GPU 标签的 Node 上运行设备插件，每个符合条件的 Node 一个。", [28, -68]),
  resource("falco-ds", "daemonset", "DaemonSet falco", "falco Namespace", "在每个符合条件的 Node 上运行一个 Falco Pod，新 Node 加入后也会自动补建。", [28, -68]),
  resource("db-sts", "statefulset", "StatefulSet db", "3 个副本", "管理具有稳定身份的 Pod。db-0、db-1 和 db-2 依次启动，各自保留自己的存储卷。", [28, -68]),
  resource("uploads-pvc", "pvc", "PVC uploads", "10Gi · fast-nvme", "PVC（PersistentVolumeClaim）记录应用需要多大的卷、用哪种存储。这里 web 申请了 10 Gi，删除 Pod 后数据仍能保留。", [28, -68]),
  resource("uploads-pv", "pv", "PV pvc-3f8a91c2…", "10 Gi · nvme", "PV（PersistentVolume）记录提供给应用的存储卷。这里对应一块真实磁盘，一次只能挂接到一个 Node。", [60, -68], [0, -52, "middle"]),
  resource("app-cm", "configmap", "ConfigMap app-config", "第 2 版", "ConfigMap 以键值对的形式保存配置。Pod 可以通过挂载文件或环境变量读取这些配置。", [28, -68]),
  resource("app-secret", "secret", "Secret api-key", "base64", "通过 API 保存敏感数据。本例中，Pod 通过挂载的文件或环境变量获取这些数据。", [60, -68], [0, -52, "middle"]),
  resource("backup-cj", "cronjob", "CronJob backup", "0 2 * * *", "保存在 API 中的定时计划。每到一个计划执行时间，CronJob Controller 就会创建一个 Job。", [28, -68]),
  resource("backup-job", "job", "Job backup-28471", "已完成 1/1", "Job 负责运行 Pod，直到成功完成指定次数。遇到失败时，重试次数受 backoffLimit 限制。", [60, -68], [0, -52, "middle"]),
  resource("kyv-vpol", "policy", "disallow-latest-tag", "ValidatingPolicy", "验证策略，要求每个 Pod 以及能创建 Pod 的工作负载都满足指定表达式。", [28, -68]),
  resource("kyv-mpol", "policy", "default-seccomp", "MutatingPolicy", "变更策略，在准入过程中为 Pod 设置 seccomp 配置。", [60, -68], [0, -52, "middle"]),
  resource("kyv-gpol", "policy", "default-deny", "GeneratingPolicy", "这条规则会在每个新建的 Namespace 里创建一个 NetworkPolicy。", [-4, -68], [0, -52, "middle"]),
  resource("sig-ivpol", "policy", "signed-images", "ImageValidatingPolicy", "镜像验证策略，规定哪些镜像必须签名、哪些签名可信。Kyverno 会检查每个 Pod 及能创建 Pod 的工作负载。", [28, -68]),
  resource("kyv-report", "policyreport", "PolicyReport tools", "检查结果", "记录某个对象当前是否符合各项策略。Kyverno 负责写入，你可以用 kubectl 查看。", [28, -100], [0, -52, "middle"]),
  resource("kyv-netpol", "networkpolicy", "NetworkPolicy", "team-a/default-deny", "Kyverno 自动创建的网络策略。在其他规则明确允许之前，阻止进入 team-a 中所有 Pod 的流量。", [-4, -100], [0, -52, "middle"]),
  resource("node3-csr", "csr", "CSR csr-7bq4z", "node-3 的客户端证书", "证书签名请求，包含 kubelet 的公钥和希望使用的身份名称，等待 Controller 批准并签名。", [-4, -68], [0, -52, "middle"]),
  resource("team-quota", "resourcequota", "ResourceQuota team-a", "Pod 0/5", "限制 Namespace 内的 CPU 请求总量、内存请求总量和 Pod 数量。每次创建 Pod 时都会检查。", [28, -68]),
  resource("team-limits", "limitrange", "LimitRange defaults", "100m / 128Mi", "创建 Pod 时，为没有自行指定资源请求量和限制的容器填入默认值。", [-4, -68], [0, -52, "middle"]),
  resource("nightly-job", "job", "Job nightly-report", "由 CronJob 创建", "CronJob 在某个计划执行时刻根据模板创建的 Job。名称末尾的数字是这一时刻距 Unix 纪元的分钟数。", [28, -100]),
  // a namespace being deleted, and the custom resource that holds it up
  resource("ns-preview", "namespace", "Namespace preview-42", "Terminating", "这个 Namespace 里有一组预览环境的资源。删除它时，Namespace Controller 先清理里面的资源。在清理完成前，它会一直显示 Terminating。", [28, -100], [0, -52, "middle"]),
  resource("preview-db", "database", "Database preview-db", "db.example.com/v1", "Operator 监听的自定义资源，代表集群外服务器上的一个真实数据库。finalizer 让对象保留到 Operator 删完对应数据库之后。", [60, -68], [0, -52, "middle"]),
  // cert-manager's chain: the issuer on the left, then two rows behind node-2, the Certificate and its Secret in front
  resource("cm-issuer", "issuer", "ClusterIssuer letsencrypt-prod", "ACME · HTTP-01", "说明证书从哪里签发、使用哪个 ACME 账号，以及如何证明域名控制权。本例使用 Let's Encrypt 正式环境，通过 ingress-nginx 提供应答文件。", [-66, -12]),
  resource("cm-cert", "certificate", "Certificate tls-shop", "shop.example.com", "描述所需的证书，指定域名、签发者、保存证书的 Secret 和续期时间。本例由 cert-manager 根据 Ingress 创建。", [-4, -68]),
  resource("cm-cr", "certificaterequest", "CertificateRequest tls-shop-1", "一份 CSR", "一次证书签发尝试，包含用私钥为指定域名生成的证书签名请求。每次续期都会创建新对象。", [28, -68]),
  resource("cm-order", "order", "Order tls-shop-1-34128…", "ACME 订单", "一份 CertificateRequest 对应的 ACME 订单，记录申请的域名、Let's Encrypt 还需要哪些证明，以及证明完成后向哪里提交 CSR。", [28, -100], [0, -52, "middle"]),
  resource("cm-challenge", "challenge", "Challenge …-18983", "HTTP-01 · shop.example.com", "对一个域名进行的一次验证。cert-manager 启动应答组件，先自行检查能否访问，然后通知 Let's Encrypt 验证。", [60, -100], [0, -52, "middle"]),
  resource("cm-secret", "secret", "Secret tls-shop", "kubernetes.io/tls", "以 tls.crt 和 tls.key 保存证书链和私钥。Ingress 引用这个 Secret，ingress-nginx 读取其中的内容完成 TLS 握手。", [-4, -100], [0, -52, "middle"]),
  // the Prometheus stack's custom resources, and the config the operator makes from them
  resource("web-sm", "servicemonitor", "ServiceMonitor web", "端口 metrics · 30 秒", "Prometheus Operator 的自定义资源，指定抓取哪些 Service 的端点、使用哪个端口和路径、多久抓取一次。Operator 据此生成抓取任务。", [28, -68]),
  resource("web-rule", "prometheusrule", "PrometheusRule web", "1 条告警", "Prometheus Operator 用来保存告警规则的自定义资源。规则里的 PromQL 表达式持续满足条件达到指定时长后，就会触发告警。", [-4, -68], [0, -52, "middle"]),
  resource("prom-config", "secret", "Secret prometheus-k8s", "prometheus.yaml.gz", "Operator 生成的 Prometheus 配置，以 gzip 格式压缩保存。Prometheus Pod 会挂载它，无需手动编辑。", [60, -100], [0, -52, "middle"]),
  resource("helm-release", "secret", "sh.helm.release.v1.web.v1", "helm.sh/release.v1", "Helm 在发布实例的 Namespace 里用 Secret 保存一次修订的 Chart、配置值和渲染后的清单。helm list、升级和回滚都会读取它。", [-4, -100], [0, -52, "middle"]),
  resource("search-pod", "pod", "Pod search", "Pending", "尚未分配 Node 的 Pod。Scheduler 选定 Node 之前，它只存在于 API 记录中。", [28, -68]),
]

const byId = new Map([...ACTORS, ...RESOURCES].map((a) => [a.id, a]))
export const actorById = (id: ActorId) => byId.get(id)
export const actorsAt = (level: Level) => ACTORS.filter((a) => a.level === level)

/* ── cables ─────────────────────────────────────────────────
   Every cable runs along the floor's two axes, so it bends at right angles in ground space.
   Shared stretches (a bus to both nodes) are drawn once per cable and simply overlap. */

export interface Cable { a: ActorId; b: ActorId; route: Point[] }

const cable = (a: ActorId, b: ActorId, ...route: Point[]): Cable => ({ a, b, route })

const nodeCables = (p: string): Cable[] => {
  const id = (s: string) => `${p}.${s}`
  return [
    cable(id("api"), id("kubelet"), [-90, -44], [-24, -44]),
    cable(id("kubelet"), id("containerd"), [-24, -44], [16, -44]),
    cable(id("containerd"), id("podA"), [16, -44], [52, -44], [52, -20]),
    cable(id("containerd"), id("cni0"), [16, -44], [16, 8]),
    cable(id("eth0"), id("iptables"), [-60, 8], [-24, 8]),
    cable(id("iptables"), id("flannel"), [-24, 8], [-24, 48]),
    cable(id("eth0"), id("flannel"), [-60, 8], [-60, 48], [-24, 48]),
    cable(id("iptables"), id("cni0"), [-24, 8], [16, 8]),
    cable(id("flannel"), id("cni0"), [-24, 48], [16, 48], [16, 8]),
    cable(id("cni0"), id("podA"), [16, 8], [34, 8], [34, -20], [52, -20]),
    cable(id("cni0"), id("podB"), [16, 8], [34, 8], [34, 36], [52, 36]),
  ]
}

export const CABLES: Record<Level, Cable[]> = {
  cluster: [
    cable("you", "api", [0, 50], [0, 0]),
    cable("api", "etcd", [0, 0], [0, -24]),
    cable("api", "sched", [0, 0], [-28, 0]),
    cable("api", "kcm", [0, 0], [-14, 0], [-14, -24], [-28, -24]),
    cable("api", "node1", [0, 0], [23, 0], [23, 10], [36, 10]),
    cable("api", "node2", [0, 0], [23, 0], [23, -26], [36, -26]),
    cable("node1", "node2", [36, 10], [36, -26]),
    cable("api", "node3", [0, 0], [23, 0], [23, -62], [36, -62]),
    cable("node2", "node3", [36, -26], [36, -62]),
    cable("cloud", "node3", [84, -62], [36, -62]),
    cable("gce", "node3", [84, -62], [36, -62]),
    cable("gke", "you", [-40, 50], [0, 50]),
    cable("sts", "oidc", [96, -28], [96, -70], [78, -70]),
    cable("charts", "you", [-40, 50], [0, 50]),
    cable("letsencrypt", "node1", [96, -40], [54, -40], [54, 10], [36, 10]),
    cable("vault", "node1", [84, -8], [54, -8], [54, 10], [36, 10]),
    cable("git", "node1", [84, -8], [54, -8], [54, 10], [36, 10]),
    cable("lb", "node1", [80, -8], [54, -8], [54, 10], [36, 10]),
    cable("registry", "node1", [84, -8], [54, -8], [54, 10], [36, 10]),
    cable("registry", "node2", [84, -8], [54, -8], [54, -26], [36, -26]),
    cable("ci", "registry", [84, 34], [84, -8]),
    cable("ci", "sigstore", [84, 34], [120, 34]),
    cable("lb", "node2", [80, -8], [54, -8], [54, -26], [36, -26]),
    cable("visitor", "lb", [80, 31], [80, -8]),
    cable("visitor", "resolver", [80, 31], [80, 55]),
  ],
  node1: nodeCables("n1"),
  node2: nodeCables("n2"),
  pod: [
    cable("p.veth", "p.eth0", [-44, 24], [0, 24]),
    cable("p.eth0", "p.pause", [0, 24], [0, -12]),
    cable("p.pause", "p.app", [0, -12], [40, -12]),
    cable("p.eth0", "p.app", [0, 24], [40, 24], [40, -12]),
  ],
  mesh: [
    cable("m.istiod", "m.wproxy", [0, -54], [-24, -54], [-24, -16]),
    cable("m.istiod", "m.aproxy", [0, -54], [60, -54], [60, -16]),
    cable("m.web", "m.wipt", [-60, 16], [-60, -16]),
    cable("m.wipt", "m.wproxy", [-60, -16], [-24, -16]),
    cable("m.wproxy", "m.weth0", [-24, -16], [-24, 16]),
    cable("m.weth0", "m.aeth0", [-24, 16], [24, 16]),
    cable("m.aeth0", "m.aipt", [24, 16], [24, -16]),
    cable("m.aipt", "m.aproxy", [24, -16], [60, -16]),
    cable("m.aproxy", "m.api", [60, -16], [60, 16]),
    cable("m.weth0", "m.v1b", [-24, 16], [0, 16], [0, 38], [20, 38], [20, 54]),
    cable("m.weth0", "m.v2", [-24, 16], [0, 16], [0, 38], [62, 38], [62, 54]),
    cable("m.busybox", "m.aeth0", [-44, 54], [-44, 38], [0, 38], [0, 16], [24, 16]),
  ],
  ambient: [
    cable("a.cni", "a.web", [-54, -22], [-54, 10]),
    cable("a.web", "a.zt1", [-54, 10], [-22, 10]),
    cable("a.zt1", "a.zt2", [-22, 10], [22, 10]),
    cable("a.zt2", "a.api", [22, 10], [54, 10]),
    cable("a.zt1", "a.waypoint", [-22, 10], [-22, -44], [0, -44]),
    cable("a.waypoint", "a.zt2", [0, -44], [22, -44], [22, 10]),
  ],
  admission: [
    cable("g.client", "g.authn", [-116, 14], [-60, 14]),
    cable("g.authn", "g.authz", [-60, 14], [-32, 14]),
    cable("g.authz", "g.mutate", [-32, 14], [-4, 14]),
    cable("g.mutate", "g.schema", [-4, 14], [24, 14]),
    cable("g.schema", "g.validate", [24, 14], [52, 14]),
    cable("g.validate", "g.etcd", [52, 14], [92, 14]),
    cable("g.mutate", "g.kyverno", [-4, 14], [-4, -30], [16, -30]),
    cable("g.validate", "g.kyverno", [52, 14], [52, -9], [16, -9], [16, -30]),
    cable("g.kyverno", "g.engine", [16, -30], [52, -30]),
    cable("g.engine", "g.registry", [52, -30], [92, -30]),
  ],
  gpu: [
    cable("gp.api", "gp.kubelet", [-90, -44], [-30, -44]),
    cable("gp.kubelet", "gp.containerd", [-30, -44], [16, -44]),
    cable("gp.kubelet", "gp.plugin", [-30, -44], [-30, 6]),
    cable("gp.containerd", "gp.cdi", [16, -44], [16, 6]),
    cable("gp.containerd", "gp.llm", [16, -44], [56, -44], [56, -10]),
    cable("gp.plugin", "gp.cdi", [-30, 6], [16, 6]),
    cable("gp.plugin", "gp.driver", [-30, 6], [-30, 38]),
    cable("gp.driver", "gp.gpu", [-30, 38], [16, 38]),
    cable("gp.llm", "gp.gpu", [56, -10], [56, 38], [16, 38]),
    cable("gp.containerd", "gp.registry", [16, -44], [16, -92]),
    cable("gp.llm", "gp.hf", [56, -10], [56, -44], [102, -44]),
    cable("gp.llm", "gp.cache", [56, -10], [102, -10]),
  ],
  falco: [
    cable("f.web", "f.sys", [-88, -28], [-88, 40]),
    cable("f.sys", "f.probe", [-88, 40], [-44, 40]),
    cable("f.probe", "f.ring", [-44, 40], [0, 40]),
    cable("f.ring", "f.libs", [0, 40], [0, 4]),
    cable("f.containerd", "f.web", [-44, -28], [-88, -28]),
    cable("f.containerd", "f.meta", [-44, -28], [0, -28]),
    cable("f.meta", "f.libs", [0, -28], [0, 4]),
    cable("f.libs", "f.rules", [0, 4], [40, 4]),
    cable("f.rules", "f.out", [40, 4], [40, -28]),
    cable("f.out", "f.sidekick", [40, -28], [92, -28]),
    cable("f.sidekick", "f.slack", [92, -28], [132, -28]),
    cable("f.sidekick", "f.talon", [92, -28], [92, 14]),
  ],
  // the agents' calls go up to Vault; Vault's call to the API server goes over the top, behind the node
  vault: [
    cable("v.token", "v.init", [-48, -44], [0, -44]),
    cable("v.init", "v.vault", [0, -44], [52, -44]),
    cable("v.init", "v.file", [0, -44], [0, -4], [-24, -4]),
    cable("v.web", "v.file", [-72, -4], [-24, -4]),
    cable("v.side", "v.file", [24, -4], [-24, -4]),
    cable("v.side", "v.vault", [24, -4], [52, -4], [52, -44]),
    cable("v.vault", "v.api", [52, -44], [52, -70], [-110, -70], [-110, -44]),
  ],
  // one line from Git to the cluster, and the webhook's detour through argocd-server
  argocd: [
    cable("ac.git", "ac.repo", [56, -44], [4, -44]),
    cable("ac.repo", "ac.ctrl", [4, -44], [-44, -44]),
    cable("ac.ctrl", "ac.api", [-44, -44], [-96, -44]),
    cable("ac.git", "ac.server", [56, -44], [56, 4], [-24, 4]),
    cable("ac.server", "ac.api", [-24, 4], [-96, 4], [-96, -44]),
  ],
  // the ACME calls go straight out; anything fetching shop.example.com comes back in through the load balancer;
  // config comes in over the top from the API server; targets are found through the API server under the TSDB
  // containerd starts every container over one bus; the init containers reach the database under the Pod
  initpod: [
    cable("ip.api", "ip.kubelet", [-110, -44], [-58, -44]),
    cable("ip.kubelet", "ip.cri", [-58, -44], [-6, -44]),
    cable("ip.cri", "ip.wait", [-6, -44], [-6, -22], [-72, -22], [-72, 2]),
    cable("ip.cri", "ip.migrate", [-6, -44], [-6, -22], [-30, -22], [-30, 2]),
    cable("ip.cri", "ip.side", [-6, -44], [-6, -22], [12, -22], [12, 2]),
    cable("ip.cri", "ip.web", [-6, -44], [-6, -22], [54, -22], [54, 2]),
    cable("ip.side", "ip.logs", [12, 2], [12, 32], [33, 32]),
    cable("ip.web", "ip.logs", [54, 2], [54, 32], [33, 32]),
    cable("ip.wait", "ip.db", [-72, 2], [-72, 48], [-51, 48], [-51, 66]),
    cable("ip.migrate", "ip.db", [-30, 2], [-30, 48], [-51, 48], [-51, 66]),
  ],
  prom: [
    cable("pr.api", "pr.op", [-96, -44], [-44, -44]),
    cable("pr.api", "pr.reload", [-96, -44], [-96, -66], [4, -66], [4, -44]),
    cable("pr.reload", "pr.prom", [4, -44], [4, 4]),
    cable("pr.prom", "pr.tsdb", [4, 4], [-44, 4]),
    cable("pr.prom", "pr.web", [4, 4], [56, 4]),
    cable("pr.prom", "pr.am", [4, 4], [30, 4], [30, -44], [56, -44]),
    cable("pr.prom", "pr.api", [4, 4], [4, 24], [-96, 24], [-96, -44]),
  ],
  // the API server only reaches the kubelet; the kubelet reads the files itself and hands streams to containerd
  streams: [
    cable("sx.api", "sx.kubelet", [-96, -44], [-44, -44]),
    cable("sx.kubelet", "sx.cri", [-44, -44], [4, -44]),
    cable("sx.cri", "sx.web", [4, -44], [52, -44], [52, -12]),
    cable("sx.cri", "sx.logs", [4, -44], [4, 8], [-20, 8]),
    cable("sx.kubelet", "sx.logs", [-44, -44], [-44, 8], [-20, 8]),
  ],
  // ingress-nginx's watch runs under the solver to the API server
  certmanager: [
    cable("cm.ctrl", "cm.api", [-44, -44], [-96, -44]),
    cable("cm.ctrl", "cm.le", [-44, -44], [-44, -56], [56, -56]),
    cable("cm.le", "cm.lb", [56, -56], [56, 4]),
    cable("cm.ctrl", "cm.lb", [-44, -44], [-44, -20], [40, -20], [40, 4], [56, 4]),
    cable("cm.lb", "cm.nginx", [56, 4], [4, 4]),
    cable("cm.nginx", "cm.solver", [4, 4], [-44, 4]),
    cable("cm.nginx", "cm.api", [4, 4], [4, 30], [-96, 30], [-96, -44]),
  ],
}

/** Where a bus splits: drawn as a small ring. */
export const JOINTS: Record<Level, Point[]> = {
  cluster: [[-14, 0], [23, 0], [54, -8]],
  node1: [[34, 8]],
  node2: [[34, 8]],
  pod: [],
  mesh: [[0, 16], [0, 38], [20, 38]],
  ambient: [],
  admission: [],
  falco: [],
  gpu: [],
  vault: [],
  argocd: [],
  certmanager: [[40, 4]],
  prom: [[30, 4]],
  initpod: [[-6, -22], [-30, -22], [12, -22], [-51, 48]],
  streams: [],
}

/** The plate each level stands on, in ground units, and what is written on it (one line per \\n). */
export const FLOORS: Record<Level, { x0: number; x1: number; y0: number; y1: number; text: string; at: Point }> = {
  cluster: { x0: -51, x1: 58, y0: -43, y1: 30, text: "集群", at: [2, 27.6] },
  node1: { x0: -70, x1: 66, y0: -58, y1: 60, text: "node-1 · 10.0.1.11", at: [8, 57] },
  node2: { x0: -70, x1: 66, y0: -58, y1: 60, text: "node-2 · 10.0.1.12", at: [8, 57] },
  pod: { x0: -14, x1: 54, y0: -34, y1: 38, text: "网络命名空间\npause 与 web 共享", at: [-11, -30.8] },
  mesh: { x0: -80, x1: 80, y0: -68, y1: 70, text: "服务网格 · default Namespace", at: [-22, 66.6] },
  ambient: { x0: -78, x1: 78, y0: -58, y1: 46, text: "服务网格 · default Namespace", at: [-74, 42.6] },
  admission: { x0: -84, x1: 106, y0: -55, y1: 44, text: "集群", at: [84, 40.6] },
  falco: { x0: -110, x1: 66, y0: -52, y1: 66, text: "node-2 · 10.0.1.12", at: [18, 62.6] },
  gpu: { x0: -70, x1: 76, y0: -58, y1: 68, text: "node-2 · 10.0.1.12", at: [36, 64.6] },
  vault: { x0: -102, x1: 46, y0: -60, y1: 22, text: "node-2 · 10.0.1.12", at: [-60, 19.6] },
  argocd: { x0: -74, x1: 38, y0: -70, y1: 34, text: "node-1 · 10.0.1.11", at: [4, 30.4] },
  certmanager: { x0: -72, x1: 28, y0: -66, y1: 44, text: "node-1 · 10.0.1.11", at: [-70, 40.4] },
  initpod: { x0: -124, x1: 80, y0: -60, y1: 86, text: "node-2 · 10.0.1.12", at: [-122, 82.4] },
  prom: { x0: -72, x1: 80, y0: -60, y1: 42, text: "node-1 · 10.0.1.11", at: [-70, 38.4] },
  streams: { x0: -72, x1: 78, y0: -62, y1: 28, text: "node-2 · 10.0.1.12", at: [-70, 24.4] },
}

export type Floor = (typeof FLOORS)[Level]

/** Actors that belong together, standing on a plate of their own inside their level's floor. */
export interface Group {
  id: ActorId
  level: Level
  name: string
  about: string
  members: ActorId[]
  /** the member the others reach the rest of the cluster through */
  hub: ActorId
  floor: Floor
}

export const GROUPS: Group[] = [
  {
    id: "ip.pod", level: "initpod", name: "Pod orders-…-r7k2m",
    about: "一个 Pod 中有四个容器。前两个各执行一次就退出，第三个先启动并常驻，应用最后启动。它们共享 Pod 的网络和存储卷。",
    members: ["ip.wait", "ip.migrate", "ip.side", "ip.web", "ip.logs"],
    hub: "ip.side",
    floor: { x0: -88, x1: 70, y0: -12, y1: 42, text: "Pod orders-…-r7k2m", at: [-86, 39.6] },
  },
  {
    id: "gp.hw", level: "gpu", name: "内核与硬件",
    about: "node-2 内核中的驱动和它管理的显卡。Node 上的所有容器都共用这个内核，所以只需在 Node 上安装一次驱动。",
    members: ["gp.driver", "gp.gpu"],
    hub: "gp.driver",
    floor: { x0: -48, x1: 36, y0: 26, y1: 60, text: "内核与硬件", at: [-12, 57.6] },
  },
  {
    id: "cp", level: "cluster", name: "Control Plane",
    about: "这里是集群的控制平面。API Server 和 etcd 负责记录集群状态，Controller Manager 里的各个 Controller 按需创建或更新对象，Scheduler 决定每个 Pod 去哪个 Node。",
    members: ["sched", "kcm", "etcd", "api"],
    hub: "api",
    floor: { x0: -45, x1: 17, y0: -37, y1: 22, text: "Control Plane", at: [-43, 19.6] },
  },
  {
    id: "m.webpod", level: "mesh", name: "web Pod",
    about: "应用和代理两个容器运行在同一个 Pod 的网络命名空间里，共用一个 IP，通过 localhost 相互通信。",
    members: ["m.web", "m.wipt", "m.wproxy", "m.weth0"],
    hub: "m.weth0",
    floor: { x0: -74, x1: -10, y0: -29, y1: 31, text: "Pod web-…-mv5tz", at: [-53, 1] },
  },
  {
    id: "m.apipod", level: "mesh", name: "api Pod",
    about: "接收调用的 Pod，也带有自己的代理。",
    members: ["m.aeth0", "m.aipt", "m.aproxy", "m.api"],
    hub: "m.aeth0",
    floor: { x0: 10, x1: 74, y0: -29, y1: 31, text: "Pod api-v1-…-d4k8w", at: [30, 1] },
  },
  {
    id: "a.node1", level: "ambient", name: "node-1",
    about: "这个 Worker Node 运行一个 ztunnel，由 Node 上的所有 Pod 共用。",
    members: ["a.cni", "a.web", "a.zt1"],
    hub: "a.zt1",
    floor: { x0: -70, x1: -8, y0: -34, y1: 34, text: "node-1 · 10.0.1.11", at: [-51, -30] },
  },
  {
    id: "a.node2", level: "ambient", name: "node-2",
    about: "另一个 Worker Node，运行自己的 ztunnel。",
    members: ["a.zt2", "a.api"],
    hub: "a.zt2",
    floor: { x0: 8, x1: 70, y0: -34, y1: 34, text: "node-2 · 10.0.1.12", at: [27, -30] },
  },
  {
    id: "g.apiserver", level: "admission", name: "API Server",
    about: "每次写入都按图中顺序经过这些检查。任何一环拒绝，请求都会结束，对象也不会保存。",
    members: ["g.authn", "g.authz", "g.mutate", "g.schema", "g.validate"],
    hub: "g.authn",
    floor: { x0: -75, x1: 70, y0: -4, y1: 36, text: "API Server", at: [-54, 0.5] },
  },
  {
    id: "g.kyv", level: "admission", name: "Kyverno",
    about: "Kyverno 运行在 kyverno Namespace 的普通 Pod 中。API Server 通过 Service 访问它们。",
    members: ["g.kyverno", "g.engine"],
    hub: "g.kyverno",
    floor: { x0: 2, x1: 68, y0: -47, y1: -14, text: "kyverno Namespace", at: [26, -16.5] },
  },
  {
    id: "f.kernel", level: "falco", name: "内核",
    about: "node-2 上所有容器共用一个 Linux 内核，所以一个探针就能观察所有容器的活动。",
    members: ["f.sys", "f.probe", "f.ring"],
    hub: "f.ring",
    floor: { x0: -104, x1: 16, y0: 28, y1: 58, text: "内核", at: [-102, 55.6] },
  },
  {
    id: "f.falco", level: "falco", name: "Falco Pod",
    about: "每个 Node 一个特权 Pod。它和被监控的 Pod 并排运行，无需向那些 Pod 内添加组件。",
    members: ["f.libs", "f.meta", "f.rules", "f.out"],
    hub: "f.libs",
    floor: { x0: -14, x1: 58, y0: -44, y1: 22, text: "Pod falco-x9k2v", at: [22, 19.6] },
  },
  {
    id: "v.pod", level: "vault", name: "Pod web-…-x2kqp",
    about: "这个 Pod 有三个容器。Init Container 先运行并退出，然后应用和 Sidecar 一起运行，共用一个内存卷。Vault 的令牌文件单独存放，只有两个代理容器能读取各自的令牌。",
    members: ["v.token", "v.init", "v.web", "v.file", "v.side"],
    hub: "v.web",
    floor: { x0: -88, x1: 38, y0: -58, y1: 14, text: "Pod web-…-x2kqp", at: [-86, 11.6] },
  },
  {
    id: "ac.ns", level: "argocd", name: "argocd Namespace",
    about: "node-1 上运行 Argo CD 的几个 Pod。它们和其他 Pod 一样使用 ServiceAccount，通过 Kubernetes API 操作集群。",
    members: ["ac.ctrl", "ac.repo", "ac.server"],
    hub: "ac.server",
    floor: { x0: -62, x1: 26, y0: -58, y1: 22, text: "argocd Namespace", at: [-60, 19.6] },
  },
]

/** An actor list with each group written out as its members. */
export const expand = (ids: ActorId[]): ActorId[] => ids.flatMap((id) => GROUPS.find((g) => g.id === id)?.members ?? [id])

/** Who stands on a level's floor. When a lesson leaves some of them out, the floor shrinks to the rest. */
const ON_FLOOR: Partial<Record<Level, ActorId[]>> = { cluster: ["cp", "node1", "node2"] }

/** Who stands on the floor only in the lessons that show them: the floor grows to take them in. */
const GROWS: Partial<Record<Level, ActorId[]>> = { cluster: ["node3"] }

/** The ground a group or actor covers, as [x0, y0, x1, y1]. */
function covers(id: ActorId, margin = 0): Box {
  const plate = GROUPS.find((g) => g.id === id)?.floor
  if (plate) return [plate.x0 - margin / 2, plate.y0 - margin / 2, plate.x1 + margin / 2, plate.y1 + margin / 2]
  const a = actorById(id)!
  const unit = S * GEOMETRY[a.level].k
  return [a.g[0] - a.foot[0] / unit - margin, a.g[1] - a.foot[1] / unit - margin, a.g[0] + a.foot[0] / unit + margin, a.g[1] + a.foot[1] / unit + margin]
}

/** The floor as a lesson shows it: the full plate, or one fitted around the members it keeps. */
export function floorFor(level: Level, shown: Set<ActorId>): Floor {
  const base = fitted(level, shown)
  const extra = (GROWS[level] ?? []).filter((id) => shown.has(id)).map((id) => covers(id, 12))
  if (!extra.length) return base
  return {
    ...base,
    x0: Math.min(base.x0, ...extra.map((b) => b[0])),
    y0: Math.min(base.y0, ...extra.map((b) => b[1])),
    x1: Math.max(base.x1, ...extra.map((b) => b[2])),
    y1: Math.max(base.y1, ...extra.map((b) => b[3])),
  }
}

function fitted(level: Level, shown: Set<ActorId>): Floor {
  const full = FLOORS[level]
  const on = ON_FLOOR[level] ?? []
  const boxes = on.filter((id) => expand([id]).every((m) => shown.has(m))).map((id) => covers(id, 12))
  if (!boxes.length || boxes.length === on.length) return full
  const x0 = Math.max(full.x0, Math.min(...boxes.map((b) => b[0])))
  const y0 = Math.max(full.y0, Math.min(...boxes.map((b) => b[1])))
  const x1 = Math.min(full.x1, Math.max(...boxes.map((b) => b[2])))
  const y1 = Math.min(full.y1, Math.max(...boxes.map((b) => b[3])))
  return { ...full, x0, x1, y0, y1, at: [x0 + 2, y1 - 2.4] }
}

/** The floor's outline on screen, slab edge included, for framing the camera around it. */
export const floorCorners = (level: Level, f: Floor): Point[] =>
  [toScreen(level, [f.x0, f.y0]), toScreen(level, [f.x1, f.y0]), toScreen(level, [f.x1, f.y1]), toScreen(level, [f.x0, f.y1])].map(([x, y]) => [x, y + 6] as Point)

/** Pairs of actors that are cabled together, for anything that only needs to know who is connected. */
export const LINKS: Record<Level, [ActorId, ActorId][]> = Object.fromEntries(
  Object.entries(CABLES).map(([level, cables]) => [level, cables.map((c) => [c.a, c.b])]),
) as Record<Level, [ActorId, ActorId][]>

const length = (r: Point[]) => r.slice(1).reduce((sum, p, i) => sum + Math.abs(p[0] - r[i][0]) + Math.abs(p[1] - r[i][1]), 0)

/** An L along the floor's axes from one ground point to another: along x first, then y. */
const ell = (a: Point, b: Point): Point[] => (a[0] === b[0] || a[1] === b[1] ? [a, b] : [a, [b[0], a[1]], b])

/** Where a route without a cable may turn: the aisles between the actors on the cluster floor, in ground units. */
const AISLES = { x: [-54, -14, 23, 54], y: [-40, -12, 26] }

/** A route along the floor's axes between two actors that no cable connects: the shortest one that
 *  runs over the fewest other actors, turning at most twice. */
function openRoute(level: Level, A: Actor, B: Actor): Point[] {
  const [a, b] = [A.g, B.g]
  const aisles = level === "cluster" ? AISLES : { x: [], y: [] }
  const options: Point[][] = [
    ell(a, b),
    [a, [a[0], b[1]], b],
    ...aisles.x.map((x): Point[] => [a, [x, a[1]], [x, b[1]], b]),
    ...aisles.y.map((y): Point[] => [a, [a[0], y], [b[0], y], b]),
  ]
  const others = actorsAt(level).filter((o) => o.id !== A.id && o.id !== B.id).map((o) => covers(o.id))
  const hits = (r: Point[]) =>
    others.filter(([x0, y0, x1, y1]) =>
      r.slice(1).some((p, i) => {
        const q = r[i]
        return Math.max(p[0], q[0]) > x0 && Math.min(p[0], q[0]) < x1 && Math.max(p[1], q[1]) > y0 && Math.min(p[1], q[1]) < y1
      }),
    ).length
  const cost = (r: Point[]) => hits(r) * 10_000 + length(r)
  return options.reduce((best, r) => (cost(r) < cost(best) ? r : best))
}

/** The route a packet takes between two actors, in ground units: along the cables when they connect
 *  (through other actors if it must), otherwise across the open floor, passing the API server on the way out of the control plane. */
export function groundRoute(level: Level, from: ActorId, to: ActorId): Point[] {
  const A = actorById(from)
  const B = actorById(to)
  if (!A || !B) return []
  const edges = new Map<ActorId, { to: ActorId; route: Point[] }[]>()
  for (const c of CABLES[level]) {
    edges.set(c.a, [...(edges.get(c.a) ?? []), { to: c.b, route: c.route }])
    edges.set(c.b, [...(edges.get(c.b) ?? []), { to: c.a, route: [...c.route].reverse() }])
  }
  // shortest path by cable length, small enough to search exhaustively
  const dist = new Map<ActorId, number>([[from, 0]])
  const prev = new Map<ActorId, { from: ActorId; route: Point[] }>()
  const open = new Set<ActorId>([from])
  while (open.size) {
    const here = [...open].reduce((a, b) => (dist.get(a)! <= dist.get(b)! ? a : b))
    open.delete(here)
    if (here === to) break
    for (const e of edges.get(here) ?? []) {
      const d = dist.get(here)! + length(e.route)
      if (d < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, d)
        prev.set(e.to, { from: here, route: e.route })
        open.add(e.to)
      }
    }
  }
  if (!prev.has(to)) {
    const hubOf = (id: ActorId) => GROUPS.find((g) => g.members.includes(id) && g.hub !== id)?.hub
    const via = hubOf(from) ?? hubOf(to)
    return via ? [...groundRoute(level, from, via), ...groundRoute(level, via, to).slice(1)] : openRoute(level, A, B)
  }
  const legs: Point[][] = []
  for (let at = to; at !== from; at = prev.get(at)!.from) legs.unshift(prev.get(at)!.route)
  return legs.reduce<Point[]>((all, leg) => [...all, ...(all.length ? leg.slice(1) : leg)], [])
}

/** How far a packet travels on screen between two actors, by the route it takes. */
export function routeLength(from: ActorId, to: ActorId): number {
  const A = actorById(from)
  const B = actorById(to)
  if (!A || !B || A.id === B.id) return 0
  const pts = screenRoute(A.level, groundRoute(A.level, A.id, B.id), A, B)
  return pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)
}

/** An ownership edge between a card and what it owns, in ground units. */
export const ownRoute = (a: Actor, b: Actor): Point[] => ell(a.g, b.g)

/** A ground route as screen points, trimmed so it starts and ends at the edges of the two footprints. */
export function screenRoute(level: Level, route: Point[], from?: Actor, to?: Actor): Point[] {
  const pts = route.map((p) => toScreen(level, p))
  const trim = (end: Point, next: Point, gEnd: Point, gNext: Point, actor?: Actor) => {
    if (!actor) return end
    const r = gEnd[0] !== gNext[0] ? actor.foot[0] : actor.foot[1]
    const len = Math.hypot(next[0] - end[0], next[1] - end[1])
    const k = Math.min(r, len * 0.45) / (len || 1)
    return [end[0] + (next[0] - end[0]) * k, end[1] + (next[1] - end[1]) * k] as Point
  }
  if (pts.length < 2) return pts
  const n = pts.length - 1
  const out = [...pts]
  out[0] = trim(pts[0], pts[1], route[0], route[1], from)
  out[n] = trim(pts[n], pts[n - 1], route[n], route[n - 1], to)
  return out
}

/** Card-to-card edges from an object to what it owns or makes, drawn while both endpoints are on screen. */
export const RESOURCE_LINKS: [ActorId, ActorId][] = [
  ["web-deploy", "web-rs"], ["web-deploy", "web-rs2"], ["web-deploy", "web-rs3"],
  ["web-app", "web-deploy"],
  ["web-hpa", "web-deploy"],
  ["web-pdb", "web-rs"],
  ["worker-so", "worker-hpa"], ["worker-hpa", "worker-deploy"],
  ["team-deploy", "team-rs"], ["team-deploy", "team-rs2"],
  ["shop-ing", "web-svc"],
  ["web-ro", "web-rs"], ["web-ro", "web-rs2"], ["web-ro", "web-rs3"], ["web-ro", "web-ar"], ["web-at", "web-ar"],
  ["shop-ing-canary", "web-canary-svc"],
  ["backup-cj", "backup-job"], ["backup-cj", "nightly-job"],
  ["uploads-pvc", "uploads-pv"],
  ["cm-cert", "cm-cr"], ["cm-cr", "cm-order"], ["cm-order", "cm-challenge"], ["cm-cert", "cm-secret"],
  ["kyv-vpol", "kyv-report"], ["kyv-gpol", "kyv-netpol"],
]

/** The worker nodes, in the order they joined. */
export const NODES: NodeId[] = ["node1", "node2", "node3"]

/** Which worker nodes each workload card's Pods currently sit on, derived from the Pod-slot layout.
 *  With two ReplicaSets on screen the v1 slots belong to the first one put on screen and v2/starting to the second.
 *  With three, a rollout that stalled on a third template, the starting slot belongs to the last one and v2 to the second.
 *  StatefulSet and Job lessons keep the standing web Pods in v1, so their own Pods are the v2/starting slots. */
export function workloadNodes(resources: Record<string, Resource>, pods: PodLayout): [ActorId, ActorId][] {
  const replicaSets = Object.entries(resources).filter(([, r]) => r.kind === "replicaset").map(([id]) => id)
  const several = replicaSets.length > 1
  const edges: [ActorId, ActorId][] = []
  for (const node of NODES) {
    const slots = pods[node] ?? []
    const v1 = slots.includes("v1") || slots.includes("terminating")
    const v2 = slots.includes("v2") || slots.includes("starting")
    const starting = slots.includes("starting")
    const any = slots.some((s) => s !== "other")
    const ready = slots.includes("v1") || slots.includes("v2")
    for (const [id, r] of Object.entries(resources)) {
      if (r.kind === "replicaset" && (several ? (id === replicaSets[0] ? v1 : id === replicaSets[1] ? v2 : starting) : any)) edges.push([id, node])
      else if ((r.kind === "statefulset" || r.kind === "job") && v2) edges.push([id, node])
      else if (r.kind === "daemonset" && r.state !== "creating" && (!r.nodes || r.nodes.includes(node))) edges.push([id, node])
      else if (r.kind === "service" && ready) edges.push([id, node])
    }
  }
  return edges
}

export const LEVEL_NAME: Record<Level, string> = {
  cluster: "集群",
  node1: "node-1",
  node2: "node-2",
  pod: "Pod web-…-x2kqp",
  mesh: "服务网格 · Sidecar 模式",
  ambient: "服务网格 · Ambient 模式",
  admission: "API Server 内部",
  falco: "node-2 上的 Falco",
  gpu: "node-2 上的 GPU",
  vault: "Pod web-…-x2kqp 中的 Vault 代理",
  argocd: "node-1 上的 Argo CD",
  certmanager: "node-1 上的 cert-manager",
  prom: "node-1 上的 Prometheus",
  initpod: "node-2 上依次启动的容器",
  streams: "node-2 与 kubectl 之间的数据流",
}

/** The chain of levels above and including this one, for the breadcrumb. */
export const levelPath = (level: Level): Level[] =>
  level === "cluster" ? ["cluster"] : level === "pod" ? ["cluster", "node2", "pod"] : ["cluster", level]

export type Box = [x: number, y: number, w: number, h: number]

/** The smallest world box that shows these actors, padded and kept at the stage's aspect ratio. */
export function frame(ids: ActorId[], minWidth = 520, also: Point[] = [], caption = true): Box {
  const actors = ids.map(actorById).filter((a): a is Actor => !!a)
  if (!actors.length) return [0, 0, WORLD.width, WORLD.height]
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of also) {
    ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
  }
  for (const a of actors) {
    x0 = Math.min(x0, a.pos[0] + a.box[0])
    y0 = Math.min(y0, a.pos[1] + a.box[1])
    x1 = Math.max(x1, a.pos[0] + a.box[2])
    y1 = Math.max(y1, a.pos[1] + a.box[3])
  }
  const pad = 48
  // room under the actors for the caption bar that sits over the bottom of the stage, when there is one
  y1 += caption ? 70 : 24
  let w = Math.max(x1 - x0 + pad * 2, minWidth)
  let h = y1 - y0 + pad * 2
  const ratio = WORLD.width / WORLD.height
  if (w / h > ratio) h = w / ratio
  else w = h * ratio
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  return [cx - w / 2, cy - h / 2, w, h]
}
