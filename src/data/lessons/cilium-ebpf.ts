import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const API_POD = "api-…-7d9fk"
const KQ9TW = "web-…-kq9tw"
const BUSYBOX = "busybox-…-c4t2m"

export const ciliumEbpf: Lesson = {
  id: "cilium-ebpf",
  lang: "zh-CN",
  title: "Cilium 与 eBPF",
  subtitle: "用身份识别 Pod",
  category: "network",
  seo: {
    title: "Kubernetes 中的 Cilium 与 eBPF",
    description: "看看 Cilium 如何在各 Node 的内核中加载 eBPF 程序，用身份执行网络策略，并接替 flannel、Calico 和 kube-proxy 的工作。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you",
    "cilium-agent · node-1": "node-1", "cilium-agent · node-2": "node-2", "kubelet · node-1": "node-1",
    "kernel · node-1": "node-1", "kernel · node-2": "node-2",
    "containerd · node-1": "node-1", "tc egress bpf · kq9tw veth": "node-1",
    "ipcache · node-1": "node-1", "ipcache · node-2": "node-2",
    "cilium_geneve · node-1": "node-1", "cilium_geneve · node-2": "node-2",
    "eth0 · node-1": "node-1", "iptables · node-1": "node-1",
    "bpf · node-2": "node-2", "bpf_lxc · api veth": "node-2",
    "policy map · api veth": "node-2", "connect4 bpf · node-1": "node-1",
    [KQ9TW]: "Pod kq9tw", [API_POD]: "api Pod", [BUSYBOX]: "busybox Pod",
  },
  overview: {
    body: "还是同一个集群，这次用 Cilium 重建网络。一个 DaemonSet 加上各 Node 内核里的 eBPF 程序，接替了 flannel、Calico 和 kube-proxy。Pod 仍使用普通 IP，每个包经过隧道时也照样要增加封装字节。变化在于内核现在查映射表（map）就能执行策略，数据包穿过隧道时，还会带上一个代表 Pod 标签的数字。",
    facts: [
      ["替代组件", "flannel · Calico · kube-proxy"],
      ["数据路径", "每个 veth 上运行 eBPF · 查映射表，省去遍历 iptables 链"],
      ["身份", "标签 → 数字 · 随包穿过隧道"],
      ["隧道", "Geneve · UDP 6081 · 和 VXLAN 一样增加 50 B"],
    ],
  },
  steps: [
    {
      title: "更换网络组件",
      subtitle: "一个 DaemonSet，两个 Node 的内核",
      body: "这个集群原来用 flannel 连通网络，用 Calico 执行策略，用 kube-proxy 处理 Service。改用 Cilium 后，三者都被移除。每个 Node 运行一个 cilium-agent Pod，由它编译一组 eBPF 程序并加载到本机内核。eBPF 程序是一小段经过验证、由特定事件触发的代码。这里每当数据包经过 Pod 的 veth，内核就运行这段代码。代理负责监听变化、写入配置，程序负责转发、改写和丢包。集群里已经没有 kube-proxy 了。",
      facts: [
        ["移除", "flannel · calico · kube-proxy"],
        ["新增", "cilium-agent DaemonSet · 每个 Node 一个代理"],
        ["内核中", "每个 veth 和隧道设备上都加载 eBPF"],
        ["Pod 感受到", "没有变化 · IP 和 Service 照旧"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd", "node1", "node2"],
      events: [
        ev({
          id: "ce1", at: 0, src: "kubectl", dst: "kube-apiserver", layer: "api", size: "1.4 KB", title: "安装 Cilium", path: ["you", "api"],
          says: "你部署一个 DaemonSet，让每个 Node 都运行一个代理。",
          info: "POST /apis/apps/v1/namespaces/kube-system/daemonsets",
          decoded: [
            sec("请求体 · DaemonSet", [["image", "quay.io/cilium/cilium:v1.17.1"], ["kubeProxyReplacement", "true", true], ["隧道", "geneve · 端口 6081"], ["监听对象", "Pod、Service、策略和身份"]]),
          ],
        }),
        ev({
          id: "ce2", at: 2, src: "kube-apiserver", dst: "etcd", layer: "state", size: "1.1 KB", title: "保存配置", path: ["api", "etcd"],
          says: "DaemonSet 已保存，Kubernetes 照常在每个 Node 启动一个代理 Pod。",
          info: "Txn put /registry/daemonsets/kube-system/cilium",
          decoded: [
            sec("etcd", [["存储键", "/registry/daemonsets/kube-system/cilium"], ["修订号", "52310", true], ["结果", "每个 Node 一个 cilium-agent Pod"]]),
          ],
        }),
        ev({
          id: "ce3", at: 4, src: "kube-apiserver", dst: "cilium-agent · node-1", layer: "control", size: "0.9 KB", title: "node-1 代理启动", path: ["api", "node1"],
          says: "node-1 上的代理在宿主机网络命名空间中启动，开始监听资源变化。",
          info: "cilium-agent · 宿主机网络命名空间 · 健康检查 :9879",
          decoded: [
            sec("节点代理", [["Pod", "cilium-…-t8xwq · 以特权模式运行"], ["监听对象", "Pod、Service、NetworkPolicy 和身份"], ["从不接触", "任何一个传输中的数据包"]]),
          ],
        }),
        ev({
          id: "ce4", at: 4.5, src: "kube-apiserver", dst: "cilium-agent · node-2", layer: "control", size: "0.9 KB", title: "node-2 代理启动", path: ["api", "node2"],
          says: "node-2 上的代理独立完成相同的操作。",
          info: "cilium-agent · 宿主机网络命名空间 · 已建立监听",
          decoded: [
            sec("省去中间层", [["每个 Node", "各有自己的代理和映射表"], ["共享方式", "仅通过 API 共享"], ["flannel · calico", "未运行", true]]),
          ],
        }),
        ev({
          id: "ce5", at: 6, src: "cilium-agent · node-1", dst: "kernel · node-1", layer: "node", size: " - ", title: "加载 BPF", path: ["node1", "node1"],
          says: "代理编译并加载数据包处理程序，配置各个 veth、隧道设备和一组映射表。",
          info: "加载 BPF · 挂载到 tc · 映射表固定在 /sys/fs/bpf",
          decoded: [
            sec("加载的程序", [["bpf_lxc", "每个 Pod 一组程序，分别挂到各自的 veth", true], ["隧道上的 BPF 程序", "在 Geneve 设备上封装和解封装"], ["映射表", "ipcache、策略、服务和连接跟踪"]]),
          ],
          note: "运行前，内核的 BPF 验证器会检查程序是否能终止、内存访问是否安全等。通过后，程序就能在内核空间逐包执行，简单操作只需纳秒级时间。",
        }),
        ev({
          id: "ce6", at: 8, src: "cilium-agent · node-2", dst: "kernel · node-2", layer: "node", size: " - ", title: "node-2 同步完成", path: ["node2", "node2"],
          says: "node-2 也加载了这组程序，原来的网络组件随之退出。",
          info: "加载 BPF · cilium_geneve 取代 flannel.1",
          decoded: [
            sec("替换完成", [["程序", "对象相同，映射表结构也相同"], ["kube-proxy 的规则表", "已移除 · 暂时没有组件为 Service 改写地址", true], ["flannel.1", "已移除 · 由 cilium_geneve 取代", true]]),
          ],
        }),
      ],
    },
    {
      title: "为 Pod 分配身份",
      subtitle: "一组标签变成数字 15361",
      body: "web-…-kq9tw 在 node-1 上启动。containerd 照常调用 CNI 插件，这次插件 cilium-cni 把工作交给了代理。代理接好 veth，还做了一件 flannel 从未做过的事，给 Pod 的一组标签分配编号。如果集群中已有 Pod 使用完全相同的身份标签，就复用那个编号，否则分配一个新的。这里 app=web 对应 15361。今后策略就按这个身份判断。代理把对应关系记入程序都能读取的映射表，10.244.1.12 的身份是 15361，可通过隧道端点 10.0.1.11 到达。",
      facts: [
        ["CNI ADD", "veth · IP 10.244.1.12 · 已挂载 BPF"],
        ["身份", "app=web → 15361 · 每组标签一个编号"],
        ["写入", "ipcache 中记录 IP、身份和隧道端点"],
        ["共享方式", "每个代理通过 API 获取"],
      ],
      view: "node1",
      focus: ["n1.api", "n1.containerd", "n1.cni0", "n1.podA"],
      events: [
        ev({
          id: "ce7", at: 20, src: "kube-apiserver", dst: "kubelet · node-1", layer: "control", size: "0.8 KB", title: "照常启动", path: ["n1.api", "n1.kubelet"],
          says: "和之前一样，kubelet 发现新 Pod，请求创建沙箱。",
          info: "WATCH ADDED Pod web-…-kq9tw · node-1",
          decoded: [
            sec("数据包走的路径没变", [["kubelet", "创建沙箱"], ["containerd", "调用 CNI ADD"], ["插件", "现在是 cilium-agent，原来是 flannel", true]]),
          ],
        }),
        ev({
          id: "ce8", at: 22, src: "containerd · node-1", dst: "cilium-agent · node-1", layer: "node", size: " - ", title: "CNI ADD", path: ["n1.kubelet", "n1.containerd"],
          says: "containerd 调用 CNI 插件，插件把配置工作交给代理。",
          info: "CNI ADD · netns /var/run/netns/cni-8f31…",
          decoded: [
            sec("网络连接方式", [["veth", "lxc3a1f ⇄ eth0 · 接入 Pod 的网络命名空间"], ["地址", "10.244.1.12/32 · 依靠路由，无网桥子网", true], ["bpf_lxc", "挂在 veth 上，双向生效"]]),
          ],
        }),
        ev({
          id: "ce9", at: 24, src: "cilium-agent · node-1", dst: "cilium-agent · node-1", layer: "control", size: " - ", title: "身份 15361", path: ["n1.containerd", "n1.containerd"],
          says: "这组标签获得了身份编号 15361。后面的策略检查会使用这个编号。",
          info: "查询标签组合 → 没有现成的身份 → 分配 15361",
          decoded: [
            sec("身份 15361", [["标签", "k8s:app=web · k8s:io.kubernetes.pod.namespace=default"], ["分配结果", "最先见到这组标签的代理负责创建", true], ["身份编号", "编号可以任意分配，身份由标签决定"], ["ipcache", "10.244.1.12 → 15361 → 隧道 10.0.1.11"]]),
          ],
          note: "各代理通过 CiliumIdentity 对象读取同一个编号，无需自己重新计算。即使两个带 app=web 标签的 Pod 位于不同 Node，从未通信，也会共用 15361。",
        }),
        ev({
          id: "ce10", at: 26, src: "cilium-agent · node-1", dst: "kube-apiserver", layer: "api", size: "0.4 KB", title: "通过 API 共享", path: ["n1.containerd", "n1.api"],
          says: "身份信息提交给 API Server，其他代理通过 watch 收到更新。",
          info: "POST /apis/cilium.io/v2/ciliumidentities · name 15361",
          decoded: [
            sec("CiliumIdentity", [["对象", "15361 · 标签 app=web"], ["使用方", "每个代理都通过 watch 获取"], ["node-2 获得的信息", "10.244.1.12 → 15361 → 经由 10.0.1.11", true]]),
          ],
        }),
      ],
    },
    {
      title: "把策略写进映射表",
      subtitle: "按身份查询允许列表",
      body: "上一课的 NetworkPolicy 原封不动地保留了下来。对于带 app:api 标签的 Pod，策略只允许来自 app:web Pod 的请求访问 TCP 8080 端口。Calico 会在每个 Node 上把标签转换成 IP 集合和 iptables 链。现在 node-2 上的代理只需为 api Pod 的 veth 算出一条判定规则，即身份 15361 访问 TCP 8080 时允许通过。它把结果写进一张 BPF 映射表，剩下的工作交给内核。",
      facts: [
        ["同一条策略", "app:api · 允许 app:web 访问 8080"],
        ["Calico 的做法", "标签 → IP 集合 → iptables 链"],
        ["Cilium 的做法", "标签 → 身份 → 一条映射记录"],
        ["开销", "写入一次映射表 · 无需重建规则链"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.cni0"],
      events: [
        ev({
          id: "ce11", at: 40, src: "kube-apiserver", dst: "cilium-agent · node-2", layer: "control", size: "1.0 KB", title: "监听同一条策略", path: ["n2.api", "n2.cni0"],
          says: "node-2 的代理收到策略，编译本机需要执行的部分。",
          info: "WATCH ADDED NetworkPolicy api-allow-web",
          decoded: [
            sec("代理的计算结果", [["端点", `${API_POD} · 10.244.2.19`], ["允许", "身份 15361 · TCP 8080", true], ["其余流量", "默认拒绝"]]),
          ],
        }),
        ev({
          id: "ce12", at: 42, src: "cilium-agent · node-2", dst: "policy map · api veth", layer: "node", size: " - ", title: "写入一条记录", path: ["n2.cni0", "n2.cni0"],
          says: "整条策略变成了 api Pod 的 veth 所用映射表中的一条记录。",
          info: "更新映射表 cilium_policy_… · 键 (15361, TCP, 8080) = ALLOW",
          decoded: [
            sec("用映射表代替规则链", [["查询键", "来源身份 15361 · TCP · 8080"], ["值", "ALLOW", true], ["查询开销", "一次哈希查询 · 时间复杂度 O(1)"], ["Pod IP 变化时", "无需改写"]]),
          ],
        }),
        ev({
          id: "ce13", at: 44, src: "kube-apiserver", dst: "cilium-agent · node-2", layer: "control", size: "0.8 KB", title: "第 4 个 web Pod", path: ["n2.api", "n2.cni0"],
          says: "node-1 又启动了一个 web Pod，node-2 内核里的策略完全不用改。",
          info: "WATCH ADDED Pod web-…-q7d2h · node-1",
          pods: { node1: ["other", "other", "v1", "starting"] },
          decoded: [
            sec("与 Calico 对照", [["Calico 的做法", "在每个 Node 上把 10.244.1.31 加入 IP 集合"], ["Cilium", "标签相同 → 身份仍是 15361，已有规则允许它访问", true], ["node-2 的内核", "没有变化"]]),
          ],
        }),
        ev({
          id: "ce14", at: 46, src: "cilium-agent · node-2", dst: "ipcache · node-2", layer: "node", size: " - ", title: "只更新地址", path: ["n2.cni0", "n2.cni0"],
          says: "只需记录一条新的地址信息，这个新 IP 的身份也是 15361。",
          info: "ipcache += 10.244.1.31/32 → 15361 → 隧道 10.0.1.11",
          pods: { node1: ["other", "other", "v1", "v1"] },
          decoded: [
            sec("发生了哪些变化", [["访问的映射表", "ipcache · 增加一条前缀", true], ["策略映射表", "未改动"], ["iptables", "未查询"]]),
          ],
        }),
      ],
    },
    {
      title: "从 veth 发出",
      subtitle: "先检查出站策略，再做 Geneve 封装",
      body: "和NetworkPolicy 那一课一样，kq9tw 用 curl 直接访问 api Pod，从 10.244.1.12 连到 10.244.2.19:8080。SYN 离开容器后，最先遇到的是代理挂在 veth 上的程序。它先检查出站策略。没有策略选中 kq9tw 的出站流量，放行。接着它在 ipcache 查询目标地址，发现 10.244.2.19 的身份是 16001，位于隧道另一端。于是程序把包交给 cilium_geneve 设备，用 Geneve 和 UDP 6081 封装。头部有个 24 位的网络标识符，flannel 以前把它固定设为 1，这里则填上 kq9tw 自己的身份 15361。",
      facts: [
        ["请求", "10.244.1.12 → 10.244.2.19:8080"],
        ["出站", "没有策略选中 kq9tw → 允许"],
        ["ipcache 结果", "10.244.2.19 → 身份 16001 · 经 10.0.1.12"],
        ["封装", "Geneve 6081 · +50 B · VNI = 源身份 15361"],
      ],
      view: "node1",
      focus: ["n1.podA", "n1.cni0", "n1.flannel", "n1.eth0"],
      events: [
        ev({
          id: "ce15", at: 60, src: KQ9TW, dst: "tc egress bpf · kq9tw veth", layer: "net", size: "74 B", title: "第一站是 veth", path: ["n1.podA", "n1.cni0"],
          says: "SYN 先交给 veth 上的程序处理，此时无需经过网桥端口或遍历 iptables 链。",
          info: "SYN 10.244.1.12:41244 → 10.244.2.19:8080",
          decoded: [
            sec("tc 出站处理", [["操作者", "bpf_lxc · 由代理挂载"], ["出站查询", "没有出站策略 → 允许"], ["接下来", "在 ipcache 中查询目的地址", true]]),
          ],
        }),
        ev({
          id: "ce16", at: 60.01, src: "ipcache · node-1", dst: "ipcache · node-1", layer: "net", size: " - ", title: "10.244.2.19 在哪", path: ["n1.cni0", "n1.flannel"],
          says: "查一次表就知道，这个地址的身份是 16001，位于隧道对面的 node-2。",
          info: "查询 10.244.2.19/32 →（16001，隧道 10.0.1.12）",
          decoded: [
            sec("ipcache", [["前缀", "10.244.2.19/32"], ["身份", "16001 · app=api"], ["隧道端点", "10.0.1.12 · node-2", true], ["封装", "当前程序设置参数，由 cilium_geneve 完成封装"]]),
          ],
        }),
        ev({
          id: "ce17", at: 60.02, src: "cilium_geneve · node-1", dst: "cilium_geneve · node-1", layer: "net", size: "124 B", title: "把身份装进包", path: ["n1.flannel", "n1.flannel"],
          says: "数据包封装进 Geneve，头部的网络标识符填入 kq9tw 的身份。",
          info: "Geneve · VNI 15361 表示发送方的身份",
          frame: [
            layer("Ethernet", "外层 MAC · 发往 node-2", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 6081", 8), layer("Geneve", "VNI 15361 · 发送方身份", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.12 → 10.244.2.19", 20, true), layer("TCP", "41244 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("隧道标识（VNI）", [["VNI", "15361 · 发送方身份，写在头部中", true], ["封装总开销", "50 B · IP 20 + UDP 8 + Geneve 8 + 内层以太网 14"], ["MTU", "Pod 接口为 1450，CNI 配置网络时设定"]]),
          ],
          note: "隧道封装和 flannel 一样增加 50 字节。变化只在一个字段。flannel 用 VNI 区分网络，Cilium 在这里用它表示发送方 Pod 的标签，因此接收方看到包就知道来源身份。",
        }),
        ev({
          id: "ce18", at: 60.05, src: "cilium_geneve · node-1", dst: "eth0 · node-1", layer: "net", size: "124 B", title: "交给 eth0", path: ["n1.flannel", "n1.eth0"],
          says: "底层网络看到的仍是普通 UDP 包，只是端口从 8472 换成了 6081。",
          info: "UDP 10.0.1.11:44123 → 10.0.1.12:6081",
          decoded: [
            sec("eth0 看到的包", [["源地址", "10.0.1.11:44123"], ["目标地址", "10.0.1.12:6081"], ["载荷", "底层网络不解析 · Geneve 头与内层包"]]),
          ],
        }),
      ],
    },
    {
      title: "经过底层网络",
      subtitle: "一个 UDP 包带着一个编号",
      body: "两个 Node 之间传输的是一个普通 UDP 包。Cilium 已完成策略判断、确定隧道并写入身份，Node 间的网络无需了解这些细节。和使用 flannel 时一样，沿途路由器只看外层包头。区别藏在 VNI 字段里的数字中。",
      facts: [
        ["底层网络看到", "10.0.1.11 ⇄ 10.0.1.12 · UDP 6081"],
        ["VNI", "15361 · 发送方的身份"],
        ["内层包", "10.244.1.12 → 10.244.2.19 · SYN"],
        ["封装", "50 B · 与 flannel 相同"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "ce19", at: 60.3, src: "node-1", dst: "node-2", layer: "net", size: "124 B", title: "普通 UDP 包", path: ["node1", "node2"],
          says: "一个 UDP 包穿过底层网络，24 位的 VNI 中带着发送方的身份。",
          info: "10.0.1.11:44123 → 10.0.1.12:6081 · 传输约 0.29 ms",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "44123 → 6081", 8), layer("Geneve", "VNI 15361 · 发送方身份", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.12 → 10.244.2.19", 20, true), layer("TCP", "41244 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("外层 · 底层网络能看到的全部内容", [["源地址", "10.0.1.11 · node-1"], ["目标地址", "10.0.1.12:6081 · node-2"], ["VNI", "15361 · 用一个数字表示一组标签", true]]),
            sec("内层 · 封装起来的载荷", [["源地址", "10.244.1.12:41244"], ["目标地址", "10.244.2.19:8080"], ["底层网络是否按内层地址转发", "否"]]),
          ],
        }),
      ],
    },
    {
      title: "接收端如何判定",
      subtitle: "按身份查一次表",
      body: "node-2 的隧道程序解开封装，读出 VNI 中的源身份 15361。标签信息随包而来，无需询问 API Server、查询 IP 集合或联系其他 Node。再往前就是 api Pod 的 veth，程序在这里完成全部策略检查，在映射表中查询（身份 15361，TCP，8080）。对应记录写着 ALLOW。调用 connect() 约 0.4 ms 后，SYN 就进入了 Pod 的网络命名空间。",
      facts: [
        ["从 VNI 读取", "源身份 15361 · 无需额外查询"],
        ["检查", "map[(15361, TCP, 8080)] → ALLOW"],
        ["开销", "一次哈希查找 · 无需逐条遍历"],
        ["送达时间", "调用 connect() 后约 0.4 ms"],
      ],
      view: "node2",
      focus: ["n2.flannel", "n2.cni0"],
      events: [
        ev({
          id: "ce20", at: 60.35, src: "cilium_geneve · node-2", dst: "bpf · node-2", layer: "net", size: "74 B", title: "解封装，读取身份", path: ["n2.flannel", "n2.flannel"],
          says: "隧道程序解开封装，直接从 VNI 读出身份。",
          info: "解封装 · VNI → 来源身份 15361",
          decoded: [
            sec("解封装", [["外层封装", "已去掉 50 B"], ["VNI", "来源身份 15361 → 随包保留", true], ["是否需要询问其他组件", "无需询问 · 代表标签的身份编号已随包到达"]]),
          ],
        }),
        ev({
          id: "ce21", at: 60.4, src: "bpf_lxc · api veth", dst: "bpf_lxc · api veth", layer: "net", size: " - ", title: "完成策略检查", path: ["n2.flannel", "n2.cni0"],
          says: "在 api Pod 的 veth 上查一次表就完成了策略检查，结果是允许。",
          info: "查映射表 (15361, TCP, 8080) → ALLOW",
          decoded: [
            sec("查询映射表", [["查询键", "身份 15361 · TCP · 8080"], ["值", "ALLOW", true], ["遍历的规则", "0 条 · 哈希查询直接给出结果"], ["映射表为空时", "默认拒绝"]]),
          ],
        }),
        ev({
          id: "ce22", at: 60.5, src: "bpf_lxc · api veth", dst: API_POD, layer: "net", size: "74 B", title: "进入 Pod", path: ["n2.cni0", "n2.podB"],
          says: "SYN 进入 Pod，连接开始建立。从 Pod 看来，与原来的 flannel 集群没有差别。",
          info: "SYN 到达网络命名空间内的 eth0 · 客户端 10.244.1.12:41244",
          decoded: [
            sec("应用看到的包", [["数据包", "普通数据包 · 来自邻居 10.244.1.12"], [API_POD, "在 :8080 接收连接", true], ["耗时", "≈ 0.4 ms · 和 VXLAN 在同一量级"]]),
          ],
        }),
        ev({
          id: "ce23", at: 60.8, src: API_POD, dst: KQ9TW, layer: "net", size: "74 B", title: "回复也带身份", path: ["n2.podB", "n2.cni0"],
          says: "返回的 SYN-ACK 在 VNI 里带上了 api 自己的身份。",
          info: "封装 · VNI 16001 → node-1",
          decoded: [
            sec("回包", [["封装", "路径相同，方向相反"], ["VNI", "api 的身份 16001"], ["在 node-1 上", "仍然只查一次，这次查出站策略", true]]),
          ],
        }),
      ],
    },
    {
      title: "再看一次丢包",
      subtitle: "查不到允许记录会怎样",
      body: "busybox 也发起同样的请求。它的标签对应身份 46321，允许规则里没有这个编号。直到最后一次查表，两个请求走的路都一样。但这次查不到 map[(46321, TCP, 8080)]。目标 Pod 的入站流量已隔离，查不到允许记录就意味着默认拒绝。SYN 在 veth 上被丢弃，没进入 Pod 的网络命名空间。TCP 重传几次，curl 超时。和 Calico 丢包时一样没有回应，整个过程没经过任何 iptables 链。",
      facts: [
        ["来源", "busybox · 身份 46321 · 无匹配规则"],
        ["查询", "(46321, TCP, 8080) → 未找到"],
        ["判定", "在 veth 上执行 DROP · 尚未进入网络命名空间"],
        ["未命中开销", "同样只需一次哈希查找"],
      ],
      view: "node2",
      focus: ["n2.flannel", "n2.cni0"],
      events: [
        ev({
          id: "ce24", at: 70, src: "cilium_geneve · node-2", dst: "bpf_lxc · api veth", layer: "net", size: "124 B", title: "同一路径，不同编号", path: ["n2.flannel", "n2.cni0"],
          says: "busybox 的 SYN 沿相同路径抵达，带着另一个身份编号。",
          info: "SYN 10.244.1.30:42322 → 10.244.2.19:8080 · VNI 46321",
          decoded: [
            sec("到这里为止都一样", [["外层封装", "同样增加 50 B"], ["VNI", "身份 46321 · 对应 busybox 的标签", true], ["目前的转发差异", "暂无"]]),
          ],
        }),
        ev({
          id: "ce25", at: 70.1, src: "bpf_lxc · api veth", dst: "bpf_lxc · api veth", layer: "net", size: " - ", title: "未命中就拒绝", path: ["n2.cni0", "n2.cni0"],
          says: "表里没有这条允许记录，判定到此结束。",
          info: "查映射表 (46321, TCP, 8080) → 未找到 → 默认拒绝",
          decoded: [
            sec("查询映射表", [["查询键", "身份 46321 · TCP · 8080"], ["值", "未命中 · 表中没有这个键", true], ["default", "拒绝"], ["遍历规则", "没有需要遍历的规则列表"]]),
          ],
        }),
        ev({
          id: "ce26", at: 70.2, src: "bpf_lxc · api veth", dst: "bpf_lxc · api veth", layer: "drop", size: " - ", title: "丢弃", path: ["n2.cni0", "n2.cni0"],
          says: "数据包在 veth 上被丢弃，应用毫无察觉，curl 最终超时。",
          info: "DROP ×3 · 重试发送的 SYN 全部被丢弃",
          decoded: [
            sec("计数器", [["映射表计数器", "[pkts: 3 · bytes: 180]", true], ["是否送达 Pod", "0 个数据包"], ["curl 输出", "连接超时，没有收到拒绝连接的响应"]]),
          ],
          note: "Calico 需要维护规则链和 IP 集合。这里一次哈希查找未命中就得出了相同结果。应用看到的情形也一样，什么请求都没收到。",
        }),
      ],
    },
    {
      title: "没有 kube-proxy 的 Service",
      subtitle: "在套接字上改写地址",
      body: "kube-proxy 还有一项工作需要接手，把 Service 地址换成 Pod 地址。现在也由代理加载的程序完成，其中一个程序甚至不用挂到网卡上。busybox 连接 Service web 10.96.120.15:80 时，挂在 connect() 调用上的 BPF 程序查询后端，随机选中本机的 web-…-kq9tw。在任何数据包产生之前，它就把套接字的目标改为 10.244.1.12:8080。系统从未构造过以 ClusterIP 为目标的包。",
      facts: [
        ["连接地址", "10.96.120.15:80 · Service web"],
        ["挂载点", "cgroup/connect4 · 调用 connect() 时"],
        ["改写", "套接字目标 → 10.244.1.12:8080 · 本机后端"],
        ["远端后端", "同样先改套接字，再走隧道"],
      ],
      view: "node1",
      focus: ["n1.iptables", "n1.cni0", "n1.podA"],
      events: [
        ev({
          id: "ce27", at: 80, src: "cilium-agent · node-1", dst: "iptables · node-1", layer: "node", size: " - ", title: "旧规则已移除", path: ["n1.iptables", "n1.iptables"],
          says: "kube-proxy 原来维护的规则已经清空，访问服务不再需要遍历这些链。",
          info: "iptables-save | grep KUBE-SVC →（空）",
          decoded: [
            sec("原来由 kube-proxy 负责的部分", [["KUBE-SVC 链", "已移除 · kube-proxy 未运行", true], ["每个 Service", "原来约 5 条规则，每条新连接都要顺序匹配"], ["现在由谁负责", "代理维护的映射表"]]),
          ],
        }),
        ev({
          id: "ce28", at: 80.05, src: BUSYBOX, dst: "connect4 bpf · node-1", layer: "node", size: " - ", title: "拦截 connect()", path: ["n1.podB", "n1.cni0"],
          says: "程序截获 connect() 调用，在生成数据包前就把套接字指向本机 Pod。",
          info: "connect(10.96.120.15:80) → 触发钩子",
          decoded: [
            sec("cgroup/connect4", [["挂钩点", "调用套接字函数时触发"], ["后端", "{10.244.1.12:8080 本地 · 10.244.2.17、10.244.2.18 远端}"], ["选中的后端", "10.244.1.12 · 随机选中，这次在本机"], ["套接字目标地址", "10.96.120.15:80 → 10.244.1.12:8080", true], ["发给虚拟 IP 的包", "根本没有构造这个包", true]]),
          ],
        }),
        ev({
          id: "ce29", at: 80.4, src: BUSYBOX, dst: KQ9TW, layer: "net", size: "74 B", title: "直接发给 Pod", path: ["n1.cni0", "n1.podA"],
          says: "整个 Service 调用只需要在同一 Node 的两个 Pod 之间发送普通数据包。",
          info: "SYN 10.244.1.30:42322 → 10.244.1.12:8080",
          frame: [
            layer("Ethernet", "busybox → kq9tw", 14), layer("IPv4", "10.244.1.30 → 10.244.1.12", 20), layer("TCP", "42322 → 8080 [SYN]", 40),
          ],
          decoded: [
            sec("无需虚拟 IP 和隧道", [["目标地址", "Pod IP · 在套接字层改写", true], ["路径", "veth → veth · 一次 BPF 重定向"], ["回包", "同一个套接字 · 应用以为自己连的是虚拟 IP"]]),
          ],
          note: "如果选中远端后端，套接字会指向远端 Pod 的 IP，数据包就走前面那条 Geneve 隧道。对于套接字挂载点看不到的流量，比如从 Node 外进入的数据包，才需要在 tc 处逐包改写服务地址。代理还能把包含双方身份的流量记录报告给 Hubble。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "部署 Cilium，加载 BPF", layer: "node", start: 0, duration: 8 },
    { value: "t2", label: "分配身份 15361", layer: "control", start: 20, duration: 6 },
    { value: "t3", label: "策略写入映射表", layer: "control", start: 40, duration: 6 },
    { value: "t4", label: "tc 出站检查与 Geneve 封装", layer: "net", start: 60, duration: 0.3 },
    { value: "t5", label: "底层网络从 node-1 转发到 node-2", layer: "net", start: 60.3, duration: 0.05 },
    { value: "t6", label: "按身份查表 → 放行", layer: "net", start: 60.35, duration: 0.45 },
    { value: "t7", label: "身份未命中 → 丢弃", layer: "drop", start: 70, duration: 0.2 },
    { value: "t8", label: "无需 kube-proxy 的服务调用", layer: "node", start: 80, duration: 0.4 },
  ],
  summary: {
    title: "让内核识别标签",
    body: "Cilium 让可编程的内核处理网络流量。代理把标签转换成身份，依据身份写入映射表，并在各个 veth 和隧道设备上加载经过验证的小程序。数据包带着 Pod 身份穿过隧道，接收方只需查一次哈希表就能判断是否放行。Pod 换了 Node 也无需重写基于身份的策略。访问 Service 同样可以通过查表完成，有时甚至发生在生成数据包之前。",
    facts: [
      ["代理", "监听 · 编译 · 写入映射表"],
      ["内核", "判定 · 隧道封装 · 地址改写 · 丢包"],
      ["数据包", "携带代表标签的身份 15361"],
      ["下一课", "用 Istio 搭建服务网格"],
    ],
  },
}
