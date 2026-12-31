import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const POD = "web-…-x2kqp"

export const dnsInCluster: Lesson = {
  id: "dns-in-cluster",
  lang: "zh-CN",
  title: "集群内的 DNS",
  subtitle: "CoreDNS 与 ndots:5",
  category: "network",
  seo: {
    title: "Kubernetes DNS 中的 CoreDNS 与 ndots:5",
    description: "为什么 Pod 查询一次 api.example.com，CoreDNS 可能收到四个请求？逐次查看 resolv.conf、搜索域和 ndots:5 如何决定查询顺序。",
  },
  actors: ["resolver", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    "web app": "Pod x2kqp", getaddrinfo: "Pod x2kqp", [POD]: "Pod x2kqp",
    "iptables · node-2": "node-2", "cni0 · node-1": "node-1",
  },
  overview: {
    body: "为什么查询 api.example.com 时，CoreDNS 可能收到四个请求才向集群外转发？答案在 Pod 的 resolv.conf 中。本例的 Pod 配置了一台域名服务器、三个搜索后缀和 ndots:5，它们共同决定了查询哪些名字以及查询顺序。",
    facts: [
      ["域名服务器", "10.96.0.10 · kube-dns 的 ClusterIP"],
      ["搜索域", "3 个后缀 · default.svc.cluster.local svc.cluster.local cluster.local"],
      ["ndots", "5 · 少于 5 个点时先补后缀"],
      ["本例查询次数", "Pod 发出 5 次查询，只有 1 次转到集群外"],
    ],
  },
  steps: [
    {
      title: "生成候选域名",
      subtitle: "resolv.conf 决定查询顺序",
      body: "web-…-x2kqp 内的应用要访问 http://web/api/orders，于是调用 getaddrinfo 解析 web。Kubernetes 为 Pod 配置了 /etc/resolv.conf，里面有 nameserver 10.96.0.10、三个搜索域和 options ndots:5。web 连一个点都没有，少于 5 个，解析器就先尝试搜索列表中的后缀。第一个候选域名是 web.default.svc.cluster.local。",
      facts: [
        ["域名服务器", "10.96.0.10 · kube-dns 服务"],
        ["搜索域", "default.svc.cluster.local · svc.cluster.local · cluster.local"],
        ["ndots", "5 · web 有 0 个点，先尝试搜索域"],
        ["候选域名", "web 依次拼接三个后缀，最后才试 web 本身"],
      ],
      view: "pod",
      focus: ["p.app", "p.eth0"],
      events: [
        ev({
          id: "dn1", at: 0, src: "web app", dst: "getaddrinfo", layer: "node", size: " - ", title: "解析 web", path: ["p.app", "p.app"],
          says: "应用请系统的解析库查询 web。",
          info: "getaddrinfo(\"web\", AF_INET) · 读取 /etc/resolv.conf",
          decoded: [
            sec("/etc/resolv.conf", [["nameserver", "10.96.0.10"], ["search", "default.svc.cluster.local svc.cluster.local cluster.local"], ["options", "ndots:5"]]),
          ],
        }),
        ev({
          id: "dn2", at: 0.4, src: "getaddrinfo", dst: "getaddrinfo", layer: "node", size: " - ", title: "ndots:5 决定顺序", path: ["p.app", "p.app"],
          says: "web 没有点，解析器优先尝试搜索列表里的后缀。",
          info: "0 个点 < ndots 5 → 先追加搜索后缀",
          decoded: [
            sec("尝试顺序", [["1", "web.default.svc.cluster.local"], ["2", "web.svc.cluster.local"], ["3", "web.cluster.local"], ["4", "web（仅当前 3 次都失败时）"]]),
          ],
        }),
      ],
    },
    {
      title: "查询 kube-dns",
      subtitle: "域名服务器本身就是一个 Service",
      body: "解析器把第一个候选域名装进 UDP 包，发往 kube-dns 服务的 ClusterIP 10.96.0.10。和其他 Service 一样，node-2 上的 kube-proxy 规则会把目标改为 node-1 上的 CoreDNS Pod 10.244.1.3。之后就按普通 Pod 间通信转发，使用 VXLAN、UDP 端口 8472 和 VNI 1。用 DNS 查找 Service 时，查询本身也经过了一个 Service。",
      facts: [
        ["目标", "10.96.0.10:53 · ClusterIP"],
        ["DNAT", "→ 10.244.1.3:53 · node-1 上的 CoreDNS"],
        ["传输", "UDP 53 · VXLAN 8472 · VNI 1"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "dn3", at: 1, src: POD, dst: "kube-dns ClusterIP", layer: "net", size: "89 B", title: "发出第 1 次查询", path: ["node2", "node2"],
          says: "第一个查询从 Pod 发往 kube-dns 服务。",
          info: "A? web.default.svc.cluster.local → 10.96.0.10:53",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.2.17 → 10.96.0.10", 20), layer("UDP", "43210 → 53", 8), layer("DNS", "A? web.default.svc.cluster.local", 47)],
          decoded: [
            sec("DNS 查询", [["id", "0x9c41"], ["查询", "web.default.svc.cluster.local，A 记录"], ["尝试次数", "3 个搜索后缀中的第 1 个"]]),
          ],
          note: "域名服务器地址本身就是 Service 的地址。查询 CoreDNS 和访问其他 Service 一样，都会经过 kube-proxy 规则设置的 DNAT。",
        }),
        ev({
          id: "dn4", at: 1.1, src: "iptables · node-2", dst: "iptables · node-2", layer: "net", size: " - ", title: "DNAT 到 CoreDNS", path: ["node2", "node2"],
          says: "node-2 上的规则将目标改写为 node-1 上的 CoreDNS Pod。",
          info: "KUBE-SVC-ERIFXISQ… → 10.244.1.3:53",
          decoded: [
            sec("依次匹配 nat 表中的规则", [["KUBE-SERVICES", "匹配目标地址 10.96.0.10:53"], ["KUBE-SVC-ERIFXISQ…", "udp dpt:53 -j KUBE-SEP-…"], ["DNAT", "10.96.0.10:53 → 10.244.1.3:53", true]]),
          ],
        }),
        ev({
          id: "dn5", at: 1.2, src: "node-2", dst: "node-1", layer: "net", size: "139 B", title: "经 VXLAN 到 node-1", path: ["node2", "node1"],
          says: "查询包像其他跨 Node 的 Pod 数据包一样，封装进 VXLAN 后到达 node-1。",
          info: "UDP 10.0.1.12 → 10.0.1.11:8472 [内层 → 10.244.1.3:53]",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.12 → 10.0.1.11", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.2.17 → 10.244.1.3", 20, true), layer("UDP", "43210 → 53", 8, true), layer("DNS", "A? web.default…", 47, true),
          ],
          decoded: [
            sec("外层 · 底层网络看到的包", [["源地址", "10.0.1.12 (node-2)"], ["目标地址", "10.0.1.11:8472 (node-1)"], ["VNI", "1"]]),
            sec("内层 · DNS 数据包", [["源地址", "10.244.2.17:43210"], ["目标地址", "10.244.1.3:53", true]]),
          ],
        }),
      ],
    },
    {
      title: "从内存应答",
      subtitle: "CoreDNS 的 kubernetes 插件",
      body: "进入 node-1。CoreDNS 的 kubernetes 插件通过 watch 持续从 API Server 获取 Service 和 EndpointSlice，保存在内存中，无需每次查询都访问 API Server。web.default.svc.cluster.local 对应 default Namespace 的 Service web。插件立即返回 ClusterIP 10.96.120.15，TTL 为 Corefile 中配置的 30 秒。",
      facts: [
        ["插件", "kubernetes · 负责 cluster.local 的权威解析"],
        ["来源", "内存 · 持续监听 Service 和 EndpointSlice"],
        ["应答", "A 10.96.120.15 · 服务的 ClusterIP"],
        ["TTL", "30 秒 · Corefile 中的 ttl 30"],
      ],
      view: "node1",
      focus: ["n1.cni0", "n1.podB", "n1.eth0"],
      events: [
        ev({
          id: "dn6", at: 1.6, src: "cni0 · node-1", dst: "CoreDNS", layer: "net", size: "89 B", title: "收到查询", path: ["n1.cni0", "n1.podB"],
          says: "查询到达 CoreDNS Pod，它直接用内存里的数据回答。",
          info: "查询 web.default.svc.cluster.local → 0.3 ms 内应答",
          decoded: [
            sec("kubernetes 插件", [["DNS 区域", "cluster.local（权威区域）"], ["索引", "内存中的 Service 和 EndpointSlice"], ["匹配结果", "default Namespace 下的 Service web", true]]),
          ],
        }),
        ev({
          id: "dn7", at: 1.9, src: "CoreDNS", dst: POD, layer: "net", size: "105 B", title: "A 10.96.120.15", path: ["n1.podB", "n1.eth0"],
          says: "应答中是 Service 的 ClusterIP，还没有选定 Pod。",
          info: "A web.default.svc.cluster.local → 10.96.120.15, TTL 30",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.1.3 → 10.244.2.17", 20), layer("UDP", "53 → 43210", 8), layer("DNS", "A 10.96.120.15", 63)],
          decoded: [
            sec("DNS 应答", [["web.default.svc.cluster.local", "A 10.96.120.15", true], ["生存时间（TTL）", "30"], ["权威应答（AA）", "1（权威应答）"]]),
          ],
          note: "解析这里的普通 Service 只得到 ClusterIP。等客户端建立连接时，才会像上一课一样，由 kube-proxy 的规则通过 DNAT 选中 Pod。",
        }),
      ],
    },
    {
      title: "查询外部域名",
      subtitle: "三次未命中，随后转发",
      body: "接下来应用查询外部域名 api.example.com。它有两个点，仍少于 5 个，所以先试搜索列表。三次查询都返回 NXDOMAIN，相隔约 1.5 ms。CoreDNS 负责 cluster.local 的权威解析，知道这些加长的域名不存在，查询不会离开集群。直到第四次查询原域名，CoreDNS 才转发给上游解析器 198.51.100.53。算上之前对 web 的查询，这个 Pod 共发出了五次请求。",
      facts: [
        ["第 2 至 4 次查询", "api.example.com 分别拼上各后缀 → NXDOMAIN"],
        ["额外耗时", "3 次往返 · 约 5 ms"],
        ["第 5 次查询", "原域名 → 转发给 198.51.100.53"],
        ["合计", "一个 Pod 发出 5 次查询，其中 4 次为了同一个域名"],
      ],
      view: "cluster",
      focus: ["resolver", "node1", "node2"],
      events: [
        ev({
          id: "dn8", at: 3, src: POD, dst: "CoreDNS", layer: "net", size: "101 B", title: "第 2 次 · NXDOMAIN", path: ["node2", "node1"],
          says: "外部域名加上第一个后缀，查不到这个名字。",
          info: "Q2 api.example.com.default.svc.cluster.local → NXDOMAIN (1.4 ms)",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.2.17 → 10.96.0.10", 20), layer("UDP", "43210 → 53", 8), layer("DNS", "A? api.example.com.default.svc…", 59)],
          decoded: [
            sec("第 2 次查询", [["查询", "api.example.com.default.svc.cluster.local"], ["返回码（RCODE）", "NXDOMAIN", true], ["否定应答的 TTL", "30 · 来自该区域的 SOA 记录"]]),
          ],
        }),
        ev({
          id: "dn9", at: 4.6, src: POD, dst: "CoreDNS", layer: "net", size: "93 B", title: "第 3 次 · NXDOMAIN", path: ["node2", "node1"],
          says: "第二个后缀也未命中，仍由集群内部应答。",
          info: "Q3 api.example.com.svc.cluster.local → NXDOMAIN (1.5 ms)",
          decoded: [
            sec("第 3 次查询", [["查询", "api.example.com.svc.cluster.local"], ["返回码（RCODE）", "NXDOMAIN"], ["是否查询上游", "否 · cluster.local 在本地解析"]]),
          ],
        }),
        ev({
          id: "dn10", at: 6.2, src: POD, dst: "CoreDNS", layer: "net", size: "89 B", title: "第 4 次 · NXDOMAIN", path: ["node2", "node1"],
          says: "第三个后缀也未命中，查询至今都没离开集群。",
          info: "Q4 api.example.com.cluster.local → NXDOMAIN (1.6 ms)",
          decoded: [
            sec("第 4 次查询", [["查询", "api.example.com.cluster.local"], ["返回码（RCODE）", "NXDOMAIN"], ["目前的外部流量", "无 · 3 次查询都在本地结束"]]),
          ],
        }),
        ev({
          id: "dn11", at: 8, src: "CoreDNS", dst: "public DNS", layer: "net", size: "75 B", title: "第 5 次 · 转发", path: ["node1", "resolver"],
          says: "这时 CoreDNS 才向集群外的上游解析器发出查询。",
          info: "forward . → 198.51.100.53 · A? api.example.com",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.0.1.11 → 198.51.100.53", 20), layer("UDP", "41173 → 53", 8), layer("DNS", "A? api.example.com", 33)],
          decoded: [
            sec("forward 插件", [["DNS 区域", "cluster.local 以外的所有域名"], ["上游", "198.51.100.53:53", true], ["缓存", "应答缓存至 TTL 到期"]]),
          ],
        }),
        ev({
          id: "dn12", at: 30, src: "public DNS", dst: "CoreDNS", layer: "net", size: "91 B", title: "上游应答", path: ["resolver", "node1"],
          says: "22 ms 后，上游解析器返回了结果。",
          info: "A api.example.com → 203.0.113.61, TTL 60",
          decoded: [
            sec("逐次统计这 5 次查询", [["第 1 次 · web.default.svc…", "A 10.96.120.15"], ["第 2 次 · 加后缀 1", "NXDOMAIN"], ["第 3 次 · 加后缀 2", "NXDOMAIN"], ["第 4 次 · 加后缀 3", "NXDOMAIN"], ["第 5 次 · 原域名", "转发查询 → A 203.0.113.61", true]]),
          ],
          note: "五次查询里有三次由 ndots:5 额外引起，本例多耗时约 5 ms。搜索列表更长还会增加查询。如果某个候选域名需要上游解析，未命中也得等一次外部往返。许多解析器还会同时查询 A 和 AAAA，实际请求数可能翻倍。",
        }),
        ev({
          id: "dn13", at: 30.4, src: "CoreDNS", dst: POD, layer: "net", size: "91 B", title: "应答返回 Pod", path: ["node1", "node2"],
          says: "CoreDNS 把应答交回 Pod，应用终于拿到地址。",
          info: "A api.example.com → 203.0.113.61（CoreDNS 也会缓存）",
          decoded: [
            sec("DNS 应答", [["api.example.com", "A 203.0.113.61", true], ["生存时间（TTL）", "60"]]),
          ],
        }),
      ],
    },
    {
      title: "为什么要用搜索域",
      subtitle: "同一 Namespace 里用短名称就能访问",
      body: "解析器会先拼上调用方所在 Namespace 的后缀，因此同一 Namespace 里的 Pod 直接使用 web 就能找到这个 Service。应用连接 10.96.120.15:80，kube-proxy 规则通过 DNAT 选中同 Node 上的 10.244.2.18。这样配置的好处是内部短名称一次就能查到，代价是外部域名要先经历三次未命中。",
      facts: [
        ["短名称", "优先加上调用方 Namespace 的后缀"],
        ["连接", "10.244.2.17:49302 → 10.96.120.15:80"],
        ["DNAT", "→ 10.244.2.18:8080 · 同 Node 的 web-…-p8m4z"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "dn14", at: 31, src: POD, dst: "Service web", layer: "net", size: "74 B", title: "连接 web", path: ["node2", "node2"],
          says: "应用连接第 1 次查询得到的 ClusterIP。",
          info: "SYN 10.244.2.17:49302 → 10.96.120.15:80",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.2.17 → 10.96.120.15", 20), layer("TCP", "49302 → 80 [SYN]", 40)],
          decoded: [
            sec("IPv4 + TCP", [["源地址", "10.244.2.17（调用方 Pod）"], ["目标地址", "10.96.120.15:80（web 的 ClusterIP）"]]),
          ],
        }),
        ev({
          id: "dn15", at: 31.1, src: "iptables · node-2", dst: "iptables · node-2", layer: "net", size: "74 B", title: "再次执行 DNAT", path: ["node2", "node2"],
          says: "和之前一样，kube-proxy 的规则把服务地址换成 Pod 地址。",
          info: "KUBE-SVC-QD4FJ… → 10.244.2.18:8080（本地）",
          decoded: [
            sec("目标地址转换（DNAT）", [["目标地址", "10.96.120.15:80 → 10.244.2.18:8080", true], ["选中", "web-…-p8m4z，位于本机"]]),
          ],
        }),
      ],
    },
    {
      title: "减少多余查询",
      subtitle: "补上末尾的点，或降低 ndots",
      body: "两种方式可以跳过这三次未命中。给 api.example.com. 补上末尾的点，明确它是绝对域名，解析器就只查一次，跳过搜索列表。也可以在 Pod 的 dnsConfig 中设置 ndots:2。api.example.com 有两个点，够资格先查原名。两种办法都不影响 web，它有 0 个点，仍优先尝试搜索列表。",
      facts: [
        ["方法一", "api.example.com. · 末尾的点表示绝对域名 · 查 1 次"],
        ["方法二", "dnsConfig 设置 ndots:2 · 有两个点就先查原名"],
        ["web 不受影响", "0 个点，仍优先查搜索列表"],
      ],
      view: "pod",
      focus: ["p.app", "p.eth0"],
      events: [
        ev({
          id: "dn16", at: 33, src: POD, dst: "CoreDNS", layer: "net", size: "75 B", title: "只查一次", path: ["p.app", "p.eth0"],
          says: "加上末尾的点后，同一个域名只查一次，直接转发给上游。",
          info: "查询 api.example.com.（绝对域名）→ 转发 → A 203.0.113.61",
          decoded: [
            sec("解析器规则", [["api.example.com.", "以点号结尾 → 绝对域名", true], ["搜索列表", "跳过"], ["发给 CoreDNS 的查询", "1 次（原来 4 次）"]]),
          ],
        }),
        ev({
          id: "dn17", at: 33.2, src: "web app", dst: "getaddrinfo", layer: "api", size: " - ", title: "调整 ndots", path: ["p.app", "p.app"],
          says: "也可以直接在 Pod 配置中降低阈值。",
          info: 'spec.dnsConfig.options: [{name: "ndots", value: "2"}]',
          decoded: [
            sec("Pod 配置 · dnsConfig", [["dnsConfig.options", "ndots: 2", true], ["api.example.com", "2 个点 ≥ 2 → 先按原样查询"], ["web", "0 个点 → 仍然先试搜索列表"]]),
          ],
          note: "设为 0 会让 web 也先按原名查，失败后才补后缀，反而多一次请求。这里用 2 合适，因为内部短名称没有点，外部域名至少有两个点。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "resolv.conf 与候选域名", layer: "node", start: 0, duration: 0.8 },
    { value: "t2", label: "第 1 次 · web → ClusterIP", layer: "net", start: 1, duration: 1.2 },
    { value: "t3", label: "第 2 至 4 次 · 三个 NXDOMAIN", layer: "net", start: 3, duration: 4.6 },
    { value: "t4", label: "第 5 次 · 转发给上游", layer: "net", start: 8, duration: 22.4 },
    { value: "t5", label: "通过 ClusterIP 连接", layer: "net", start: 31, duration: 0.2 },
    { value: "t6", label: "补上末尾的点 · 只查 1 次", layer: "net", start: 33, duration: 22 },
  ],
  summary: {
    title: "五次 DNS 查询",
    body: "一个内部短名称只查了一次，约 1 ms。一个普通外部域名却查了四次。差别来自 Kubernetes 为 Pod 设置的 ndots:5 和三个搜索域。主要访问集群内服务的应用适合这个默认值。经常访问外部网站的 Pod 可以使用绝对域名，或根据实际域名降低 ndots。",
    facts: [
      ["内部名称", "1 次查询 · 约 1 ms"],
      ["外部域名", "4 次查询 · 其中 3 次未命中"],
      ["下一课", "LoadBalancer 类型的 Service"],
    ],
  },
}
