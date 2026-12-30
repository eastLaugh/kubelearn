import type { Lesson, PodLayout } from "../types"
import { ev, layer, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const KCM = "kube-controller-manager"
const CCM = "cloud-controller-manager"
const GCM = "gcp-controller-manager"
const CA = "cluster-autoscaler"
const GKE = "GKE API"
const GCE = "Compute Engine"
const VPC = "VPC network"
const LB = "load balancer"
const K1 = "kubelet · node-1"
const K2 = "kubelet · node-2"
const K3 = "kubelet · node-3"
const KQ9TW = "web-…-kq9tw"
const X2KQP = "web-…-x2kqp"
const NEW_POD = "web-…-r4m8n"

const PROJECT = "kubelearn-demo"
const ZONE = "europe-west1-b"
const POOL = "default-pool"
const PREFIX = "gke-kubelearn-default-pool-3f2a1b9c"
const MIG = `${PREFIX}-grp`
const N1 = `${PREFIX}-x7k2`
const N3 = `${PREFIX}-p9vz`

/** each node runs GKE's own system Pods; web has two Pods on node-1 and one on node-2 */
const RUNNING: PodLayout = { node1: ["other", "other", "v1", "v1"], node2: ["other", "other", "v1", "other"] }

export const howGkeWorks: Lesson = {
  id: "how-gke-works",
  lang: "zh-CN",
  title: "GKE 如何工作",
  subtitle: "Google 负责运行 Control Plane",
  category: "control",
  seo: {
    title: "Google Kubernetes Engine（GKE）如何工作",
    description: "看看 GKE 如何托管 Control Plane，用 Compute Engine 虚拟机组成节点池，为 Pod 分配 VPC 地址，并管理负载均衡、自动扩缩和升级。",
  },
  actors: ["you", "gke", "gce", "cp", "node1", "node2", "node3", "lb", "visitor", "web-svc"],
  joining: ["node1", "node2"],
  lanes: {
    gcloud: "you", kubectl: "you",
    [GKE]: "GKE API",
    [GCE]: "Google Cloud", [VPC]: "Google Cloud", [LB]: "Google Cloud",
    [API]: "control plane", [SCHED]: "control plane", [KCM]: "control plane", [CCM]: "control plane", [GCM]: "control plane", [CA]: "control plane",
    [K1]: "node-1", [KQ9TW]: "node-1",
    [K2]: "node-2", [X2KQP]: "node-2",
    [K3]: "node-3",
  },
  overview: {
    body: "GKE 把原本需要你自行维护的一部分 Kubernetes 组件交给 Google 运行。调用一次 API，就能获得一个运行在 Google 所有项目中的 Control Plane。你看不到其中的机器，也不能直接登录。Worker Node 则是实例组中的普通 Compute Engine 虚拟机。每台机器都从 VPC 分到一段地址供 Pod 使用，因此无需额外的覆盖网络。我们从一条 gcloud 命令出发，看 Node 如何就绪、Pod 如何通信、负载均衡器怎样创建、新 Node 如何自动加入，最后再看一次自动升级。",
    facts: [
      ["Google 运行", "API Server、etcd、Scheduler、Controller、Cluster Autoscaler"],
      ["你管理", "由 Compute Engine 虚拟机组成的节点池 · Autopilot 下也由 Google 管理"],
      ["Pod IP", "VPC 的别名 IP 范围 · 无需覆盖网络"],
      ["集群", `kubelearn · ${ZONE} · 2 个 Node`],
    ],
  },
  steps: [
    {
      title: "一次 API 调用",
      subtitle: "Control Plane 在 Google 的项目中",
      body: "你无需亲手安装组件。gcloud 向 GKE API（container.googleapis.com）发送创建集群的请求。创建需要一段时间，API 先返回一个 Operation 对象，供 gcloud 查询进度。GKE 在 Google 管理的租户项目中启动 Control Plane，包括 API Server、etcd、Scheduler、Controller Manager，以及几个 GKE 专有的 Controller。你看不到这些机器，无法通过 SSH 登录，也不用按虚拟机为它们付费。你拿到的是 API 端点和集群的 CA 证书。本例是单可用区集群，Control Plane 有一个副本。区域级集群在三个可用区各有一个副本。",
      facts: [
        ["命令", `gcloud container clusters create kubelearn --zone ${ZONE} --num-nodes 2`],
        ["Control Plane", "位于 Google 所有的租户项目"],
        ["端点", "https://10.0.0.10 · 位于你的子网内的私有地址"],
        ["副本数", "单可用区 1 个 · 区域级 3 个，每区 1 个"],
      ],
      view: "cluster",
      focus: ["you", "gke", "api", "etcd", "kcm", "sched"],
      events: [
        ev({
          id: "gk1", at: 0, src: "gcloud", dst: GKE, layer: "api", size: "1.2 KB", title: "创建集群", path: ["you", "gke"],
          says: "gcloud 请求 GKE API 创建一个集群，包含一个节点池和池中的两个 Node。",
          info: `POST /v1/projects/${PROJECT}/locations/${ZONE}/clusters`,
          decoded: [
            sec("请求", [["主机", "container.googleapis.com"], ["cluster.name", "kubelearn", true], ["nodePools[0]", `${POOL} · initialNodeCount 2 · e2-medium`], ["ipAllocationPolicy.useIpAliases", "true · 默认使用 VPC 原生网络"]]),
            sec("认证后的身份", [["你", "你的 Google 账号，通过 gcloud 的 OAuth 令牌认证"], ["所需权限", "IAM 权限 container.clusters.create"]]),
            sec("响应", [["类型", "Operation"], ["operationType", "CREATE_CLUSTER"], ["状态", "RUNNING", true]]),
          ],
          note: "使用 gcloud container clusters create-auto 则会创建 Autopilot 集群。此时 Google 也管理 Node，你无需规划节点池大小，常规工作负载通常按 Pod 申请的资源计费。",
        }),
        ev({
          id: "gk2", at: 2000, src: GKE, dst: API, layer: "control", size: " - ", title: "Control Plane 启动", path: ["gke", "api"],
          says: "GKE 在你看不到的项目里启动 Control Plane。",
          info: "租户项目 · kube-apiserver、etcd、Scheduler 和 Controller",
          decoded: [
            sec("所在位置", [["项目", "Google 拥有的一个租户项目", true], ["在你的项目中", "看不到 Control Plane 用的虚拟机和磁盘"], ["etcd", "由 Google 负责运行、备份和恢复"]]),
            sec("GKE 独有的部分", [[GCM, "批准 Node 证书，处理其他 Google 特有的工作"], [CCM, "通过 Compute Engine 管理负载均衡器和 Node 地址"], [CA, "直接在这里运行，无需在你的集群里创建 Pod"]]),
          ],
        }),
        ev({
          id: "gk3", at: 150000, src: API, dst: GKE, layer: "api", size: "2.0 KB", title: "获得端点", path: ["api", "gke"],
          says: "Control Plane 通过健康检查。GKE 记录 API 端点和 CA 证书。",
          info: "endpoint 10.0.0.10 · masterAuth.clusterCaCertificate",
          decoded: [
            sec("集群", [["端点", "10.0.0.10 · 端口 443", true], ["masterAuth.clusterCaCertificate", "集群 CA 证书，采用 Base64 编码"], ["访问途径", "通过 Private Service Connect 从你的 VPC 进入 Google 的 VPC"]]),
            sec("你的 kubeconfig", [["写入方", "gcloud container clusters get-credentials kubelearn"], ["用户", "gke-gcloud-auth-plugin · 使用你的 Google 身份，无需客户端证书"]]),
          ],
          note: "kubectl 发送 Google 账号的 OAuth 令牌。API Server 向 Google 验证令牌，IAM 和 Kubernetes RBAC 都可以为请求授权。",
        }),
      ],
    },
    {
      title: "节点池和实例组",
      subtitle: "用同一份模板创建虚拟机",
      body: "GKE 的节点池通过 Compute Engine 的托管实例组来实现，节点池覆盖的每个可用区都有一个组。GKE 写入实例模板，指定机器类型、已经带有 containerd 和 kubelet 的 Container-Optimized OS 镜像、告诉 Node 怎样找到集群的元数据，以及从子网的 Pod 地址范围中申请一个 /24 别名 IP 段的配置。接着 GKE 创建目标规模为 2 的实例组，Compute Engine 启动两台虚拟机。它们位于你的项目中，按虚拟机计费，名称都以 gke-kubelearn-default-pool 开头。",
      facts: [
        ["实例组", MIG],
        ["镜像", "Container-Optimized OS · containerd"],
        ["子网", "10.0.0.0/20 · Pods 10.244.0.0/16 · Services 10.96.0.0/16"],
        ["每台虚拟机获得", "一个 Node IP 和一段供 Pod 使用的 /24 别名地址"],
      ],
      view: "cluster",
      focus: ["gke", "gce", "node1", "node2"],
      events: [
        ev({
          id: "gk4", at: 151000, src: GKE, dst: GCE, layer: "net", size: "3.4 KB", title: "创建实例模板", path: ["gke", "gce"],
          says: "GKE 把 Node 虚拟机的规格写成一份可重复使用的实例模板。",
          info: `instanceTemplates.insert ${PREFIX}`,
          decoded: [
            sec("模板", [["machineType", "e2-medium · 2 vCPU · 4 GB"], ["磁盘映像", "cos-… · 带有 containerd 的 Container-Optimized OS"], ["shieldedInstanceConfig", "安全启动、虚拟 TPM 和完整性监控"]]),
            sec("网络接口", [["subnetwork", "kubelearn · 10.0.0.0/20"], ["aliasIpRanges", "从次要地址范围 gke-kubelearn-pods 中分配一个 /24", true]]),
            sec("元数据", [["kube-env", "API Server 地址、集群 CA 证书、kubelet 参数"], ["cluster-name", "kubelearn"]]),
          ],
        }),
        ev({
          id: "gk5", at: 151500, src: GKE, dst: GCE, layer: "net", size: "0.6 KB", title: "创建托管实例组", path: ["gke", "gce"],
          says: "GKE 按模板创建实例组，申请两台虚拟机。",
          info: `instanceGroupManagers.insert ${MIG} · targetSize 2`,
          decoded: [sec("实例组", [["可用区", ZONE], ["instanceTemplate", PREFIX], ["targetSize", "2", true], ["维持的状态", "维持两台虚拟机运行，其中一台故障时自动重建"]])],
          note: "区域级集群的节点池通常跨三个可用区，每区都有一个组。这时 --num-nodes 2 表示每区两个，共六个 Node。",
        }),
        ev({
          id: "gk6", at: 156000, src: GCE, dst: K1, layer: "net", size: " - ", title: "node-1 的虚拟机", path: ["gce", "node1"],
          says: "Compute Engine 启动第一台虚拟机，分配 Node IP 和一段专属的 Pod IP。",
          info: `${N1} · 10.0.1.11 · 别名 IP 范围 10.244.1.0/24`,
          pods: { node1: [] },
          decoded: [sec("虚拟机", [["name", N1, true], ["nic0 主 IP", "10.0.1.11"], ["nic0 别名 IP 范围", "10.244.1.0/24", true], ["相当于", "VPC 把目标为 10.244.1.0/24 的所有数据包送到这台虚拟机"]])],
        }),
        ev({
          id: "gk7", at: 156100, src: GCE, dst: K2, layer: "net", size: " - ", title: "node-2 的虚拟机", path: ["gce", "node2"],
          says: "第二台虚拟机也启动了，分到下一个空闲地址段。",
          info: `${PREFIX}-m4qd · 10.0.1.12 · 别名 IP 范围 10.244.2.0/24`,
          pods: { node2: [] },
          decoded: [sec("虚拟机", [["nic0 主 IP", "10.0.1.12"], ["nic0 别名 IP 范围", "10.244.2.0/24", true]])],
        }),
      ],
    },
    {
      title: "Node 证明身份",
      subtitle: "用虚拟 TPM 完成引导",
      body: "每台虚拟机启动后，kubelet 从元数据服务器读取 kube-env，得知 API Server 在哪里、该信任哪个 CA。接下来它和其他 kubelet 一样要申请客户端证书。本例中的 GKE Node 用虚拟机的虚拟可信平台模块（vTPM）签名来证明身份，无需分发引导令牌。gcp-controller-manager 会向 Compute Engine 确认虚拟机确实存在并属于这个集群，才批准申请。kubelet 注册 Node 后，Controller Manager 把虚拟机的别名 IP 段写入 Node 的 Pod CIDR。GKE 的系统 DaemonSet 启动，Node 就绪。",
      facts: [
        ["配置来源", "元数据服务器 · kube-env"],
        ["身份依据", "虚拟机的 vTPM · Shielded GKE Nodes"],
        ["审批方", GCM],
        ["Pod 网段", "虚拟机的别名 IP 段"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "gce", "node1", "node2"],
      events: [
        ev({
          id: "gk8", at: 185000, src: K1, dst: K1, layer: "node", size: "4.1 KB", title: "读取 kube-env", path: ["node1", "node1"],
          says: "node-1 从元数据服务器读取集群配置。每台虚拟机都可以通过链路本地地址访问这项服务。",
          info: "GET http://169.254.169.254/computeMetadata/v1/instance/attributes/kube-env",
          decoded: [
            sec("请求", [["请求头", "Metadata-Flavor: Google"], ["应答方", "由虚拟机监控程序直接应答，不经过外部网络"]]),
            sec("kube-env", [["API Server", "10.0.0.10"], ["CA_CERT", "集群 CA 证书", true], ["KUBELET_ARGS", "Node 标签、Pod 数量上限 110 等"]]),
          ],
          note: "Node 上的 Pod 也可能访问 169.254.169.254。启用 GKE 工作负载身份联合后，GKE 自己的元数据服务器会接管 Pod 的请求，隐藏 kube-env，让 Pod 使用自己的 Google 身份。",
        }),
        ev({
          id: "gk9", at: 186000, src: K1, dst: API, layer: "api", size: "2.6 KB", title: "由 TPM 签名的 CSR", path: ["node1", "api"],
          says: "kubelet 申请客户端证书，附上由虚拟 TPM 提供的虚拟机身份证明。",
          info: "POST /apis/certificates.k8s.io/v1/certificatesigningrequests",
          decoded: [
            sec("期望配置（spec）", [["signerName", "kubernetes.io/kube-apiserver-client-kubelet"], ["请求", `CN=system:node:${N1}, O=system:nodes`]]),
            sec("身份证明", [["签名方", "保存在虚拟机 vTPM 中的密钥", true], ["标明的对象", `项目 ${PROJECT} · 可用区 ${ZONE} · 实例 ${N1}`]]),
          ],
        }),
        ev({
          id: "gk10", at: 186300, src: GCM, dst: GCE, layer: "control", size: "0.9 KB", title: "确认虚拟机归属", path: ["kcm", "gce"],
          says: "gcp-controller-manager 向 Compute Engine 核实虚拟机真实存在，而且属于本集群的实例组。",
          info: `instances.get ${N1} · getShieldedInstanceIdentity`,
          decoded: [sec("检查项", [["虚拟机是否存在", "✓"], ["是否属于 kubelearn 的节点池", "✓", true], ["TPM 签名", "与虚拟机自己的密钥匹配 ✓", true], ["接下来", "批准 CSR，再由签名组件签发证书"]])],
          note: "其他集群可能用引导令牌完成这一步。这里需要对应虚拟机的 vTPM 来签名，仅持有一份引导令牌无法替代它。",
        }),
        ev({
          id: "gk11", at: 187000, src: K1, dst: API, layer: "api", size: "3.4 KB", title: "注册 Node", path: ["node1", "api"],
          says: "kubelet 用证书创建 Node，并标明节点池和可用区。",
          info: `POST /api/v1/nodes  ${N1}`,
          decoded: [
            sec("Node", [["metadata.name", N1, true], ["spec.providerID", `gce://${PROJECT}/${ZONE}/${N1}`], ["status.addresses", "InternalIP 10.0.1.11"]]),
            sec("标签", [["cloud.google.com/gke-nodepool", POOL], ["topology.kubernetes.io/zone", ZONE], ["node.kubernetes.io/instance-type", "e2-medium"]]),
          ],
          note: "图里为方便辨认仍沿用 node-1 这个名字。在 GKE 上，Node 的名称来自它的虚拟机。",
        }),
        ev({
          id: "gk12", at: 187200, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "从虚拟机获取 Pod 网段", path: ["kcm", "api"],
          says: "Node IPAM Controller 从 Compute Engine 读取虚拟机的别名 IP 段，写入 Node。",
          info: `PATCH /api/v1/nodes/${N1}  spec.podCIDR=10.244.1.0/24`,
          decoded: [sec("Node IPAM", [["模式", "CloudAllocator · 从虚拟机获取地址段，无需用计数器分配"], ["spec.podCIDR", "10.244.1.0/24", true], ["Pod 数量上限", "110 · 这就是每个 Node 分到一个 /24 的原因"]])],
        }),
        ev({
          id: "gk13", at: 205000, src: K2, dst: API, layer: "api", size: "1.4 KB", title: "两个 Node 都已就绪", path: ["node2", "api"],
          says: "node-2 也完成相同流程。GKE 的系统 Pod 在两边启动，Node 变为 Ready。",
          info: "Ready=True · 2 个 Node",
          pods: { node1: ["other", "other"], node2: ["other", "other"] },
          decoded: [
            sec("每个 Node 上的系统 Pod", [["kube-proxy", "用 iptables 处理 Service 流量"], ["netd 或 anetd", "CNI 为本机上的 Pod 配置路由 · Dataplane V2 使用 anetd"], ["konnectivity-agent", "从 Node 连到 Control Plane 的隧道，用于日志、exec 和 Webhook"], ["fluentbit-gke", "把日志发送到 Cloud Logging"]]),
            sec("Node 状况", [["Ready", "True", true]]),
          ],
          note: "使用 Dataplane V2 时，基于 Cilium 构建的 anetd 通过 eBPF 程序接替 kube-proxy 的工作。Autopilot 和许多新建的 Standard 集群默认使用这种方式。",
        }),
        ev({
          id: "gk14", at: 240000, src: GKE, dst: "gcloud", layer: "api", size: "0.8 KB", title: "操作完成", path: ["gke", "you"],
          says: "创建操作结束，gcloud 写入你的 kubeconfig。",
          info: "状态 DONE · kubeconfig 中新增 gke_kubelearn-demo_europe-west1-b_kubelearn",
          decoded: [sec("操作", [["状态", "DONE", true], ["耗时", "本次约 4 分钟"]]), sec("kubeconfig", [["上下文", `gke_${PROJECT}_${ZONE}_kubelearn`], ["服务端", "https://10.0.0.10"]])],
        }),
      ],
    },
    {
      title: "无需覆盖网络",
      subtitle: "VPC 知道每个 Pod 在哪里",
      body: "web 部署完成，node-1 上两个 Pod，node-2 上一个。node-1 上的 web-…-kq9tw 向 node-2 上的 web-…-x2kqp 发起连接。前面使用 flannel 的集群里，底层网络不知道 Pod IP 属于哪个 Node，所以 node-1 要用 VXLAN 封装。GKE 这里的 10.244.2.0/24 本来就是 node-2 网卡上的别名 IP 段，Google 的 VPC 知道该把包交给谁。数据包离开 node-1 时和 Pod 发出的完全一样，无需额外包头，也不用建立隧道。",
      facts: [
        ["来源", `${KQ9TW} · 10.244.1.12 · node-1`],
        ["目标", `${X2KQP} · 10.244.2.17 · node-2`],
        ["线上传输", "Pod 发出的原始包 · 无封装"],
        ["路由依据", "VPC 根据 node-2 的别名 IP 段转发"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      pods: RUNNING,
      events: [
        ev({
          id: "gk15", at: 600000, src: KQ9TW, dst: VPC, layer: "net", size: "74 B", title: "原样发出", path: ["node1", "node1"],
          says: "SYN 离开 node-1，源地址和目标地址仍是两个 Pod 自己的 IP。",
          info: "10.244.1.12:41244 → 10.244.2.17:8080 [SYN]",
          frame: [layer("Ethernet", "node-1 → VPC 网关", 14), layer("IPv4", "10.244.1.12 → 10.244.2.17", 20), layer("TCP", "41244 → 8080 [SYN]", 40)],
          decoded: [
            sec("在 node-1 上", [["路由", "10.244.2.0/24 不在本机 · 走 eth0，经默认网关 10.0.0.1"], ["源地址转换", "无 · Pod 之间通信保留源地址"]]),
            sec("与 flannel 对比", [["外层头部", "无 · 省去 50 字节的 VXLAN 封装", true], ["MTU", "Pod 可使用 VPC 的完整 MTU"]]),
          ],
        }),
        ev({
          id: "gk16", at: 600001, src: VPC, dst: X2KQP, layer: "net", size: "74 B", title: "VPC 送达", path: ["node1", "node2"],
          says: "VPC 发现 10.244.2.17 属于 node-2 的别名 IP 段，就把数据包交给 node-2，再送进 Pod。",
          info: "10.244.2.0/24 → node-2 的 nic0",
          frame: [layer("Ethernet", "VPC → node-2", 14), layer("IPv4", "10.244.1.12 → 10.244.2.17", 20), layer("TCP", "41244 → 8080 [SYN]", 40)],
          decoded: [
            sec("VPC", [["别名 IP 范围", "10.244.2.0/24 · node-2 的 nic0", true], ["自定义路由", "无需配置"], ["防火墙规则", "VPC 在这里检查防火墙规则，Pod IP 也在检查范围内"]]),
            sec("在 node-2 上", [["路由", "10.244.2.17 → Pod 的 veth"], ["送达", `${X2KQP}:8080`]]),
          ],
          note: "Pod IP 属于真实的 VPC 地址空间。路由与防火墙规则允许时，集群外的虚拟机、Cloud SQL 和对等网络可以直接访问 Pod，负载均衡器也能把流量直接发给 Pod。",
        }),
      ],
    },
    {
      title: "自动创建负载均衡器",
      subtitle: "Cloud Controller Manager 调用 Compute Engine",
      body: "你创建名为 web 的 LoadBalancer 类型 Service。运行在 Control Plane 的 GKE Cloud Controller Manager 发现它后，在 Compute Engine 中配置外部入口。它创建健康检查，添加防火墙规则，允许访客和 Google 健康检查器访问 Node，再创建一条使用新外部地址的转发规则。这里用的是直通式负载均衡器。数据包到达 Node 时，目标地址仍是 203.0.113.50，随后由这个地址对应的 kube-proxy 规则把包送往某个 web Pod。",
      facts: [
        ["Service", "web · type LoadBalancer"],
        ["创建者", `${CCM} · 位于 Control Plane`],
        ["Compute Engine 资源", "转发规则 · 后端 · 健康检查 · 防火墙规则"],
        ["外部 IP", "203.0.113.50"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "gce", "lb", "node1", "node2", "web-svc"],
      pods: RUNNING,
      events: [
        ev({
          id: "gk17", at: 900000, src: "kubectl", dst: API, layer: "api", size: "0.5 KB", title: "指定 LoadBalancer", path: ["you", "api"],
          says: "你创建了 LoadBalancer 类型的 Service web。",
          info: "kubectl expose deployment web --type=LoadBalancer --port=80 --target-port=8080",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · <pending>", state: "creating" } },
          decoded: [sec("期望配置（spec）", [["type", "LoadBalancer", true], ["ports[0]", "80 → 8080"], ["clusterIP", "10.96.120.15"]])],
        }),
        ev({
          id: "gk18", at: 900200, src: CCM, dst: GCE, layer: "net", size: "2.8 KB", title: "创建云资源", path: ["kcm", "gce"],
          says: "Cloud Controller Manager 请 Compute Engine 创建健康检查、防火墙规则、后端和转发规则。",
          info: "healthChecks.insert · firewalls.insert · forwardingRules.insert",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · <pending>" } },
          decoded: [
            sec("健康检查", [["检查项", "每个 Node · HTTP :10256/healthz"], ["应答方", "kube-proxy 判断当前 Node 能否接收流量"]]),
            sec("防火墙规则", [["k8s-fw-…", "0.0.0.0/0 → Node tcp:80"], ["k8s-…-node-http-hc", "Google 的健康检查器 → Node tcp:10256"]]),
            sec("转发规则", [["IP", "203.0.113.50 · tcp:80", true], ["后端", "集群中的 Node"]]),
          ],
        }),
        ev({
          id: "gk19", at: 945000, src: CCM, dst: API, layer: "control", size: "0.3 KB", title: "获得地址", path: ["kcm", "api"],
          says: "转发规则已经就绪，外部地址写入 Service 状态。",
          info: "PATCH …/services/web/status  ingress[0].ip=203.0.113.50",
          res: { "web-svc": { kind: "service", name: "Service web", sub: "LoadBalancer · 203.0.113.50", state: "active" } },
          decoded: [sec("状态", [["loadBalancer.ingress[0].ip", "203.0.113.50", true], ["kubectl get svc", "EXTERNAL-IP 203.0.113.50"]])],
        }),
        ev({
          id: "gk20", at: 960000, src: "visitor", dst: LB, layer: "net", size: "74 B", title: "访客连接", path: ["visitor", "lb"],
          says: "一位访客连接到 203.0.113.50。",
          info: "198.51.100.7:52210 → 203.0.113.50:80 [SYN]",
          frame: [layer("IPv4", "198.51.100.7 → 203.0.113.50", 20), layer("TCP", "52210 → 80 [SYN]", 40)],
          decoded: [sec("转发规则", [["匹配", "203.0.113.50 tcp:80"], ["选中", "按连接的哈希值选一个健康 Node"]])],
        }),
        ev({
          id: "gk21", at: 960001, src: LB, dst: K2, layer: "net", size: "74 B", title: "直通 Node", path: ["lb", "node2"],
          says: "数据包到达 node-2 时，目标仍为 203.0.113.50。kube-proxy 的规则把它送给一个 web Pod。",
          info: "198.51.100.7 → 203.0.113.50:80 · DNAT → 10.244.2.17:8080",
          frame: [layer("IPv4", "198.51.100.7 → 203.0.113.50", 20), layer("TCP", "52210 → 80 [SYN]", 40)],
          decoded: [
            sec("直通转发", [["目标", "不变 · 203.0.113.50", true], ["Node 是否接收", "虚拟机内的代理为该地址添加本地路由"]]),
            sec("kube-proxy", [["规则", "KUBE-SERVICES · 203.0.113.50:80 → web"], ["DNAT", "→ 任一 web Pod，本例为 10.244.2.17:8080"]]),
          ],
          note: "GKE 上的 Ingress 或 Gateway 可以创建应用负载均衡器。启用容器原生负载均衡后，后端是由 Pod IP 组成的网络端点组。VPC 能直接路由到 Pod，因此流量可以跳过 kube-proxy。",
        }),
      ],
    },
    {
      title: "Google 托管的 Cluster Autoscaler",
      subtitle: "改变实例组大小",
      body: "你把 web 扩到四个副本，两个 Node 都放不下新 Pod。Scheduler 给它标上 Unschedulable。GKE 的 Cluster Autoscaler 运行在 Control Plane，无需你安装或监控一个 Deployment。你只要按节点池启用它，并设置最小、最大 Node 数。它发现等待中的 Pod，算出再来一台 e2-medium 就能放下，于是请 Compute Engine 把节点池对应的实例组从两台扩到三台。新虚拟机沿用之前两台机器的加入流程。",
      facts: [
        ["启用参数", `--enable-autoscaling --min-nodes 1 --max-nodes 5 · 按节点池配置`],
        ["运行位置", "Control Plane · 在自己的 Pod 列表中看不到"],
        ["操作对象", `实例组 ${MIG}`],
        ["新 Node", "node-3 · 10.0.1.13 · 别名 IP 段 10.244.3.0/24"],
      ],
      view: "cluster",
      focus: ["api", "sched", "kcm", "gce", "node3"],
      pods: RUNNING,
      events: [
        ev({
          id: "gk22", at: 1800000, src: SCHED, dst: API, layer: "drop", size: "0.5 KB", title: "无法调度", path: ["sched", "api"],
          says: "执行 kubectl scale 后，第 4 个 Pod 无处可去，Scheduler 把它标为 Unschedulable。",
          info: `${NEW_POD} · 0/2 nodes are available: 2 Insufficient cpu.`,
          decoded: [sec("Pod 状态", [["conditions[PodScheduled]", "False", true], ["原因", "Unschedulable"], ["请求量", "CPU 500m · 内存 256Mi"]])],
        }),
        ev({
          id: "gk23", at: 1810000, src: CA, dst: GCE, layer: "control", size: "0.4 KB", title: "扩大实例组", path: ["kcm", "gce"],
          says: "Control Plane 的 Cluster Autoscaler 请 Compute Engine 增加第 3 台虚拟机。",
          info: `instanceGroupManagers.resize ${MIG} · 2 → 3`,
          decoded: [
            sec("Cluster Autoscaler", [["查找结果", `${NEW_POD} · Unschedulable`], ["模拟结果", "再加一个 e2-medium Node 就能容纳"], ["节点池限制", "最少 1 个 · 最多 5 个"]]),
            sec("Compute Engine", [["targetSize", "3", true]]),
          ],
          note: "启用 Node 自动制备后，Cluster Autoscaler 还能创建一个全新的节点池，选用符合需求的机型，例如带 GPU 的机型。Autopilot 会自动处理这类需求。",
        }),
        ev({
          id: "gk24", at: 1840000, src: GCE, dst: K3, layer: "net", size: " - ", title: "node-3 的虚拟机", path: ["gce", "node3"],
          says: "Compute Engine 用同一份模板启动第 3 台虚拟机。",
          info: `${N3} · 10.0.1.13 · 别名 IP 范围 10.244.3.0/24`,
          pods: { node3: [] },
          decoded: [sec("虚拟机", [["name", N3, true], ["nic0 主 IP", "10.0.1.13"], ["nic0 别名 IP 范围", "10.244.3.0/24", true]])],
        }),
        ev({
          id: "gk25", at: 1880000, src: K3, dst: API, layer: "api", size: "1.4 KB", title: "node-3 就绪", path: ["node3", "api"],
          says: "流程和之前相同，读取 kube-env，提交由 TPM 签名的 CSR，注册 Node，启动系统 Pod，最后进入 Ready。",
          info: `${N3} · Ready=True`,
          pods: { node3: ["other", "other"] },
          decoded: [sec("Node", [["spec.podCIDR", "10.244.3.0/24 · 来自虚拟机"], ["Ready", "True", true]])],
        }),
        ev({
          id: "gk26", at: 1880100, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-3", path: ["sched", "api"],
          says: "等待中的 Pod 重新入队，被调度到 node-3。",
          info: `POST …/pods/${NEW_POD}/binding · 目标 ${N3}`,
          pods: { node3: ["other", "other", "v1"] },
          decoded: [sec("绑定", [["target.name", N3, true], ["Pod IP", "10.244.3.2 · 立即在整个 VPC 内可路由"]])],
        }),
      ],
    },
    {
      title: "自动升级",
      subtitle: "发布渠道与增量升级",
      body: "集群使用 Regular 发布渠道，由 GKE 选择版本。新版本进入该渠道后，GKE 会在你可以设置的维护窗口中先升级 Control Plane。本例是单可用区集群，替换唯一的 Control Plane 副本时，API 会有几分钟无法访问。区域级集群则逐个替换三个副本。接着 GKE 以增量方式升级 Node，先增加一台运行新版的虚拟机，再禁止旧 Node 调度，通过驱逐 API 将其排空，最后删除旧 Node。排空时会等待 PodDisruptionBudget 允许驱逐，最长一小时。",
      facts: [
        ["发布渠道", "Regular · 还有 Rapid、Stable 和 Extended"],
        ["顺序", "先 Control Plane，再节点池"],
        ["Node", "增量升级 · maxSurge 1 · maxUnavailable 0"],
        ["排空", "驱逐 API · 为 PDB 最多等待 1 小时"],
      ],
      view: "cluster",
      focus: ["gke", "api", "gce", "node1"],
      pods: { ...RUNNING, node3: ["other", "other", "v1"] },
      events: [
        ev({
          id: "gk27", at: 2400000, src: GKE, dst: API, layer: "control", size: " - ", title: "升级 Control Plane", path: ["gke", "api"],
          says: "GKE 用新版替换 Control Plane，保留已有的 etcd 数据。",
          info: "1.34 → 1.35 · 按发布渠道自动升级",
          decoded: [
            sec("升级", [["原版本", "1.34"], ["目标版本", "1.35", true], ["发起方", "GKE · 在维护窗口内"]]),
            sec("在此期间", [["单可用区集群", "API 几分钟内不可达 · Pod 继续运行"], ["区域级集群", "一次替换一个副本 · 不中断"]]),
          ],
          note: "Node 版本可以落后 Control Plane 几个次版本，但不能领先。因此总是先升级 Control Plane。",
        }),
        ev({
          id: "gk28", at: 3000000, src: GKE, dst: GCE, layer: "net", size: "1.1 KB", title: "临时增加一个 Node", path: ["gke", "gce"],
          says: "GKE 把实例组指向新版本的模板，在删除任何旧 Node 之前先增加一台虚拟机。",
          info: `instanceGroupManagers.setInstanceTemplate · 额外增加 1 个 Node`,
          decoded: [sec("节点池升级", [["新模板", "用于 1.35 的 COS 镜像和 kubelet", true], ["maxSurge", "1 · 每次额外增加一台虚拟机"], ["maxUnavailable", "0 · 容量不会减少"]])],
        }),
        ev({
          id: "gk29", at: 3060000, src: GKE, dst: K1, layer: "drop", size: " - ", title: "排空 node-1", path: ["api", "node1"],
          says: "新 Node 已经就绪。GKE 禁止调度到 node-1 并驱逐上面的 web Pod，ReplicaSet Controller 补建 Pod，Scheduler 将它们放到新 Node。",
          info: `禁止调度并驱逐 Pod · ${N1}`,
          pods: { node1: ["other", "other", "terminating", "terminating"] },
          decoded: [
            sec("排空 Node", [["禁止调度", "spec.unschedulable: true", true], ["驱逐", "通过 Eviction API 逐个驱逐 Pod · 最多按 PDB 等待 1 小时"], ["DaemonSet 管理的 Pod", "一直保留到虚拟机被删除"]]),
          ],
          note: "还可以选择蓝绿升级。GKE 建出整套新 Node，分批迁移 Pod，再保留旧 Node 观察一段时间，方便需要时回滚。",
        }),
        ev({
          id: "gk30", at: 3120000, src: GCE, dst: K1, layer: "net", size: " - ", title: "新 Node 接手", path: ["gce", "node1"],
          says: "node-1 的旧虚拟机被删除。图中的新增 Node 接替了它，运行新版系统和 web 的两个 Pod。",
          info: `instances.delete ${N1} · 新增 Node 运行 1.35`,
          pods: { node1: ["other", "other", "v1", "v1"] },
          decoded: [
            sec("接替 node-1 的 Node", [["旧虚拟机", `${N1} · 已删除`, true], ["当前状态", "扩出来的 Node · 名字不同的新虚拟机，运行 1.35"], ["原有 Pod", "web 的两个 Pod，驱逐后重新创建"]]),
            sec("接下来", [["node-2 和 node-3", "照此逐个处理，先增补 Node，再排空、删除旧 Node"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "请求创建集群", layer: "api", start: 0, duration: 2000 },
    { value: "t2", label: "Control Plane 启动", layer: "control", start: 2000, duration: 148000 },
    { value: "t3", label: "创建实例组，启动虚拟机", layer: "net", start: 151000, duration: 34000 },
    { value: "t4", label: "Node 加入并就绪", layer: "api", start: 185000, duration: 20000 },
    { value: "t5", label: "创建负载均衡器", layer: "net", start: 900000, duration: 45000 },
    { value: "t6", label: "自动扩容 → node-3 → Pod", layer: "control", start: 1800000, duration: 80100 },
  ],
  timingNote: "时间来自一次示例运行。创建集群通常需要几分钟，创建负载均衡器约一分钟，新增 Node 的时间则取决于机器类型和镜像。",
  summary: {
    title: "Google 替你管理哪些组件",
    body: "GKE 使用的还是 Kubernetes。Control Plane 运行在 Google 的项目里，你拿到一个访问端点。节点池由 Compute Engine 虚拟机的托管实例组组成，虚拟机用 vTPM 证明身份。Pod IP 来自 VPC 的别名 IP 段，数据包无需经过覆盖网络，负载均衡器也能直达 Pod。Cloud Controller Manager 和 Cluster Autoscaler 替你调用 Compute Engine，发布渠道决定升级节奏。使用 Autopilot 时，Node 也由 Google 管理。",
    facts: [
      ["Control Plane", "位于 Google 的项目中 · 由 GKE 升级"],
      ["Node", "Compute Engine 虚拟机 · 托管实例组"],
      ["网络", "VPC 原生 · 别名 IP 段 · 无需覆盖网络"],
      ["下一课", "优雅关闭"],
    ],
  },
}
