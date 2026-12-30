import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const API_POD = "api-…-7d9fk"
const BUSYBOX = "busybox-…-c4t2m"
const CHAIN = "cali-tw-cali42ba5dcc12"
const WEB_IPS = "{10.244.1.12, 10.244.2.17, 10.244.2.18}"

export const networkPolicy: Lesson = {
  id: "network-policy",
  lang: "zh-CN",
  title: "NetworkPolicy 如何控制流量",
  subtitle: "数据包在哪里被丢弃",
  category: "network",
  seo: {
    title: "Kubernetes NetworkPolicy 如何拦截数据包",
    description: "写一条 Kubernetes 网络策略，看看它选中了哪些 Pod、允许哪些连接，以及 CNI 插件怎样在 Node 内核里放行或丢弃数据包。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [BUSYBOX]: "busybox Pod", [API_POD]: "api Pod", "web-…-x2kqp": "Pod x2kqp", "web-…-p8m4z": "node-2",
    "flannel.1 · node-2": "node-2", "iptables · node-2": "node-2", "calico node": "node-2",
  },
  overview: {
    body: "写一条限制访问的策略，看看 CNI 插件如何在数据包到达 Pod 前将它丢弃。默认情况下，集群内的 Pod 可以互相通信。NetworkPolicy 没有显式的拒绝规则。它选中一组 Pod，隔离指定方向的流量，只放行规则明确允许的连接。各 Node 上的 CNI 插件负责在内核中执行这些规则。",
    facts: [
      ["默认", "允许 · 没有策略选中 Pod"],
      ["策略", "app:api · 只允许来自 app:web 的入站 TCP 8080 流量"],
      ["执行者", "各 Node 上的 Calico iptables 链"],
      ["提交到生效", "约 10 ms"],
    ],
  },
  steps: [
    {
      title: "默认放行",
      subtitle: "所有 Pod 都能互相访问",
      body: "api 这个 Deployment 运行着一个 Pod，名叫 api-…-7d9fk，位于 node-2，地址为 10.244.2.19。现在它没有任何网络隔离。Kubernetes 默认允许集群中任意两个 Pod 建立连接。我们在 node-1 的调试 Pod busybox 里用 curl 直接访问 api Pod 的地址，请求穿过 VXLAN 隧道，收到了 200 OK。这个过程不需要任何显式的放行规则。",
      facts: [
        ["api Pod", `${API_POD} · 10.244.2.19:8080 · node-2`],
        ["默认", "入站和出站流量都允许"],
        ["测试来源", `${BUSYBOX} · 10.244.1.30 · node-1`],
        ["结果", "200 OK · 约 1 ms"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "np1", at: 0, src: BUSYBOX, dst: API_POD, layer: "net", size: "0.2 KB", title: "用 curl 访问 Pod", path: ["node1", "node2"],
          says: "从 node-1 上的调试 Pod 出发，用 curl 直接访问 api Pod 的地址。",
          info: "curl http://10.244.2.19:8080/healthz",
          decoded: [
            sec("测试请求", [["来源", `${BUSYBOX} · 10.244.1.30 (node-1)`], ["目标", `${API_POD} · 10.244.2.19:8080 (node-2)`], ["放行依据", "没有任何限制 · 尚未配置策略"]]),
          ],
        }),
        ev({
          id: "np2", at: 0.2, src: "node-1", dst: "node-2", layer: "net", size: "124 B", title: "通过 VXLAN", path: ["node1", "node2"],
          says: "请求照常封装进 VXLAN，跨 Node 传输。",
          info: "UDP 8472 [内层 10.244.1.30 → 10.244.2.19:8080]",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.30 → 10.244.2.19", 20, true), layer("TCP", "42322 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("node-2 收到的包", [["解封装", "flannel.1 去掉 50 B 的封装"], ["转发", "转往 cni0 · 途中没有过滤规则"]]),
          ],
        }),
        ev({
          id: "np3", at: 0.5, src: "node-2", dst: API_POD, layer: "net", size: "0.2 KB", title: "直接放行", path: ["node2", "node2"],
          says: "数据包到达容器，健康检查接口返回 200。",
          info: "GET /healthz → 200 OK（在 node-2 内用时 0.4 ms）",
          decoded: [
            sec("正向路径", [["iptables FORWARD", "ACCEPT · 链的默认策略为 ACCEPT"], ["cni0 → veth", "已送达"], ["结果", "200 OK", true]]),
          ],
        }),
      ],
    },
    {
      title: "编写策略",
      subtitle: "给一个 Pod 设置允许列表",
      body: "kubectl 向 API Server 提交一条 NetworkPolicy。它选中带 app:api 标签的 Pod，只允许带 app:web 标签的 Pod 访问 TCP 8080 端口。API Server 验证策略并把它存入 etcd，到这里就完成了自己的工作。策略生效后，通往这个 Pod 的其他入站路径就被关闭了。整条策略只列出允许的访问，没有写任何拒绝规则。",
      facts: [
        ["选中", "带 app:api 标签的 Pod"],
        ["允许", "来自 app:web 的入站连接 · 仅 TCP 8080"],
        ["其他入站连接", "不在允许列表中，全部关闭"],
        ["存储位置", "etcd · /registry/networkpolicies/default/api-allow-web"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd"],
      events: [
        ev({
          id: "np4", at: 10, src: "kubectl", dst: "kube-apiserver", layer: "api", size: "0.6 KB", title: "提交网络策略", path: ["you", "api"],
          says: "kubectl 提交一条选中 api Pod 的 NetworkPolicy。",
          info: "POST /apis/networking.k8s.io/v1/namespaces/default/networkpolicies",
          decoded: [
            sec("请求体 · NetworkPolicy", [["metadata.name", "api-allow-web"], ["podSelector", "matchLabels app: api", true], ["policyTypes", "[Ingress]"], ["ingress.from", "podSelector matchLabels app: web"], ["ingress.ports", "TCP 8080"]]),
          ],
          note: "只写一条放行规则，就能关闭其他路径。只要 Pod 被某个方向的策略选中，它在该方向就受到隔离。多条策略只能增加允许的范围。NetworkPolicy API 不支持显式拒绝，另一个集群级管理策略 API 才支持。",
        }),
        ev({
          id: "np5", at: 13, src: "kube-apiserver", dst: "etcd", layer: "state", size: "0.5 KB", title: "保存策略", path: ["api", "etcd"],
          says: "API Server 把策略存起来，它在这里的工作就结束了。",
          info: "Txn put /registry/networkpolicies/default/api-allow-web",
          decoded: [
            sec("etcd", [["存储键", "/registry/networkpolicies/default/api-allow-web"], ["修订号", "51744", true], ["执行方", "没有 · etcd 只负责存储"]]),
          ],
        }),
        ev({
          id: "np6", at: 15, src: "kube-apiserver", dst: "kubectl", layer: "api", size: "0.3 KB", title: "201 Created", path: ["api", "you"],
          says: "kubectl 收到 201 Created。策略已经存在，此时还没有生效。",
          info: "201 Created networkpolicy/api-allow-web",
          decoded: [
            sec("HTTP 响应", [["状态", "201 Created"], ["谁能看到", "所有监听该 API 的组件"]]),
          ],
        }),
      ],
    },
    {
      title: "谁来执行",
      subtitle: "CNI 在 Node 上落实策略",
      body: "Control Plane 不负责丢包。执行策略的是 CNI 插件。这个集群用 flannel 转发数据包，但 flannel 不支持网络策略，所以还部署了 Calico 的策略组件。这种组合通常叫 Canal。每个 Node 上的 Calico 代理 Felix 都在监听 NetworkPolicy、Pod 和 Namespace，算出哪些 IP 可以互相通信，再把以 cali- 开头的链写入本机的 iptables。每个 Node 都对经过自己的流量执行整套策略。",
      facts: [
        ["flannel", "只负责连通性 · 不支持策略"],
        ["Calico", "执行策略 · 监听 API，写入 iptables"],
        ["执行范围", "各 Node 处理流经本机的流量"],
        ["延迟", "提交到生效约 10 ms"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.iptables"],
      events: [
        ev({
          id: "np7", at: 18, src: "kube-apiserver", dst: "calico node", layer: "control", size: "1.1 KB", title: "收到变更通知", path: ["n2.api", "n2.iptables"],
          says: "策略刚存好，node-2 上的 Calico 代理 Felix 就收到了通知。",
          info: "WATCH ADDED NetworkPolicy api-allow-web",
          decoded: [
            sec("Calico 的计算结果", [["选中的 Pod", "app:api → {10.244.2.19}"], ["允许的来源", `app:web → ${WEB_IPS}`, true], ["端口", "TCP 8080"]]),
          ],
        }),
        ev({
          id: "np8", at: 20, src: "calico node", dst: "iptables · node-2", layer: "node", size: "1.8 KB", title: "写入 cali- 链", path: ["n2.iptables", "n2.iptables"],
          says: "Felix 在 node-2 的 iptables 中写入新链，为每个目标 Pod 设置允许列表。",
          info: "iptables-restore · +cali-FORWARD, +cali-tw-…",
          decoded: [
            sec("filter 表中的新链", [["FORWARD", "-j cali-FORWARD"], [CHAIN, "发往工作负载 10.244.2.19 的规则链", true], ["cali-tw 规则 1", `源地址在 web 的 IP 集合中，目标端口为 8080 → ACCEPT`], ["链尾", "DROP", true]]),
          ],
          note: "iptables 看不懂标签。Calico 把 app:web 转换成一组 IP，用 ipset 保存当前所有 web Pod 的地址。Pod 新增或换了 Node，它就更新集合。API 里写的是标签，内核判断时用的是 IP。",
        }),
      ],
    },
    {
      title: "数据包被丢弃",
      subtitle: "让 busybox 再试一次",
      body: "busybox Pod 再次执行同一条 curl 命令。数据包到达 node-2，flannel 解封装后，内核把它送往网桥，途中进入 cali-tw 链。源地址 10.244.1.30 不在 web 的 IP 集合中，没有规则匹配，走到链尾就执行 DROP。容器什么也没收到，客户端既没收到连接重置，也没收到回复，只能等到 curl 超时。",
      facts: [
        ["源地址", "10.244.1.30 · busybox · 不属于 web"],
        ["规则链", CHAIN],
        ["结果", "DROP · 计数器 [3 pkts, 180 B]"],
        ["应用看到", "没有请求 · 客户端连接超时"],
      ],
      view: "node2",
      focus: ["n2.flannel", "n2.iptables", "n2.cni0"],
      events: [
        ev({
          id: "np9", at: 30, src: "flannel.1 · node-2", dst: "iptables · node-2", layer: "net", size: "124 B", title: "到达过滤规则", path: ["n2.flannel", "n2.iptables"],
          says: "请求再次到达 node-2，解封装后被送往网桥。",
          info: "10.244.1.30 → 10.244.2.19:8080 · FORWARD 链",
          frame: [
            layer("Ethernet", "外层 MAC 地址", 14), layer("IPv4", "10.0.1.11 → 10.0.1.12", 20), layer("UDP", "→ 8472", 8), layer("VXLAN", "VNI 1", 8),
            layer("Ethernet", "内层 MAC 地址", 14, true), layer("IPv4", "10.244.1.30 → 10.244.2.19", 20, true), layer("TCP", "42322 → 8080 [SYN]", 40, true),
          ],
          decoded: [
            sec("路由", [["解封装", "UDP 8472 → 内层数据包"], ["下一跳", "cni0 (10.244.2.0/24)"], ["经过", "cali-FORWARD → cali-tw-…", true]]),
          ],
        }),
        ev({
          id: "np10", at: 30.1, src: "iptables · node-2", dst: "iptables · node-2", layer: "net", size: " - ", title: "没有规则匹配", path: ["n2.iptables", "n2.iptables"],
          says: "唯一的允许规则只放行 web Pod 发往 8080 端口的流量，这个来源不符合。",
          info: `源地址 10.244.1.30 不在 ${WEB_IPS} 中`,
          decoded: [
            sec(CHAIN.toUpperCase(), [["连接跟踪", "NEW（尚未进入 ESTABLISHED）"], ["规则 1", "源地址在 web 的 IP 集合中且目标端口为 8080 → 未匹配"], ["后续规则", "无"], ["判定结果", "继续往下，最终命中 DROP", true]]),
          ],
        }),
        ev({
          id: "np11", at: 30.2, src: "iptables · node-2", dst: API_POD, layer: "drop", size: " - ", title: "丢弃", path: ["n2.iptables", "n2.iptables"],
          says: "内核在数据包进入 veth 前就把它丢了，应用完全不知情。",
          info: "DROP 10.244.1.30 → 10.244.2.19:8080 · SYN 重试 3 次，全部丢弃",
          decoded: [
            sec("计数器", [["cali-tw-… DROP", "[pkts: 3 bytes: 180]", true], ["是否送达容器", "0 个数据包"], ["curl 输出", "连接超时，没有收到拒绝连接的响应"]]),
          ],
          note: "丢包时不会返回错误。TCP 会重传几次 SYN，curl 最终超时，而应用日志里一条记录也没有。",
        }),
      ],
    },
    {
      title: "获准访问",
      subtitle: "从 web Pod 发起同样的请求",
      body: "node-2 上的 web-…-x2kqp 发起同样的请求，它带有 app:web 标签。数据包进入同一条链，源地址 10.244.2.17 在 IP 集合里，目标端口是 8080，因此判定为 ACCEPT。回复无需另写放行规则。链的第一行就会接受已建立的连接，conntrack 能认出这是同一连接的回复。如果策略在 policyTypes 中指定 Egress，出站方向也按同样原理执行，使用的是 cali-fw-… 链。",
      facts: [
        ["源地址", "10.244.2.17 · web-…-x2kqp · 标签 app=web"],
        ["判定", "ACCEPT · 规则 1"],
        ["回复", "conntrack 识别为 ESTABLISHED → 放行"],
        ["出站", "policyTypes: Egress → cali-fw-… 链"],
      ],
      view: "node2",
      focus: ["n2.podA", "n2.iptables", "n2.cni0"],
      events: [
        ev({
          id: "np12", at: 40, src: "web-…-x2kqp", dst: "iptables · node-2", layer: "net", size: "74 B", title: "来自 web Pod", path: ["n2.podA", "n2.cni0"],
          says: "换成 web Pod 发起同样的请求，数据包仍进入同一条规则链。",
          info: "SYN 10.244.2.17:49770 → 10.244.2.19:8080",
          decoded: [
            sec("两者的差别", [["来源标签", "app=web"], ["ipset", `web = ${WEB_IPS}`], ["本次源地址", "10.244.2.17 · 在 IP 集合中", true]]),
          ],
        }),
        ev({
          id: "np13", at: 40.1, src: "iptables · node-2", dst: API_POD, layer: "net", size: "74 B", title: "放行", path: ["n2.iptables", "n2.cni0"],
          says: "匹配规则 1，判定为 ACCEPT，数据包继续前往网桥。",
          info: "ACCEPT · [pkts: 47 bytes: 3110] 还在增加",
          decoded: [
            sec(CHAIN.toUpperCase(), [["规则 1", "源地址在 web 的 IP 集合中，目标端口为 8080 → ACCEPT", true], ["接下来", "cni0 → veth → 容器"], ["计数器", "[pkts: 47 bytes: 3110]"]]),
          ],
        }),
        ev({
          id: "np14", at: 41, src: API_POD, dst: "web-…-x2kqp", layer: "net", size: "0.2 KB", title: "200 OK", path: ["n2.cni0", "n2.podA"],
          says: "api Pod 返回 200。回复匹配 conntrack 规则，顺利通过。",
          info: "GET /healthz → 200 OK · 回包 ESTABLISHED → ACCEPT",
          decoded: [
            sec("回包路径", [["链", "cali-fw-…（来自工作负载）"], ["规则", "conntrack ESTABLISHED → ACCEPT"], ["状态", "200 OK", true]]),
          ],
        }),
      ],
    },
    {
      title: "其他 Pod 仍可访问",
      subtitle: "策略按 Pod 生效",
      body: "busybox 并没有被全面封禁。被隔离的只有 api Pod。没有任何策略选中 web Pod，所以 busybox 直接访问 web-…-p8m4z 时，刚才丢掉它的 SYN 的那个内核这次却放行了。隔离范围由选择器决定。没有被策略选中的 Pod 仍采用集群的默认行为，允许访问。",
      facts: [
        ["被隔离", "仅 podSelector 匹配 app:api 的 Pod"],
        ["web Pod", "未被选中 → 默认允许"],
        ["多条策略", "允许范围取并集"],
        ["空的 podSelector", "选中 Namespace 内的所有 Pod"],
      ],
      view: "cluster",
      focus: ["node1", "node2"],
      events: [
        ev({
          id: "np15", at: 50, src: BUSYBOX, dst: "web-…-p8m4z", layer: "net", size: "0.2 KB", title: "直接放行", path: ["node1", "node2"],
          says: "同一个 busybox Pod 仍能访问没有策略保护的 Pod。",
          info: "curl http://10.244.2.18:8080/healthz → 200 OK",
          decoded: [
            sec("原因", [["策略选中的对象", "仅限 app:api"], ["web-…-p8m4z", "没有策略 → 默认放行", true], ["适用范围", "按选中的每个 Pod 生效，范围不扩展到整个集群"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "默认允许 · 测试访问", layer: "net", start: 0, duration: 0.6 },
    { value: "t2", label: "kubectl apply → etcd", layer: "api", start: 10, duration: 5 },
    { value: "t3", label: "Calico 更新 node-2 规则", layer: "node", start: 18, duration: 2.5 },
    { value: "t4", label: "busybox 的 SYN 被丢 3 次", layer: "drop", start: 30, duration: 0.3 },
    { value: "t5", label: "web 请求获准通过", layer: "net", start: 40, duration: 1.2 },
    { value: "t6", label: "未选中的 Pod 仍可访问", layer: "net", start: 50, duration: 0.4 },
  ],
  summary: {
    title: "内核里的允许列表",
    body: "Kubernetes 默认允许所有 Pod 相互访问。API Server 只存储规则，真正拦截数据包的是 Node 内核。NetworkPolicy 指定要隔离哪些 Pod，CNI 插件把标签换成 IP 允许列表，本例的 Calico 通过各 Node 的 iptables 执行策略。没有被选中的 Pod 仍然开放。",
    facts: [
      ["默认行为", "允许 · 被策略选中才隔离"],
      ["执行位置", "各 Node 的内核中 · 由 CNI 配置"],
      ["下一课", "Cilium 与 eBPF"],
    ],
  },
}
