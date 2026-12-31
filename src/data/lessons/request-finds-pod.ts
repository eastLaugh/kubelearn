import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const VISITOR = "198.51.100.7:51514"

export const requestFindsPod: Lesson = {
  id: "request-finds-pod",
  lang: "zh-CN",
  title: "请求如何到达 Pod",
  subtitle: "从负载均衡器到应用容器",
  category: "network",
  seo: {
    title: "一个 HTTP 请求如何到达 Kubernetes Pod",
    description: "跟着访客电脑发出的第一个数据包，看一次 HTTP 请求如何经过负载均衡器、NodePort 和 NAT 到达 Pod，响应又如何原路返回。",
  },
  actors: ["resolver", "visitor", "lb", "node1", "node2", "web-svc"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: { "web-svc": { kind: "service", name: "Service web", sub: "10.96.120.15:80 · 3 个端点" } },
  lanes: {
    "eth0 · node-1": "node-1", iptables: "node-1", "flannel.1 · node-1": "node-1", "conntrack · node-1": "node-1",
    "eth0 · node-2": "node-2", "flannel.1 · node-2": "node-2", cni0: "node-2",
    "web-…-x2kqp": "Pod x2kqp", veth3b1c: "Pod x2kqp", "eth0 · Pod": "Pod x2kqp", web: "Pod x2kqp",
  },
  overview: {
    body: "访客打开网站时，浏览器发出的第一个数据包怎样才能到达容器？去程中，地址被改写了三次，整个包还被封装过一次。回程中，这些变化会一一撤销，访客察觉不到集群内部的转发过程。",
    facts: [
      ["服务", "web · 类型 LoadBalancer · 端口 80 → 8080"],
      ["NodePort", "每个 Node 的 30080 端口"],
      ["端点", "10.244.1.12, 10.244.2.17, 10.244.2.18"],
      ["网络", "flannel 使用 VXLAN，kube-proxy 使用 iptables 模式"],
    ],
  },
  steps: [
    {
      title: "查找服务地址",
      subtitle: "DNS 把域名解析成 IP",
      body: "访客的浏览器先向 DNS 解析器查询 shop.example.com 的 IP，得到 203.0.113.50。这个地址属于 Kubernetes 为 Service web 创建的云负载均衡器。Node 和 Pod 各有自己的地址。",
      facts: [
        ["查询", "A? shop.example.com"],
        ["应答", "203.0.113.50（负载均衡器）"],
        ["TTL", "300 s"],
      ],
      view: "cluster",
      focus: ["visitor", "resolver"],
      events: [
        ev({
          id: "r1", at: 0, src: "visitor", dst: "DNS resolver", layer: "net", size: "74 B", title: "DNS 查询", path: ["visitor", "resolver"],
          says: "浏览器向 DNS 服务器查询 shop.example.com 的 IP 地址。",
          info: "DNS A? shop.example.com",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "198.51.100.7 → 198.51.100.53", 20), layer("UDP", "51200 → 53", 8), layer("DNS", "A? shop.example.com", 32)],
          decoded: [sec("DNS 查询", [["id", "0x3f2a"], ["查询", "shop.example.com，类型 A"], ["递归查询", "请求递归解析（RD=1）"]])],
        }),
        ev({
          id: "r2", at: 22, src: "DNS resolver", dst: "visitor", layer: "net", size: "90 B", title: "DNS 应答", path: ["resolver", "visitor"],
          says: "DNS 返回云负载均衡器的 IP 地址 203.0.113.50。",
          info: "A shop.example.com → 203.0.113.50",
          decoded: [sec("DNS 应答", [["shop.example.com", "A 203.0.113.50", true], ["ttl", "300"]])],
          note: "浏览器会把结果缓存 300 秒。公网 DNS 提供商把域名指向负载均衡器，这次查询不会进入 Kubernetes 集群。",
        }),
      ],
    },
    {
      title: "连接负载均衡器",
      subtitle: "第一个数据包离开访客的电脑",
      body: "浏览器向 203.0.113.50 的 80 端口发起 TCP 连接。我们跟踪第一个包 SYN，因为沿途的地址转换规则在这时就为这条连接确定了。握手完成后，GET 请求会走相同的路径。",
      facts: [
        ["来源", VISITOR],
        ["目标", "203.0.113.50:80"],
        ["数据包", "TCP SYN"],
      ],
      view: "cluster",
      focus: ["visitor", "lb"],
      events: [
        ev({
          id: "r3", at: 24, src: "visitor", dst: "load balancer", layer: "net", size: "74 B", title: "发送 TCP SYN", path: ["visitor", "lb"],
          says: "浏览器向负载均衡器发送建立 TCP 连接的第一个包。",
          info: `SYN ${VISITOR} → 203.0.113.50:80`,
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "198.51.100.7 → 203.0.113.50", 20), layer("TCP", "51514 → 80 [SYN]", 40)],
          decoded: [sec("IPv4", [["src", "198.51.100.7"], ["dst", "203.0.113.50"]]), sec("TCP", [["源端口", "51514"], ["目标端口", "80"], ["flags", "SYN"]])],
          note: "实际网站通常在 443 端口使用 HTTPS。同样的转发方式下，集群内路径不变，传输的内容会加密。",
        }),
      ],
    },
    {
      title: "转发到 Node",
      subtitle: "负载均衡器选中 node-1",
      body: "这个负载均衡器只知道有哪些 Node，并不知道 Pod 在哪里。它检查每个 Node 上该 Service 的 NodePort 端口 30080，选中健康的 node-1，把包的目标改为 10.0.1.11:30080。源地址仍是访客的 IP。",
      facts: [
        ["健康 Node", "node-1, node-2"],
        ["选中", "node-1"],
        ["新目标", "10.0.1.11:30080"],
      ],
      view: "cluster",
      focus: ["lb", "node1", "node2"],
      events: [
        ev({
          id: "r4", at: 36, src: "load balancer", dst: "load balancer", layer: "net", size: " - ", title: "选择 Node", path: ["lb", "lb"],
          says: "负载均衡器检查 Node 的健康状况，选中了 node-1。",
          info: "健康检查 · node-1 ✓ node-2 ✓ → node-1",
          decoded: [sec("候选 Node", [["node-1 · 10.0.1.11:30080", "健康"], ["node-2 · 10.0.1.12:30080", "健康"], ["选中 Node", "node-1", true]])],
          note: "这里设置了 externalTrafficPolicy: Cluster。即使某个 Node 上没有 web Pod，也能从它的 30080 端口接收流量。",
        }),
        ev({
          id: "r5", at: 36.2, src: "load balancer", dst: "node-1", layer: "net", size: "74 B", title: "转发到 NodePort", path: ["lb", "node1"],
          says: "负载均衡器把包转发到 node-1 上为该 Service 分配的端口 30080。",
          info: `SYN ${VISITOR} → 10.0.1.11:30080`,
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "198.51.100.7 → 10.0.1.11", 20), layer("TCP", "51514 → 30080 [SYN]", 40)],
          decoded: [sec("地址改写", [["目标 IP", "203.0.113.50 → 10.0.1.11", true], ["目标端口", "80 → 30080", true], ["src", `${VISITOR}（保留源地址）`]])],
        }),
      ],
    },
    {
      title: "匹配 kube-proxy 规则",
      subtitle: "内核选择 Pod 并改写地址",
      body: "放大看 node-1。kube-proxy 事先根据 Service 和对应的 EndpointSlice 写好了 iptables 规则。数据包到达时，内核按规则从 3 个 web Pod 中随机选出一个，把目标地址改为这个 Pod 的 IP。由于 Pod 可能在其他 Node 上，内核还改写了源地址，确保响应会经过 node-1。",
      facts: [
        ["命中规则", "KUBE-NODEPORTS 中的 tcp dpt:30080"],
        ["选中端点", "node-2 上的 10.244.2.17:8080"],
        ["DNAT", "目标 → 10.244.2.17:8080"],
        ["SNAT", "来源 → 10.244.1.0（flannel.1）"],
      ],
      view: "node1",
      focus: ["n1.eth0", "n1.iptables", "n1.flannel"],
      events: [
        ev({
          id: "r6", at: 36.5, src: "eth0 · node-1", dst: "iptables", layer: "net", size: "74 B", title: "匹配 NodePort", path: ["n1.eth0", "n1.iptables"],
          says: "node-1 的内核根据 iptables 规则认出 30080 端口对应 Service web。",
          info: "nat PREROUTING → KUBE-SERVICES → KUBE-NODEPORTS dpt:30080",
          decoded: [sec("依次匹配 nat 表中的规则", [["PREROUTING", "-j KUBE-SERVICES"], ["KUBE-SERVICES", "未匹配到 ClusterIP，跳转 -j KUBE-NODEPORTS"], ["KUBE-NODEPORTS", "tcp dpt:30080 -j KUBE-EXT-QD4FJ…"], ["KUBE-EXT-QD4FJ…", "-j KUBE-MARK-MASQ, -j KUBE-SVC-QD4FJ…"]])],
        }),
        ev({
          id: "r7", at: 36.5, src: "iptables", dst: "iptables", layer: "net", size: " - ", title: "选择后端端点", path: ["n1.iptables", "n1.iptables"],
          says: "内核按规则随机选中 node-2 上的 web Pod，IP 是 10.244.2.17。",
          info: "KUBE-SVC-QD4FJ… 随机选择 → 10.244.2.17:8080",
          decoded: [sec("服务链 KUBE-SVC-QD4FJ…", [["规则 1 · p=0.333", "→ 10.244.1.12:8080 (node-1)"], ["规则 2 · p=0.5", "→ 10.244.2.17:8080 (node-2)", true], ["规则 3 · 其余连接", "→ 10.244.2.18:8080 (node-2)"]])],
          note: "kube-proxy 把 iptables 规则串起来。第一条以 1/3 的概率命中，第二条在剩余连接中命中一半，其余连接交给第三条。所以每个 Pod 的机会相同。这次命中第二条。",
        }),
        ev({
          id: "r8", at: 36.5, src: "iptables", dst: "iptables", layer: "net", size: "74 B", title: "转换目标地址（DNAT）", path: ["n1.iptables", "n1.iptables"],
          says: "内核把目标从 node-1:30080 改为 Pod 的 IP 和端口。",
          info: "DNAT 10.0.1.11:30080 → 10.244.2.17:8080",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "198.51.100.7 → 10.244.2.17", 20), layer("TCP", "51514 → 8080 [SYN]", 40)],
          decoded: [sec("IPv4 + TCP · 改写前 → 改写后", [["目标 IP", "10.0.1.11 → 10.244.2.17", true], ["目标端口", "30080 → 8080", true], ["src", `${VISITOR}`]]), sec("连接跟踪（conntrack）", [["新建记录", "记住两次地址转换，供回包时还原"]])],
        }),
        ev({
          id: "r9", at: 36.6, src: "iptables", dst: "flannel.1 · node-1", layer: "net", size: "74 B", title: "伪装源地址", path: ["n1.iptables", "n1.flannel"],
          says: "内核也改写了源地址，让响应一定会回到 node-1。",
          info: "SNAT 198.51.100.7 → 10.244.1.0",
          decoded: [sec("出站处理 · POSTROUTING → KUBE-POSTROUTING", [["已做标记", "是（KUBE-MARK-MASQ）"], ["源 IP", "198.51.100.7 → 10.244.1.0", true], ["出口", "flannel.1，匹配路由 10.244.2.0/24"]])],
          note: "Pod 看到的是 node-1 的 flannel 地址。设置 externalTrafficPolicy: Local 可以保留访客的真实 IP，这时只有本地运行着可用 web Pod 的 Node 才会接收流量。",
        }),
      ],
    },
    {
      title: "跨 Node 传输",
      subtitle: "用 VXLAN 封装后发往 node-2",
      body: "10.244.2.17 位于 node-2，Node 之间的底层网络却不知道如何路由 Pod IP。flannel 使用 VXLAN 把整个数据包封装进从 node-1 发往 node-2 的 UDP 包，目标端口为 8472。底层网络只需转发普通的 Node 间流量。",
      facts: [
        ["外层", "10.0.1.11 → 10.0.1.12, UDP 8472"],
        ["内层", "10.244.1.0 → 10.244.2.17:8080"],
        ["封装开销", "每个包增加 50 字节"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "r10", at: 36.6, src: "flannel.1 · node-1", dst: "flannel.1 · node-1", layer: "net", size: " - ", title: "准备 VXLAN 封装", path: ["node1", "node1"],
          says: "目标 Pod 在 node-2 上，flannel 准备用 VXLAN 封装数据包。",
          info: "路由 10.244.2.0/24 经 flannel.1 → 封装",
          decoded: [sec("路由与转发数据库（FDB）查询", [["路由", "10.244.2.0/24 via 10.244.2.0 dev flannel.1"], ["10.244.2.0 的 VTEP", "node-2 · 10.0.1.12"], ["VNI", "1"]])],
        }),
        ev({
          id: "r11", at: 36.7, src: "node-1", dst: "node-2", layer: "net", size: "124 B", title: "发送 VXLAN 包", path: ["node1", "node2"],
          says: "node-1 将封装好的 UDP 包发给 node-2。",
          info: "UDP 10.0.1.11 → 10.0.1.12:8472 [VXLAN，内层 SYN → 10.244.2.17:8080]",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.0 → 10.244.2.17", 20, true), layer("TCP", "51514 → 8080 [SYN]", 40, true),
          ],
          decoded: [sec("外层 · 底层网络看到的包", [["src", "10.0.1.11 (node-1)"], ["dst", "10.0.1.12:8472 (node-2)"], ["VNI", "1"]]), sec("内层 · 原始数据包", [["src", "10.244.1.0:51514"], ["dst", "10.244.2.17:8080"]])],
        }),
      ],
    },
    {
      title: "进入 Pod",
      subtitle: "解封装后经过网桥和 veth",
      body: "放大看 node-2。eth0 收到发往 UDP 端口 8472 的包，内核交给 flannel.1 解封装。内层包的目标是 10.244.2.17，网段 10.244.2.0/24 的路由指向 cni0 网桥。网桥把包转到连接 Pod 的 veth 接口。这对虚拟接口的另一端就是 Pod 里的 eth0。",
      facts: [
        ["到达接口", "eth0 · UDP 8472"],
        ["解封装接口", "flannel.1"],
        ["路由", "10.244.2.0/24 dev cni0"],
        ["投递路径", "veth3b1c → Pod eth0"],
      ],
      view: "node2",
      focus: ["n2.eth0", "n2.flannel", "n2.cni0", "n2.podA"],
      events: [
        ev({
          id: "r12", at: 37.1, src: "eth0 · node-2", dst: "flannel.1 · node-2", layer: "net", size: "74 B", title: "解封装", path: ["n2.eth0", "n2.flannel"],
          says: "node-2 去掉外层包头，取出发往 10.244.2.17 的原始数据包。",
          info: "UDP 8472 → flannel.1 移除 50 字节外层包头",
          decoded: [sec("解封装", [["移除的包头", "外层 Ethernet、IPv4、UDP、VXLAN（共 50 B）"], ["内层", "10.244.1.0 → 10.244.2.17:8080", true]])],
        }),
        ev({
          id: "r13", at: 37.1, src: "flannel.1 · node-2", dst: "cni0", layer: "net", size: "74 B", title: "路由到网桥", path: ["n2.flannel", "n2.cni0"],
          says: "node-2 把包送到本机 Pod 接入的网桥。",
          info: "route 10.244.2.0/24 dev cni0",
          decoded: [sec("查询路由", [["dst", "10.244.2.17"], ["命中路由", "10.244.2.0/24 dev cni0（本机的 Pod）"]])],
        }),
        ev({
          id: "r14", at: 37.2, src: "cni0", dst: "web-…-x2kqp", layer: "net", size: "74 B", title: "网桥转发给 Pod", path: ["n2.cni0", "n2.podA"],
          says: "网桥将包转入通往 Pod 的 veth 接口。",
          info: "网桥 → 端口 veth3b1c → Pod eth0",
          decoded: [sec("网桥转发", [["查询", "10.244.2.17 对应的 MAC 地址"], ["port", "veth3b1c", true], ["另一端", "Pod 网络命名空间内的 eth0"]])],
        }),
      ],
    },
    {
      title: "应用响应请求",
      subtitle: "进入 Pod 的网络命名空间",
      body: "放大看 Pod。数据包经过 veth 接口对，到达 Pod 里的 eth0。web 容器与 pause 容器共享网络命名空间，因此 web 容器也能使用 eth0。TCP 握手完成后，应用接受连接，读取 GET / 请求，返回 200 OK。",
      facts: [
        ["监听地址", "0.0.0.0:8080"],
        ["看到的客户端", "10.244.1.0:51514"],
        ["响应", "200 OK · 12.4 KB"],
      ],
      view: "pod",
      focus: ["p.veth", "p.eth0", "p.app"],
      events: [
        ev({
          id: "r15", at: 37.2, src: "veth3b1c", dst: "eth0 · Pod", layer: "net", size: "74 B", title: "穿过 veth 接口对", path: ["p.veth", "p.eth0"],
          says: "数据包从另一端出来，到达 Pod 内的网卡 eth0。",
          info: "SYN 到达 eth0 10.244.2.17:8080",
          decoded: [sec("到达 eth0 的包", [["src", "10.244.1.0:51514"], ["dst", "10.244.2.17:8080"]])],
        }),
        ev({
          id: "r16", at: 37.3, src: "eth0 · Pod", dst: "web", layer: "net", size: " - ", title: "接受连接", path: ["p.eth0", "p.app"],
          says: "应用接受连接，看到的客户端地址是 node-1 的 flannel 地址。",
          info: "accept() 接受来自 10.244.1.0:51514 的连接",
          decoded: [sec("套接字", [["本地地址", "10.244.2.17:8080"], ["对端地址", "10.244.1.0:51514", true]])],
          note: "应用看到的是 node-1 的 flannel 地址，访客 IP 在转发时已被改写。处理 HTTP 的负载均衡器可以用 X-Forwarded-For 请求头传递真实地址。",
        }),
        ev({
          id: "r17", at: 49, src: "web", dst: "eth0 · Pod", layer: "net", size: "12.4 KB", title: "返回 200 OK", path: ["p.app", "p.eth0"],
          says: "应用返回网页，响应状态为 200 OK。",
          info: "HTTP/1.1 200 OK（text/html，9 个 TCP 段）",
          decoded: [sec("HTTP 响应", [["status", "200 OK"], ["content-type", "text/html"], ["响应体", "12.4 KB，分成 9 个 TCP 段"]])],
        }),
      ],
    },
    {
      title: "响应返回访客",
      subtitle: "逐一撤销地址转换",
      body: "响应的目标是 10.244.1.0，因此它会穿过 VXLAN 隧道回到 node-1。Node 上的连接跟踪机制 conntrack 找到收到 SYN 时建立的记录，反向执行两次地址转换。负载均衡器再把源地址换回自己的地址。访客收到的响应来自 203.0.113.50:80，和最初请求的地址一致。",
      facts: [
        ["还原源地址", "10.244.2.17:8080 → 10.0.1.11:30080"],
        ["还原目标地址", "10.244.1.0 → 198.51.100.7"],
        ["访客看到的来源", "203.0.113.50:80"],
      ],
      view: "cluster",
      focus: ["visitor", "lb", "node1", "node2"],
      events: [
        ev({
          id: "r18", at: 49.2, src: "node-2", dst: "node-1", layer: "net", size: "12.5 KB", title: "响应穿过 VXLAN", path: ["node2", "node1"],
          says: "响应重新封装进 UDP 包，返回 node-1。",
          info: "UDP 10.0.1.12 → 10.0.1.11:8472 [内层 10.244.2.17:8080 → 10.244.1.0:51514]",
          decoded: [sec("内层数据包", [["src", "10.244.2.17:8080"], ["dst", "10.244.1.0:51514"]])],
        }),
        ev({
          id: "r19", at: 49.6, src: "conntrack · node-1", dst: "conntrack · node-1", layer: "net", size: " - ", title: "反向地址转换", path: ["node1", "node1"],
          says: "node-1 根据保存的连接记录，撤销此前对源地址和目标地址的两次改写。",
          info: "conntrack 撤销 SNAT 和 DNAT",
          decoded: [sec("改写前 → 改写后", [["src", "10.244.2.17:8080 → 10.0.1.11:30080", true], ["dst", `10.244.1.0:51514 → ${VISITOR}`, true]])],
        }),
        ev({
          id: "r20", at: 49.6, src: "node-1", dst: "load balancer", layer: "net", size: "12.5 KB", title: "离开 Node", path: ["node1", "lb"],
          says: "响应离开 node-1，发往负载均衡器。",
          info: `10.0.1.11:30080 → ${VISITOR}`,
          decoded: [sec("IPv4 + TCP", [["src", "10.0.1.11:30080"], ["dst", VISITOR]])],
        }),
        ev({
          id: "r21", at: 62, src: "load balancer", dst: "visitor", layer: "net", size: "12.5 KB", title: "送达访客", path: ["lb", "visitor"],
          says: "负载均衡器把源地址换回自己的 IP，访客收到了网页。",
          info: `203.0.113.50:80 → ${VISITOR}`,
          decoded: [sec("地址改写", [["src", "10.0.1.11:30080 → 203.0.113.50:80", true], ["dst", VISITOR]])],
          note: "访客从始至终只看到 203.0.113.50。去程中的地址改写都已在回程中撤销。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "DNS 查询", layer: "net", start: 0, duration: 22 },
    { value: "t2", label: "公网 → 负载均衡器", layer: "net", start: 24, duration: 12 },
    { value: "t3", label: "负载均衡器 → node-1", layer: "net", start: 36, duration: 0.4 },
    { value: "t4", label: "iptables 改写地址", layer: "net", start: 36.5, duration: 0.1 },
    { value: "t5", label: "VXLAN 到 node-2", layer: "net", start: 36.6, duration: 0.5 },
    { value: "t6", label: "经网桥进入 Pod", layer: "net", start: 37.1, duration: 0.2 },
    { value: "t7", label: "应用处理请求", layer: "node", start: 37.3, duration: 11.7 },
    { value: "t8", label: "响应返回访客", layer: "net", start: 49, duration: 13 },
  ],
  summary: {
    title: "一次请求的往返",
    body: "去程一共改写三次地址。目标先从负载均衡器改成 NodePort，再改成 Pod，来源则从访客改成 node-1。跨 Node 时还多了一层封装。回程中，conntrack 和负载均衡器依次还原地址。总共 62 毫秒，几乎都花在公网传输和应用处理上，集群内的转发远不到 1 毫秒。",
    facts: [
      ["路径", "访客 → 负载均衡器 → node-1 → node-2 → Pod"],
      ["集群内耗时", "< 1 ms"],
      ["下一课", "滚动更新"],
    ],
  },
}
