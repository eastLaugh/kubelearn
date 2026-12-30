import type { Lesson, PodLayout, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const KCM = "kube-controller-manager"
const CA = "cluster-autoscaler"
const AWS = "AWS"
const KUBEADM = "kubeadm · node-3"
const K3 = "kubelet · node-3"
const FLANNEL = "kube-flannel · node-3"
const NEW_POD = "web-…-r4m8n"

const TOKEN_ID = "9a08jv"
const INSTANCE = "i-0a1b2c3d4e5f60718"
const ASG = "kubelearn-workers"

const csr = (sub: string, state?: Resource["state"]): Resource => ({ kind: "csr", name: "CSR csr-7bq4z", sub, state })

/** web runs two Pods on node-1 and one on node-2, and both nodes are nearly full; cluster-autoscaler is the last grey slot on node-1 */
const FULL: PodLayout = { node1: ["other", "v1", "v1", "other"], node2: ["other", "v1", "other", "other"] }

export const nodeJoins: Lesson = {
  id: "node-joins",
  lang: "zh-CN",
  title: "Node 如何加入集群",
  subtitle: "自动扩容、引导与就绪",
  category: "control",
  seo: {
    title: "新 Node 如何加入 Kubernetes 集群",
    description: "Pod 无处可运行时，Cluster Autoscaler 怎样向 AWS 申请机器？跟着新 Node 上的 kubelet 获取证书、注册并变为 Ready，直到 Pod 开始运行。",
  },
  actors: ["you", "cp", "node1", "node2", "node3", "cloud", "node3-csr"],
  pods: FULL,
  lanes: {
    kubectl: "you",
    [API]: "control plane", [SCHED]: "control plane", [KCM]: "control plane",
    [CA]: "cluster-autoscaler",
    [AWS]: "AWS",
    [KUBEADM]: "node-3", [K3]: "node-3", [FLANNEL]: "node-3",
    "kubelet · node-1": "node-1",
  },
  overview: {
    body: "当集群里的每个 Node 都放不下新的 Pod 时，Cluster Autoscaler 可以向云平台申请一台新机器。新机器得先证明自己的身份，API Server 才允许它加入。我们跟着 node-3 从 AWS 自动伸缩组走到 Ready，看看引导令牌、集群签发的证书、Node 对象和配置网络的 DaemonSet 各自做了什么，最后再看等待中的 Pod 怎样运行起来。",
    facts: [
      ["扩缩组件", "Cluster Autoscaler · AWS 自动伸缩组"],
      ["新 Node", "node-3 · 10.0.1.13 · Pod 网段 10.244.3.0/24"],
      ["加入方式", "kubeadm join · TLS 引导"],
      ["从 Pending 到运行", "本例约 70 秒"],
    ],
  },
  steps: [
    {
      title: "无处可去",
      subtitle: "Pending，原因是 Unschedulable",
      body: "你把 web 扩到四个副本。ReplicaSet 立即创建了新 Pod，Scheduler 却找不到合适的 Node。Pod 申请了 500m CPU，node-1 和 node-2 剩余未分配的 CPU 都不够。Scheduler 给 Pod 写入 PodScheduled=False，原因是 Unschedulable，记录一条 FailedScheduling 事件，随后让 Pod 等待集群发生变化。",
      facts: [
        ["Pod", `${NEW_POD} · Pending`],
        ["资源请求", "cpu 500m · memory 256Mi"],
        ["剩余 CPU", "node-1 300m · node-2 250m"],
        ["状态条件", "PodScheduled=False · Unschedulable"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "nj1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "扩到四个副本", path: ["you", "api"],
          says: "你请求增加第 4 个 web Pod。",
          info: "kubectl scale deployment web --replicas=4",
          decoded: [sec("PATCH 补丁", [["spec.replicas", "3 → 4", true], ["接下来", "ReplicaSet Controller 创建 1 个 Pod"]])],
        }),
        ev({
          id: "nj2", at: 40, src: KCM, dst: API, layer: "control", size: "2.1 KB", title: "创建新 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 创建了这个 Pod，还没有分配 Node。",
          info: `POST …/pods  ${NEW_POD}`,
          decoded: [sec("Pod", [["spec.nodeName", "为空", true], ["请求量", "CPU 500m · 内存 256Mi"]])],
        }),
        ev({
          id: "nj3", at: 90, src: SCHED, dst: API, layer: "drop", size: "0.5 KB", title: "无法调度", path: ["sched", "api"],
          says: "没有 Node 放得下。Scheduler 给 Pod 标上 Unschedulable，暂时让它等待。",
          info: `PodScheduled=False · 0/2 nodes are available: 2 Insufficient cpu.`,
          decoded: [
            sec("过滤", [["node-1", "剩余 300m · Insufficient cpu"], ["node-2", "剩余 250m · Insufficient cpu"]]),
            sec("Pod 状态", [["conditions[PodScheduled]", "False", true], ["原因", "Unschedulable"], ["message", "0/2 nodes are available: 2 Insufficient cpu."]]),
            sec("Scheduler 队列", [["移到", "无法调度的 Pod 集合"], ["重试时机", "发生可能有帮助的集群事件时，例如新增 Node"]]),
          ],
          note: "这里的剩余量指尚未被其他 Pod 的资源请求占用的部分。即便 node-1 大部分时间都很闲，Scheduler 仍可能认为它已经满了。",
        }),
      ],
    },
    {
      title: "Cluster Autoscaler 扩容",
      subtitle: "先模拟调度，再申请机器",
      body: "Cluster Autoscaler 作为一个 Deployment 运行，本例中它在 node-1 上。它每 10 秒查找一次被 Scheduler 标为 Unschedulable 的 Pod。对于它管理的每个节点组，它会构造一个模板 Node，用 Scheduler 自己的过滤插件做模拟检查。这里有一个由 m6i.xlarge 机器组成的 AWS 自动伸缩组。再加一台这样的机器就能放下这个 Pod，于是它把组的期望容量从 2 调为 3。它既不直接创建实例，也不修改 Pod。",
      facts: [
        ["运行方式", "kube-system 中的 Deployment cluster-autoscaler"],
        ["扫描", "每 10 秒一次"],
        ["节点组", `自动伸缩组 ${ASG} · m6i.xlarge`],
        ["决定", "期望容量 2 → 3"],
      ],
      view: "cluster",
      focus: ["api", "node1", "cloud"],
      events: [
        ev({
          id: "nj4", at: 8000, src: API, dst: CA, layer: "control", size: "2.4 KB", title: "发现无法调度的 Pod", path: ["api", "node1"],
          says: "Cluster Autoscaler 发现一个被 Scheduler 标为 Unschedulable 的 Pod。",
          info: `${NEW_POD} · PodScheduled=False · Unschedulable`,
          decoded: [sec("扫描", [["间隔", "10 s"], ["查找对象", "被 Scheduler 标记为 Unschedulable 的 Pod", true], ["忽略的对象", "刚创建、还没尝试过调度的 Pod"]])],
        }),
        ev({
          id: "nj5", at: 8050, src: CA, dst: CA, layer: "control", size: " - ", title: "模拟新 Node", path: ["node1", "node1"],
          says: "它用这个组的模板 Node 试着调度，发现能放下 Pod。",
          info: `根据 ${ASG} 模拟 Node · m6i.xlarge`,
          decoded: [sec("模板 Node", [["可分配 CPU", "4 个 vCPU 中约有 3.9 个"], ["标签", "根据节点组的实例类型和标签生成"], ["DaemonSet 管理的 Pod", "先扣除它们的资源请求"], ["能否容纳", `${NEW_POD} ✓`, true]]), sec("扩容策略（expander）", [["可选方案", "random · most-pods · least-waste · least-nodes · price · priority"], ["本例中", "只有一个节点组，无需选择"]])],
        }),
        ev({
          id: "nj6", at: 8200, src: CA, dst: AWS, layer: "net", size: "0.6 KB", title: "调高期望容量", path: ["node1", "cloud"],
          says: "Cluster Autoscaler 请 AWS 在组里增加一台机器。",
          info: `autoscaling:SetDesiredCapacity ${ASG} 2 → 3`,
          decoded: [sec("AWS API", [["action", "SetDesiredCapacity"], ["AutoScalingGroupName", ASG], ["DesiredCapacity", "3", true], ["凭证", "为 Cluster Autoscaler 的 Pod 配置的 IAM 角色"]])],
          note: "Karpenter 不依赖预先配置的伸缩组。它短暂收集等待中的 Pod，根据 NodePool 规则选择合适的实例类型，记录为 NodeClaim，再直接通过 EC2 启动实例。Node 加入 EKS 时使用 IAM 凭据。",
        }),
      ],
    },
    {
      title: "机器启动",
      subtitle: "开机后运行 kubeadm join",
      body: "自动伸缩组按照启动模板创建一台实例。它以 node-3 为主机名启动，地址是 10.0.1.13。Kubernetes 此时还不知道它存在。模板里的用户数据脚本运行 kubeadm join，传入 API Server 地址、引导令牌和集群 CA 的公钥哈希值。kubeadm 先读取公开的 cluster-info ConfigMap，核对其中的 CA 与给定哈希是否匹配，确认自己连接的是正确的集群。接着写入引导用的 kubeconfig 并启动 kubelet。",
      facts: [
        ["实例", `${INSTANCE} · m6i.xlarge`],
        ["地址", "10.0.1.13"],
        ["用户数据脚本", "kubeadm join 10.0.0.10:6443 --token …"],
        ["信任依据", "CA 公钥哈希 · sha256:…"],
      ],
      view: "cluster",
      focus: ["api", "node3", "cloud"],
      events: [
        ev({
          id: "nj7", at: 9000, src: AWS, dst: K3, layer: "net", size: " - ", title: "实例启动", path: ["cloud", "node3"],
          says: "AWS 使用自动伸缩组的启动模板启动一台新实例。",
          info: `RunInstances · ${INSTANCE} · 10.0.1.13`,
          pods: { node3: [] },
          decoded: [sec("实例", [["id", INSTANCE, true], ["type", "m6i.xlarge · 4 vCPU · 16 GiB"], ["私有 IP", "10.0.1.13"], ["image", "该组的 AMI，已安装 containerd、kubeadm 和 kubelet"]])],
        }),
        ev({
          id: "nj8", at: 40000, src: KUBEADM, dst: API, layer: "api", size: "1.9 KB", title: "发现集群", path: ["node3", "api"],
          says: "kubeadm 读取集群的公开信息，用给定的 CA 哈希值进行核对。",
          info: "GET /api/v1/namespaces/kube-public/configmaps/cluster-info",
          decoded: [
            sec("用户数据", [["command", `kubeadm join 10.0.0.10:6443 --token ${TOKEN_ID}.c0izixklcxtmnze7 --discovery-token-ca-cert-hash sha256:…`]]),
            sec("cluster-info ConfigMap", [["读取时的身份", "匿名用户"], ["包含的内容", "API Server 地址和 CA 证书", true], ["签名方式", `用引导令牌的密钥签名，由 kubeadm 校验`], ["CA 哈希值", "匹配 · 已建立信任", true]]),
            sec("写入内容", [["/etc/kubernetes/bootstrap-kubelet.conf", "包含引导令牌的 kubeconfig"], ["接下来", "systemctl start kubelet"]]),
          ],
          note: "kubeadm 创建的引导令牌默认有效期为 24 小时。需要长期使用的启动模板应有更新令牌的机制。也可以用 --ttl 0 创建不自动过期的令牌，但要妥善保管并自行管理轮换和撤销。",
        }),
      ],
    },
    {
      title: "TLS 引导",
      subtitle: "用令牌申请证书",
      body: "kubelet 现在有一个权限很有限的令牌，主要用来申请证书。它生成密钥对，提交一份 CertificateSigningRequest，请求使用 system:node:node-3 这个名称并加入 system:nodes 组。Controller Manager 中的 CSR Approving Controller 核实请求者所在的组有权申请 Node 客户端证书，随后批准请求。CSR Signing Controller 再使用集群 CA 签发证书。kubelet 下载证书，写入使用它的 kubeconfig。从这时起，它就能以 node-3 的身份访问集群了。",
      facts: [
        ["认证身份", `system:bootstrap:${TOKEN_ID}`],
        ["申请的身份", "CN system:node:node-3 · O system:nodes"],
        ["签名者", "kubernetes.io/kube-apiserver-client-kubelet"],
        ["有效期", "1 年 · 由 kubelet 自行续期"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node3", "node3-csr"],
      pods: { node3: [] },
      events: [
        ev({
          id: "nj9", at: 41000, src: K3, dst: API, layer: "api", size: "1.1 KB", title: "提交证书签名请求", path: ["node3", "api"],
          says: "kubelet 用引导令牌申请客户端证书。",
          info: "POST /apis/certificates.k8s.io/v1/certificatesigningrequests",
          res: { "node3-csr": csr("Pending", "creating") },
          decoded: [
            sec("认证后的身份", [["用户", `system:bootstrap:${TOKEN_ID}`], ["组", "system:bootstrappers · system:bootstrappers:kubeadm:default-node-token"]]),
            sec("期望配置（spec）", [["signerName", "kubernetes.io/kube-apiserver-client-kubelet", true], ["请求", "主体 CN=system:node:node-3, O=system:nodes"], ["usages", "数字签名、客户端认证"]]),
          ],
        }),
        ev({
          id: "nj10", at: 41100, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "批准请求", path: ["kcm", "node3-csr"],
          says: "CSR Approving Controller 确认这是来自引导身份的 Node 客户端证书申请，RBAC 允许该操作，于是批准。",
          info: "csrapproving · 状况设为 Approved",
          res: { "node3-csr": csr("Approved") },
          decoded: [sec("CSR Approving Controller", [["检查项", "针对申请者执行 SubjectAccessReview"], ["ClusterRole", "system:certificates.k8s.io:certificatesigningrequests:nodeclient"], ["ClusterRoleBinding", "kubeadm:node-autoapprove-bootstrap · 组 system:bootstrappers:kubeadm:default-node-token"], ["状况", "Approved · AutoApproved", true]])],
        }),
        ev({
          id: "nj11", at: 41200, src: KCM, dst: API, layer: "control", size: "1.6 KB", title: "签发证书", path: ["kcm", "node3-csr"],
          says: "CSR Signing Controller 用集群 CA 签发证书，并将证书写入 CSR 的状态。",
          info: "csrsigning · status.certificate",
          res: { "node3-csr": csr("Approved, Issued", "active") },
          decoded: [sec("CSR Signing Controller", [["CA", "/etc/kubernetes/pki/ca.crt · ca.key"], ["status.certificate", "PEM 格式，有效期 1 年", true], ["来自启动参数", "--cluster-signing-cert-file · --cluster-signing-duration"]])],
        }),
        ev({
          id: "nj12", at: 41500, src: API, dst: K3, layer: "api", size: "1.6 KB", title: "kubelet 有了正式身份", path: ["api", "node3"],
          says: "kubelet 读到证书，切换为证书认证。引导令牌完成了任务。",
          info: "/var/lib/kubelet/pki/kubelet-client-current.pem",
          decoded: [
            sec("写入内容", [["证书", "/var/lib/kubelet/pki/kubelet-client-current.pem", true], ["kubeconfig", "/etc/kubernetes/kubelet.conf"], ["bootstrap-kubelet.conf", "已删除"]]),
            sec("从此以后", [["用户", "system:node:node-3", true], ["组", "system:nodes"], ["续期", "临近到期时提交新的 CSR · 按 selfnodeclient 审批"]]),
          ],
          note: "在 EKS 上，kubelet 可以用实例的 IAM 角色认证，再通过访问条目映射到 system:nodes 组，无需使用这里的引导令牌。",
        }),
      ],
    },
    {
      title: "注册 Node",
      subtitle: "Node 对象已创建，Node 尚未就绪",
      body: "有了新身份，kubelet 创建名为 node-3 的 Node 对象，写入容量、地址和标签，并开始在 kube-node-lease 中续约。NodeRestriction 准入插件确保这个身份只能修改自己的 Node 对象。此时 containerd 还没有网络配置，kubelet 上报 Ready=False。Controller Manager 接着做两件事。Node Lifecycle Controller 给 node-3 加上 not-ready 污点，Node IPAM Controller 为它划出 Pod 网段 10.244.3.0/24。",
      facts: [
        ["Node", "node-3 · Ready=False"],
        ["原因", "容器运行时的网络尚未就绪"],
        ["污点", "node.kubernetes.io/not-ready · NoSchedule, NoExecute"],
        ["Pod 网段", "10.244.3.0/24 · 由 Node IPAM 分配"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node3"],
      events: [
        ev({
          id: "nj13", at: 42000, src: K3, dst: API, layer: "api", size: "3.2 KB", title: "创建 node-3 对象", path: ["node3", "api"],
          says: "kubelet 向集群注册 node-3。",
          info: "POST /api/v1/nodes  node-3",
          decoded: [
            sec("Node", [["metadata.name", "node-3", true], ["status.addresses", "InternalIP 10.0.1.13"], ["status.capacity", "CPU 4 核 · 内存 16Gi · 最多 110 个 Pod"]]),
            sec("Node 状况", [["Ready", "False", true], ["原因", "KubeletNotReady"], ["message", "container runtime network not ready: NetworkReady=false reason:NetworkPluginNotReady message:Network plugin returns error: cni plugin not initialized"]]),
            sec("NodeRestriction 准入插件", [["system:node:node-3", "只允许写入自己的 Node 对象 node-3 和自己的 Lease"]]),
          ],
          note: `使用外部云提供商时，kubelet 还会加上 node.cloudprovider.kubernetes.io/uninitialized 污点。Cloud Controller Manager 填好 spec.providerID（aws:///eu-west-1a/${INSTANCE}）后把它移除。Cluster Autoscaler 用这个 ID 把 Node 与云实例对应起来。`,
        }),
        ev({
          id: "nj14", at: 42100, src: KCM, dst: API, layer: "control", size: "0.6 KB", title: "加污点，分配网段", path: ["kcm", "api"],
          says: "Controller Manager 给 node-3 加上 not-ready 污点，分配下一个空闲的 /24 Pod 网段。",
          info: "PATCH /api/v1/nodes/node-3  taints · spec.podCIDR=10.244.3.0/24",
          decoded: [
            sec("Node Lifecycle Controller", [["Ready", "False"], ["spec.taints", "node.kubernetes.io/not-ready:NoSchedule · :NoExecute", true], ["影响", "就绪前不接收普通 Pod"]]),
            sec("Node IPAM", [["集群 CIDR", "10.244.0.0/16 · --cluster-cidr"], ["已分配", "10.244.1.0/24 node-1 · 10.244.2.0/24 node-2"], ["spec.podCIDR", "10.244.3.0/24", true], ["启用参数", "--allocate-node-cidrs=true"]]),
          ],
        }),
        ev({
          id: "nj15", at: 42200, src: K3, dst: API, layer: "state", size: "0.2 KB", title: "第一份 Lease", path: ["node3", "api"],
          says: "kubelet 创建自己的 Lease，此后每 10 秒续约一次。",
          info: "kube-node-lease/node-3  renewTime",
          decoded: [sec("租约（Lease）", [["holderIdentity", "node-3"], ["leaseDurationSeconds", "40"], ["续约", "每 10 秒一次", true]])],
        }),
      ],
    },
    {
      title: "DaemonSet 开始工作",
      subtitle: "kube-proxy 和 flannel 启动，Node 就绪",
      body: "DaemonSet Controller 看到新 Node，为它创建一个 kube-proxy Pod 和一个 kube-flannel Pod。它们都容忍 not-ready 污点，因为 Node 要靠它们来准备网络。flannel 读取 node-3 的 Pod 网段，写入子网文件，再把 CNI 配置安装到 /etc/cni/net.d。containerd 找到配置后，网络就绪。下次上报状态时，kubelet 写入 Ready=True，Controller Manager 随即移除 not-ready 污点。",
      facts: [
        ["新增 Pod", "kube-proxy-x7t2c · kube-flannel-ds-9wq4n"],
        ["容忍", "not-ready 污点"],
        ["CNI 配置", "/etc/cni/net.d/10-flannel.conflist"],
        ["Node", "Ready=True · 污点已移除"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node3", "node2"],
      events: [
        ev({
          id: "nj16", at: 42300, src: KCM, dst: API, layer: "control", size: "4.0 KB", title: "为 node-3 创建 Pod", path: ["kcm", "api"],
          says: "DaemonSet Controller 给 node-3 分别创建一个 kube-proxy Pod 和一个 kube-flannel Pod。",
          info: "POST …/namespaces/kube-system/pods  kube-proxy-x7t2c · kube-flannel-ds-9wq4n",
          decoded: [sec("DaemonSet Controller", [["kube-proxy", "期望数量 2 → 3", true], ["kube-flannel-ds", "期望数量 2 → 3", true], ["调度方式", "根据 node-3 的名字设置 Node 亲和性"], ["tolerations", "所有 DaemonSet Pod 都容忍 not-ready:NoExecute · 这里两者还容忍全部 NoSchedule 污点"]])],
        }),
        ev({
          id: "nj17", at: 42400, src: API, dst: K3, layer: "control", size: "4.0 KB", title: "kubelet 启动它们", path: ["api", "node3"],
          says: "node-3 上的 kubelet 看到两个 Pod。它们使用宿主机网络，所以即使 CNI 尚未配置，也能启动。",
          info: "WATCH ADDED Pod kube-flannel-ds-9wq4n · nodeName=node-3",
          pods: { node3: ["other", "other"] },
          decoded: [sec("宿主机网络", [["hostNetwork", "true", true], ["重要性", "Pod 网络还没就绪 · 正要靠这两个 Pod 把它建起来"]])],
        }),
        ev({
          id: "nj18", at: 52000, src: FLANNEL, dst: K3, layer: "node", size: " - ", title: "flannel 写入 CNI 配置", path: ["node3", "node3"],
          says: "flannel 根据 node-3 的 Pod 网段写入子网文件，安装 CNI 配置。",
          info: "/run/flannel/subnet.env · /etc/cni/net.d/10-flannel.conflist",
          decoded: [
            sec("subnet.env", [["FLANNEL_NETWORK", "10.244.0.0/16"], ["FLANNEL_SUBNET", "10.244.3.1/24", true], ["FLANNEL_IPMASQ", "true"]]),
            sec("同时发生的事", [["flannel.1", "VXLAN 设备 · 10.244.3.0"], ["路由", "10.244.1.0/24 经 node-1 · 10.244.2.0/24 经 node-2"], ["node-1 和 node-2", "添加经 node-3 到 10.244.3.0/24 的路由"]]),
          ],
        }),
        ev({
          id: "nj19", at: 56000, src: K3, dst: API, layer: "api", size: "1.4 KB", title: "Node 就绪", path: ["node3", "api"],
          says: "containerd 报告网络已就绪，kubelet 随即上报 node-3 已 Ready。",
          info: "PATCH /api/v1/nodes/node-3/status  Ready=True",
          decoded: [sec("Node 状况", [["Ready", "False → True", true], ["原因", "KubeletReady"], ["message", "kubelet is posting ready status"]])],
        }),
        ev({
          id: "nj20", at: 56300, src: KCM, dst: API, layer: "control", size: "0.3 KB", title: "移除污点", path: ["kcm", "api"],
          says: "Node Lifecycle Controller 看到 Ready=True，移除 not-ready 污点。",
          info: "PATCH /api/v1/nodes/node-3 · 移除 node.kubernetes.io/not-ready",
          decoded: [sec("Node Lifecycle Controller", [["Ready", "True"], ["spec.taints", "两个 not-ready 污点都已移除", true], ["node-3", "可以调度普通 Pod"]])],
        }),
      ],
    },
    {
      title: "等待中的 Pod 分到 node-3",
      subtitle: "Node 变化让 Pod 重新入队",
      body: "Scheduler 也在监听 Node。node-3 的更新可能解决 CPU 不足的问题，于是 Scheduler 把等待中的 Pod 移回活跃队列。这一次，node-3 有接近 4 个 CPU 可供分配，通过所有过滤检查，Scheduler 把 Pod 绑定到这里。node-3 上的 kubelet 拉取镜像、启动容器。就绪探针通过后，Pod 加入 Service 的可用端点。",
      facts: [
        ["重新入队的原因", "Node 更新 · NodeResourcesFit 判断可能有帮助"],
        ["绑定到", "node-3"],
        ["Pod IP", "10.244.3.2"],
        ["从 Pending 到 Ready", "本例约 70 秒"],
      ],
      view: "cluster",
      focus: ["api", "sched", "node3"],
      events: [
        ev({
          id: "nj21", at: 56400, src: API, dst: SCHED, layer: "control", size: "3.2 KB", title: "node-3 发生变化", path: ["api", "sched"],
          says: "Scheduler 通过 watch 收到 node-3 的更新，等待中的 Pod 重新入队。",
          info: "WATCH MODIFIED Node node-3 · Ready，无污点",
          decoded: [sec("队列", [["事件", "Node 已更新"], ["NodeResourcesFit 的提示", "Queue · 现在有可能调度这个 Pod", true], [NEW_POD, "unschedulable → active"]])],
        }),
        ev({
          id: "nj22", at: 56450, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-3", path: ["sched", "api"],
          says: "node-3 有足够的资源，Scheduler 把 Pod 绑定到它。",
          info: `POST …/pods/${NEW_POD}/binding · 目标 node-3`,
          pods: { node3: ["other", "other", "starting"] },
          decoded: [sec("过滤", [["node-1", "Insufficient cpu"], ["node-2", "Insufficient cpu"], ["node-3", "空闲 CPU 3.7 核 ✓", true]]), sec("绑定", [["target.name", "node-3", true]])],
        }),
        ev({
          id: "nj23", at: 56500, src: API, dst: K3, layer: "control", size: "2.4 KB", title: "第一个应用 Pod", path: ["api", "node3"],
          says: "node-3 的 kubelet 接手了本机的第一个应用 Pod。",
          info: `WATCH MODIFIED Pod ${NEW_POD} · nodeName=node-3`,
          decoded: [sec("在 node-3 上", [["沙箱", "从 flannel 子网获得 IP 10.244.3.2", true], ["image", "这个 Node 上还没有，现在拉取"]])],
          note: "新 Node 通常还没有你的应用镜像。第一次使用某个镜像的 Pod 要等完整拉取，这往往是启动过程中最耗时的部分。",
        }),
        ev({
          id: "nj24", at: 70000, src: K3, dst: API, layer: "api", size: "1.4 KB", title: "运行并就绪", path: ["node3", "api"],
          says: "容器已运行，就绪探针也通过了。",
          info: `PATCH …/pods/${NEW_POD}/status  Ready=True`,
          pods: { node3: ["other", "other", "v1"] },
          decoded: [sec("状态", [["phase", "Running"], ["Ready", "True", true], ["EndpointSlice", "已将 10.244.3.2:8080 加入 web 的端点"]])],
        }),
      ],
    },
    {
      title: "移除空闲的 Node",
      subtitle: "确认不再需要，排空并关闭实例",
      body: "访问量回落，你把 web 缩回三个副本。ReplicaSet Controller 删除了最新的那个 Pod，正好在 node-3 上。现在 node-3 只运行 DaemonSet Pod，资源请求量远低于容量的一半。Cluster Autoscaler 判定这个 Node 已不再需要。持续 10 分钟后，它给 Node 加上污点，阻止新 Pod 进来。然后通过遵守 PodDisruptionBudget 的驱逐 API 排空需要迁移的 Pod，再请 AWS 终止实例并缩小伸缩组。",
      facts: [
        ["可缩容条件", "请求量低于 50% 且需要迁移的 Pod 能放到别处"],
        ["等待", "10 分钟 · --scale-down-unneeded-time"],
        ["排空", "使用驱逐 API · 遵守 PodDisruptionBudget"],
        ["节点组", "期望容量 3 → 2"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node3", "cloud"],
      events: [
        ev({
          id: "nj25", at: 900000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "缩回三个副本", path: ["you", "api"],
          says: "你把 web 缩回三个副本。node-3 上的 Pod 最新，这次它被删除了。",
          info: "kubectl scale deployment web --replicas=3",
          pods: { node3: ["other", "other"] },
          decoded: [sec("ReplicaSet", [["删除的内容", `${NEW_POD} · 最新创建的 Pod`, true], ["node-3 剩下的 Pod", "kube-proxy · kube-flannel"]])],
        }),
        ev({
          id: "nj26", at: 1500000, src: CA, dst: API, layer: "drop", size: "0.4 KB", title: "闲置满 10 分钟", path: ["node1", "api"],
          says: "node-3 持续 10 分钟不再需要，Cluster Autoscaler 给它添加污点并执行排空。",
          info: "给 node-3 添加污点 · 驱逐不由 DaemonSet 管理的 Pod",
          decoded: [
            sec("node-3", [["请求量", "CPU 约 6% · 低于 0.5 的阈值", true], ["开始闲置的时间", "10 分钟前"], ["需要迁走的 Pod", "无 · 只剩 DaemonSet 管理的 Pod"]]),
            sec("排空 Node", [["污点", "阻止新 Pod 调度到这里"], ["驱逐", "POST …/pods/<name>/eviction · 遵守 PodDisruptionBudget"], ["DaemonSet 管理的 Pod", "保持不动"]]),
          ],
          note: "如果某次驱逐会让可用副本数低于 PodDisruptionBudget 规定的下限，API 会返回 429 Too Many Requests。Cluster Autoscaler 会保留 Node，稍后重试。",
        }),
        ev({
          id: "nj27", at: 1500500, src: CA, dst: AWS, layer: "net", size: "0.5 KB", title: "终止实例", path: ["node1", "cloud"],
          says: "Cluster Autoscaler 用同一次调用终止 node-3 的实例，并调低组的期望容量。",
          info: `autoscaling:TerminateInstanceInAutoScalingGroup ${INSTANCE} · 期望容量减一`,
          decoded: [sec("AWS API", [["InstanceId", INSTANCE], ["ShouldDecrementDesiredCapacity", "true", true], ["实例组", `${ASG} · 3 → 2`]])],
        }),
        ev({
          id: "nj28", at: 1560000, src: AWS, dst: K3, layer: "drop", size: " - ", title: "node-3 消失", path: ["cloud", "node3"],
          says: "实例关闭。AWS 中的实例消失后，对应的 Node 对象也被删除。",
          info: `${INSTANCE} 已终止 · Node node-3 已删除`,
          pods: { node3: undefined },
          decoded: [sec("后续", [["实例", "已终止", true], ["Node node-3", "由 Cloud Controller Manager 删除"], ["Lease", "随 Node 一同删除"], ["10.244.3.0/24", "可以分配给下一个 Node"]])],
          note: "Karpenter 通过 Node 整合做类似的事。它找出可以移除或用更低成本实例替代的 Node，加上 karpenter.sh/disrupted:NoSchedule 污点，再通过驱逐 API 排空它们。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "Pod 无法调度", layer: "control", start: 0, duration: 90 },
    { value: "t2", label: "Cluster Autoscaler 扫描 → 请求 AWS 扩容", layer: "control", start: 90, duration: 8110 },
    { value: "t3", label: "实例启动", layer: "net", start: 9000, duration: 31000 },
    { value: "t4", label: "TLS 引导", layer: "api", start: 40000, duration: 1500 },
    { value: "t5", label: "注册、分配网段、创建 Lease", layer: "api", start: 42000, duration: 200 },
    { value: "t6", label: "flannel 配置完成 → Ready", layer: "node", start: 42300, duration: 14000 },
    { value: "t7", label: "绑定、拉镜像、就绪", layer: "node", start: 56400, duration: 13600 },
  ],
  timingNote: "时间来自一次示例运行。开机时间取决于系统镜像和实例类型，容器镜像拉取时间取决于镜像大小。缩容等待时间采用 Cluster Autoscaler 的默认值。",
  summary: {
    title: "一台机器怎样成为 Node",
    body: "Pod 无法调度时，Cluster Autoscaler 请云平台增加机器。新机器先用短期引导令牌证明身份，取得集群签发的证书，再注册 Node。DaemonSet 完成网络配置前，Node 一直是 NotReady。等 Node 就绪，Scheduler 收到变更，把等待中的 Pod 安排到新 Node。缩容则反过来，先确认 Node 不再需要，再排空，最后终止实例。",
    facts: [
      ["触发条件", "Pod 被标为 Unschedulable"],
      ["身份", "引导令牌 → CSR → system:node:node-3"],
      ["就绪条件", "CNI 配置已安装并生效"],
      ["下一课", "排空 Node"],
    ],
  },
}
