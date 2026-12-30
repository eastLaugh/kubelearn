import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const VISITOR = "198.51.100.7"
const API_POD = "api-…-7d9fk"

export const ingressGateway: Lesson = {
  id: "ingress-gateway",
  lang: "zh-CN",
  title: "Ingress 与 Gateway API",
  subtitle: "按主机名和路径路由",
  category: "network",
  seo: {
    title: "Kubernetes Ingress 与 Gateway API",
    description: "一个公网 IP 怎样为多个 Kubernetes 应用提供服务？跟着 HTTPS 请求，看 ingress-nginx 如何终止 TLS、匹配主机名和路径，再了解 Gateway API 的分工。",
  },
  actors: ["visitor", "lb", "cp", "node1", "node2", "shop-ing", "web-svc"],
  pods: { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] },
  res: {
    "shop-ing": { kind: "ingress", name: "Ingress shop", sub: "/api → api · / → web" },
    "web-svc": { kind: "service", name: "Service web", sub: "路径 / · ClusterIP :80" },
  },
  lanes: {
    "eth0 · node-1": "node-1", "iptables · node-1": "node-1", "cni0 · node-1": "node-1", "flannel.1 · node-1": "node-1",
    [API_POD]: "node-2",
  },
  overview: {
    body: "多个应用可以共用一个公网 IP。ingress-nginx Controller 保管各站点的证书，负责终止 TLS 连接。它解密请求，读出主机名和路径，再根据路由规则把请求转发给后端。接下来就是集群内普通的 Pod 间通信。",
    facts: [
      ["入口", "ingress-nginx · LoadBalancer 203.0.113.50:443"],
      ["NodePort", "30443 · 每个 Node 都有"],
      ["路由", "shop.example.com · /api → api · / → web"],
      ["证书", "由 Controller 从 Secret tls-shop 读取并提供"],
    ],
  },
  steps: [
    {
      title: "到达集群入口",
      subtitle: "一个 IP，443 端口",
      body: "访客打开 https://shop.example.com/api/orders，公网 DNS 已将域名解析为 203.0.113.50。这个地址属于 ingress-nginx Controller 前面的负载均衡器。Controller 本身是由 Deployment 管理的普通 Pod，通过 LoadBalancer 类型的 Service 对外提供服务。HTTPS 的 NodePort 是 30443，流量策略是 externalTrafficPolicy: Local。因此负载均衡器只把流量发给运行着 Controller Pod 的 Node。node-1 通过健康检查，node-2 没有，所以这次选中 node-1。和其他 TCP 连接一样，第一个包是 SYN。",
      facts: [
        ["目标", "203.0.113.50:443 · Controller 的负载均衡服务"],
        ["NodePort", "30443 · 每个 Node 都有"],
        ["Controller", "ingress-nginx · 由 Deployment 管理的普通 Pod"],
        ["选中", "node-1 · 只有它运行 Controller Pod"],
      ],
      view: "cluster",
      focus: ["visitor", "lb", "node1"],
      events: [
        ev({
          id: "gw1", at: 0, src: "visitor", dst: "load balancer", layer: "net", size: "74 B", title: "TCP SYN", path: ["visitor", "lb"],
          says: "访客的浏览器向负载均衡器的 443 端口发起连接。",
          info: `SYN ${VISITOR}:52910 → 203.0.113.50:443`,
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `${VISITOR} → 203.0.113.50`, 20), layer("TCP", "52910 → 443 [SYN]", 40)],
          decoded: [
            sec("IPv4 + TCP", [["源地址", `${VISITOR}:52910`], ["目标地址", "203.0.113.50:443"], ["标志位", "SYN"]]),
          ],
        }),
        ev({
          id: "gw2", at: 12, src: "load balancer", dst: "node-1", layer: "net", size: "74 B", title: "转发到 NodePort", path: ["lb", "node1"],
          says: "只有 node-1 通过健康检查，负载均衡器就把数据包发给它的 30443 端口。",
          info: "健康检查通过 ✓ → 10.0.1.11:30443",
          decoded: [
            sec("地址改写", [["健康检查", "node-1 ✓ · node-2 ✗（没有 Controller Pod）"], ["选中", "node-1", true], ["目标地址", "203.0.113.50:443 → 10.0.1.11:30443", true], ["源地址", `${VISITOR}（保留源地址）`]]),
          ],
        }),
      ],
    },
    {
      title: "进入 Ingress Controller",
      subtitle: "从 30443 转到 Pod",
      body: "进入 node-1。30443 是个普通的 NodePort。kube-proxy 的规则匹配到这个端口，选中 Controller Pod 对应的端点，把目标从 node-1:30443 改成 10.244.1.20:443。Local 策略让规则只选择本机 Pod，跳过源地址伪装，所以源 IP 仍是 198.51.100.7。改写后的 SYN 经过 cni0 网桥，沿着 veth 进入 Ingress Controller Pod。conntrack 记下这次改写，后续数据包会沿用这个映射。",
      facts: [
        ["命中规则", "KUBE-NODEPORTS dpt:30443"],
        ["DNAT", "10.0.1.11:30443 → 10.244.1.20:443"],
        ["Controller Pod", "10.244.1.20 · 监听 :443"],
        ["源地址", "198.51.100.7 · 保留原地址，未做伪装"],
      ],
      view: "node1",
      focus: ["n1.eth0", "n1.iptables", "n1.cni0"],
      events: [
        ev({
          id: "gw3", at: 12.2, src: "eth0 · node-1", dst: "iptables · node-1", layer: "net", size: "74 B", title: "匹配 30443", path: ["n1.eth0", "n1.iptables"],
          says: "Node 上的规则根据 30443 端口找到了 Controller 的 Service。",
          info: "nat PREROUTING → KUBE-NODEPORTS dpt:30443",
          decoded: [
            sec("依次匹配 nat 表中的规则", [["KUBE-NODEPORTS", "tcp dpt:30443 -j KUBE-EXT-…"], ["KUBE-EXT-…", "-j KUBE-SVL-… · 只用本地端点，不做 MASQ"], ["DNAT", "→ 10.244.1.20:443", true], ["源地址", "198.51.100.7 · 未改变", true]]),
          ],
        }),
        ev({
          id: "gw4", at: 12.3, src: "iptables · node-1", dst: "cni0 · node-1", layer: "net", size: "74 B", title: "经 veth 送达", path: ["n1.iptables", "n1.cni0"],
          says: "改写后的目标就在本机，网桥把数据包交给 Controller Pod。",
          info: "路由 10.244.1.0/24 dev cni0 → Controller 的 veth",
          decoded: [
            sec("交付方式", [["目标地址", "10.244.1.20:443（Controller Pod）"], ["经由", "cni0 → veth → Pod eth0"], ["连接跟踪", "已记录此连接的地址改写"]]),
          ],
        }),
      ],
    },
    {
      title: "TLS 握手",
      subtitle: "客户端用 SNI 报出主机名，服务端选择证书",
      body: "TCP 握手完成，访客发来第一条 TLS 消息 ClientHello。它的 server_name 扩展（SNI）用明文带上主机名。Controller 为多个站点服务，需要根据这个名字选择证书。它发回从 Secret tls-shop 加载的证书，访客验证证书链和主机名。一次往返后，双方都有了会话密钥。从这时起，访客和 Controller 之间传输的应用数据都是密文。",
      facts: [
        ["SNI", "shop.example.com · 明文发送"],
        ["证书", "CN=shop.example.com · 来自 Secret tls-shop"],
        ["握手", "TLS 1.3 · 一次往返 · 约 27 ms"],
      ],
      view: "cluster",
      focus: ["visitor", "node1"],
      events: [
        ev({
          id: "gw5", at: 26, src: "visitor", dst: "ingress-nginx", layer: "net", size: "337 B", title: "ClientHello · SNI", path: ["visitor", "node1"],
          says: "访客的第一条 TLS 消息里，明文写着要访问的主机名。",
          info: "TLS ClientHello · 扩展 server_name = shop.example.com",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `${VISITOR} → 10.244.1.20`, 20), layer("TCP", "52910 → 443 [PSH, ACK]", 20), layer("TLS", "ClientHello", 283)],
          decoded: [
            sec("TLS ClientHello", [["最高版本", "TLS 1.3"], ["key_share", "x25519"], ["密码套件", "提供 16 种"], ["server_name (SNI)", "shop.example.com", true]]),
          ],
          note: "本例未使用加密客户端问候（ECH），Controller 直接读取 SNI 来选择证书。沿途的人能看到访客要访问的主机名，无法直接看到加密的 HTTP 内容。",
        }),
        ev({
          id: "gw6", at: 38.2, src: "ingress-nginx", dst: "ingress-nginx", layer: "node", size: " - ", title: "选择证书", path: ["node1", "node1"],
          says: "Controller 从各个 Secret 加载证书，每个站点对应一张。",
          info: "SNI shop.example.com → Secret tls-shop",
          decoded: [
            sec("匹配证书", [["Secret", "tls-shop（来自 Ingress 的 spec.tls）", true], ["证书", "CN=shop.example.com · SAN: shop + www"], ["签发者", "Let's Encrypt · 还剩 60 天"], ["私钥", "仅由 Controller 持有"]]),
          ],
        }),
        ev({
          id: "gw7", at: 39, src: "ingress-nginx", dst: "visitor", layer: "net", size: "3.3 KB", title: "发送证书", path: ["node1", "visitor"],
          says: "Controller 发出证书，访客验证证书。一次往返后，加密通道建立。",
          info: "TLS 1.3 · AES_128_GCM · 约 52 ms 时完成握手",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `10.244.1.20 → ${VISITOR}`, 20), layer("TCP", "443 → 52910 [PSH, ACK]", 20), layer("TLS", "ServerHello · Certificate · Finished", 3216)],
          decoded: [
            sec("TLS 服务端发回的消息", [["ServerHello", "TLS 1.3 · ALPN h2"], ["Certificate", "CN=shop.example.com", true], ["CertificateVerify", "证明持有对应的私钥"]]),
            sec("客户端的检查", [["链", "证书链可验证到受信任的根证书"], ["name", "匹配 shop.example.com"]]),
          ],
        }),
      ],
    },
    {
      title: "匹配路由",
      subtitle: "解密后读取主机名和路径",
      body: "请求到达前，路由规则已经准备好了。Controller 持续监听 Ingress 对象和其中各个 Service 的 EndpointSlice，一有变化就更新 nginx 配置。这里一个 Ingress 把 shop.example.com 下的请求分到两个后端。请求解密后就是普通 HTTP，方法和路径为 GET /api/orders，Host 为 shop.example.com。Controller 先匹配主机名，再选匹配路径最长的规则。/api 下的请求交给 Service api，其余交给 Service web。",
      facts: [
        ["监听对象", "Ingress、Secret、EndpointSlice → nginx 配置"],
        ["主机名", "shop.example.com → 这组规则"],
        ["路径 /api", "→ Service api:8080"],
        ["路径 /", "→ Service web:80"],
      ],
      view: "cluster",
      focus: ["api", "shop-ing", "node1"],
      events: [
        ev({
          id: "gw8", at: 52.5, src: "kube-apiserver", dst: "ingress-nginx", layer: "control", size: "1.5 KB", title: "规则从哪来", path: ["api", "shop-ing"],
          says: "Controller 早已根据 Ingress 对象建好路由表，对象变化时就会重新加载。",
          info: "WATCH Ingress, IngressClass, Secrets, EndpointSlices",
          decoded: [
            sec("Ingress shop · spec", [["ingressClassName", "nginx"], ["tls", "shop.example.com → Secret tls-shop"], ["rules[0].host", "shop.example.com"], ["路径 /api", "→ Service api，端口 8080", true], ["路径 /", "→ Service web，端口 80"]]),
            sec("用 Gateway API 表示同一组规则", [["Gateway shop", "HTTPS 监听器 :443 · 证书 tls-shop · 由平台团队管理"], ["HTTPRoute shop", "hostnames shop.example.com · 由应用团队管理"], ["规则 1", "PathPrefix /api → backendRef api:8080"], ["规则 2", "PathPrefix / → backendRef web:80"]]),
          ],
        }),
        ev({
          id: "gw9", at: 64.5, src: "visitor", dst: "ingress-nginx", layer: "net", size: "0.4 KB", title: "GET /api/orders", path: ["visitor", "node1"],
          says: "请求以密文抵达，直到进入 Ingress Controller 才被解密。",
          info: "GET /api/orders · Host shop.example.com",
          decoded: [
            sec("HTTP 请求 · TLS 内部", [["请求方法", "GET /api/orders"], ["Host", "shop.example.com"], ["谁能读到", "只有 Controller", true]]),
            sec("匹配规则", [["主机", "shop.example.com ✓"], ["最长匹配路径", "/api → Service api:8080", true]]),
          ],
          note: "Gateway API 将这些配置拆成不同对象。GatewayClass 指定 Controller，Gateway 定义入口，HTTPRoute 定义主机名和路径规则。以前放在一个 Ingress 里的配置，现在可以由平台团队维护 Gateway，应用团队维护 HTTPRoute。ingress-nginx 已于 2026 年 3 月退役，许多替代 Controller 都支持 Gateway API。用这些对象表达同样的路由时，仍可以沿用本课演示的数据路径。",
        }),
      ],
    },
    {
      title: "连接上游",
      subtitle: "代理自己选 Pod",
      body: "回到 node-1。为了转发 /api 请求，Controller 自己发起一条全新的 TCP 连接。它一直监听 EndpointSlice，已经知道 Service api 的所有端点，可以直接选中 node-2 上的 10.244.2.19:8080，无需连接 ClusterIP。目标已经是 Pod IP，kube-proxy 的规则无需改写，数据包像其他跨 Node 的 Pod 流量一样穿过 VXLAN 隧道。api Pod 只会看到 Controller 的 IP，所以 Controller 还在请求中加上 X-Forwarded-For，告诉后端访客的地址。",
      facts: [
        ["新连接", "10.244.1.20:41230 → 10.244.2.19:8080"],
        ["选择端点", "Controller · 从 EndpointSlice 中选择"],
        ["添加请求头", "X-Forwarded-For: 198.51.100.7"],
        ["上游协议", "明文 HTTP · TLS 在 Controller 终止"],
      ],
      view: "node1",
      focus: ["n1.cni0", "n1.iptables", "n1.flannel"],
      events: [
        ev({
          id: "gw10", at: 65, src: "ingress-nginx", dst: "ingress-nginx", layer: "net", size: " - ", title: "选择 api Pod", path: ["n1.cni0", "n1.cni0"],
          says: "Controller 在内存里查找 Service api 的端点，选中一个。",
          info: "上游 default-api-8080 → 10.244.2.19:8080",
          decoded: [
            sec("NGINX 上游", [["Service api", "ClusterIP 10.96.45.10 · 未使用"], ["端点", "10.244.2.19:8080 · 来自对 EndpointSlice 的监听", true], ["负载均衡", "Controller 为每次请求单独选择后端"]]),
          ],
        }),
        ev({
          id: "gw11", at: 65.1, src: "iptables · node-1", dst: "iptables · node-1", layer: "net", size: "74 B", title: "无需 DNAT", path: ["n1.cni0", "n1.iptables"],
          says: "SYN 直达 Pod IP，kube-proxy 的规则无需改写。",
          info: "SYN 10.244.1.20:41230 → 10.244.2.19:8080 · 未匹配 Service",
          decoded: [
            sec("逐条匹配规则", [["KUBE-SERVICES", "未匹配 · 目标是 Pod IP"], ["DNAT", "无", true], ["下一跳", "flannel.1 · 10.244.2.0/24"]]),
          ],
          note: "绕过 ClusterIP，Controller 就能按请求在 Pod 间分配流量、自行重试，或让同一会话始终访问同一个 Pod。加上 service-upstream 注解可以改为连接 ClusterIP。",
        }),
        ev({
          id: "gw12", at: 65.2, src: "flannel.1 · node-1", dst: API_POD, layer: "net", size: "124 B", title: "经 VXLAN 到 node-2", path: ["n1.iptables", "n1.flannel"],
          says: "SYN 封装进 VXLAN 后到达 node-2，和其他跨 Node 的 Pod 数据包一样。",
          info: "UDP 8472 [内层 10.244.1.20 → 10.244.2.19:8080]",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.20 → 10.244.2.19", 20, true), layer("TCP", "41230 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("外层数据包", [["源地址", "10.0.1.11 (node-1)"], ["目标地址", "10.0.1.12:8472 (node-2)"], ["VNI", "1"]]),
            sec("内层数据包", [["源地址", "10.244.1.20:41230"], ["目标地址", "10.244.2.19:8080"]]),
          ],
        }),
        ev({
          id: "gw13", at: 66, src: "ingress-nginx", dst: API_POD, layer: "net", size: "0.5 KB", title: "添加请求头并转发", path: ["n1.cni0", "n1.cni0"],
          says: "Controller 转发请求时带上访客地址，同时保留原来的 Host。",
          info: "GET /api/orders → 10.244.2.19:8080",
          decoded: [
            sec("代理转发的请求", [["Host", "shop.example.com（保留）", true], ["X-Forwarded-For", VISITOR, true], ["X-Forwarded-Proto", "https"], ["X-Request-Id", "8f3ac1…（新生成）"]]),
          ],
        }),
      ],
    },
    {
      title: "返回响应",
      subtitle: "在集群入口加密一次",
      body: "api Pod 用明文 HTTP 回复它眼里的客户端，也就是 Controller。回复穿过隧道回到 node-1，Controller 用会话密钥加密，再通过访客原来的连接发回。沿途 conntrack 和负载均衡器分别还原之前的地址改写。访客始终只与 203.0.113.50 建立连接，无需知道集群内的证书配置、路由规则和 Pod 地址。",
      facts: [
        ["api Pod 看到", "10.244.1.20:41230 · Controller"],
        ["真实客户端", "X-Forwarded-For: 198.51.100.7"],
        ["访客只看到", "203.0.113.50:443 · only"],
      ],
      view: "cluster",
      focus: ["visitor", "node1", "node2"],
      events: [
        ev({
          id: "gw14", at: 67, src: API_POD, dst: "ingress-nginx", layer: "net", size: "3.1 KB", title: "200 OK", path: ["node2", "node1"],
          says: "api Pod 发回响应。从它看到的连接来看，客户端是 Controller。",
          info: "200 OK · 3.1 KB JSON → 10.244.1.20:41230",
          decoded: [
            sec("HTTP 响应", [["状态", "200 OK"], ["content-type", "application/json"], ["正文", "3.1 KB"]]),
          ],
          note: "后端按连接记录日志时，每个请求的来源都是 Controller IP。应用要获取真实客户端地址，就得读取 X-Forwarded-For，并确认这个请求头来自可信的 Controller。",
        }),
        ev({
          id: "gw15", at: 68, src: "ingress-nginx", dst: "visitor", layer: "net", size: "3.3 KB", title: "离开集群时加密", path: ["node1", "visitor"],
          says: "Controller 加密响应，沿途各处依次还原之前的改写。",
          info: "HTTP/2 200 · 访客看到 203.0.113.50:443",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `203.0.113.50 → ${VISITOR}`, 20), layer("TCP", "443 → 52910 [PSH, ACK]", 20), layer("TLS", "HTTP/2 200（密文）", 3210)],
          decoded: [
            sec("返回客户端", [["api 的响应", "明文 HTTP → Controller"], ["Controller", "用会话密钥加密", true], ["连接跟踪与负载均衡器", "撤销 DNAT 和端口改写"], ["访客看到的内容", "203.0.113.50:443"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "访客 → 负载均衡器 → node-1", layer: "net", start: 0, duration: 12.4 },
    { value: "t2", label: "NodePort 经 DNAT 到 Controller", layer: "net", start: 12.2, duration: 0.2 },
    { value: "t3", label: "TLS 1.3 握手", layer: "net", start: 26, duration: 26.5 },
    { value: "t4", label: "解密并匹配规则", layer: "net", start: 64.5, duration: 0.5 },
    { value: "t5", label: "Controller → api Pod", layer: "net", start: 65, duration: 1.5 },
    { value: "t6", label: "重新加密并响应", layer: "net", start: 67, duration: 13 },
  ],
  summary: {
    title: "一个入口，多个应用",
    body: "访客连接 203.0.113.50，Controller 持有证书，负责解密 HTTP 请求，再按第七层的主机名和路径做路由。接下来，Controller 从 EndpointSlice 中自己挑选 api Pod，直接发起普通的 Pod 间请求，全程没有连接 ClusterIP。",
    facts: [
      ["TLS 终止点", "Controller · Secret tls-shop"],
      ["路由依据", "第七层 · 主机名和路径"],
      ["下一课", "NetworkPolicy 如何控制流量"],
    ],
  },
}
