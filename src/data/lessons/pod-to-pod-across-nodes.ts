import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const KQ9TW = "web-…-kq9tw"
const X2KQP = "web-…-x2kqp"
const VTEP2_MAC = "32:47:a1:5c:9e:df"
const X2KQP_MAC = "6e:9c:b0:3f:a2:17"

export const podToPodAcrossNodes: Lesson = {
  id: "pod-to-pod-across-nodes",
  lang: "zh-CN",
  title: "不同 Node 上的 Pod 如何通信",
  subtitle: "VXLAN 叠加网络",
  category: "network",
  seo: {
    title: "Kubernetes 如何逐包转发 VXLAN 流量",
    description: "看一个包怎样从一个 Node 的 Pod 到达另一 Node 的 Pod。flannel 配置的 VXLAN 设备先封装 UDP 包，在对端解封装后继续转发。",
  },
  actors: ["node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KQ9TW]: "Pod kq9tw", "cni0 · node-1": "node-1", "eth0 · node-1": "node-1",
    "eth0 · node-2": "node-2", "flannel.1 · node-2": "node-2", cni0: "node-2",
    [X2KQP]: "Pod x2kqp", veth3b1c: "Pod x2kqp", "eth0 · Pod": "Pod x2kqp", web: "Pod x2kqp",
  },
  overview: {
    body: "跨 Node 通信时，发送 Node 把原始数据包封装进另一个包，接收 Node 再把它拆出来。底层网络不认识 Pod IP。flannel 让各 Node 通过普通 UDP 流量传送整个 Pod 网络的数据。",
    facts: [
      ["发送方", `${KQ9TW} · 10.244.1.12 · node-1`],
      ["接收方", `${X2KQP} · 10.244.2.17 · node-2`],
      ["隧道", "VXLAN · VNI 1 · UDP 8472 · +50 B"],
      ["底层网络", "一个 UDP 包 · 10.0.1.11 → 10.0.1.12"],
    ],
  },
  steps: [
    {
      title: "目标在其他子网",
      subtitle: "Pod 交给网关，Node 继续查路由",
      body: "web-…-kq9tw 位于 10.244.1.0/24 子网，目标 10.244.2.17 在子网外。Pod 把 SYN 发往默认网关 10.244.1.1，也就是 cni0 网桥。Node 查自己的路由表，发现前往 10.244.2.0/24 的流量要经过 flannel.1，下一跳为 10.244.2.0。flannel 已在邻居表中把这个地址永久映射到 node-2 的隧道端点，无需广播查找 MAC 地址。",
      facts: [
        ["Pod 路由", "default via 10.244.1.1 (cni0)"],
        ["Node 路由", "10.244.2.0/24 via 10.244.2.0 dev flannel.1"],
        ["邻居", "永久记录 · 不发送 ARP 请求"],
      ],
      view: "node1",
      focus: ["n1.podA", "n1.cni0", "n1.flannel"],
      events: [
        ev({
          id: "ax1", at: 0, src: KQ9TW, dst: "cni0 · node-1", layer: "net", size: " - ", title: "默认路由", path: ["n1.podA", "n1.cni0"],
          says: "目标在 Pod 所在子网之外，SYN 被送到充当默认网关的网桥。",
          info: "10.244.2.17 不在 10.244.1.0/24 内 → 经由 10.244.1.1",
          decoded: [sec("路由表 · Pod 网络命名空间", [["10.244.1.0/24", "dev eth0 src 10.244.1.12"], ["default", "via 10.244.1.1 dev eth0", true], ["结果", "交给 Node 上的网桥 cni0"]])],
        }),
        ev({
          id: "ax2", at: 0.01, src: "cni0 · node-1", dst: "flannel.1 · node-1", layer: "net", size: "74 B", title: "Node 接手", path: ["n1.cni0", "n1.flannel"],
          says: "Node 查自己的路由表，找到叠加网络设备 flannel.1。",
          info: "宿主机路由 · 10.244.2.0/24 via 10.244.2.0 dev flannel.1",
          decoded: [sec("路由表 · Node 网络命名空间", [["10.244.1.0/24", "dev cni0"], ["10.244.2.0/24", "via 10.244.2.0 dev flannel.1", true], ["叠加网络", "每个 Node 一个 /24，合在 10.244.0.0/16 中"]])],
        }),
        ev({
          id: "ax3", at: 0.02, src: "flannel.1 · node-1", dst: "flannel.1 · node-1", layer: "net", size: " - ", title: "10.244.2.0 在哪里", path: ["n1.flannel", "n1.flannel"],
          says: "flannel 已写入邻居记录，10.244.2.0 是 node-2 的隧道端点，无需发送 ARP 请求。",
          info: "neigh show 10.244.2.0 dev flannel.1 → PERMANENT",
          decoded: [sec("邻居表项", [["10.244.2.0", `PERMANENT · ${VTEP2_MAC}`, true], ["写入方", "node-2 加入时，由 node-1 上的 flanneld 写入"], ["网络上的 ARP 请求", "无"]])],
          note: "flanneld 监听 Node 对象，读取各 Node 的 /24 子网和注解里的隧道端点（VTEP）信息，提前写好邻居表和转发数据库（FDB），隧道里就不需要再传地址发现流量。",
        }),
      ],
    },
    {
      title: "封装 VXLAN",
      subtitle: "把原始数据包放进另一个包",
      body: "flannel.1 给 IP 包加上新的以太网头，目标 MAC 是 node-2 上 flannel.1 的 32:47:a1:5c:9e:df。整个帧随后作为载荷，外面加上从 10.0.1.11 发往 10.0.1.12 的 IPv4 头、目标端口为 8472 的 UDP 头，以及标有 VNI 1 的 8 字节 VXLAN 头。flannel 预先配置的路由和 FDB 记录指明 10.244.2.0 属于 node-2。",
      facts: [
        ["内层目标 MAC", "32:47:… · node-2 的 flannel.1"],
        ["外层", "UDP 8472 · VNI 1"],
        ["映射来源", "flannel 设置的路由和 FDB"],
      ],
      view: "node1",
      focus: ["n1.flannel", "n1.eth0"],
      events: [
        ev({
          id: "ax4", at: 0.04, src: "flannel.1 · node-1", dst: "flannel.1 · node-1", layer: "net", size: "74 B", title: "重建内层帧", path: ["n1.flannel", "n1.flannel"],
          says: "IP 包换上新的以太网头，目标 MAC 指向 node-2 上的 flannel.1。",
          info: "新以太网头 · 目标 MAC 为 node-2 的 flannel.1 地址",
          frame: [layer("Ethernet", "8a:d3:2f:60:b1:c4 → 32:47:a1:5c:9e:df", 14), layer("IPv4", "10.244.1.12 → 10.244.2.17", 20), layer("TCP", "41244 → 8080 [SYN]", 40)],
          decoded: [sec("内层以太网帧", [["源 MAC", "8a:d3:2f:60:b1:c4 · node-1 的 flannel.1"], ["目标 MAC", `${VTEP2_MAC} · node-2 的 flannel.1`, true], ["原因", "对端 VTEP 必须能认出这个帧是发给自己的"]])],
        }),
        ev({
          id: "ax5", at: 0.05, src: "flannel.1 · node-1", dst: "flannel.1 · node-1", layer: "net", size: "124 B", title: "加上外层包头", path: ["n1.flannel", "n1.flannel"],
          says: "整个帧外再加四层包头，依次是以太网、IP、UDP 8472 和 8 字节的 VXLAN 头。",
          info: "UDP 10.0.1.11:52301 → 10.0.1.12:8472 · VNI 1",
          frame: [layer("Ethernet", "外层 MAC · 发往 node-2", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "52301 → 8472", 8), layer("VXLAN", "标志 0x08 · VNI 1", 8)],
          decoded: [sec("VXLAN 头部", [["标志位", "0x08 · VNI 有效"], ["VNI", "1 · 本集群的叠加网络", true], ["VTEP 映射表", "fdb: 32:47:… → 10.0.1.12 (node-2)"]])],
        }),
        ev({
          id: "ax6", at: 0.055, src: "flannel.1 · node-1", dst: "flannel.1 · node-1", layer: "net", size: " - ", title: "为封装预留空间", path: ["n1.flannel", "n1.flannel"],
          says: "CNI 配置接口时就预留了空间，Pod 发出的最大数据包也能装下。",
          info: "内层始终 ≤ 1450 B · 底层 MTU 1500 B 减去封装的 50 B",
          decoded: [sec("检查包大小", [["本次 SYN", "74 B，上限为 1450 B"], ["内层大小上限", "1450 · 创建 veth 时设定", true], ["外层包总长", "正好 1500 · 无需分片"]])],
          note: "TCP 握手时双方约定 MSS 为 1410，即 1450 减去 40 字节的 IP 和 TCP 头，避免经过隧道时分片。",
        }),
        ev({
          id: "ax7", at: 0.058, src: "flannel.1 · node-1", dst: "eth0 · node-1", layer: "net", size: "124 B", title: "交给 eth0", path: ["n1.flannel", "n1.eth0"],
          says: "封装后的帧成为 UDP 载荷，交给 Node 的物理网卡。",
          info: "UDP 套接字发送 → Node 的物理网卡",
          decoded: [sec("eth0 看到的包", [["源地址", "10.0.1.11:52301"], ["目标地址", "10.0.1.12:8472"], ["载荷", "82 B（VXLAN 头和内层帧）· 底层网络不解析"]])],
        }),
      ],
    },
    {
      title: "穿过底层网络",
      subtitle: "一个普通的 UDP 包",
      body: "在底层网络看来，这是两台机器之间一个普通的 124 字节 UDP 包。沿途路由器只读外层包头，无需按 Pod IP 查路由。每个包封装后增加 50 字节，所以 CNI 把各 Pod 接口的 MTU 设为 1450，即 1500 减去 50，内层包满载时也不用分片。",
      facts: [
        ["传输内容", "1 个 UDP 包 · 124 B"],
        ["外层 IP", "10.0.1.11 → 10.0.1.12"],
        ["传输耗时", "约 0.29 ms"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "ax8", at: 0.06, src: "node-1", dst: "node-2", layer: "net", size: "124 B", title: "普通 UDP 包", path: ["node1", "node2"],
          says: "Node 之间的网络只看到两台机器在传一个普通 UDP 包。",
          info: "10.0.1.11:52301 → 10.0.1.12:8472",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "52301 → 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "已重建内层帧", 14, true), layer("IPv4", "10.244.1.12 → 10.244.2.17", 20, true), layer("TCP", "41244 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("外层 · 底层网络能看到的全部内容", [["源地址", "10.0.1.11 · node-1"], ["目标地址", "10.0.1.12:8472 · node-2"], ["VNI", "1"]]),
            sec("内层 · 封装起来的载荷", [["源地址", "10.244.1.12:41244"], ["目标地址", "10.244.2.17:8080"], ["底层网络是否按内层地址转发", "否"]]),
          ],
        }),
      ],
    },
    {
      title: "在 node-2 解封装",
      subtitle: "由端口 8472 识别 VXLAN",
      body: "node-2 的 eth0 收到发往 UDP 端口 8472 的包，内核将它交给 flannel.1。设备检查 VXLAN 头，确认 VNI 1 与自己所属的网络一致。去掉 50 字节的封装后，内层以太网帧的目标 MAC 正是本机 VTEP 的地址，于是 node-2 收下这个帧。",
      facts: [
        ["识别依据", "eth0 收到发往 UDP 8472 的包"],
        ["检查结果", "VNI 1 与本机匹配"],
        ["移除", "50 B"],
      ],
      view: "node2",
      focus: ["n2.eth0", "n2.flannel"],
      events: [
        ev({
          id: "ax9", at: 0.35, src: "eth0 · node-2", dst: "flannel.1 · node-2", layer: "net", size: "124 B", title: "UDP 8472 → VTEP", path: ["n2.eth0", "n2.flannel"],
          says: "node-2 的内核根据 UDP 端口 8472，把包交给 flannel.1。",
          info: "udp 8472 → flannel.1 VTEP",
          decoded: [sec("检查隧道端点（VTEP）", [["头部中的 VNI", "1"], ["本地网络", "VNI 1 · 接收", true], ["不匹配时", "丢弃数据包"]])],
        }),
        ev({
          id: "ax10", at: 0.36, src: "flannel.1 · node-2", dst: "flannel.1 · node-2", layer: "net", size: "74 B", title: "去掉 50 字节封装", path: ["n2.flannel", "n2.flannel"],
          says: "VTEP 拆掉外层封装，发现内层帧的目标 MAC 与自身一致，于是收下这个帧。",
          info: "解封装 · 内层目标 MAC 是本机 VTEP 的地址",
          decoded: [sec("解封装", [["移除", "外层以太网、IPv4、UDP 和 VXLAN 头 · 共 50 B"], ["内层目标 MAC", "32:47:… · 本机 VTEP", true], ["结果", "IP 数据包 10.244.1.12 → 10.244.2.17"]])],
          note: "封装和解封装都在内核中完成，无需转到用户空间，每次只需几微秒。",
        }),
      ],
    },
    {
      title: "最后几跳",
      subtitle: "查路由、改写 MAC、通过网桥",
      body: "接下来的过程与同 Node 通信相同。10.244.2.17 命中 10.244.2.0/24 dev cni0 这条路由。内核从邻居表查到 Pod 的 MAC，把帧的目标地址从 32:47:… 改为 6e:9c:b0:3f:a2:17。网桥将帧转发到 veth3b1c，另一端就是 web-…-x2kqp 内的 eth0。",
      facts: [
        ["路由", "10.244.2.0/24 dev cni0"],
        ["目标 MAC", "改为 6e:9c:…:17"],
        ["端口", "veth3b1c"],
      ],
      view: "node2",
      focus: ["n2.flannel", "n2.cni0", "n2.podA"],
      events: [
        ev({
          id: "ax11", at: 0.38, src: "flannel.1 · node-2", dst: "cni0", layer: "net", size: "74 B", title: "路由到 cni0", path: ["n2.flannel", "n2.cni0"],
          says: "目标就在本机，接下来经网桥转发，与同 Node 通信相同。",
          info: "10.244.2.17 匹配 10.244.2.0/24 dev cni0",
          decoded: [sec("路由与邻居表", [["路由", "10.244.2.0/24 dev cni0"], ["邻居表 · 10.244.2.17", X2KQP_MAC, true], ["改写后的目标 MAC", "32:47:… → 6e:9c:…"]])],
        }),
        ev({
          id: "ax12", at: 0.4, src: "cni0", dst: X2KQP, layer: "net", size: "74 B", title: "从 veth3b1c 发出", path: ["n2.cni0", "n2.podA"],
          says: "网桥把帧转发到通往目标 Pod 的端口。",
          info: "FDB · 6e:9c:…:17 → 端口 veth3b1c",
          decoded: [sec("网桥转发", [["查询", "6e:9c:…:17"], ["端口", "veth3b1c", true], ["对端", "eth0 · 位于 Pod 网络命名空间内"]])],
        }),
      ],
    },
    {
      title: "从接收方看",
      subtitle: "Pod 内看不到隧道",
      body: "接收方 Pod 的 eth0 收到一个发往 10.244.2.17:8080 的 SYN，来源是 10.244.1.12:41244。在这个网络命名空间里，看不出数据包曾跨过 Node。应用监听的套接字收到连接请求，内核从 eth0 发回 SYN-ACK。后续处理沿相同路径反向进行。",
      facts: [
        ["看到的客户端", "10.244.1.12:41244"],
        ["对端身份", "普通邻居 · 看不到隧道"],
        ["响应", "从 eth0 发回 SYN-ACK"],
      ],
      view: "pod",
      focus: ["p.veth", "p.eth0", "p.app"],
      events: [
        ev({
          id: "ax13", at: 0.41, src: "veth3b1c", dst: "eth0 · Pod", layer: "net", size: "74 B", title: "eth0 收到 SYN", path: ["p.veth", "p.eth0"],
          says: "eth0 收到的 SYN 看起来和普通数据包一样。",
          info: "10.244.1.12:41244 → 10.244.2.17:8080 [SYN]",
          decoded: [sec("到达 eth0 的包", [["源地址", "10.244.1.12:41244"], ["目标地址", "10.244.2.17:8080"], ["隧道痕迹", "无"]])],
        }),
        ev({
          id: "ax14", at: 0.45, src: "eth0 · Pod", dst: "web", layer: "net", size: " - ", title: "接受连接", path: ["p.eth0", "p.app"],
          says: "应用接受连接，客户端看起来和 10.244.0.0/16 内的其他地址一样。",
          info: "accept() · 客户端 10.244.1.12:41244",
          decoded: [sec("套接字", [["监听地址", "0.0.0.0:8080"], ["对端地址", "10.244.1.12:41244 · 另一个 Node", true], ["应用能否区分本机和跨 Node 通信", "仅凭套接字信息无法区分"]])],
        }),
        ev({
          id: "ax15", at: 0.5, src: "web", dst: "eth0 · Pod", layer: "net", size: "74 B", title: "SYN-ACK", path: ["p.app", "p.eth0"],
          says: "SYN-ACK 经 eth0 发出，反向经过刚才的各个环节。",
          info: "10.244.2.17:8080 → 10.244.1.12:41244 [SYN,ACK]",
          decoded: [sec("TCP · SYN-ACK", [["标志位", "SYN + ACK"], ["后续各跳", "veth → cni0 → flannel.1 封装 → node-1"]])],
        }),
      ],
    },
    {
      title: "一个扁平网络",
      subtitle: "隧道双向传输",
      body: "SYN-ACK 也被封装成 VNI 1 的 UDP 包，外层地址为 10.0.1.12 → 10.0.1.11:8472。包经底层网络返回，node-1 解封装后送入 kq9tw 的 veth。调用 connect() 约 0.85 ms 后，握手完成。两个 Pod 始终只看到彼此的 IP，看不到中间约 0.3 ms 的底层网络传输。",
      facts: [
        ["回程", "再次封装 · 0.55 → 0.85 ms"],
        ["握手", "调用 connect() 后约 0.85 ms 完成"],
        ["Pod 所见", "双向均为普通 10.244.x.x 数据包"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "ax16", at: 0.55, src: "node-2", dst: "node-1", layer: "net", size: "124 B", title: "再次封装", path: ["node2", "node1"],
          says: "响应沿隧道返回，在两个 Node 之间仍是一个 UDP 包。",
          info: "UDP 10.0.1.12:52301 → 10.0.1.11:8472 [内层 SYN-ACK]",
          decoded: [
            sec("外层数据包", [["源地址", "10.0.1.12 · node-2"], ["目标地址", "10.0.1.11:8472 · node-1"]]),
            sec("内层数据包", [["源地址", "10.244.2.17:8080"], ["目标地址", "10.244.1.12:41244"]]),
          ],
        }),
        ev({
          id: "ax17", at: 0.85, src: "node-1", dst: "node-1", layer: "net", size: " - ", title: "连接建立", path: ["node1", "node1"],
          says: "node-1 解封装后把帧送入 kq9tw 的 veth，握手在约 0.85 ms 时完成。",
          info: "解封装 → cni0 → kq9tw · connect() 返回",
          decoded: [sec("套接字 · kq9tw", [["状态", "SYN_SENT → ESTABLISHED", true], ["往返时间样本", "≈ 0.8 ms · 跨 Node"]])],
          note: "两个 Pod 收发的都是普通的 10.244.x.x 数据包，看不到底层网络、UDP 和额外的 50 字节封装。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "Pod → 网关 → Node 路由", layer: "net", start: 0, duration: 0.02 },
    { value: "t2", label: "封装", layer: "net", start: 0.04, duration: 0.02 },
    { value: "t3", label: "底层网络 · node-1 → node-2", layer: "net", start: 0.06, duration: 0.29 },
    { value: "t4", label: "解封装", layer: "net", start: 0.35, duration: 0.02 },
    { value: "t5", label: "经网桥进入 Pod", layer: "net", start: 0.38, duration: 0.03 },
    { value: "t6", label: "接受连接与 SYN-ACK", layer: "node", start: 0.41, duration: 0.14 },
    { value: "t7", label: "经隧道返回，握手完成", layer: "net", start: 0.55, duration: 0.3 },
  ],
  summary: {
    title: "隧道内外",
    body: "底层网络只负责在两个 Node IP 之间传递 UDP 包，里面装着普通的 Pod 间数据包。发送方连接 10.244.2.17，收到的响应也来自这个地址。两个 Pod 看起来都在同一个扁平的 10.244.0.0/16 网络中。每个包要额外占用 50 字节，因此 Pod 的 MTU 为 1450。",
    facts: [
      ["额外开销", "50 B · IP 20 + UDP 8 + VXLAN 8 + 内层以太网 14"],
      ["底层网络所见", "10.0.1.11 ⇄ 10.0.1.12 · UDP 8472 · VNI 1"],
      ["下一课", "Pod 如何访问 Service"],
    ],
  },
}
