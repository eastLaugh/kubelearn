import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const SENDER = "web-…-x2kqp"
const PEER = "web-…-p8m4z"
const PEER_MAC = "5a:1d:e8:77:c4:18"

export const podToPodSameNode: Lesson = {
  id: "pod-to-pod-same-node",
  lang: "zh-CN",
  title: "同一 Node 上的 Pod 如何通信",
  subtitle: "veth 接口对与网桥",
  category: "network",
  seo: {
    title: "Kubernetes 同一 Node 上的 Pod 网络",
    description: "跟踪同一 Node 上的两个 Pod 如何通过 veth 接口对、Linux 网桥和 ARP 直接交换以太网帧，了解为什么这里用不到隧道和 NAT。",
  },
  actors: ["node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [SENDER]: "web · x2kqp", veth3b1c: "eth0 · x2kqp",
    [PEER]: "web · p8m4z", veth7c92: "eth0 · p8m4z",
  },
  overview: {
    body: "同一 Node 上的两个 Pod 各用一对虚拟网卡连到 Linux 网桥。它们都在 10.244.2.0/24 子网内，可以直接交换以太网帧，省去了叠加网络封装和地址转换。这是集群里最快的一条通信路径。",
    facts: [
      ["发送方", `${SENDER} · 10.244.2.17`],
      ["接收方", `${PEER} · 10.244.2.18:8080`],
      ["共用子网", "node-2 上的 cni0 · 10.244.2.0/24"],
      ["往返耗时", "约 0.3 ms · 无隧道、无 NAT"],
    ],
  },
  steps: [
    {
      title: "进入发送方 Pod",
      subtitle: "应用发起连接",
      body: "先看 node-2 上的 web-…-x2kqp。应用调用 connect() 连接 10.244.2.18:8080，目标是同 Node 的另一个 Pod p8m4z。内核选用临时端口 46118，构造一个 74 字节的 SYN 包。由于还不知道对方的 MAC 地址，内核先把包放进队列。",
      facts: [
        ["调用", "connect(10.244.2.18:8080)"],
        ["本地地址", "10.244.2.17:46118（临时端口）"],
        ["MSS", "1410 · 从 MTU 1450 中扣除 40 字节的 IP 和 TCP 头"],
      ],
      view: "pod",
      focus: ["p.app", "p.eth0"],
      events: [
        ev({
          id: "sn1", at: 0, src: "web · x2kqp", dst: "eth0 · x2kqp", layer: "net", size: " - ", title: "调用 connect()", path: ["p.app", "p.eth0"],
          says: "应用请求内核与对端 Pod 的 IP 建立 TCP 连接。",
          info: "connect(10.244.2.18:8080) · 来源 10.244.2.17:46118",
          decoded: [sec("系统调用", [["调用", "connect(fd, 10.244.2.18:8080)"], ["本地地址", "10.244.2.17 · 选用端口 46118", true], ["状态", "SYN_SENT"]])],
        }),
        ev({
          id: "sn2", at: 0.005, src: "eth0 · x2kqp", dst: "eth0 · x2kqp", layer: "net", size: "74 B", title: "SYN 排队", path: ["p.eth0", "p.eth0"],
          says: "内核生成 SYN 包，等查到邻居的 MAC 地址再发出。",
          info: "SYN 已构造，等待下一跳的 MAC 地址",
          frame: [layer("Ethernet", "尚无目标 MAC", 14), layer("IPv4", "10.244.2.17 → 10.244.2.18", 20), layer("TCP", "46118 → 8080 [SYN]", 40)],
          decoded: [sec("TCP · SYN", [["源地址", "10.244.2.17:46118"], ["目标地址", "10.244.2.18:8080"], ["标志位", "SYN · 窗口大小 64240"], ["最大报文段长度（MSS）", "1410"]])],
          note: "这里 eth0 的 MTU 仍是 1450，因为同一个接口还要和其他 Node 上的 Pod 通信，需为 VXLAN 封装预留 50 字节。",
        }),
      ],
    },
    {
      title: "确定下一跳",
      subtitle: "先查路由，再用 ARP 查地址",
      body: "发送方 Pod 的网络命名空间里有一条直连路由，10.244.2.0/24 走 eth0。因此内核知道 10.244.2.18 是同网段的邻居，可以直接用 ARP 查询它的 MAC 地址，无需经过网关。网桥向其他端口广播请求。40 微秒后，p8m4z 的内核回复了自己的 MAC 地址。",
      facts: [
        ["路由", "10.244.2.0/24 dev eth0 · scope link"],
        ["ARP 应答", `10.244.2.18 对应 5a:1d:…:18`],
        ["耗时", "约 40 µs"],
      ],
      view: "pod",
      focus: ["p.eth0", "p.veth"],
      events: [
        ev({
          id: "sn3", at: 0.01, src: "eth0 · x2kqp", dst: "eth0 · x2kqp", layer: "net", size: " - ", title: "查询路由", path: ["p.eth0", "p.eth0"],
          says: "路由表显示目标就在本子网内，无需网关或隧道。",
          info: "ip route get 10.244.2.18 → dev eth0 src 10.244.2.17",
          decoded: [sec("路由表 · Pod 网络命名空间", [["10.244.2.0/24", "dev eth0 src 10.244.2.17（直连）"], ["default", "via 10.244.2.1 dev eth0"], ["结果", "同一链路 → 直接用 ARP 查询 10.244.2.18", true]])],
        }),
        ev({
          id: "sn4", at: 0.02, src: "eth0 · x2kqp", dst: "veth3b1c", layer: "net", size: "42 B", title: "ARP 请求", path: ["p.eth0", "p.veth"],
          says: "谁拥有 10.244.2.18？网桥把这个问题广播给相连的设备。",
          info: "ARP 查询 · 谁是 10.244.2.18？请回复 10.244.2.17",
          frame: [layer("Ethernet", "ff:ff:ff:ff:ff:ff · 广播", 14), layer("ARP", "谁持有 10.244.2.18？", 28)],
          decoded: [sec("ARP 请求", [["操作码", "1 · 请求"], ["发送方", "10.244.2.17 (6e:9c:…:17)"], ["目标", "10.244.2.18"]])],
        }),
        ev({
          id: "sn5", at: 0.06, src: "veth3b1c", dst: "eth0 · x2kqp", layer: "net", size: "42 B", title: "ARP 应答", path: ["p.veth", "p.eth0"],
          says: "p8m4z 回复，自己的 MAC 地址是 5a:1d:…:18。",
          info: `10.244.2.18 的 MAC 地址是 ${PEER_MAC}`,
          frame: [layer("Ethernet", "单播至 6e:9c:…:17", 14), layer("ARP", "10.244.2.18 的 MAC 为 5a:1d:…:18", 28)],
          decoded: [sec("ARP 应答", [["操作码", "2 · 应答"], ["10.244.2.18", `对应的 MAC 地址是 ${PEER_MAC}`, true], ["已缓存", "邻居表项 · 过期后刷新"]])],
          note: "网桥从来往的 ARP 帧中学到了两个 MAC 地址各在哪个端口，接下来的 SYN 就不用向所有端口转发了。",
        }),
      ],
    },
    {
      title: "通过网桥",
      subtitle: "一次二层交换",
      body: "回到 node-2。veth 的两端分别位于 Pod 和 Node 的网络命名空间。Pod 从 eth0 发出的数据会出现在 Node 的 veth3b1c 上。它是 cni0 网桥的一个端口。网桥在转发数据库中查找 5a:1d:…:18，只把帧发到通往 p8m4z 的 veth7c92 端口。",
      facts: [
        ["入端口", "veth3b1c"],
        ["转发数据库（FDB）", "5a:1d:…:18 → veth7c92"],
        ["是否泛洪", "否 · 已通过 ARP 学到端口"],
      ],
      view: "node2",
      focus: ["n2.podA", "n2.cni0", "n2.podB"],
      events: [
        ev({
          id: "sn6", at: 0.08, src: SENDER, dst: "veth3b1c", layer: "net", size: "74 B", title: "经过 veth", path: ["n2.podA", "n2.cni0"],
          says: "封装好的帧从 Pod 的 eth0 发出，到达同一对 veth 在 Node 上的另一端。",
          info: "eth0（Pod 网络命名空间）→ veth3b1c（Node 网络命名空间）",
          frame: [layer("Ethernet", "目标 5a:1d:…:18", 14), layer("IPv4", "10.244.2.17 → 10.244.2.18", 20), layer("TCP", "46118 → 8080 [SYN]", 40)],
          decoded: [sec("veth 接口对", [["Pod 端", "eth0 · 在网络命名空间内"], ["节点端", "veth3b1c · cni0 的一个端口", true]])],
        }),
        ev({
          id: "sn7", at: 0.09, src: "cni0", dst: "cni0", layer: "net", size: " - ", title: "查询 FDB", path: ["n2.cni0", "n2.cni0"],
          says: "cni0 像交换机一样按目标 MAC 地址查表，选中一个端口。",
          info: "网桥 FDB · 5a:1d:…:18 dev cni0 → 端口 veth7c92",
          decoded: [sec("转发数据库（FDB）", [["查询", "5a:1d:…:18"], ["端口", "veth7c92 · p8m4z 的 veth", true], ["泛洪", "不需要 · ARP 交互时已学到地址"]])],
        }),
        ev({
          id: "sn8", at: 0.095, src: "cni0", dst: "veth7c92", layer: "net", size: "74 B", title: "转发", path: ["n2.cni0", "n2.podB"],
          says: "网桥从选中的端口发出帧，交给另一端的 Pod。",
          info: "帧从端口 veth7c92 发出",
          decoded: [sec("以太网帧", [["目标 MAC", "5a:1d:…:18 · p8m4z 的 eth0"], ["载荷", "SYN 10.244.2.17:46118 → :8080"]])],
        }),
      ],
    },
    {
      title: "进入接收方 Pod",
      subtitle: "直接使用可路由的 Pod IP",
      body: "veth 的另一端位于 p8m4z 的网络命名空间里，因此帧直接出现在它的 eth0 上。监听 0.0.0.0:8080 的应用接受连接，看到客户端地址是 10.244.2.17:46118。两个 Pod 位于同一子网，沿途没有地址转换。",
      facts: [
        ["Pod 端", "独立网络命名空间中的 eth0 · 10.244.2.18"],
        ["看到的对端地址", "10.244.2.17:46118"],
        ["NAT", "无"],
      ],
      view: "node2",
      focus: ["n2.cni0", "n2.podB"],
      events: [
        ev({
          id: "sn9", at: 0.1, src: "veth7c92", dst: PEER, layer: "net", size: "74 B", title: "跨过命名空间", path: ["n2.podB", "n2.podB"],
          says: "veth 的另一端就在接收方 Pod 内，帧直接到达它的 eth0。",
          info: "数据到达 p8m4z 网络命名空间内的 eth0",
          decoded: [sec("veth 接口对 · 另一端", [["节点端", "veth7c92 · Node 网络命名空间"], ["Pod 端", "eth0 · 10.244.2.18，位于自己的网络命名空间", true]])],
        }),
        ev({
          id: "sn10", at: 0.12, src: PEER, dst: PEER, layer: "net", size: " - ", title: "接受连接", path: ["n2.podB", "n2.podB"],
          says: "应用接受连接，看到发送方的原始 IP 10.244.2.17。",
          info: "accept() · 收到来自 10.244.2.17:46118 的连接",
          decoded: [sec("套接字 · p8m4z", [["监听地址", "0.0.0.0:8080"], ["对端地址", "10.244.2.17:46118", true], ["地址改写", "无 · 两边都是实际 IP"]])],
          note: "集群内各 Node 都有到 10.244.2.17 的路由，接收方能直接回复。这个示例中，访问 Service 或外部地址时才可能需要 NAT。",
        }),
      ],
    },
    {
      title: "沿原路返回",
      subtitle: "SYN-ACK、GET 和 200 OK",
      body: "SYN-ACK 反向走过相同的三段路径，从 p8m4z 的 veth 到网桥，再到发送方的 veth。网桥沿用那两条 FDB 记录。0.16 ms 后，connect() 返回。连接存续期间，GET 请求及其 200 OK 响应一直经过相同的网桥端口。",
      facts: [
        ["路径", "反向经过同一对网桥端口"],
        ["连接建立", "调用 connect() 后 0.16 ms"],
        ["应用数据", "GET /healthz → 200 OK"],
      ],
      view: "node2",
      focus: ["n2.podA", "n2.cni0", "n2.podB"],
      events: [
        ev({
          id: "sn11", at: 0.14, src: PEER, dst: "cni0", layer: "net", size: "74 B", title: "SYN-ACK", path: ["n2.podB", "n2.cni0"],
          says: "响应沿 veth、网桥、veth 这条路径返回。",
          info: "10.244.2.18:8080 → 10.244.2.17:46118 [SYN,ACK]",
          frame: [layer("Ethernet", "目标 6e:9c:…:17", 14), layer("IPv4", "10.244.2.18 → 10.244.2.17", 20), layer("TCP", "8080 → 46118 [SYN,ACK]", 40)],
          decoded: [sec("TCP · SYN-ACK", [["源地址", "10.244.2.18:8080"], ["目标地址", "10.244.2.17:46118"], ["标志位", "SYN + ACK"]])],
        }),
        ev({
          id: "sn12", at: 0.15, src: "cni0", dst: SENDER, layer: "net", size: "74 B", title: "网桥反向转发", path: ["n2.cni0", "n2.podA"],
          says: "帧反向经过刚才的两个网桥端口。",
          info: "FDB · 6e:9c:…:17 → 端口 veth3b1c",
          decoded: [sec("查询转发数据库（FDB）", [["查询", "6e:9c:…:17"], ["端口", "veth3b1c", true]])],
        }),
        ev({
          id: "sn13", at: 0.16, src: SENDER, dst: SENDER, layer: "net", size: " - ", title: "连接建立", path: ["n2.podA", "n2.podA"],
          says: "调用 connect() 后 0.16 ms，握手完成。",
          info: "connect() 返回 0",
          decoded: [sec("套接字 · x2kqp", [["状态", "SYN_SENT → ESTABLISHED", true], ["对端", "10.244.2.18:8080"], ["往返时间样本", "≈ 0.08 ms"]])],
        }),
        ev({
          id: "sn14", at: 0.2, src: SENDER, dst: PEER, layer: "net", size: "0.2 KB", title: "GET /healthz", path: ["n2.podA", "n2.podB"],
          says: "请求和普通以太网帧一样穿过网桥。",
          info: "GET /healthz → :8080（1 个 TCP 段）",
          decoded: [sec("HTTP 请求", [["请求方法", "GET"], ["路径", "/healthz"], ["主机", "10.244.2.18:8080"]])],
        }),
        ev({
          id: "sn15", at: 0.3, src: PEER, dst: SENDER, layer: "net", size: "0.2 KB", title: "200 OK", path: ["n2.podB", "n2.podA"],
          says: "响应沿原路返回，距调用 connect() 约 0.3 ms。",
          info: "200 OK · 正文 \"ok\"",
          decoded: [sec("HTTP 响应", [["状态", "200 OK"], ["正文", "ok"]])],
        }),
      ],
    },
    {
      title: "始终留在 Node 内",
      subtitle: "集群里的其他组件看到了什么",
      body: "这次通信始终留在 node-2 内。示例集群启用了 br_netfilter，经过网桥的帧也会接受 iptables 检查。Service 链的规则匹配的是 ClusterIP 10.96.120.15，这个包的目标却是 Pod IP，所以全部未命中。Node 的 eth0 和 VXLAN 设备都没参与，node-1 也没收到任何数据。",
      facts: [
        ["VXLAN 包数", "0"],
        ["命中的 Service 规则", "0 条 · 目标为 Pod IP"],
        ["node-1 收到的数据", "无"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "sn16", at: 0.4, src: "iptables", dst: "iptables", layer: "net", size: " - ", title: "未命中规则", path: ["node2", "node2"],
          says: "内核检查了 kube-proxy 写入的规则，没有一条匹配。",
          info: "KUBE-SERVICES 计数器没有变化",
          decoded: [sec("为什么用不到", [["原目标", "10.244.2.18 · Pod IP"], ["匹配的规则", "10.96.120.15（ClusterIP）和 NodePort"], ["计数器", "没有变化", true]])],
        }),
        ev({
          id: "sn17", at: 0.41, src: "eth0 · node-2", dst: "eth0 · node-2", layer: "net", size: " - ", title: "节点网卡空闲", path: ["node2", "node2"],
          says: "数据没有经过 Node 的物理网卡，node-1 也没收到任何数据。",
          info: "tcpdump -i eth0 udp port 8472 → 0 个包",
          decoded: [sec("集群能看到什么", [["VXLAN（UDP 8472）", "0 个数据包"], ["node-1", "全程未参与", true]])],
          note: "同 Node 通信省去了 50 字节的外层包头和封装工作，只需在两次内存复制之间由网桥做二层转发。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "connect() 与 SYN 排队", layer: "net", start: 0, duration: 0.005 },
    { value: "t2", label: "路由查询与 ARP", layer: "net", start: 0.01, duration: 0.05 },
    { value: "t3", label: "经过 veth 和网桥", layer: "net", start: 0.08, duration: 0.02 },
    { value: "t4", label: "对端接受连接", layer: "node", start: 0.1, duration: 0.04 },
    { value: "t5", label: "握手与请求", layer: "net", start: 0.14, duration: 0.16 },
    { value: "t6", label: "检查其他组件", layer: "net", start: 0.4, duration: 0.01 },
  ],
  summary: {
    title: "以太网二层交换",
    body: "应用把数据交给 eth0，cni0 网桥在两对 veth 之间转发，接收方从 eth0 把数据交给应用。目标是 Pod IP，沿途无需转换地址、封装外层包头，也没有命中 Service 规则。在这两个 Pod 看来，Node 就像一台交换机。",
    facts: [
      ["参与转发", "Linux 网桥 cni0 和两对 veth"],
      ["耗时", "从 connect() 到 200 OK 约 0.3 ms"],
      ["下一课", "不同 Node 上的 Pod 如何通信"],
    ],
  },
}
