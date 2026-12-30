import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const KQ9TW = "web-…-kq9tw"
const P8M4Z = "web-…-p8m4z"
const VIP = "10.96.120.15"

export const podCallsService: Lesson = {
  id: "pod-calls-service",
  lang: "zh-CN",
  title: "Pod 如何访问 Service",
  subtitle: "ClusterIP 与 kube-proxy",
  category: "network",
  seo: {
    title: "Kubernetes 的 ClusterIP Service 如何工作",
    description: "在 iptables 模式下，ClusterIP 没有绑定到网卡。看 kube-proxy 写入的规则如何将它改为 Pod IP，再由 conntrack 在回程还原。",
  },
  actors: ["node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KQ9TW]: "Pod kq9tw", "cni0 · node-1": "node-1", "kube-proxy": "node-1",
    iptables: "node-1", "conntrack · node-1": "node-1",
  },
  overview: {
    body: "在这个例子里，没有网卡持有 ClusterIP，也没有套接字绑定它。这个虚拟 IP 只出现在各 Node 内核的规则里。iptables 将它改写成真实的 Pod IP，conntrack 记住对应关系。客户端始终看不到究竟是哪个 Pod 回了包。",
    facts: [
      ["服务", `web · ClusterIP ${VIP}:80`],
      ["端点", "10.244.1.12、10.244.2.17、10.244.2.18，端口均为 8080"],
      ["客户端", `${KQ9TW} · 10.244.1.12`],
      ["机制", "iptables DNAT 与 conntrack · kube-proxy"],
    ],
  },
  steps: [
    {
      title: "连接虚拟 IP",
      subtitle: "域名解析到了一个没有绑定网卡的地址",
      body: `${KQ9TW} 中的应用访问 http://web:80。kube-dns 返回 Service 的 ClusterIP ${VIP}，应用从端口 44872 向它发起连接。Pod 和 Node 上都没有网卡绑定这个地址。它只出现在 iptables 的匹配条件中。SYN 沿 Pod 的默认路由发往网桥网关，进入 Node 后才会遇到这些规则。`,
      facts: [
        ["域名", "web.default.svc.cluster.local"],
        ["解析结果", `${VIP}（ClusterIP）`],
        ["绑定在哪个接口", "无 · 只出现在 iptables 规则中"],
        ["第一跳", "默认网关 10.244.1.1"],
      ],
      view: "node1",
      focus: ["n1.podA", "n1.podB", "n1.cni0"],
      events: [
        ev({
          id: "sv1", at: 0, src: KQ9TW, dst: "kube-dns", layer: "net", size: "0.2 KB", title: "域名 → ClusterIP", path: ["n1.podA", "n1.podB"],
          says: "应用向集群 DNS 查询 web，得到 Service 的 ClusterIP。",
          info: "A? web.default.svc.cluster.local → 10.96.120.15",
          decoded: [sec("DNS", [["查询", "web.default.svc.cluster.local · A"], ["应答", `${VIP} · ttl 30`, true], ["耗时", "≈ 0.7 ms"]])],
          note: "DNS 地址 10.96.0.10 本身也是 ClusterIP。刚才的查询也经过了 iptables 的 DNAT，被转给本机上地址为 10.244.1.3 的 CoreDNS。",
        }),
        ev({
          id: "sv2", at: 0.7, src: KQ9TW, dst: KQ9TW, layer: "net", size: "74 B", title: "向虚拟 IP 发送 SYN", path: ["n1.podA", "n1.podA"],
          says: "应用连接 10.96.120.15:80，内核构造 SYN 包。",
          info: `connect(${VIP}:80) · 本地端口 44872`,
          decoded: [sec("系统调用与 TCP", [["本地地址", "10.244.1.12:44872"], ["目标地址", `${VIP}:80`, true], ["标志位", "SYN · mss 1410"]])],
        }),
        ev({
          id: "sv3", at: 0.71, src: KQ9TW, dst: "cni0 · node-1", layer: "net", size: "74 B", title: "到达网关", path: ["n1.podA", "n1.cni0"],
          says: "Pod 的路由表里没有更具体的路由，SYN 按默认路由交给网桥，目标仍是虚拟 IP。",
          info: "默认经 10.244.1.1 · 没有网卡持有 10.96.120.15",
          frame: [layer("Ethernet", "目标 MAC 为网桥的地址", 14), layer("IPv4", `10.244.1.12 → ${VIP}`, 20), layer("TCP", "44872 → 80 [SYN]", 40)],
          decoded: [sec("核对实际情况", [["Pod 路由", "default via 10.244.1.1 dev eth0"], ["Node IP 地址", "10.0.1.11, 10.244.1.1, 10.244.1.0 …"], [VIP, "所有网卡上都没有 · 只存在于 iptables 中", true]])],
        }),
      ],
    },
    {
      title: "谁写入了规则",
      subtitle: "kube-proxy 在几小时前就准备好了",
      body: "先暂停观察这个只在内核里停留几微秒的包。node-1 上的 kube-proxy 一直监听 Service 和 EndpointSlice。系统写入 web 和它的三个端点时，kube-proxy 收到 watch 通知，运行 iptables-restore，为虚拟 IP 创建一条 KUBE-SVC 链，下面接三条 KUBE-SEP 链，每个 Pod 一条。",
      facts: [
        ["监听对象", "Service 和 EndpointSlice"],
        ["写入的链", "KUBE-SERVICES · KUBE-SVC-… · KUBE-SEP-…"],
        ["更新时机", "对象变化时更新，流量到达前已就绪"],
      ],
      view: "node1",
      focus: ["n1.api", "n1.iptables"],
      events: [
        ev({
          id: "sv4", at: 0.72, src: "kube-apiserver", dst: "kube-proxy", layer: "control", size: "0.9 KB", title: "收到 watch 通知", path: ["n1.api", "n1.iptables"],
          says: "早在几小时前，kube-proxy 就通过 watch 收到了 Service 和三个端点的信息。",
          info: "WATCH Service web + EndpointSlice web-7xk2p",
          decoded: [sec("watch 事件流", [["Service", `web · ${VIP}:80 → 8080`], ["端点", "10.244.1.12 · 10.244.2.17 · 10.244.2.18", true], ["时间", "回看创建 Service 时的情况"]])],
        }),
        ev({
          id: "sv5", at: 0.73, src: "kube-proxy", dst: "iptables", layer: "control", size: " - ", title: "执行 iptables-restore", path: ["n1.iptables", "n1.iptables"],
          says: "kube-proxy 把这些信息写成内核里的规则链，之后由内核转发。",
          info: "KUBE-SERVICES → KUBE-SVC-QD4FJ… → 3 × KUBE-SEP",
          decoded: [sec("服务链 KUBE-SVC-QD4FJ…", [["-A KUBE-SERVICES", `dst ${VIP} dpt:80 -j KUBE-SVC-QD4FJ…`], ["-A KUBE-SVC-…", "statistic mode random p=0.3333 → KUBE-SEP-…"], ["3 × KUBE-SEP", "用 DNAT 转到各 Pod 的 IP:8080", true], ["实现方式", "iptables-restore · 原子替换"]])],
        }),
      ],
    },
    {
      title: "逐条匹配规则",
      subtitle: "匹配服务、挑选后端、改写地址、记录映射",
      body: "回到 SYN。它从网桥进入 Node 的网络命名空间，内核先查 nat 表，再决定路由。KUBE-SERVICES 匹配目标 10.96.120.15:80，跳转到 KUBE-SVC-QD4FJ…。三个后端被选中的概率相同，这次命中第 3 条规则，选中 node-2 的 10.244.2.18:8080。DNAT 改写目标地址。集群内 Pod IP 可直接路由，所以源地址仍是 10.244.1.12。conntrack 记下这次转换。",
      facts: [
        ["匹配条件", `dst ${VIP} dpt:80`],
        ["选中", "规则 3 → 10.244.2.18:8080"],
        ["DNAT", "改写目标地址"],
        ["源 IP", "10.244.1.12 · 保持不变"],
      ],
      view: "node1",
      focus: ["n1.cni0", "n1.iptables", "n1.flannel"],
      events: [
        ev({
          id: "sv6", at: 0.74, src: "cni0 · node-1", dst: "iptables", layer: "net", size: "74 B", title: "PREROUTING", path: ["n1.cni0", "n1.iptables"],
          says: "SYN 从网桥进入 Node 的网络命名空间，内核在选路前先查 nat 表。",
          info: "nat PREROUTING → 命中 KUBE-SERVICES",
          decoded: [sec("依次匹配 nat 表中的规则", [["PREROUTING", "-j KUBE-SERVICES"], ["KUBE-SERVICES", `dst ${VIP} dpt:80 → 跳转`, true], ["链", "KUBE-SVC-QD4FJ…"]])],
        }),
        ev({
          id: "sv7", at: 0.745, src: "iptables", dst: "iptables", layer: "net", size: " - ", title: "选择 Pod", path: ["n1.iptables", "n1.iptables"],
          says: "三个端点等概率分流，这次命中第 3 条规则，选中 node-2 上的端点。",
          info: "statistic random → KUBE-SEP-C… → 10.244.2.18:8080",
          decoded: [sec("服务链 KUBE-SVC-QD4FJ…", [["规则 1 · p=0.333", "→ 10.244.1.12:8080 · 调用方自己"], ["规则 2 · p=0.5", "→ 10.244.2.17:8080 · node-2"], ["规则 3 · 其余连接", "→ 10.244.2.18:8080 · node-2", true]])],
        }),
        ev({
          id: "sv8", at: 0.75, src: "iptables", dst: "iptables", layer: "net", size: "74 B", title: "DNAT", path: ["n1.iptables", "n1.iptables"],
          says: "目标改为 Pod 的地址和端口，源地址保持不变。",
          info: `DNAT ${VIP}:80 → 10.244.2.18:8080`,
          frame: [layer("Ethernet", "下一跳 flannel.1", 14), layer("IPv4", "10.244.1.12 → 10.244.2.18", 20), layer("TCP", "44872 → 8080 [SYN]", 40)],
          decoded: [
            sec("IPv4 + TCP · 改写前 → 改写后", [["目标地址", `${VIP}:80 → 10.244.2.18:8080`, true], ["源地址", "10.244.1.12:44872 · 未改变"]]),
            sec("连接跟踪 · NEW", [["表项", "44872 ↔ VIP:80 ⇋ 10.244.2.18:8080", true], ["表项所在 Node", "node-1 · 执行地址改写的地方"]]),
          ],
          note: "Pod IP 在集群内可路由，这里无需 SNAT。但响应必须经过 node-1，因为只有它保存了这条连接的转换记录。",
        }),
      ],
    },
    {
      title: "普通的 Pod 间通信",
      subtitle: "沿用上一课的跨 Node 路径",
      body: "目标变成 10.244.2.18:8080 后，包就走上一课的路径。node-1 将它路由到 flannel.1，按 VNI 1 封装进发往 UDP 8472 的包。node-2 解封装，经 cni0 和 veth 交给 p8m4z。服务端接受连接，看到客户端地址为 10.244.1.12:44872，完全看不到虚拟 IP。",
      facts: [
        ["当前地址", "10.244.1.12 → 10.244.2.18:8080"],
        ["隧道", "VXLAN VNI 1 · 与上一课相同"],
        ["服务端看到的地址", "客户端的 Pod IP"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "sv9", at: 0.76, src: "node-1", dst: "node-1", layer: "net", size: "124 B", title: "封装", path: ["node1", "node1"],
          says: "目标已换成 Pod IP，node-1 像上一课一样对包进行隧道封装。",
          info: "经 flannel.1 转发 → UDP 8472，VNI 1",
          decoded: [sec("封装", [["外层", "10.0.1.11 → 10.0.1.12:8472"], ["VNI", "1"], ["内层", "10.244.1.12:44872 → 10.244.2.18:8080", true]])],
        }),
        ev({
          id: "sv10", at: 0.77, src: "node-1", dst: "node-2", layer: "net", size: "124 B", title: "经过隧道", path: ["node1", "node2"],
          says: "两个 Node 之间传输的是一个 UDP 包。",
          info: "UDP 10.0.1.11:52301 → 10.0.1.12:8472 [内层 SYN → 10.244.2.18:8080]",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "52301 → 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层", 14, true), layer("IPv4", "10.244.1.12 → 10.244.2.18", 20, true), layer("TCP", "44872 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("外层数据包", [["源地址", "10.0.1.11 · node-1"], ["目标地址", "10.0.1.12:8472 · node-2"]]),
            sec("内层数据包", [["源地址", "10.244.1.12:44872"], ["目标地址", "10.244.2.18:8080"]]),
          ],
        }),
        ev({
          id: "sv11", at: 1.11, src: "node-2", dst: "node-2", layer: "net", size: "74 B", title: "送达 Pod", path: ["node2", "node2"],
          says: "node-2 解封装，网桥经 veth 把帧转给 p8m4z。",
          info: `解封装 → cni0 → veth → ${P8M4Z}`,
          decoded: [sec("到达应用时", [["本地地址", "10.244.2.18:8080"], ["对端地址", "10.244.1.12:44872", true], ["是否知道虚拟 IP", "否"]])],
        }),
        ev({
          id: "sv12", at: 1.15, src: "node-2", dst: "node-2", layer: "net", size: "0.3 KB", title: "200 OK", path: ["node2", "node2"],
          says: "应用直接向客户端 Pod 的地址返回 200 OK。",
          info: "回包发往 10.244.1.12 · 为穿过隧道进行封装",
          decoded: [sec("HTTP 响应", [["状态", "200 OK"], ["源地址", "10.244.2.18:8080 · 实际的 Pod"], ["目标地址", "10.244.1.12:44872"]])],
          note: "双方眼中的对端不同。客户端连的是 10.96.120.15，服务端回复的是 10.244.1.12。接下来看看响应怎样回到客户端。",
        }),
      ],
    },
    {
      title: "响应如何还原",
      subtitle: "conntrack 按原记录做反向转换",
      body: "p8m4z 发往 10.244.1.12 的 200 OK 经隧道回到 node-1。这里保存着 conntrack 记录，内核据此把响应的源地址从 10.244.2.18:8080 还原为 10.96.120.15:80。客户端收到的响应来自它最初连接的地址。它不知道哪个 Pod 作了响应，下一条连接也可能换一个后端。",
      facts: [
        ["反向转换", "src 10.244.2.18:8080 → 10.96.120.15:80"],
        ["执行位置", "保存 conntrack 记录的 node-1"],
        ["客户端所见", "响应来自虚拟 IP"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "sv13", at: 1.2, src: "node-2", dst: "node-1", layer: "net", size: "0.3 KB", title: "沿隧道返回", path: ["node2", "node1"],
          says: "响应经隧道返回保存转换记录的 node-1。",
          info: "UDP 10.0.1.12 → 10.0.1.11:8472 [内层 200 OK]",
          decoded: [sec("内层数据包", [["源地址", "10.244.2.18:8080"], ["目标地址", "10.244.1.12:44872"]])],
        }),
        ev({
          id: "sv14", at: 1.55, src: "conntrack · node-1", dst: "conntrack · node-1", layer: "net", size: " - ", title: "撤销 DNAT", path: ["node1", "node1"],
          says: "conntrack 识别出这条连接，内核在包离开 Node 前把源地址换回虚拟 IP。",
          info: "识别回包 · 源地址 10.244.2.18:8080 → 10.96.120.15:80",
          decoded: [sec("改写前 → 改写后", [["源地址", "10.244.2.18:8080 → 10.96.120.15:80", true], ["目标地址", "10.244.1.12:44872 · 未改变"]])],
        }),
        ev({
          id: "sv15", at: 1.6, src: "node-1", dst: "node-1", layer: "net", size: "0.3 KB", title: "客户端只看到虚拟 IP", path: ["node1", "node1"],
          says: "客户端收到的响应来自当初连接的地址，看不到实际响应的 Pod。",
          info: "从 10.96.120.15:80 收到 200 OK · read() 返回",
          decoded: [sec("套接字 · kq9tw", [["对端", `仍是 ${VIP}:80`, true], ["实际服务器", "10.244.2.18 · 从未见过"]])],
        }),
      ],
    },
    {
      title: "每条连接只选一次",
      subtitle: "同一条连接始终使用同一后端",
      body: "这里按连接分配流量。conntrack 发现 NEW 流量时，内核随机选择一次后端。连接建立后，后续包处于 ESTABLISHED 状态，沿用已记录的映射，无需再遍历这些规则链。选择和改写都在内核里完成，kube-proxy 只负责写规则。",
      facts: [
        ["负载均衡", "按连接分配"],
        ["ESTABLISHED", "跳过规则遍历"],
        ["kube-proxy", "写规则，由内核执行"],
      ],
      view: "node1",
      focus: ["n1.iptables"],
      events: [
        ev({
          id: "sv16", at: 1.7, src: "iptables", dst: "iptables", layer: "net", size: " - ", title: "连接跟踪记录", path: ["n1.iptables", "n1.iptables"],
          says: "发送 SYN 时已经选定后端，这条连接后续的包都直接复用记录。",
          info: "3 条活跃连接 · 3 个不同后端",
          decoded: [sec("连接跟踪 · ESTABLISHED", [["44872 → web", "10.244.2.18 · 本课这次连接", true], ["45102 → web", "10.244.1.12 · 通过回流（hairpin）连回调用方自己"], ["45189 → web", "10.244.2.17"], ["后续数据包", "直接应用地址转换，无需遍历规则"]])],
          note: "增加 Pod 也无法重新分配已有长连接，只有新连接使用更新后的端点列表。源端口为 45102 的连接很特别，kq9tw 自己也是 web 的后端，这次恰好选中了自己。对应的 KUBE-SEP 链会做地址伪装，让响应仍经网桥返回。",
        }),
        ev({
          id: "sv17", at: 1.75, src: "kube-proxy", dst: "iptables", layer: "control", size: " - ", title: "kube-proxy 只写规则", path: ["n1.iptables", "n1.iptables"],
          says: "包不经过 kube-proxy。node-2 上也有同样的规则，所以从各 Node 都能访问这个虚拟 IP。",
          info: "流量不经过 kube-proxy · 每个 Node 均有这些规则链",
          decoded: [sec("各组件的分工", [["kube-proxy", "监听变化 → 写入规则"], ["内核", "对每个包执行匹配、改写和转发"], ["覆盖的 Node", "所有 Node，各自独立处理"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "DNS 解析 ClusterIP", layer: "net", start: 0, duration: 0.7 },
    { value: "t2", label: "提前写入规则", layer: "control", start: 0.72, duration: 0.02 },
    { value: "t3", label: "匹配规则与 DNAT", layer: "net", start: 0.74, duration: 0.02 },
    { value: "t4", label: "经 VXLAN 到 node-2，返回 200 OK", layer: "net", start: 0.76, duration: 0.39 },
    { value: "t5", label: "响应与反向转换", layer: "net", start: 1.2, duration: 0.4 },
    { value: "t6", label: "连接跟踪记录", layer: "control", start: 1.7, duration: 0.1 },
  ],
  summary: {
    title: "虚拟 IP 如何保持一致",
    body: "kube-proxy 写好规则后，转发就交给了内核。在这里，ClusterIP 是规则的匹配条件。内核在选路前把 SYN 的目标改成 Pod 地址，conntrack 保存映射，确保返回时源地址能恢复成 ClusterIP。每个 Node 都有同样的规则，因此在集群各处都能使用这个虚拟 IP。",
    facts: [
      ["规则", "各 Node 都有 KUBE-SERVICES · 等概率分流"],
      ["客户端所见", "响应来自 10.96.120.15:80，后端不可见"],
      ["下一课", "集群内的 DNS"],
    ],
  },
}
