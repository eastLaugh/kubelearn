import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const API = "kube-apiserver"
const WEB = "web-…-mv5tz"
const API_POD = "api-v1-…-d4k8w"
const API_B = "api-v1-…-m9x2t"
const API_V2 = "api-v2-…-q7zr5"
const BUSYBOX = "busybox-…-c4t2m"
const WPROXY = "istio-proxy · web"
const APROXY = "istio-proxy · api"
const IPT_WEB = "iptables · web"
const IPT_API = "iptables · api"
const ZT1 = "ztunnel · node-1"
const ZT2 = "ztunnel · node-2"

export const serviceMeshIstio: Lesson = {
  id: "service-mesh-istio",
  lang: "zh-CN",
  title: "用 Istio 搭建服务网格",
  subtitle: "每个应用身边都有一个代理",
  category: "network",
  seo: {
    title: "以 Istio 为例看懂服务网格",
    description: "从注入第一个 Sidecar 代理开始，逐步了解 istiod、xDS、mTLS 身份验证、流量分配和重试，再看无需 Sidecar 的 Ambient 模式。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you", istioctl: "you",
    "web-…-kq9tw": "web", [WEB]: "web", "kubelet · node-1": "web",
    "api-…-7d9fk": "api", [API_POD]: "api", [API_B]: "api", [API_V2]: "api",
    [WPROXY]: "web proxy", [IPT_WEB]: "web proxy", "istio-init · web": "web proxy",
    [APROXY]: "api proxy", [IPT_API]: "api proxy",
    [BUSYBOX]: "busybox",
    "istio-cni · node-1": "ambient", [ZT1]: "ambient", [ZT2]: "ambient", waypoint: "ambient",
  },
  overview: {
    body: "应用之间相互调用，常常都需要加密、验证调用方身份、重试、分配流量和统计指标。服务网格把这些工作从业务代码中抽出来。它给每个应用配一个代理，让应用流量经过代理，再由一个 Control Plane 统一配置代理。我们从 Istio 注入的第一个代理讲起，最后看看完全不需要 Sidecar 的网格怎样运作。",
    facts: [
      ["Data Plane", "Envoy 代理 · 转发流量"],
      ["Control Plane", "istiod · 配置代理"],
      ["应用", "web 调用 api · 代码不变"],
      ["版本", "Istio 1.32"],
    ],
  },
  steps: [
    {
      title: "各管各的应用",
      subtitle: "加入网格之前",
      body: "web 调用 api，和前面各课里 Pod 之间的调用一样。请求能通，但传输的是明文。api 只能凭 IP 地址辨认调用方。api 返回错误时，web 的代码得自己决定是否重试。如果没人写代码，连这些错误发生了多少次都不知道。可以先给 web 实现这些功能，再给 api 做一遍，还要照顾各个团队使用的不同语言。服务网格把它们放到应用外面，统一实现一次。",
      facts: [
        ["加密", "无"],
        ["调用方标识", "IP 地址"],
        ["出错时", "由应用代码决定"],
        ["统计指标", "由应用代码实现"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "sm1", at: 0, src: "web-…-kq9tw", dst: "api-…-7d9fk", layer: "net", size: "194 B", title: "明文请求", path: ["node1", "node2"],
          says: "web 调用 api。两个 Node 之间沿途能看到流量的人都能读到请求。",
          info: "GET /orders · Host api:8080 · 明文",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.12 → 10.244.2.19", 20, true), layer("TCP", "→ 8080 [PSH, ACK]", 32, true), layer("HTTP", "GET /orders（明文）", 78, true),
          ],
          decoded: [
            sec("被调用的应用知道什么", [["源 IP", "10.244.1.12"], ["对应身份", "无法确定 · IP 会被复用", true], ["能否调用", "没有组件检查"]]),
            sec("HTTP 请求", [["请求行", "GET /orders HTTP/1.1"], ["Host", "api:8080"], ["网络上是否可读", "是", true]]),
          ],
        }),
        ev({
          id: "sm2", at: 4, src: "api-…-7d9fk", dst: "web-…-kq9tw", layer: "drop", size: "0.2 KB", title: "收到 503 怎么办", path: ["node2", "node1"],
          says: "api 返回 503。现在轮到 web 决定要不要重试。",
          info: "HTTP/1.1 503 Service Unavailable",
          decoded: [
            sec("仍要由 web 代码处理的事", [["重试", "重试几次、隔多久、选哪个 Pod？"], ["超时", "等多久算超时？"], ["统计次数", "每种语言都要接入指标库"], ["加密", "每个应用都要管理证书"]]),
          ],
          note: "用程序库也能做到这些。难的是让用不同语言写的各个应用都保持相同的库版本和配置。",
        }),
      ],
    },
    {
      title: "安装 Control Plane",
      subtitle: "用一个 Deployment 运行 istiod",
      body: "Istio 分两部分。Data Plane 里的代理负责转发流量，Control Plane 里的 istiod 负责给它们下发配置。你用普通的 Deployment 安装 istiod，这里只在 node-1 上运行一个 Pod。安装时还会注册一个 Webhook，让 API Server 在指定 Namespace 中创建 Pod 前先询问 istiod。给 Namespace 加上标签就能选中它。已经运行的 Pod 保持原样。",
      facts: [
        ["istiod", "Deployment · 位于 istio-system Namespace"],
        ["监听端口", ":15012 配置和证书 · :15017 Webhook"],
        ["Webhook", "Pods · CREATE · failurePolicy Fail"],
        ["启用方式", "给 Namespace 加上 istio-injection=enabled"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1"],
      events: [
        ev({
          id: "sm3", at: 60000, src: "istioctl", dst: API, layer: "api", size: "3.1 KB", title: "安装 istiod", path: ["you", "api"],
          says: "你安装了 Istio。它的 Control Plane 由一个名为 istiod 的 Deployment 运行。",
          info: "istioctl install --set profile=default",
          decoded: [
            sec("请求体 · Deployment", [["metadata.name", "istiod · istio-system"], ["image", "docker.io/istio/pilot:1.32.0"], ["端口 15012", "通过 TLS 下发配置和证书"], ["端口 15017", "负责注入的 Webhook"]]),
          ],
        }),
        ev({
          id: "sm4", at: 60400, src: "istioctl", dst: API, layer: "api", size: "2.6 KB", title: "注册 Webhook", path: ["you", "api"],
          says: "安装时还注册了一个 Webhook，今后创建 Pod 前 API Server 会先询问 istiod。",
          info: "MutatingWebhookConfiguration istio-sidecar-injector",
          decoded: [
            sec("Webhook", [["rules", "CREATE pods"], ["namespaceSelector", "istio-injection: enabled", true], ["clientConfig", "Service istiod:443 · /inject"], ["failurePolicy", "Fail"]]),
          ],
          note: "failurePolicy 为 Fail 意味着联系不上 istiod 时，带标签的 Namespace 里就无法创建 Pod。这样能避免 Pod 在无人察觉的情况下脱离网格启动。生产环境应运行多个 istiod 副本。",
        }),
        ev({
          id: "sm5", at: 90000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "给 Namespace 打标签", path: ["you", "api"],
          says: "你给 default Namespace 打上标签。里面已经运行的 Pod 照旧运行。",
          info: "kubectl label namespace default istio-injection=enabled",
          decoded: [
            sec("更新 Namespace", [["标签", "istio-injection=enabled", true], ["运行中的 Pod", "没有变化 · Pod 创建后无法再追加普通容器"]]),
          ],
        }),
      ],
    },
    {
      title: "注入代理",
      subtitle: "新 Pod 里多了一个常驻容器",
      body: `Pod 需要重新创建才能加入网格，因此你让 Deployment 滚动重启。ReplicaSet Controller 请求创建一个只有一个容器的普通 Pod。保存前，API Server 把 Pod 定义发给 istiod。istiod 返回一个补丁，添加两个容器。istio-init 负责配置一次网络，随后退出。istio-proxy 是常驻的 Envoy 代理。你的 Deployment 里找不到这两个容器，改动发生在每个 Pod 提交给 API Server 的过程中。`,
      facts: [
        ["你写的配置", "1 个容器 · web"],
        ["istio-init", "自动添加 · 只运行一次"],
        ["istio-proxy", "自动添加 · Envoy · 常驻"],
        ["kubectl 显示", "2/2 READY"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2"],
      events: [
        ev({
          id: "sm6", at: 120000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "重启 Deployment", path: ["you", "api"],
          says: "你重启 web 和 api 两个 Deployment，让它们重新创建 Pod。",
          info: "kubectl rollout restart deployment",
          decoded: [sec("PATCH 补丁", [["注解", "kubectl.kubernetes.io/restartedAt", true], ["结果", "滚动更新，换成新 Pod"]])],
        }),
        ev({
          id: "sm7", at: 120060, src: API, dst: "istiod", layer: "control", size: "4.0 KB", title: "先询问 istiod", path: ["api", "node1"],
          says: "新的 web Pod 创建请求到了。API Server 保存前先把定义交给 istiod。",
          info: "POST https://istiod.istio-system.svc:443/inject",
          decoded: [sec("AdmissionReview · 请求", [["operation", "CREATE"], ["对象", "Pod web-…"], ["containers", "web"], ["是否已保存", "否", true]])],
        }),
        ev({
          id: "sm8", at: 120070, src: "istiod", dst: API, layer: "control", size: "7.2 KB", title: "返回补丁", path: ["node1", "api"],
          says: "istiod 返回一个补丁，加上一个 Init Container 和一个代理。",
          info: "AdmissionReview 响应 · JSONPatch · 允许",
          decoded: [
            sec("新增的 initContainers", [["istio-init", "写入 iptables 规则 · NET_ADMIN、NET_RAW", true], ["istio-proxy", "restartPolicy: Always · 以 UID 1337 运行", true], ["请求量", "CPU 100m · 内存 128Mi"]]),
            sec("新增的卷", [["istio-token", "ServiceAccount 令牌 · 受众为 istio-ca"], ["istiod-ca-cert", "网格根证书"]]),
          ],
          note: "设置了 restartPolicy: Always 的 Init Container 就是原生 Sidecar。它先于应用启动，与应用一同运行，等应用退出后才停止。早期 Istio 把代理作为普通容器加入，无法保证这种顺序。",
        }),
        ev({
          id: "sm9", at: 123500, src: API, dst: "kubelet · node-1", layer: "node", size: "11 KB", title: "2/2 已就绪", path: ["api", "node1"],
          says: "打过补丁的新 Pod 启动，替换旧 Pod。每个 Pod 现在都有两个常驻容器。",
          info: `${WEB}  2/2  Running · ${API_POD}  2/2  Running`,
          pods: { node1: ["other", "other", "v2"], node2: ["other", "v2", "v2"] },
          decoded: [sec("保存后的 Pod", [["initContainers", "istio-init, istio-proxy", true], ["containers", "web"], ["注解", "sidecar.istio.io/status"], ["IP", "10.244.1.40"]])],
        }),
      ],
    },
    {
      title: "重定向每条连接",
      subtitle: "Pod 内部的 iptables",
      body: "看看两个 Pod 内部。应用对代理一无所知，因此需要有人把流量送过去。istio-init 在 Pod 自己的网络命名空间中写入 iptables 规则，把出站 TCP 连接重定向到 15001 端口，入站连接重定向到 15006。Envoy 同时监听这两个端口。为避免流量在代理里打转，规则还留了一条例外。用户 ID 为 1337 的代理自己发出的流量可以直接出去。",
      facts: [
        ["出站 TCP", "→ 15001 · Envoy"],
        ["入站 TCP", "→ 15006 · Envoy"],
        ["例外", "来自 UID 1337 的流量，即代理自己的流量"],
        ["应用改动", "无"],
      ],
      view: "mesh",
      focus: ["m.web", "m.wipt", "m.wproxy", "m.weth0"],
      events: [
        ev({
          id: "sm10", at: 123600, src: "istio-init · web", dst: IPT_WEB, layer: "node", size: " - ", title: "写入规则", path: ["m.wipt", "m.wipt"],
          says: "istio-init 最先运行，写好重定向规则后退出。",
          info: "istio-iptables -p 15001 -z 15006 -u 1337 -m REDIRECT",
          decoded: [
            sec("nat 表 · 出站", [["OUTPUT", "-j ISTIO_OUTPUT"], ["来自代理", "-m owner --uid-owner 1337 -j RETURN", true], ["发往 localhost", "-d 127.0.0.1/32 -j RETURN"], ["后续过程", "-j ISTIO_REDIRECT"], ["ISTIO_REDIRECT", "-p tcp -j REDIRECT --to-ports 15001", true]]),
            sec("nat 表 · 入站", [["PREROUTING", "-p tcp -j ISTIO_INBOUND"], ["ISTIO_INBOUND", "-p tcp -j ISTIO_IN_REDIRECT"], ["ISTIO_IN_REDIRECT", "-p tcp -j REDIRECT --to-ports 15006", true]]),
          ],
          note: "写 iptables 规则需要 NET_ADMIN 权限，有些集群不允许应用 Pod 拥有它。可以改由 Istio CNI 插件从 Node 上写入相同规则。两种方式都不能只靠重定向来保障安全，因为以 UID 1337 运行的进程能跳过出站重定向。所以访问权限要在接收请求的 Pod 上检查。",
        }),
        ev({
          id: "sm11", at: 124000, src: WPROXY, dst: WPROXY, layer: "node", size: " - ", title: "代理先启动", path: ["m.wproxy", "m.wproxy"],
          says: "接着启动 istio-proxy，等代理就绪后应用才启动。",
          info: "pilot-agent 启动 Envoy · 端口 15001、15006、15021、15090",
          decoded: [
            sec("istio-proxy", [["pilot-agent", "获取证书，启动并监控 Envoy"], ["envoy", "转发流量"], [":15021", "就绪探测"], [":15090", "Envoy 的指标"]]),
            sec("启动顺序", [["1", "istio-init · 退出"], ["2", "istio-proxy · 就绪"], ["3", "web · 启动", true]]),
          ],
        }),
      ],
    },
    {
      title: "给 Pod 一份身份证明",
      subtitle: "用证书验证 ServiceAccount",
      body: "流量到来前，代理需要有办法证明自己的身份。它在本地生成私钥，把证书签名请求和 Pod 的 ServiceAccount 令牌一起发给 istiod。istiod 请 API Server 验证令牌，再签发一张标明 ServiceAccount 的证书，身份为 spiffe://cluster.local/ns/default/sa/web。私钥始终留在 Pod 内。证书有效期为 24 小时，约过一半时间就会自动换新，无需重启。",
      facts: [
        ["身份", "spiffe://cluster.local/ns/default/sa/web"],
        ["身份来源", "Pod 的 ServiceAccount"],
        ["有效期", "24 小时 · 约 12 小时后续期"],
        ["签发方", "istiod · 网格的证书颁发机构"],
      ],
      view: "mesh",
      focus: ["m.istiod", "m.wproxy"],
      events: [
        ev({
          id: "sm12", at: 124050, src: WPROXY, dst: "istiod", layer: "control", size: "2.4 KB", title: "申请证书", path: ["m.wproxy", "m.istiod"],
          says: "代理向 istiod 申请证书，用 Pod 的令牌证明身份。",
          info: "gRPC CreateCertificate · istiod:15012",
          decoded: [
            sec("证书签名请求", [["公钥", "RSA 2048"], ["私钥", "留在 Pod 内", true], ["身份证明", "ServiceAccount 令牌 · 受众为 istio-ca"], ["验证方式", "API Server · TokenReview"]]),
          ],
        }),
        ev({
          id: "sm13", at: 124080, src: "istiod", dst: WPROXY, layer: "control", size: "2.2 KB", title: "收到证书", path: ["m.istiod", "m.wproxy"],
          says: "istiod 签发证书，写明 ServiceAccount，有效期一天。",
          info: "SAN URI:spiffe://cluster.local/ns/default/sa/web",
          decoded: [
            sec("证书", [["签发者", "O=cluster.local"], ["证书主体", "（空）"], ["主体备用名称（SAN）", "spiffe://cluster.local/ns/default/sa/web", true], ["有效期", "24 h", true]]),
            sec("交给 Envoy 的内容", [["传输方式", "Pod 内的 Unix 套接字 · SDS"], ["续期时", "直接更换，无需重启"]]),
          ],
          note: "共用同一个 ServiceAccount 的 Pod 在网格中具有相同身份。如果应用都使用 default 账号，网格就无法区分它们。因此应为各个应用分配独立的 ServiceAccount。",
        }),
      ],
    },
    {
      title: "推送配置",
      subtitle: "istiod 告诉每个代理如何处理请求",
      body: "Envoy 刚启动时还不知道该把请求往哪送。istiod 通过 API Server 监听 Service、端点和 Istio 自己的资源对象，计算每个代理需要哪些配置，再沿着一条持续打开的数据流发送给它。这个协议叫 xDS。收到变更时，istiod 会等 100 ms，看看还有没有其他变化，再推送受影响的部分。业务请求无需经过 istiod，所以即使它停了，代理也能用上一次的配置继续处理调用。",
      facts: [
        ["协议", "通过 gRPC 下发 xDS 配置 · istiod:15012"],
        ["推送内容", "上游集群 · 端点 · 监听器 · 路由"],
        ["有变更时", "等待 100 ms，再推送受影响的配置"],
        ["istiod 停止时", "代理沿用最近一次配置"],
      ],
      view: "mesh",
      focus: ["m.istiod", "m.wproxy", "m.aproxy"],
      events: [
        ev({
          id: "sm14", at: 124200, src: "istiod", dst: WPROXY, layer: "control", size: "70 KB", title: "首次推送", path: ["m.istiod", "m.wproxy"],
          says: "istiod 把集群里有哪些服务、如何连接它们发给代理。",
          info: "CDS 19 · EDS 15 · LDS 15 · RDS 6",
          decoded: [
            sec("xDS · 四类配置", [["集群 · CDS", "19 项 · 19.0 kB · 流量可发往哪些集群"], ["端点 · EDS", "15 项 · 3.0 kB · 各集群背后的 Pod"], ["监听器 · LDS", "15 项 · 43.5 kB · 每个端口接受什么流量"], ["路由 · RDS", "6 项 · 4.9 kB · 请求发往哪里"]]),
          ],
          note: "默认情况下，每个代理都会收到所有 Service 的信息。集群大了就会占用很多内存。可以用 Sidecar 对象把范围缩小到各应用实际调用的服务。",
        }),
        ev({
          id: "sm15", at: 127000, src: "istiod", dst: WPROXY, layer: "control", size: "0.2 KB", title: "新增一个 Pod", path: ["m.istiod", "m.wproxy"],
          says: "一个新 api Pod 就绪。istiod 只推送这次小更新，无需重发全部配置。",
          info: "EDS: PUSH INC · resources:1 · size:200B",
          decoded: [
            sec("EDS · 增量更新", [["集群", "outbound|8080||api.default.svc.cluster.local"], ["端点", "10.244.2.40:8080 · 10.244.1.42:8080", true], ["集群、监听器和路由", "不再重复发送"]]),
          ],
        }),
      ],
    },
    {
      title: "发出请求",
      subtitle: "明文交给代理，加密后出站",
      body: "web 照常连接 api 的服务地址 10.96.45.10:8080。重定向规则把连接交给监听 15001 的 Envoy。Envoy 向内核查询原始目标地址，读取 HTTP 请求，根据 Host 请求头匹配路由，自己选出一个 Pod。因此代理不用连接 Service IP，kube-proxy 也无需介入。随后两个代理建立 TLS 连接，双方都要出示证书。这就是双向 TLS，简称 mTLS。",
      facts: [
        ["web 连接", "10.96.45.10:8080"],
        ["Envoy 选择", "10.244.2.40:8080 · 一个 Pod"],
        ["加密", "TLS 1.3 · 双方都出示证书"],
        ["首次调用", "握手约 4 ms，后续复用连接"],
      ],
      view: "mesh",
      focus: ["m.web", "m.wipt", "m.wproxy", "m.weth0", "m.aproxy"],
      events: [
        ev({
          id: "sm16", at: 180000, src: WEB, dst: IPT_WEB, layer: "net", size: "74 B", title: "重定向到 15001", path: ["m.web", "m.wipt"],
          says: "web 连接 Service api，规则把连接转给代理。",
          info: "SYN → 10.96.45.10:8080 · REDIRECT → :15001",
          decoded: [sec("nat 表 · OUTPUT", [["进程所属用户", "UID 不等于 1337 → 重定向"], ["目标地址", "10.96.45.10:8080 → 127.0.0.1:15001", true], ["web 感知到的变化", "没有变化 · 它看到的是一条已建立的连接"]])],
        }),
        ev({
          id: "sm17", at: 180000.3, src: IPT_WEB, dst: WPROXY, layer: "net", size: "78 B", title: "读取请求", path: ["m.wipt", "m.wproxy"],
          says: "Envoy 查到原始地址，读取请求，自己选中一个 api Pod。",
          info: "Host api:8080 → outbound|8080||api… → 10.244.2.40:8080",
          decoded: [
            sec("Envoy 如何选择", [["原目标地址", "10.96.45.10:8080 · SO_ORIGINAL_DST"], ["监听器", "0.0.0.0_8080"], ["路由", "Host api:8080 → Service api"], ["端点", "10.244.2.40:8080 · 来自 EDS", true]]),
          ],
          note: "能按请求处理，是因为 Envoy 看得懂 HTTP。遇到无法解析的协议，它仍能加密和分配连接，但无法单独重试某个请求或按请求分流。可以给 Service 端口命名为 http、grpc 等，或设置 appProtocol，告诉 Istio 使用什么协议。",
        }),
        ev({
          id: "sm18", at: 180001, src: WPROXY, dst: APROXY, layer: "net", size: "1.6 KB", title: "ClientHello", path: ["m.wproxy", "m.aproxy"],
          says: "web 的代理直接向 api Pod 发起 TLS 连接。",
          info: "SNI outbound_.8080_._.api.default.svc.cluster.local",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.1.40 → 10.244.2.40", 20), layer("TCP", "→ 8080 [PSH, ACK]", 32), layer("TLS", "ClientHello", 1526)],
          decoded: [
            sec("TLS ClientHello", [["版本", "TLS 1.3"], ["SNI", "outbound_.8080_._.api.default.svc.cluster.local", true], ["ALPN", "istio-http/1.1, istio, http/1.1", true]]),
          ],
          note: "接收方代理根据 ALPN 中的协议名称识别网格流量。它默认既接受这种流量，也接受明文，方便应用逐个迁入网格。",
        }),
        ev({
          id: "sm19", at: 180005, src: APROXY, dst: WPROXY, layer: "net", size: "3.3 KB", title: "双方出示证书", path: ["m.aproxy", "m.wproxy"],
          says: "两个代理分别验证对方的证书，确认一方是 web，另一方是 api。",
          info: "sa/web ⇄ sa/api · TLS 1.3 · 双向认证",
          decoded: [
            sec("调用方代理的检查", [["证书", "spiffe://cluster.local/ns/default/sa/api", true], ["是否允许访问 Service api", "是 · 对应的 Pod 使用 sa/api"]]),
            sec("被调用 Pod 的代理的检查", [["证书", "spiffe://cluster.local/ns/default/sa/web", true], ["是否由网格 CA 签名", "是"]]),
          ],
        }),
        ev({
          id: "sm20", at: 180005.2, src: WPROXY, dst: APROXY, layer: "net", size: "836 B", title: "加密发送", path: ["m.wproxy", "m.aeth0"],
          says: "请求以密文穿过网络。代理自己发出的数据包不会被重定向。",
          info: "TLS 应用数据 · 770 B",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.244.1.40 → 10.244.2.40", 20), layer("TCP", "→ 8080 [PSH, ACK]", 32), layer("TLS", "GET /orders（密文）", 770)],
          decoded: [
            sec("代理添加的内容", [["x-request-id", "397a661a-d172-4c87-8ea0-9970ca1431ac"], ["x-forwarded-proto", "http"], ["x-envoy-attempt-count", "1"], ["x-envoy-peer-metadata", "标明调用方，用于统计指标"]]),
            sec("网络上传输的内容", [["是否可读", "否", true], ["原始大小", "从 78 B 增加到 770 B"]]),
          ],
        }),
      ],
    },
    {
      title: "接收请求",
      subtitle: "先检查，再交给应用",
      body: "数据包抵达 8080 端口，api Pod 内的规则把它们转给监听 15006 的 Envoy。Envoy 解密请求，从证书确认调用方是 web，检查访问规则，再通过本机回环地址以明文 HTTP 把请求交给应用。api 看到一条来自 127.0.0.6 的连接和一个标明调用方的请求头。返回响应时，两个代理都会记录这次调用。这样就能为各个应用收集统一的指标，无需修改它们的代码。",
      facts: [
        ["重定向", "8080 → 15006"],
        ["调用方", "sa/web · 由证书确认"],
        ["api 看到", "来自 127.0.0.6 的明文 HTTP"],
        ["记录方", "两端的代理"],
      ],
      view: "mesh",
      focus: ["m.web", "m.aeth0", "m.aipt", "m.aproxy", "m.api"],
      events: [
        ev({
          id: "sm21", at: 180005.3, src: IPT_API, dst: APROXY, layer: "net", size: "836 B", title: "重定向到 15006", path: ["m.aeth0", "m.aproxy"],
          says: "api Pod 的规则把抵达 8080 的流量交给代理。",
          info: "PREROUTING · REDIRECT → :15006",
          decoded: [sec("nat 表 · PREROUTING", [["目标地址", "10.244.2.40:8080 → 10.244.2.40:15006", true], ["过滤器链", "TLS · ALPN 为 istio-http/1.1"], ["原端口", "8080 · 保留给应用"]])],
        }),
        ev({
          id: "sm22", at: 180006, src: APROXY, dst: API_POD, layer: "net", size: "0.4 KB", title: "明文交给应用", path: ["m.aproxy", "m.api"],
          says: "代理解密请求，记下调用方，再把请求传给应用。",
          info: "127.0.0.6:60082 → 10.244.2.40:8080",
          decoded: [
            sec("应用收到的请求", [["客户端", "127.0.0.6 · Pod 自己的代理"], ["GET", "/orders"], ["x-forwarded-client-cert", "URI=spiffe://cluster.local/ns/default/sa/web", true]]),
          ],
        }),
        ev({
          id: "sm23", at: 180007, src: API_POD, dst: WEB, layer: "net", size: "0.5 KB", title: "200 OK", path: ["m.api", "m.web"],
          says: "api 发回响应，回复原路返回。web 收到明文的 200。",
          info: "200 · 沿原连接经两端代理返回",
          decoded: [sec("调用方访问日志", [["请求", "GET /orders HTTP/1.1"], ["状态", "200", true], ["上游", "10.244.2.40:8080 · outbound|8080||api…"], ["耗时", "7 ms · 之后的调用只需 1 ms"]])],
        }),
        ev({
          id: "sm24", at: 180008, src: APROXY, dst: APROXY, layer: "node", size: " - ", title: "两端都计数", path: ["m.aproxy", "m.aproxy"],
          says: "两个代理都为这次调用计数，并标明双方身份。Prometheus 从 15020 端口采集这些指标。",
          info: "istio_requests_total{source_workload=\"web\",destination_workload=\"api-v1\",response_code=\"200\"}",
          decoded: [
            sec("指标", [["source_principal", "spiffe://cluster.local/ns/default/sa/web"], ["destination_service", "api.default.svc.cluster.local"], ["response_code", "200", true], ["reporter", "来源端记录一次，目标端再记录一次"]]),
          ],
          note: "分布式追踪还需要应用配合。代理无法判断一条出站调用是由哪条入站请求触发的，因此应用得把入站请求里的追踪头（traceparent 或 b3）复制到出站请求中。",
        }),
      ],
    },
    {
      title: "分流和重试",
      subtitle: "改流量规则，无需重新部署",
      body: "现在，代理可以接手一些原本要写进代码的逻辑。你提交两个对象。DestinationRule 按标签把 Pod 分成 v1 和 v2 两组。VirtualService 把 90% 的请求送往 v1，10% 送往 v2，并允许失败后重试两次。istiod 把它们转换为 Envoy 配置，推送到调用方。有个细节很容易忽略，Envoy 会先选组，重试也留在这一组。重试可以绕开一个故障 Pod，但如果整个 v2 都坏了，那 10% 的请求仍然会失败。",
      facts: [
        ["DestinationRule", "按标签划分 v1、v2 两个子集"],
        ["VirtualService", "90 / 10 · 遇到 5xx 重试 2 次"],
        ["200 次调用", "182 次到 v1 · 18 次到 v2"],
        ["重试范围", "只在选中的子集内"],
      ],
      view: "mesh",
      focus: ["m.istiod", "m.wproxy", "m.aproxy", "m.v1b", "m.v2"],
      events: [
        ev({
          id: "sm25", at: 300100, src: "istiod", dst: WPROXY, layer: "control", size: "53 KB", title: "新路由", path: ["m.istiod", "m.wproxy"],
          says: "你提交两个对象。100 ms 后，web 的代理已经收到了新路由。",
          info: "推送 VirtualService api 和 DestinationRule api",
          decoded: [
            sec("VirtualService · spec", [["hosts", "api"], ["路由", "子集 v1 权重 90 · 子集 v2 权重 10", true], ["retries.attempts", "2"], ["retries.perTryTimeout", "1s"], ["retries.retryOn", "5xx,reset,connect-failure"]]),
            sec("Envoy 收到的配置", [["集群", "outbound|8080|v1|api… · outbound|8080|v2|api…", true], ["权重", "90 · 10"]]),
          ],
          note: "由调用方的代理选择路由，因此这条配置只对网格内的调用方生效。Gateway API 的 HTTPRoute 也能表达相同的分流规则，Istio 同样支持。",
        }),
        ev({
          id: "sm26", at: 300500, src: WPROXY, dst: API_V2, layer: "net", size: "836 B", title: "约一成到 v2", path: ["m.wproxy", "m.v2"],
          says: "平均每十个请求里约一个到 v2，另外九个到 v1。",
          info: "200 次调用 → 182 次到 v1，18 次到 v2",
          decoded: [sec("按权重路由", [["v1", "200 次中有 182 次"], ["v2", "200 次中有 18 次", true], ["选择方式", "每次请求随机选择"], ["Pod 数量", "不影响选择"]])],
        }),
        ev({
          id: "sm27", at: 310000, src: WPROXY, dst: API_B, layer: "net", size: "836 B", title: "第一次尝试", path: ["m.wproxy", "m.v1b"],
          says: "v1 的两个 Pod 中有一个出了故障，正好有请求发给了它。",
          info: "第 1 次尝试 → 10.244.1.42:8080",
          decoded: [sec("第 1 次尝试", [["子集", "v1"], ["端点", "10.244.1.42:8080 · 故障"], ["请求 ID", "73e0dd6b-f55d-4998-9839-ddadcc601573"]])],
        }),
        ev({
          id: "sm28", at: 310002, src: API_B, dst: WPROXY, layer: "drop", size: "0.5 KB", title: "收到 503", path: ["m.v1b", "m.wproxy"],
          says: "故障 Pod 返回 503。代理暂不把错误交给应用，先等几毫秒。",
          info: "503 · 匹配 retryOn 5xx",
          decoded: [sec("重试策略", [["响应", "503", true], ["retryOn", "5xx → 重试"], ["等待", "随机退避一小段时间"], ["下一个 Pod", "避开刚失败的那个 Pod"]])],
        }),
        ev({
          id: "sm29", at: 310016, src: WPROXY, dst: APROXY, layer: "net", size: "836 B", title: "第二次返回 200", path: ["m.wproxy", "m.aproxy"],
          says: "第二次尝试发往 v1 的另一个 Pod，成功了。web 只看到最后的 200。",
          info: "第 2 次尝试 → 10.244.2.40:8080 · 200 · 共 17 ms",
          decoded: [sec("第 2 次尝试", [["端点", "10.244.2.40:8080"], ["x-envoy-attempt-count", "2", true], ["结果", "100 次调用全部返回 200"], ["使用 Istio 默认重试策略时", "100 次中有 37 次返回 503"]])],
          note: "Istio 默认也会重试两次，但主要针对连接被拒绝等没能送达的情况。应用主动返回的 503 需要明确配置才会重试。只有在重复执行请求也安全时，才应开启这种重试。",
        }),
        ev({
          id: "sm30", at: 320000, src: API_V2, dst: WPROXY, layer: "drop", size: "0.5 KB", title: "重试不会离开 v2", path: ["m.v2", "m.wproxy"],
          says: "如果 v2 整组都坏了，分给它的请求仍会失败，因为重试也只在 v2 内进行。",
          info: "100 次调用 → 92 次返回 200，8 次返回 503",
          decoded: [sec("v2 故障，已开启重试", [["200", "92"], ["503", "8 次 · 分到 v2 的那部分", true], ["原因", "只在第一次尝试之前选一次子集"]])],
          note: "所以金丝雀发布仍要持续观察。上一步的指标能单独显示 v2 的错误，必要时可以把它的权重调回 0。",
        }),
      ],
    },
    {
      title: "谁有权调用",
      subtitle: "按身份设置访问规则",
      body: "现在每个调用方都能证明自己的身份，可以按身份编写规则了。这里用两个对象。PeerAuthentication 设为 STRICT，要求连接必须使用 mTLS。AuthorizationPolicy 只允许 sa/web 通过 GET 访问 api 的 /orders 开头的路径。两条策略都由 api 自己的代理在请求进入应用前执行。网格内身份不符的调用方会收到 403。没有代理的调用方拿不出身份证明，连接会被直接切断。",
      facts: [
        ["连接要求", "只接受 mTLS · PeerAuthentication STRICT"],
        ["调用权限", "sa/web · GET /orders* · AuthorizationPolicy"],
        ["身份不符", "403 · RBAC: access denied"],
        ["没有身份", "连接重置"],
      ],
      view: "mesh",
      focus: ["m.istiod", "m.busybox", "m.aeth0", "m.aipt", "m.aproxy"],
      events: [
        ev({
          id: "sm31", at: 600100, src: "istiod", dst: APROXY, layer: "control", size: "50 KB", title: "给接收方设置规则", path: ["m.istiod", "m.aproxy"],
          says: "你提交两条策略，istiod 将它们推送给被保护的 Pod 的代理。",
          info: "推送 AuthorizationPolicy api-allow-web 和 PeerAuthentication default",
          decoded: [
            sec("AuthorizationPolicy · spec", [["selector", "app: api"], ["action", "ALLOW"], ["from.principals", "cluster.local/ns/default/sa/web", true], ["to.operation", "GET /orders*", true], ["其他情况", "一旦有 ALLOW 规则，就拒绝其他请求"]]),
            sec("PeerAuthentication · spec", [["mtls.mode", "PERMISSIVE → STRICT", true]]),
          ],
        }),
        ev({
          id: "sm32", at: 610000, src: BUSYBOX, dst: APROXY, layer: "net", size: "0.8 KB", title: "busybox 尝试访问", path: ["m.busybox", "m.aproxy"],
          says: "busybox 也在网格里。它的证书有效，但身份是 sa/default。",
          info: "GET /orders · mTLS 身份 spiffe://cluster.local/ns/default/sa/default",
          decoded: [sec("调用方", [["证书", "有效，由网格 CA 签名"], ["身份", "cluster.local/ns/default/sa/default", true], ["是否匹配规则", "否"]])],
        }),
        ev({
          id: "sm33", at: 610001, src: APROXY, dst: BUSYBOX, layer: "drop", size: "0.2 KB", title: "403 Forbidden", path: ["m.aproxy", "m.busybox"],
          says: "api 的代理直接返回 403，请求没有到达应用。",
          info: "403 · RBAC: access denied",
          decoded: [
            sec("响应", [["状态", "403 Forbidden", true], ["服务端", "envoy"], ["正文", "RBAC: access denied"]]),
            sec("被调用 Pod 的访问日志", [["原因", "rbac_access_denied_matched_policy[none]"], ["上游", "- · 请求没有到达应用"]]),
          ],
          note: "这条规则会读取 HTTP 内容，所以即使是 web，发送 POST 也会得到 403。NetworkPolicy 在更低层检查地址和端口，拒绝时直接丢包。两种策略可以配合使用。",
        }),
        ev({
          id: "sm34", at: 620000, src: BUSYBOX, dst: APROXY, layer: "drop", size: "74 B", title: "没有代理，无法进入", path: ["m.busybox", "m.aproxy"],
          says: "busybox 重新启动时没带 Sidecar，它发出明文 HTTP 请求，连接被重置。",
          info: "0 NR filter_chain_not_found",
          decoded: [
            sec("被调用 Pod 的访问日志", [["标志位", "NR filter_chain_not_found", true], ["含义", "已经没有接受明文流量的监听器"]]),
            sec("BusyBox 看到的结果", [["curl", "(56) Recv failure: Connection reset by peer"]]),
          ],
          note: "最后再启用 STRICT。只要还有调用方没配代理，启用 STRICT 就会把它们挡在外面，其中也包括从网格外发起调用的客户端。",
        }),
      ],
    },
    {
      title: "无需 Sidecar 的网格",
      subtitle: "ambient 模式",
      body: "给每个 Pod 安装代理也有成本。这里每个代理预留 100m CPU 和 128Mi 内存，添加或升级代理还要重启 Pod。Istio 的 ambient 模式把工作分成两部分。每个 Node 运行一个 ztunnel，统一为本机 Pod 处理加密、身份和连接级规则。需要按 HTTP 请求分流或重试时，再添加 waypoint，也就是由整个 Service 或 Namespace 共享的 Envoy 代理。给 Namespace 加上标签，运行中的 Pod 就能直接加入。",
      facts: [
        ["启用方式", "istio.io/dataplane-mode=ambient"],
        ["ztunnel", "每个 Node 一个 · 约 0.06 vCPU、12 MB"],
        ["Sidecar", "每 Pod 一个 · 约 0.20 vCPU、60 MB"],
        ["HTTP 功能", "需要 waypoint"],
      ],
      view: "ambient",
      focus: ["a.cni", "a.web", "a.zt1", "a.waypoint", "a.zt2", "a.api"],
      events: [
        ev({
          id: "sm35", at: 900000, src: "istio-cni · node-1", dst: WEB, layer: "node", size: " - ", title: "无需重启即可加入", path: ["a.cni", "a.web"],
          says: "你给 Namespace 打上标签。各 Node 的 istio-cni 在运行中的 Pod 内设置重定向。",
          info: "label namespace istio.io/dataplane-mode=ambient",
          decoded: [sec("web Pod", [["containers", "web · 没有新增容器", true], ["READY", "1/1"], ["是否重启", "否", true], ["重定向", "由 Node 在 Pod 的网络命名空间内配置"]])],
          note: "这里从一组从未使用过 Sidecar 的 Pod 开始演示。已有 Sidecar 的 Pod 仍会继续使用它，直到移除 Sidecar 配置并重新启动。",
        }),
        ev({
          id: "sm36", at: 900010, src: WEB, dst: ZT1, layer: "net", size: "78 B", title: "转到 Node 的 ztunnel", path: ["a.web", "a.zt1"],
          says: "web 照常调用 api，这次连接交给本机的 ztunnel。",
          info: "10.244.1.40 → 10.96.45.10:8080 · ztunnel 接管",
          decoded: [sec("ztunnel", [["充当", "spiffe://cluster.local/ns/default/sa/web", true], ["共用范围", "node-1 上的所有 Pod"], ["是否读取 HTTP 内容", "否 · 只能看到一条连接"]])],
        }),
        ev({
          id: "sm37", at: 900011, src: ZT1, dst: ZT2, layer: "net", size: "0.4 KB", title: "HBONE 隧道", path: ["a.zt1", "a.zt2"],
          says: "ztunnel 通过 15008 端口上的 mTLS 隧道，把流量送到另一个 Node。",
          info: "通过 mTLS 发送 HTTP/2 CONNECT · 10.244.2.40:15008",
          decoded: [
            sec("node-1 上的 ztunnel 日志", [["src.identity", "spiffe://cluster.local/ns/default/sa/web", true], ["dst.addr", "10.244.2.40:15008"], ["dst.hbone_addr", "10.244.2.40:8080"], ["dst.identity", "spiffe://cluster.local/ns/default/sa/api", true]]),
          ],
          note: "这种隧道叫 HBONE，在双向 TLS 中使用 HTTP CONNECT。虽然代理是共享的，身份仍沿用之前的 SPIFFE 名称，每个 ServiceAccount 对应一个身份。",
        }),
        ev({
          id: "sm38", at: 900012, src: ZT2, dst: API_POD, layer: "net", size: "78 B", title: "明文交给应用", path: ["a.zt2", "a.api"],
          says: "对端 ztunnel 解开隧道封装，将数据交给 api。",
          info: "→ 10.244.2.40:8080 · 明文 HTTP",
          decoded: [sec("node-2 上的 ztunnel 日志", [["direction", "inbound"], ["bytes_recv", "78"], ["bytes_sent", "267"], ["耗时", "1 ms"]])],
        }),
        ev({
          id: "sm39", at: 960000, src: ZT1, dst: "waypoint", layer: "net", size: "0.4 KB", title: "为 HTTP 添加 waypoint", path: ["a.zt1", "a.waypoint"],
          says: "你添加一个 waypoint 处理 HTTP 规则。ztunnel 先将发往 api 的流量送到这里。",
          info: "istioctl waypoint apply · label istio.io/use-waypoint",
          decoded: [sec("waypoint 代理", [["具体内容", "独立运行在一个 Deployment 中的 Envoy 代理"], ["作用", "分流、重试和执行 HTTP 规则", true], ["共用范围", "一个 Service 或一个 Namespace"], ["缺少它时", "ztunnel · 提供 mTLS，按身份和端口执行规则"]])],
        }),
        ev({
          id: "sm40", at: 960001, src: "waypoint", dst: ZT2, layer: "net", size: "0.4 KB", title: "继续前往目标 Node", path: ["a.waypoint", "a.zt2"],
          says: "waypoint 执行规则，再把请求转给 api 所在的 Node。",
          info: "HBONE · waypoint → 10.244.2.40:15008",
          decoded: [sec("取舍", [["额外的转发", "web → ztunnel → waypoint → ztunnel → api"], ["需要运行的代理", "每个 Node 一个，按需增加 waypoint", true], ["istiod", "通过 xDS 配置所有代理"]])],
          note: "本步的 CPU 和内存数据来自 Istio 官方基准测试，测试负载为每秒 1000 个请求，每次携带 1 KB 数据。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "web 首次调用全程", layer: "net", start: 180000, duration: 8 },
    { value: "t2", label: "mTLS 握手 · 仅首次调用", layer: "net", start: 180001, duration: 4.2 },
    { value: "t3", label: "代理间传输加密请求", layer: "net", start: 180005.2, duration: 0.8 },
    { value: "t4", label: "api 响应，依次经过两个代理", layer: "node", start: 180006, duration: 2 },
  ],
  timingNote: "后面的操作跨越数分钟，时间图只展示第一次调用。首次调用需要新建连接，后续调用会复用连接，本例中约需 1 ms。",
  summary: {
    title: "让网络认出调用双方",
    body: "服务网格有两部分。代理经手每次调用，因此能加密、验证调用方、重试、分流和计数。Control Plane 根据你提交的对象为代理生成配置、签发证书，业务流量无需经过它。应用本身保持不变。代价是要运行更多代理，还多了一套可能配错的系统。当许多服务都有相同需求时，网格就更值得用。",
    facts: [
      ["Data Plane", "Envoy Sidecar，或 ztunnel 和 waypoint"],
      ["Control Plane", "istiod · 注入代理、签发证书、下发配置"],
      ["身份", "通过 mTLS 验证的 ServiceAccount"],
      ["下一课", "启动一个容器"],
    ],
  },
}
