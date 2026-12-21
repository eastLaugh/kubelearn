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
    about: "由 LoadBalancer 类型的 Service 申请的云负载均衡器。这里它把流量转发到健康节点的 NodePort。",
    label: below(50), box: [-80, -55, 80, 90], art: memo(loadBalancer(S)),
  },
  {
    id: "you", level: "cluster", g: [0, 50], foot: [23, 28], name: "你的电脑 · kubectl", sub: "192.168.1.10",
    about: "kubectl 使用 kubeconfig 中的地址和凭证，与集群的 API 服务器通信。",
    label: below(46), box: [-80, -75, 80, 85], art: memo(laptop(S)),
  },
  {
    id: "sched", level: "cluster", g: [-28, 0], foot: [20, 20], name: "调度器", sub: "10.0.0.10:10259",
    about: "通过 API 服务器监听未分配节点的 Pod，为每个 Pod 选择合适的节点并写回结果。",
    label: below(38), box: [-80, -50, 60, 70], art: memo(scheduler(S)),
  },
  {
    id: "kcm", level: "cluster", g: [-28, -24], foot: [20, 20], name: "控制器管理器", sub: "10.0.0.10:10257",
    about: "运行 Deployment、ReplicaSet、Job 和节点生命周期等内置控制器。各控制器监听 API 服务器，逐步让实际状态符合期望状态。",
    label: [0, -62, "middle"], box: [-90, -85, 90, 40], art: memo(controllerManager(S)),
  },
  {
    id: "etcd", level: "cluster", g: [0, -24], foot: [21, 21], name: "etcd", sub: "10.0.0.10:2379",
    about: "保存集群状态的键值数据库。图中只有 API 服务器直接读写 etcd。",
    label: [34, -14, "start"], box: [-40, -60, 160, 30], art: memo(etcd(S)),
  },
  {
    id: "api", level: "cluster", g: [0, 0], foot: [23, 23], name: "API 服务器", sub: "10.0.0.10:6443",
    about: "集群的访问入口。其他组件通过它读写集群状态，由它与 etcd 通信。",
    label: below(48), box: [-80, -70, 80, 80], art: memo(apiServer(S)),
  },
  {
    id: "node1", level: "cluster", g: [36, 10], foot: [37, 37], name: "node-1", sub: "10.0.1.11 · Pods 10.244.1.0/24", opens: "node1",
    about: "运行 Pod 的工作节点。点击查看内部结构。",
    label: below(58), box: [-90, -60, 90, 95], art: (slots) => workerNode(S, slots),
  },
  {
    id: "node2", level: "cluster", g: [36, -26], foot: [37, 37], name: "node-2", sub: "10.0.1.12 · Pods 10.244.2.0/24", opens: "node2",
    about: "运行 Pod 的工作节点。点击查看内部结构。",
    label: [76, -2, "start"], box: [-90, -60, 250, 60], art: (slots) => workerNode(S, slots),
  },
  {
    id: "node3", level: "cluster", g: [36, -62], foot: [37, 37], name: "node-3", sub: "10.0.1.13 · Pods 10.244.3.0/24", joins: true,
    about: "A worker node that joins the cluster during the lesson: a new machine, with nothing on it at first.",
    label: [76, -2, "start"], box: [-90, -60, 250, 60], art: (slots) => workerNode(S, slots),
  },
  {
    id: "rabbitmq", level: "cluster", g: [84, -8], foot: [18, 18], name: "RabbitMQ", sub: "queue jobs · :5671",
    about: "A message broker outside the cluster. Producers publish jobs to the queue jobs; workers take them off one at a time.",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.85, "MQ")),
  },
  {
    id: "vault", level: "cluster", g: [84, -8], foot: [18, 18], name: "Vault", sub: "vault.kubelearn.internal:8200",
    about: "A secrets server outside the cluster. It gives out secrets only to a token it issued itself, and only for paths that token's policies allow.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "VLT")),
  },
  {
    id: "git", level: "cluster", g: [84, -8], foot: [18, 18], name: "GitHub", sub: "kubelearn/demo-config",
    about: "存放应用清单的 Git 仓库，位于集群外。Argo CD 以这里的配置为准，将变更同步到集群。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GIT")),
  },
  {
    id: "letsencrypt", level: "cluster", g: [96, -40], foot: [18, 18], name: "Let's Encrypt", sub: "acme-v02.api.letsencrypt.org",
    about: "A public certificate authority that speaks ACME. It signs a certificate for a name only after it has seen proof that whoever asks controls that name.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "ACME")),
  },
  {
    id: "registry", level: "cluster", g: [84, -8], foot: [18, 18], name: "Registry", sub: "registry.example.com",
    about: "The container registry outside the cluster. It holds each image under its digest, the tags that point at digests, and cosign's signatures beside them.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OCI")),
  },
  {
    id: "ci", level: "cluster", g: [84, 34], foot: [18, 18], name: "GitHub Actions", sub: "shop/web · release.yml",
    about: "The release pipeline. It builds the image, pushes it, and signs its digest with cosign. It is the only thing that should be able to make a signature the cluster accepts.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "CI")),
  },
  {
    id: "sigstore", level: "cluster", g: [120, 34], foot: [18, 18], name: "Sigstore", sub: "Fulcio · Rekor",
    about: "A public signing service. Rekor is an append-only log of signatures that anyone can search; Fulcio issues short-lived certificates to CI jobs that prove who they are.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "SIG")),
  },
  {
    id: "charts", level: "cluster", g: [-40, 50], foot: [18, 18], name: "Chart 仓库", sub: "registry.example.com · OCI",
    about: "这种 OCI 仓库也能存放容器镜像。这里存放 Helm Chart，每个版本都是包含模板和默认值的 tar.gz 压缩包。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OCI")),
  },
  {
    id: "oidc", level: "cluster", g: [78, -70], foot: [18, 18], name: "OIDC issuer", sub: "kubelearn-oidc.s3…amazonaws.com",
    about: "Where the cluster publishes its token issuer's discovery document and public keys, so anyone can check a ServiceAccount token's signature without asking the cluster.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "OIDC")),
  },
  {
    id: "sts", level: "cluster", g: [96, -28], foot: [18, 18], name: "AWS STS", sub: "sts.eu-west-1.amazonaws.com",
    about: "AWS Security Token Service. It exchanges a trusted identity token for temporary AWS credentials for a role.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "STS")),
  },
  {
    id: "s3", level: "cluster", g: [96, 8], foot: [18, 18], name: "S3", sub: "bucket kubelearn-uploads",
    about: "The bucket the uploader app writes to. It accepts requests signed with credentials for a role that may write there.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "S3")),
  },
  {
    id: "cloud", level: "cluster", g: [84, -62], foot: [18, 18], name: "Cloud API", sub: "AWS · eu-west-1",
    about: "The cloud provider's API: Auto Scaling groups and EC2. It makes and removes the machines; it knows nothing about Pods.",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.85, "AWS")),
  },
  {
    id: "gke", level: "cluster", g: [-40, 50], foot: [18, 18], name: "GKE API", sub: "container.googleapis.com",
    about: "Google Kubernetes Engine's own API, outside the cluster. It creates and runs the control plane in a project Google owns, and asks Compute Engine for the nodes.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GKE")),
  },
  {
    id: "gce", level: "cluster", g: [84, -62], foot: [18, 18], name: "Compute Engine", sub: "compute.googleapis.com",
    about: "Google Cloud's API for VMs, instance groups, load balancers and firewall rules. Every node is one of its VMs; it knows nothing about Pods.",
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
      id: id("api"), level: L, g: [-90, -44], foot: [14, 14], name: "API 服务器", sub: "10.0.0.10:6443",
      about: "节点与控制平面的通信入口。kubelet 通过它监听分配给本节点的 Pod，并上报运行状态。",
      label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
    },
    {
      id: id("kubelet"), level: L, g: [-24, -44], foot: [21, 16], name: "kubelet", sub: "节点代理",
      about: "每个工作节点都运行 kubelet。它监听分配给本节点的 Pod，并调用容器运行时启动容器。",
      label: below(36), box: [-70, -50, 70, 60], art: memo(chip(S, 9, 7, 3, "kubelet")),
    },
    {
      id: id("containerd"), level: L, g: [16, -44], foot: [25, 16], name: "containerd", sub: "容器运行时 · CRI",
      about: "kubelet 通过 CRI 的 gRPC 接口请求 containerd 拉取镜像、启动容器。containerd 调用 CNI 插件配置网络。",
      label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
    },
    {
      id: id("eth0"), level: L, g: [-60, 8], foot: [14, 12], name: "eth0", sub: `${n.ip} · 节点网卡`,
      about: "节点的网卡。这个示例中，从节点外部发来的包都从这里进入。",
      label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
    },
    {
      id: id("iptables"), level: L, g: [-24, 8], foot: [21, 14], name: "iptables", sub: "由 kube-proxy 写入规则",
      about: "kube-proxy 预先写好 Linux 网络规则。内核按规则处理数据包，把服务地址改写为后端 Pod 的地址。",
      label: below(34), box: [-80, -45, 80, 60], art: memo(chip(S, 9, 6, 2.2, "iptables")),
    },
    {
      id: id("flannel"), level: L, g: [-24, 48], foot: [21, 14], name: "flannel.1", sub: `VXLAN 设备 · ${n.flannelIp}`,
      about: "flannel 创建的虚拟网络设备。跨节点发送时，它把数据包封装进 UDP 包，收到包时再解封装。",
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
      about: "同一节点上的另一个 Pod，也接入这座网桥。",
      label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
    },
  ]
}

const POD: Def[] = [
  {
    id: "p.veth", level: "pod", g: [-44, 24], foot: [16, 12], name: "veth3b1c", sub: "节点端 · 接入 cni0",
    about: "一对虚拟网络接口中的一端，接在节点的网桥上。另一端是 Pod 中的 eth0。",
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
    id: "m.istiod", level: "mesh", g: [0, -54], foot: [23, 18], name: "istiod", sub: "the control plane · :15012",
    about: "Istio's control plane. It adds the proxies to new Pods, signs their certificates and pushes their configuration. Requests between apps never pass through it.",
    label: [52, -12, "start"], box: [-60, -60, 220, 40], art: memo(chip(S, 10, 8, 5, "istiod")),
  },
  {
    id: "m.web", level: "mesh", g: [-60, 16], foot: [18, 16], name: "web", sub: "the app",
    about: "The web container. It makes a plain HTTP call to api and knows nothing about the mesh.",
    label: below(34), box: [-60, -55, 60, 60], art: memo(chip(S, 8, 7, 5, "web", "hot")),
  },
  {
    id: "m.wipt", level: "mesh", g: [-60, -16], foot: [18, 14], name: "iptables", sub: "in the Pod's namespace",
    about: "Rules in the Pod's own network namespace. They send every TCP connection the app opens to the proxy instead.",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "iptables")),
  },
  {
    id: "m.wproxy", level: "mesh", g: [-24, -16], foot: [23, 16], name: "istio-proxy", sub: "Envoy · out :15001",
    about: "The sidecar: an Envoy proxy in the same Pod as web. It decides where each call goes and encrypts it.",
    label: [0, -60, "middle"], box: [-70, -85, 70, 30], art: memo(chip(S, 10, 7, 4, "istio-proxy")),
  },
  {
    id: "m.weth0", level: "mesh", g: [-24, 16], foot: [14, 12], name: "eth0", sub: "10.244.1.40",
    about: "The web Pod's network interface. Only encrypted traffic leaves through it.",
    label: below(30), box: [-60, -35, 60, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
  },
  {
    id: "m.aeth0", level: "mesh", g: [24, 16], foot: [14, 12], name: "eth0", sub: "10.244.2.40",
    about: "The api Pod's network interface.",
    label: below(30), box: [-60, -35, 60, 55], art: memo(chip(S, 6, 5, 1.6, "eth0")),
  },
  {
    id: "m.aipt", level: "mesh", g: [24, -16], foot: [18, 14], name: "iptables", sub: "in the Pod's namespace",
    about: "Rules in the Pod's own network namespace. They send every TCP connection that arrives to the proxy instead.",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "iptables")),
  },
  {
    id: "m.aproxy", level: "mesh", g: [60, -16], foot: [23, 16], name: "istio-proxy", sub: "Envoy · in :15006",
    about: "The sidecar in the api Pod. It checks who is calling and whether they may, then hands the request to api.",
    label: [0, -60, "middle"], box: [-70, -85, 70, 30], art: memo(chip(S, 10, 7, 4, "istio-proxy")),
  },
  {
    id: "m.api", level: "mesh", g: [60, 16], foot: [18, 16], name: "api", sub: "the app · :8080",
    about: "The api container. It gets a plain HTTP request from its own proxy.",
    label: below(34), box: [-60, -55, 60, 60], art: memo(chip(S, 8, 7, 5, "api", "hot")),
  },
  {
    id: "m.busybox", level: "mesh", g: [-44, 54], foot: [18, 18], name: "busybox-…-c4t2m", sub: "10.244.1.30",
    about: "A Pod that has no business calling api.",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
  {
    id: "m.v1b", level: "mesh", g: [20, 54], foot: [18, 18], name: "api-v1-…-m9x2t", sub: "10.244.1.42",
    about: "Another api Pod, the same version, with a sidecar of its own.",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
  {
    id: "m.v2", level: "mesh", g: [62, 54], foot: [18, 18], name: "api-v2-…-q7zr5", sub: "10.244.2.43",
    about: "The new version of api, with a sidecar of its own.",
    label: below(40), box: [-80, -60, 80, 70], art: memo(pod(S * 0.75)),
  },
]

/** The same two Pods in ambient mode: no sidecars, one ztunnel per node and an optional waypoint. */
const AMBIENT: Def[] = [
  {
    id: "a.cni", level: "ambient", g: [-54, -22], foot: [18, 14], name: "istio-cni", sub: "one per node",
    about: "A DaemonSet that sets up the redirect inside each Pod's network namespace, from the node.",
    label: [0, -48, "middle"], box: [-70, -75, 70, 30], art: memo(chip(S, 8, 6, 2.2, "istio-cni")),
  },
  {
    id: "a.web", level: "ambient", g: [-54, 10], foot: [20, 20], name: "web-…-mv5tz", sub: "one container",
    about: "The web Pod, with nothing added to it.",
    label: below(44), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
  {
    id: "a.zt1", level: "ambient", g: [-22, 10], foot: [20, 16], name: "ztunnel", sub: "one per node",
    about: "A small proxy shared by every Pod on the node. It does encryption, identity and connection-level rules, and doesn't read HTTP.",
    label: below(38), box: [-70, -50, 70, 65], art: memo(chip(S, 9, 7, 3, "ztunnel", "hot")),
  },
  {
    id: "a.waypoint", level: "ambient", g: [0, -44], foot: [23, 16], name: "waypoint", sub: "Envoy · optional",
    about: "An Envoy proxy that runs as its own Deployment. Add one for a Service or a namespace that needs HTTP routing, retries or rules.",
    label: [0, -60, "middle"], box: [-80, -85, 80, 30], art: memo(chip(S, 10, 7, 4, "waypoint")),
  },
  {
    id: "a.zt2", level: "ambient", g: [22, 10], foot: [20, 16], name: "ztunnel", sub: "one per node",
    about: "The proxy of the node api runs on. It ends the encrypted tunnel and hands the bytes to api.",
    label: below(38), box: [-70, -50, 70, 65], art: memo(chip(S, 9, 7, 3, "ztunnel", "hot")),
  },
  {
    id: "a.api", level: "ambient", g: [54, 10], foot: [20, 20], name: "api-v1-…-d4k8w", sub: "one container",
    about: "The api Pod, with nothing added to it.",
    label: below(44), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
]

/** A write's way through the API server, and the admission webhook it can stop at. */
const ADMISSION: Def[] = [
  {
    id: "g.client", level: "admission", g: [-116, 14], foot: [18, 22], name: "You · kubectl", sub: "or any other client",
    about: "Whoever sends the request: kubectl, a controller, a CI job. They all take the same road.",
    label: below(40), box: [-70, -60, 70, 70], art: memo(laptop(S * 0.8)),
  },
  {
    id: "g.authn", level: "admission", g: [-60, 14], foot: [18, 16], name: "Authentication", sub: "who is it?",
    about: "Works out who sent the request, from a certificate or a token.",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "authn")),
  },
  {
    id: "g.authz", level: "admission", g: [-32, 14], foot: [18, 16], name: "Authorization", sub: "may they?",
    about: "Asks RBAC whether this user may do this verb on this resource. It doesn't look inside the object.",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "authz")),
  },
  {
    id: "g.mutate", level: "admission", g: [-4, 14], foot: [18, 16], name: "Mutating", sub: "change it?",
    about: "Mutating admission. Calls everything registered to change this kind of object, and applies the patches that come back.",
    label: below(34), box: [-70, -45, 70, 60], art: memo(chip(S, 8, 7, 4, "mutate", "hot")),
  },
  {
    id: "g.schema", level: "admission", g: [24, 14], foot: [18, 16], name: "Schema", sub: "is it legal?",
    about: "Checks the fields against the resource's definition: types, required values, ranges.",
    label: below(34), box: [-60, -45, 60, 60], art: memo(chip(S, 8, 7, 3, "schema")),
  },
  {
    id: "g.validate", level: "admission", g: [52, 14], foot: [18, 16], name: "Validating", sub: "accept it?",
    about: "Validating admission. Calls everything registered to check this kind of object. It can only say yes or no, and one no is enough.",
    label: below(34), box: [-70, -45, 70, 60], art: memo(chip(S, 8, 7, 4, "validate", "hot")),
  },
  {
    id: "g.etcd", level: "admission", g: [92, 14], foot: [18, 18], name: "etcd", sub: "saved",
    about: "The cluster's database. Until an object is here, no controller knows about it.",
    label: below(36), box: [-60, -50, 60, 60], art: memo(etcd(S * 0.85)),
  },
  {
    id: "g.kyverno", level: "admission", g: [16, -30], optional: true, foot: [23, 18], name: "Admission controller", sub: "HTTPS :9443",
    about: "Kyverno's webhook server. The API server sends it an object and waits for an answer.",
    label: [0, -56, "middle"], box: [-80, -80, 80, 40], art: memo(chip(S, 10, 8, 4, "webhook")),
  },
  {
    id: "g.engine", level: "admission", g: [52, -30], optional: true, foot: [20, 16], name: "CEL engine", sub: "your policies",
    about: "Runs the expressions in your policies, compiled ahead of time, on the object it's given.",
    label: [0, -50, "middle"], box: [-70, -75, 70, 40], art: memo(chip(S, 9, 7, 3, "CEL")),
  },
  {
    id: "g.registry", level: "admission", g: [92, -30], optional: true, foot: [18, 18], name: "Registry", sub: "registry.example.com",
    about: "The image registry, outside the cluster. Kyverno asks it which digest a tag points to, and fetches the signatures stored under that digest.",
    label: below(38), box: [-80, -60, 80, 70], art: memo(rack(S * 0.7, "OCI")),
  },
]

/** node-2 as Falco watches it: a Pod and the kernel under it, Falco's parts, and where its alerts go. */
const FALCO: Def[] = [
  {
    id: "f.web", level: "falco", g: [-88, -28], foot: [20, 20], name: "web-…-x2kqp", sub: "10.244.2.17",
    about: "An ordinary web Pod. Its processes run on the node's kernel, so every program they start goes through that kernel.",
    label: [-38, -8, "end"], box: [-140, -65, 60, 45], art: memo(pod(S * 0.85)),
  },
  {
    id: "f.containerd", level: "falco", g: [-44, -28], foot: [21, 14], name: "containerd", sub: "container runtime",
    about: "The container runtime. Falco asks it which image and which Pod a container ID belongs to.",
    label: [0, -42, "middle"], box: [-80, -70, 80, 30], art: memo(chip(S, 9, 6, 2.6, "containerd")),
  },
  {
    id: "f.sys", level: "falco", g: [-88, 40], foot: [21, 14], name: "Tracepoints", sub: "hooks to attach to",
    about: "Places in the Linux kernel made for tools to attach to. One of them, sched_process_exec, fires each time a process has started a program.",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2, "tracepoint")),
  },
  {
    id: "f.probe", level: "falco", g: [-44, 40], foot: [21, 14], name: "eBPF probe", sub: "Falco's own code",
    about: "Small programs Falco loaded into the kernel. They copy the details of an event and never change or stop it.",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2.6, "eBPF probe", "hot")),
  },
  {
    id: "f.ring", level: "falco", g: [0, 40], foot: [21, 14], name: "Ring buffers", sub: "8 MB per 2 CPUs",
    about: "Memory shared between the kernel and Falco. The probe writes events at one end and Falco reads them at the other.",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2, "ring buffer")),
  },
  {
    id: "f.libs", level: "falco", g: [0, 4], foot: [18, 14], name: "libs", sub: "process table",
    about: "libscap and libsinsp. They read raw events and keep a table of the node's processes, so each event comes with its parent, user and terminal.",
    label: below(32), box: [-70, -40, 70, 55], art: memo(chip(S, 8, 6, 2.6, "libs")),
  },
  {
    id: "f.meta", level: "falco", g: [0, -28], foot: [18, 14], name: "container plugin", sub: "container ID → Pod",
    about: "A Falco plugin that keeps a cache of the node's containers: name, image, Pod and namespace.",
    label: [0, -42, "middle"], box: [-70, -70, 70, 30], art: memo(chip(S, 8, 6, 2.6, "plugin")),
  },
  {
    id: "f.rules", level: "falco", g: [40, 4], foot: [21, 16], name: "Rule engine", sub: "25 default rules",
    about: "Compares each event with the conditions of the loaded rules. A match becomes an alert.",
    label: [36, 0, "start"], box: [-40, -45, 170, 40], art: memo(chip(S, 9, 7, 4, "rules", "hot")),
  },
  {
    id: "f.out", level: "falco", g: [40, -28], foot: [18, 14], name: "Outputs", sub: "stdout · syslog · HTTP",
    about: "Where alerts leave Falco. Each one goes to every output that is turned on.",
    label: [0, -42, "middle"], box: [-70, -70, 70, 30], art: memo(chip(S, 8, 6, 2.6, "outputs")),
  },
  {
    id: "f.sidekick", level: "falco", g: [92, -28], foot: [23, 16], name: "Falcosidekick", sub: "Service :2801",
    about: "A small Deployment that receives every node's alerts and forwards them to chat, paging, storage or a response engine, each with its own minimum priority.",
    label: below(36), box: [-80, -45, 80, 60], art: memo(chip(S, 10, 7, 4, "sidekick", "hot")),
  },
  {
    id: "f.slack", level: "falco", g: [132, -28], foot: [18, 14], name: "Slack", sub: "hooks.slack.com",
    about: "Where people see the alert. It could be PagerDuty, Alertmanager, Loki or an email just as well.",
    label: below(32), box: [-70, -40, 70, 55], art: memo(chip(S, 8, 6, 2.6, "Slack")),
  },
  {
    id: "f.talon", level: "falco", g: [92, 14], foot: [18, 14], name: "Falco Talon", sub: "response engine · :2803",
    about: "Matches alerts with actions, such as labeling a Pod, cutting its network or deleting it. Falco itself never acts.",
    label: below(32), box: [-80, -40, 80, 55], art: memo(chip(S, 8, 6, 2.6, "Talon")),
  },
]

/** node-2 with its GPU: the kubelet and the device plugin it talks to, the runtime, and the card under the driver. */
const GPU: Def[] = [
  {
    id: "gp.api", level: "gpu", g: [-90, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443",
    about: "The way out to the control plane. The kubelet reports the node's GPUs to it and watches it for Pods.",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "gp.kubelet", level: "gpu", g: [-30, -44], foot: [21, 16], name: "kubelet", sub: "device manager · kubelet.sock",
    about: "The node agent. Its device manager serves the Registration socket, keeps the list of devices each plugin reports, and picks a device for each container that asks for one.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet")),
  },
  {
    id: "gp.containerd", level: "gpu", g: [16, -44], foot: [25, 16], name: "containerd", sub: "CRI · reads CDI specs",
    about: "The container runtime. Given a CDI device name, it looks the name up in the spec files and adds what they list to the container.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "gp.llm", level: "gpu", g: [56, -10], foot: [20, 20], name: "llm", sub: "nvidia.com/gpu: 1",
    about: "A Pod that asked for one GPU. Its container sees /dev/nvidia0 and the driver's libraries, and nothing else of the node's hardware.",
    label: below(46), box: [-80, -65, 80, 75], art: memo(pod(S * 0.85)),
  },
  {
    id: "gp.registry", level: "gpu", g: [16, -92], foot: [18, 18], name: "Registry", sub: "docker.io/vllm/vllm-openai", optional: true,
    about: "The container registry the image comes from. containerd downloads every layer the node doesn't have yet.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.75, "OCI")),
  },
  {
    id: "gp.hf", level: "gpu", g: [102, -44], foot: [18, 18], name: "Hugging Face", sub: "huggingface.co", optional: true,
    about: "Where the model's weights are published. vLLM downloads them on start unless they are already in its cache directory.",
    label: below(42), box: [-80, -60, 80, 80], art: memo(rack(S * 0.75, "HF")),
  },
  {
    id: "gp.cache", level: "gpu", g: [102, -10], foot: [16, 12], name: "model-cache", sub: "PVC · /root/.cache/huggingface", optional: true,
    about: "A PersistentVolumeClaim mounted where vLLM keeps downloaded weights. Once filled, a restarted Pod reads the weights from here instead of the internet.",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 5, 1.6, "cache")),
  },
  {
    id: "gp.plugin", level: "gpu", g: [-30, 6], foot: [21, 16], name: "nvidia-device-plugin", sub: "a Pod · gRPC on its own socket",
    about: "NVIDIA's device plugin, one Pod per GPU node. It finds the GPUs through the driver, reports them to the kubelet and says how to hand one to a container.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 4, "plugin", "hot")),
  },
  {
    id: "gp.cdi", level: "gpu", g: [16, 6], foot: [16, 12], name: "CDI spec", sub: "/var/run/cdi/*.json",
    about: "A Container Device Interface file: for each device name, the device nodes, libraries and environment a container needs to use it.",
    label: below(30), box: [-80, -40, 80, 55], art: memo(chip(S, 7, 5, 1.6, "CDI")),
  },
  {
    id: "gp.driver", level: "gpu", g: [-30, 38], foot: [21, 14], name: "NVIDIA driver", sub: "kernel modules · 580.95",
    about: "The kernel modules nvidia, nvidia-uvm and nvidia-modeset, and the user-space libraries that go with them. Nothing can use the GPU without them.",
    label: below(34), box: [-80, -40, 80, 60], art: memo(chip(S, 9, 6, 2.2, "nvidia.ko")),
  },
  {
    id: "gp.gpu", level: "gpu", g: [16, 38], foot: [25, 16], name: "NVIDIA L4", sub: "/dev/nvidia0 · 24 GB",
    about: "The GPU itself, a PCIe card. Linux shows it as the device file /dev/nvidia0 once the driver is loaded.",
    label: below(36), box: [-80, -45, 80, 60], art: memo(chip(S, 11, 7, 2, "L4", "hot")),
  },
]

/** A Pod with Vault's agent injected: the init container and the sidecar around the app, the token they log in with,
 *  the file they render into, and the two servers they talk to. */
const VAULT: Def[] = [
  {
    id: "v.api", level: "vault", g: [-110, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443 · TokenReview",
    about: "The cluster's API server. Vault asks it whether the token the agent presented is genuine, the same way it would answer kubectl auth can-i.",
    label: below(36), box: [-90, -60, 90, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "v.token", level: "vault", g: [-48, -44], foot: [19, 13], name: "serviceaccount/token", sub: "the JWT every Pod gets",
    about: "The token the kubelet mounted for the Pod's ServiceAccount, web. It is the same token the app would use to call the API server. Here it is the proof of who the Pod is.",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 6, 2.2, "token")),
  },
  {
    id: "v.init", level: "vault", g: [0, -44], foot: [23, 16], name: "vault-agent-init", sub: "init container · exits when done",
    about: "The injector's init container. It logs in, fetches the secret, writes the file and exits. The app container does not start until it has.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "init", "hot")),
  },
  {
    id: "v.vault", level: "vault", g: [52, -44], foot: [18, 18], name: "Vault", sub: "vault.kubelearn.internal:8200",
    about: "The secrets server. It checks the token the agent presents against the cluster, then hands out a token of its own, good for one hour and for one path.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "VLT")),
  },
  {
    id: "v.web", level: "vault", g: [-72, -4], foot: [21, 16], name: "web", sub: "your app · reads a file",
    about: "Your container. It reads /vault/secrets/db-config like any file. It holds no Vault token, and nothing in its code knows that Vault exists.",
    label: [0, -52, "middle"], box: [-70, -70, 70, 40], art: memo(chip(S, 9, 7, 5, "web", "hot")),
  },
  {
    id: "v.file", level: "vault", g: [-24, -4], foot: [19, 13], name: "db-config", sub: "/vault/secrets · in memory",
    about: "The rendered secret, in a volume that lives only in this Pod's memory. Every container in the Pod can mount it. Nothing reaches a disk, or etcd.",
    label: below(30), box: [-90, -40, 90, 55], art: memo(chip(S, 8, 6, 2, "file")),
  },
  {
    id: "v.side", level: "vault", g: [24, -4], foot: [23, 16], name: "vault-agent", sub: "sidecar · stays for the Pod's life",
    about: "The sidecar. It logs in on its own, keeps its token alive, and fetches the secret again every five minutes, so the file follows changes made in Vault.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "sidecar")),
  },
]

/** node-1 with Argo CD on it: the three Pods that do the work, the repository they read, and the API server they both serve and deploy to. */
const ARGOCD: Def[] = [
  {
    id: "ac.api", level: "argocd", g: [-96, -44], foot: [14, 14], name: "API 服务器", sub: "10.0.0.10:6443",
    about: "这个 Kubernetes API 服务器既提供 Argo CD 监听的 Application 对象，也接收 Argo CD 提交的资源清单。",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "ac.ctrl", level: "argocd", g: [-44, -44], foot: [23, 16], name: "application-controller", sub: "调谐每个 Application",
    about: "Argo CD 的应用控制器。它逐个读取 Application 的期望状态和集群现状，比较差异，再按策略决定是否同步。",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "controller", "hot")),
  },
  {
    id: "ac.repo", level: "argocd", g: [4, -44], foot: [23, 16], name: "repo-server", sub: "拉取代码并生成清单",
    about: "仓库服务在本地保留 Git 仓库的副本，读取 Application 指定的内容，生成标准的 Kubernetes 清单。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "repo-server")),
  },
  {
    id: "ac.git", level: "argocd", g: [56, -44], foot: [18, 18], name: "GitHub", sub: "kubelearn/demo-config",
    about: "repo-server 从这里拉取代码。main 分支有新提交时，GitHub 通过 Webhook 通知 Argo CD 的 API 服务器。",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "GIT")),
  },
  {
    id: "ac.server", level: "argocd", g: [-24, 4], foot: [23, 16], name: "argocd-server", sub: "网页、命令行和 Webhook",
    about: "这是 Argo CD 自己的 API 服务器，为网页和 argocd 命令提供接口，也接收 GitHub 发来的 Webhook。同步由应用控制器负责。",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "server")),
  },
]

/** node-1 as cert-manager uses it: the controller that drives ACME, the ingress controller that serves
 *  the challenge, the solver Pod that answers it, and the two things outside the node they talk to. */
const CERTMANAGER: Def[] = [
  {
    id: "cm.api", level: "certmanager", g: [-96, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443",
    about: "The cluster's API server. cert-manager keeps every step of its work here as an object: Certificate, CertificateRequest, Order, Challenge.",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "cm.ctrl", level: "certmanager", g: [-44, -44], foot: [23, 16], name: "cert-manager", sub: "controller · namespace cert-manager",
    about: "cert-manager's controller. It watches Certificates, and for an ACME issuer it is the ACME client: it signs every request to Let's Encrypt with the account key.",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "cert-manager", "hot")),
  },
  {
    id: "cm.le", level: "certmanager", g: [56, -56], foot: [18, 18], name: "Let's Encrypt", sub: "acme-v02.api.letsencrypt.org",
    about: "The certificate authority, outside the cluster. It hands out a token, fetches it back over plain HTTP from the name being certified, and signs only if the answer is right.",
    label: below(42), box: [-90, -60, 90, 80], art: memo(rack(S * 0.85, "ACME")),
  },
  {
    id: "cm.lb", level: "certmanager", g: [56, 4], foot: [22, 22], name: "Load balancer", sub: "203.0.113.50 · :80 :443",
    about: "The cloud load balancer in front of ingress-nginx. shop.example.com resolves to it, so anything fetching that name from the internet comes in here.",
    label: below(42), box: [-80, -50, 80, 80], art: memo(loadBalancer(S * 0.78)),
  },
  {
    id: "cm.nginx", level: "certmanager", g: [4, 4], foot: [23, 16], name: "ingress-nginx", sub: "controller · 10.244.1.20",
    about: "The ingress controller. It turns every Ingress into nginx rules, the solver's one-path Ingress included, and serves the certificate from each Ingress's TLS Secret.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 10, 7, 4, "ingress-nginx")),
  },
  {
    id: "cm.solver", level: "certmanager", g: [-44, 4], foot: [21, 16], name: "acme solver", sub: "cm-acme-http-solver-x7k9d · :8089",
    about: "A small Pod cert-manager starts for one challenge. It answers one URL with one string, and is deleted when the challenge is over.",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 9, 7, 3, "solver", "hot")),
  },
]

/** node-1 with the Prometheus stack on it: the operator that writes the config, the sidecar that reloads it,
 *  the server that scrapes and stores, Alertmanager, and one of web's Pods as a target. */
const PROM: Def[] = [
  {
    id: "pr.api", level: "prom", g: [-96, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443",
    about: "The cluster's API server. The operator reads ServiceMonitors from it and writes Prometheus's config back into it; Prometheus watches it to find its targets.",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "pr.op", level: "prom", g: [-44, -44], foot: [23, 16], name: "prometheus-operator", sub: "turns custom resources into config",
    about: "A controller. It watches ServiceMonitors and PrometheusRules and writes the plain Prometheus configuration they add up to into a Secret. It never scrapes anything itself.",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "operator")),
  },
  {
    id: "pr.reload", level: "prom", g: [4, -44], foot: [21, 16], name: "config-reloader", sub: "sidecar in the Prometheus Pod",
    about: "A small container beside Prometheus. It watches the mounted config, unpacks it when it changes, and tells Prometheus to reload.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "reloader")),
  },
  {
    id: "pr.am", level: "prom", g: [56, -44], foot: [21, 16], name: "Alertmanager", sub: "10.244.1.31:9093",
    about: "Receives alerts from Prometheus, groups them, silences what it's told to, and sends notifications. Prometheus decides that something is wrong; Alertmanager decides who hears about it.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "alertmanager")),
  },
  {
    id: "pr.tsdb", level: "prom", g: [-44, 4], foot: [21, 16], name: "TSDB", sub: "/prometheus · a PVC",
    about: "Prometheus's own database on a volume: the newest two hours in memory, with a write-ahead log on disk, and older data in two-hour blocks.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 9, 7, 3, "tsdb")),
  },
  {
    id: "pr.prom", level: "prom", g: [4, 4], foot: [23, 18], name: "prometheus", sub: "10.244.1.30:9090",
    about: "The Prometheus server. It finds targets through the API server, pulls their metrics every 30 seconds, stores them, answers PromQL, and evaluates alert rules.",
    label: below(40), box: [-90, -60, 90, 60], art: memo(chip(S, 10, 8, 5, "prometheus", "hot")),
  },
  {
    id: "pr.web", level: "prom", g: [56, 4], foot: [20, 20], name: "web-…-kq9tw", sub: "10.244.1.12 · /metrics on :8081",
    about: "One of web's three Pods, the one on node-1. Its HTTP library keeps counters in memory and prints them as text whenever someone asks for /metrics.",
    label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
  },
]

/** node-2 as kubectl logs, exec and port-forward reach it: the kubelet's port, the runtime's streaming server,
 *  the log files on disk, and the Pod at the end of every stream. */
const STREAMS: Def[] = [
  {
    id: "sx.api", level: "streams", g: [-96, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443",
    about: "The cluster's API server. kubectl's logs, exec and port-forward requests all end here first; it checks them, then opens a connection of its own to the kubelet.",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "sx.kubelet", level: "streams", g: [-44, -44], foot: [21, 16], name: "kubelet", sub: "10.0.1.12:10250 · HTTPS",
    about: "The node agent, with an HTTPS server of its own on port 10250. It answers log requests from files, and hands exec and port-forward on to the container runtime.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet", "hot")),
  },
  {
    id: "sx.cri", level: "streams", g: [4, -44], foot: [25, 16], name: "containerd", sub: "CRI · streaming server on 127.0.0.1",
    about: "The container runtime. For exec and port-forward it opens a short-lived streaming endpoint on the node's loopback and gives the kubelet its URL. It also writes every container's output to a log file.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "sx.logs", level: "streams", g: [-20, 8], foot: [19, 13], name: "/var/log/pods/…", sub: "one file per container start",
    about: "Where a container's stdout and stderr end up: plain files on node-2's disk, one line per write, each with a timestamp and the stream it came from.",
    label: below(30), box: [-100, -40, 100, 55], art: memo(chip(S, 8, 6, 2, "0.log")),
  },
  {
    id: "sx.web", level: "streams", g: [52, -12], foot: [20, 20], name: "web-…-x2kqp", sub: "10.244.2.17 · web :8080",
    about: "The web Pod. Its container writes logs to stdout, runs whatever exec starts inside its namespaces, and listens on 8080, which port-forward reaches from inside the Pod.",
    label: below(46), box: [-90, -70, 90, 75], art: memo(pod(S * 0.85)),
  },
]

/** node-2 as one Pod starts: the kubelet and containerd above it, its containers in the order they start,
 *  the volume two of them share, and the database the init containers wait for. */
const INITPOD: Def[] = [
  {
    id: "ip.api", level: "initpod", g: [-110, -44], foot: [14, 14], name: "API server", sub: "10.0.0.10:6443",
    about: "The cluster's API server. The kubelet reports each container's state to it, which is what kubectl get pod shows.",
    label: below(36), box: [-70, -60, 70, 60], art: memo(apiServer(S * 0.6)),
  },
  {
    id: "ip.kubelet", level: "initpod", g: [-58, -44], foot: [21, 16], name: "kubelet", sub: "node-2",
    about: "The node agent. It decides what starts when: init containers one by one, each after the last has finished, then sidecars and the app.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "kubelet", "hot")),
  },
  {
    id: "ip.cri", level: "initpod", g: [-6, -44], foot: [25, 16], name: "containerd", sub: "CRI",
    about: "The container runtime. It creates and starts each container when the kubelet asks, and tells the kubelet when one exits.",
    label: below(36), box: [-90, -50, 90, 60], art: memo(chip(S, 11, 7, 3, "containerd")),
  },
  {
    id: "ip.wait", level: "initpod", g: [-72, 2], foot: [21, 16], name: "wait-for-db", sub: "init 1 · runs once",
    about: "The first init container: a loop that tries the database's port until it answers, then exits 0.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "init 1")),
  },
  {
    id: "ip.migrate", level: "initpod", g: [-30, 2], foot: [21, 16], name: "migrate", sub: "init 2 · runs once",
    about: "The second init container: it applies the database schema changes the new version needs, then exits 0.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 3, "init 2")),
  },
  {
    id: "ip.side", level: "initpod", g: [12, 2], foot: [23, 16], name: "log-shipper", sub: "init 3 · sidecar, stays",
    about: "A native sidecar: declared with the init containers, with restartPolicy: Always. It starts before the app and keeps running beside it, reading the app's log files and sending them on.",
    label: below(36), box: [-100, -50, 100, 60], art: memo(chip(S, 10, 7, 4, "sidecar")),
  },
  {
    id: "ip.web", level: "initpod", g: [54, 2], foot: [21, 16], name: "orders", sub: "the app",
    about: "The app itself. It starts only when every init container has finished and the sidecar has started.",
    label: below(36), box: [-80, -50, 80, 60], art: memo(chip(S, 9, 7, 5, "orders", "hot")),
  },
  {
    id: "ip.logs", level: "initpod", g: [33, 32], foot: [19, 13], name: "/var/log/app", sub: "emptyDir · shared",
    about: "A volume that lives as long as the Pod. The app writes its log file here; the sidecar mounts the same volume and reads it.",
    label: below(30), box: [-90, -40, 90, 55], art: memo(chip(S, 8, 6, 2, "logs")),
  },
  {
    id: "ip.db", level: "initpod", g: [-51, 66], foot: [18, 18], name: "Service db", sub: "10.96.40.12:5432 · Postgres",
    about: "The database the app needs, behind a Service. The init containers wait for it and change its schema before the app may start.",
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
  resource("web-hpa", "hpa", "HPA web", "target 60% CPU", "The Horizontal Pod Autoscaler: reads Pod metrics, does one divide, and patches the Deployment's replica count.", [-66, 24]),
  resource("web-app", "application", "Application web", "Synced · Healthy", "Argo CD 的 Application 指定了 Git 仓库和路径、部署目标集群和命名空间，以及同步策略。控制器将比较结果写入它的状态。", [-66, 24]),
  resource("web-deploy", "deployment", "Deployment web", "replicas 3", "你提交的 Deployment 描述了期望的部署状态，由 API 服务器写入 etcd。它直接管理 ReplicaSet，后者再管理 Pod。", [-66, -12]),
  resource("web-rs", "replicaset", "ReplicaSet …d8b4", "3 Pods", "这个 ReplicaSet 对应一个 Pod 模板哈希。控制器统计符合条件的 Pod，多了就删除，少了就创建。", [-66, -54]),
  resource("web-pdb", "pdb", "PDB web-pdb", "minAvailable 2", "A PodDisruptionBudget: how many of web's Pods must stay healthy while someone evicts them on purpose. The API server checks it before every eviction.", [-98, -54]),
  resource("worker-so", "scaledobject", "ScaledObject worker", "0–10 · queue jobs", "A KEDA ScaledObject: which Deployment to scale, between which counts, and on what metric. KEDA turns it into an HPA and does the step to and from zero itself.", [-98, 24]),
  resource("worker-hpa", "hpa", "HPA keda-hpa-worker", "made by KEDA", "An ordinary Horizontal Pod Autoscaler that KEDA created and owns. It scales from 1 upwards on the queue's length.", [-66, 24]),
  resource("worker-deploy", "deployment", "Deployment worker", "replicas 0", "The workers that take jobs off the queue. KEDA and the HPA set its replica count; nobody else does.", [-66, -12]),
  resource("team-deploy", "deployment", "Deployment app", "team-a", "The team's app. Its Pod template is what admission checks, once for every Pod the ReplicaSet creates.", [-66, -12]),
  resource("team-rs", "replicaset", "ReplicaSet app-6d9f…", "team-a", "Creates the Deployment's Pods. When admission refuses one, the error lands here, as a FailedCreate event.", [-66, -54]),
  resource("team-rs2", "replicaset", "ReplicaSet app-58c7…", "team-a", "The ReplicaSet for the fixed Pod template.", [-98, -12]),
  resource("web-rs2", "replicaset", "ReplicaSet …c9f6", "1 Pod", "新模板对应的 ReplicaSet。滚动更新期间，新副本集逐渐扩容，旧副本集逐渐缩容。", [-98, -12]),
  resource("web-rs3", "replicaset", "ReplicaSet …e7a1", "1 Pod", "第三个版本的模板对应第三个 ReplicaSet。新版本未通过检查，上一版的 3 个副本继续提供服务。", [-78, -96]),
  // traffic: in front of the nodes
  // Argo Rollouts: the Rollout that replaces web's Deployment, its canary Service and Ingress, and the analysis that gates it
  resource("web-ro", "rollout", "Rollout web", "canary", "Argo Rollouts 的自定义资源，包含 Pod 模板和金丝雀发布步骤。它的控制器让两个 ReplicaSet 并行运行，逐步切换流量。", [-66, -12]),
  resource("web-at", "analysistemplate", "AnalysisTemplate success-rate", "Prometheus", "金丝雀发布的评估标准，包括向 Prometheus 查询什么、多久查一次、什么结果算通过。", [-4, -68], [0, -52, "middle"]),
  resource("web-ar", "analysisrun", "AnalysisRun", "Running", "Rollout 控制器在分析阶段根据模板创建的一次分析任务。测量结果决定发布继续还是中止。", [28, -68]),
  resource("web-canary-svc", "service", "Service web-canary", "canary", "新版本使用的 Service。Rollout 控制器调整它的选择器，让它选中金丝雀副本集的 Pod。", [36, 112]),
  resource("shop-ing-canary", "ingress", "Ingress web-shop-canary", "weight 0", "Rollout 控制器复制 Ingress shop 并加上 ingress-nginx 的金丝雀注解。权重决定请求转发到 web-canary 的概率。", [4, 112]),
  resource("web-svc", "service", "Service web", "10.96.120.15:80", "Service 提供稳定的虚拟 IP 和 DNS 名称。相应的 EndpointSlice 记录后端 Pod 的地址和就绪状态。", [44, 56]),
  resource("shop-ing", "ingress", "Ingress shop", "shop.example.com", "七层路由规则，把域名和路径映射到 Service。负载均衡器后面的 Ingress 控制器负责执行规则。", [44, 84]),
  // everything else: a row behind node-2, one lesson at a time
  resource("gpu-plugin-ds", "daemonset", "nvidia-device-plugin", "DaemonSet · gpu-operator", "Runs the device plugin on every node labelled as having an NVIDIA GPU, and on no other node.", [28, -68]),
  resource("falco-ds", "daemonset", "DaemonSet falco", "ns falco", "Runs one Falco Pod on every node it may run on, and adds one when a node joins.", [28, -68]),
  resource("db-sts", "statefulset", "StatefulSet db", "replicas 3", "Like a Deployment, but with stable identities: db-0, db-1, db-2 start one at a time and keep their volumes.", [28, -68]),
  resource("uploads-pvc", "pvc", "PVC uploads", "10Gi · fast-nvme", "A PersistentVolumeClaim: the app's ask for storage. The provisioner fulfils it with a volume that outlives the Pod.", [28, -68]),
  resource("uploads-pv", "pv", "PV pvc-3f8a91c2…", "10 Gi · nvme", "The PersistentVolume the driver carved out for the claim: a real disk, attachable to one node at a time.", [60, -68], [0, -52, "middle"]),
  resource("app-cm", "configmap", "ConfigMap app-config", "rev 2", "ConfigMap 以键值对的形式保存配置。Pod 可以通过挂载文件或环境变量读取这些配置。", [28, -68]),
  resource("app-secret", "secret", "Secret api-key", "base64", "Sensitive bytes in the API, delivered to Pods only through mounted or env sources.", [60, -68], [0, -52, "middle"]),
  resource("backup-cj", "cronjob", "CronJob backup", "0 2 * * *", "A schedule in the API. At each tick its controller creates a Job object.", [28, -68]),
  resource("backup-job", "job", "Job backup-28471", "completions 1/1", "Job 负责运行 Pod，直到成功完成指定次数。遇到失败时，重试次数受 backoffLimit 限制。", [60, -68], [0, -52, "middle"]),
  resource("kyv-vpol", "policy", "disallow-latest-tag", "ValidatingPolicy", "A ValidatingPolicy: an expression that must be true for every Pod, and for everything that makes Pods.", [28, -68]),
  resource("kyv-mpol", "policy", "default-seccomp", "MutatingPolicy", "A MutatingPolicy: sets the seccomp profile on Pods on their way in.", [60, -68], [0, -52, "middle"]),
  resource("kyv-gpol", "policy", "default-deny", "GeneratingPolicy", "A GeneratingPolicy: puts a NetworkPolicy in every new namespace.", [-4, -68], [0, -52, "middle"]),
  resource("sig-ivpol", "policy", "signed-images", "ImageValidatingPolicy", "An ImageValidatingPolicy: which images must be signed, and whose signature counts. Kyverno checks it for every Pod, and everything that makes Pods.", [28, -68]),
  resource("kyv-report", "policyreport", "PolicyReport tools", "results", "What the policies say about one object as it is now. Kyverno writes it; you read it with kubectl.", [28, -100], [0, -52, "middle"]),
  resource("kyv-netpol", "networkpolicy", "NetworkPolicy", "team-a/default-deny", "Created by Kyverno, not by you: blocks incoming traffic to every Pod in team-a until something allows it.", [-4, -100], [0, -52, "middle"]),
  resource("node3-csr", "csr", "CSR csr-7bq4z", "node-3's client certificate", "A CertificateSigningRequest: the kubelet's public key and the name it wants, waiting for a controller to approve and sign it.", [-4, -68], [0, -52, "middle"]),
  resource("team-quota", "resourcequota", "ResourceQuota team-a", "pods 0/5", "Hard limits on what the namespace may use in total: CPU and memory requests, and the number of Pods. Checked when each Pod is created.", [28, -68]),
  resource("team-limits", "limitrange", "LimitRange defaults", "100m / 128Mi", "Default requests and limits for containers that don't set their own, filled in when each Pod is created.", [-4, -68], [0, -52, "middle"]),
  resource("nightly-job", "job", "Job nightly-report", "made by CronJob", "A Job stamped from a CronJob template on one schedule tick. Its name carries the tick's epoch-minutes.", [28, -100]),
  // a namespace being deleted, and the custom resource that holds it up
  resource("ns-preview", "namespace", "Namespace preview-42", "Terminating", "A namespace: a name that every namespaced object in it carries. Deleting one deletes everything in it first, and it stays, Terminating, until that is done.", [28, -100], [0, -52, "middle"]),
  resource("preview-db", "database", "Database preview-db", "db.example.com/v1", "A custom resource that an operator watches: it stands for a real database on a server outside the cluster. Its finalizer is the operator's promise to drop that database before the object goes.", [60, -68], [0, -52, "middle"]),
  // cert-manager's chain: the issuer on the left, then two rows behind node-2, the Certificate and its Secret in front
  resource("cm-issuer", "issuer", "ClusterIssuer letsencrypt-prod", "ACME · HTTP-01", "Where certificates come from: Let's Encrypt's production directory, the ACME account to use, and how to prove a name, here by serving a file through ingress-nginx.", [-66, -12]),
  resource("cm-cert", "certificate", "Certificate tls-shop", "shop.example.com", "What you want: a certificate for these names, from this issuer, kept in this Secret and renewed before it runs out. cert-manager made this one from the Ingress.", [-4, -68]),
  resource("cm-cr", "certificaterequest", "CertificateRequest tls-shop-1", "one CSR", "One attempt at issuing: a certificate signing request for the Certificate's names, made with its private key. A new one is made for each renewal.", [28, -68]),
  resource("cm-order", "order", "Order tls-shop-1-34128…", "ACME order", "The ACME order behind one CertificateRequest: which names it covers, which proofs Let's Encrypt still wants, and where to send the CSR once they are done.", [28, -100], [0, -52, "middle"]),
  resource("cm-challenge", "challenge", "Challenge …-18983", "HTTP-01 · shop.example.com", "One proof for one name. cert-manager starts a solver for it, checks it can be reached, and tells Let's Encrypt to look.", [60, -100], [0, -52, "middle"]),
  resource("cm-secret", "secret", "Secret tls-shop", "kubernetes.io/tls", "The certificate chain and its private key, as tls.crt and tls.key. The Ingress names it, and ingress-nginx serves what is in it.", [-4, -100], [0, -52, "middle"]),
  // the Prometheus stack's custom resources, and the config the operator makes from them
  resource("web-sm", "servicemonitor", "ServiceMonitor web", "port metrics · 30s", "A Prometheus Operator custom resource: which Services' endpoints to scrape, on which port and path, and how often. The operator turns it into a scrape job.", [28, -68]),
  resource("web-rule", "prometheusrule", "PrometheusRule web", "1 alert", "A Prometheus Operator custom resource holding alert rules: PromQL expressions that, when they stay true long enough, become alerts.", [-4, -68], [0, -52, "middle"]),
  resource("prom-config", "secret", "Secret prometheus-k8s", "prometheus.yaml.gz", "The plain Prometheus configuration the operator generated, gzipped. The Prometheus Pod mounts it; nobody edits it by hand.", [60, -100], [0, -52, "middle"]),
  resource("helm-release", "secret", "sh.helm.release.v1.web.v1", "helm.sh/release.v1", "Helm 在发布实例的命名空间里用 Secret 保存一次修订的 Chart、配置值和渲染后的清单。helm list、升级和回滚都会读取它。", [-4, -100], [0, -52, "middle"]),
  resource("search-pod", "pod", "Pod search", "Pending", "A Pod with no node: it exists only as a record in the API until the scheduler places it.", [28, -68]),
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
  mesh: { x0: -80, x1: 80, y0: -68, y1: 70, text: "the mesh · namespace default", at: [-22, 66.6] },
  ambient: { x0: -78, x1: 78, y0: -58, y1: 46, text: "the mesh · namespace default", at: [-74, 42.6] },
  admission: { x0: -84, x1: 106, y0: -55, y1: 44, text: "cluster", at: [84, 40.6] },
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
    about: "One Pod, four containers. Two run once and exit, one starts early and stays, and the app starts last. They share the Pod's network and its volumes.",
    members: ["ip.wait", "ip.migrate", "ip.side", "ip.web", "ip.logs"],
    hub: "ip.side",
    floor: { x0: -88, x1: 70, y0: -12, y1: 42, text: "Pod orders-…-r7k2m", at: [-86, 39.6] },
  },
  {
    id: "gp.hw", level: "gpu", name: "Kernel and hardware",
    about: "The driver in node-2's kernel and the card it drives. Every container on the node shares this one kernel, so the driver is installed once, on the node.",
    members: ["gp.driver", "gp.gpu"],
    hub: "gp.driver",
    floor: { x0: -48, x1: 36, y0: 26, y1: 60, text: "kernel and hardware", at: [-12, 57.6] },
  },
  {
    id: "cp", level: "cluster", name: "控制平面",
    about: "由 API 服务器、etcd、调度器和控制器管理器组成。控制平面决定运行哪些工作负载、放在哪些节点，工作节点负责实际运行。",
    members: ["sched", "kcm", "etcd", "api"],
    hub: "api",
    floor: { x0: -45, x1: 17, y0: -37, y1: 22, text: "控制平面", at: [-43, 19.6] },
  },
  {
    id: "m.webpod", level: "mesh", name: "The web Pod",
    about: "One Pod, one network namespace, two containers that matter: the app and its proxy. They share an IP and reach each other over localhost.",
    members: ["m.web", "m.wipt", "m.wproxy", "m.weth0"],
    hub: "m.weth0",
    floor: { x0: -74, x1: -10, y0: -29, y1: 31, text: "Pod web-…-mv5tz", at: [-53, 1] },
  },
  {
    id: "m.apipod", level: "mesh", name: "The api Pod",
    about: "The Pod being called, with a proxy of its own.",
    members: ["m.aeth0", "m.aipt", "m.aproxy", "m.api"],
    hub: "m.aeth0",
    floor: { x0: 10, x1: 74, y0: -29, y1: 31, text: "Pod api-v1-…-d4k8w", at: [30, 1] },
  },
  {
    id: "a.node1", level: "ambient", name: "node-1",
    about: "A worker node with one ztunnel, shared by all its Pods.",
    members: ["a.cni", "a.web", "a.zt1"],
    hub: "a.zt1",
    floor: { x0: -70, x1: -8, y0: -34, y1: 34, text: "node-1 · 10.0.1.11", at: [-51, -30] },
  },
  {
    id: "a.node2", level: "ambient", name: "node-2",
    about: "Another worker node, with its own ztunnel.",
    members: ["a.zt2", "a.api"],
    hub: "a.zt2",
    floor: { x0: 8, x1: 70, y0: -34, y1: 34, text: "node-2 · 10.0.1.12", at: [27, -30] },
  },
  {
    id: "g.apiserver", level: "admission", name: "API server",
    about: "Every write takes these stops in this order. A no at any of them ends the request, and nothing is saved.",
    members: ["g.authn", "g.authz", "g.mutate", "g.schema", "g.validate"],
    hub: "g.authn",
    floor: { x0: -75, x1: 70, y0: -4, y1: 36, text: "API server", at: [-54, 0.5] },
  },
  {
    id: "g.kyv", level: "admission", name: "Kyverno",
    about: "Ordinary Pods in the kyverno namespace. The API server reaches them through a Service.",
    members: ["g.kyverno", "g.engine"],
    hub: "g.kyverno",
    floor: { x0: 2, x1: 68, y0: -47, y1: -14, text: "kyverno namespace", at: [26, -16.5] },
  },
  {
    id: "f.kernel", level: "falco", name: "The kernel",
    about: "The one Linux kernel every container on node-2 shares. That is why a single probe sees all of them.",
    members: ["f.sys", "f.probe", "f.ring"],
    hub: "f.ring",
    floor: { x0: -104, x1: 16, y0: 28, y1: 58, text: "kernel", at: [-102, 55.6] },
  },
  {
    id: "f.falco", level: "falco", name: "The Falco Pod",
    about: "One privileged Pod per node. It runs beside the Pods it watches and adds nothing to them.",
    members: ["f.libs", "f.meta", "f.rules", "f.out"],
    hub: "f.libs",
    floor: { x0: -14, x1: 58, y0: -44, y1: 22, text: "Pod falco-x9k2v", at: [22, 19.6] },
  },
  {
    id: "v.pod", level: "vault", name: "Pod web-…-x2kqp",
    about: "One Pod with three containers. The init container runs first and exits, the app and the sidecar then run side by side and share one memory-backed volume. The token file is not in that volume: only the two agent containers can read it.",
    members: ["v.token", "v.init", "v.web", "v.file", "v.side"],
    hub: "v.web",
    floor: { x0: -88, x1: 38, y0: -58, y1: 14, text: "Pod web-…-x2kqp", at: [-86, 11.6] },
  },
  {
    id: "ac.ns", level: "argocd", name: "argocd 命名空间",
    about: "node-1 上运行 Argo CD 的几个 Pod。它们和其他 Pod 一样使用 ServiceAccount，通过 Kubernetes API 操作集群。",
    members: ["ac.ctrl", "ac.repo", "ac.server"],
    hub: "ac.server",
    floor: { x0: -62, x1: 26, y0: -58, y1: 22, text: "argocd 命名空间", at: [-60, 19.6] },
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
  mesh: "Mesh, with sidecars",
  ambient: "Mesh, ambient mode",
  admission: "Inside the API server",
  falco: "node-2, with Falco",
  gpu: "node-2, with a GPU",
  vault: "Pod web-…-x2kqp, with the Vault agent",
  argocd: "node-1 上的 Argo CD",
  certmanager: "node-1, with cert-manager",
  prom: "node-1, with Prometheus",
  initpod: "node-2, a Pod starting in order",
  streams: "node-2, streaming to kubectl",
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
