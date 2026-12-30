import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const PROXY = "kube-proxy · node-1"
const POD = "web-…-x2kqp"

export const listAndWatch: Lesson = {
  id: "list-and-watch",
  lang: "zh-CN",
  title: "List 和 Watch",
  subtitle: "各组件如何保持同步",
  category: "control",
  seo: {
    title: "Kubernetes 的 List 和 Watch 如何工作",
    description: "资源版本、一次 LIST、持续的 WATCH 数据流和 Informer 怎样配合，让 Kubernetes 组件不必反复轮询也能得知变化？",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [PROXY]: "kube-proxy",
  },
  overview: {
    body: "Kubernetes 各组件怎样在不反复查询的情况下得知资源变更？先看 node-2 的 kubelet 重启后怎样追上集群进度。它先执行一次 LIST，再建立一条持续的 watch 数据流。之后我们修改一个 Deployment，看看相关变更如何在几毫秒内送到各个监听者手中。",
    facts: [
      ["基本方式", "LIST 取当前状态，WATCH 收后续变化"],
      ["资源版本", "48211 · 来自 etcd 的逻辑时钟"],
      ["轮询", "无需轮询 · 由服务器推送"],
      ["分发", "一次写入 → 所有匹配的监听者，不到 10 ms"],
    ],
  },
  steps: [
    {
      title: "第一次 LIST",
      subtitle: "先拿到当前状态",
      body: `node-2 上的 kubelet 刚重启，本地还没有资源信息。它发出一个请求，列出所有分配给 node-2 的 Pod。API Server 返回完整列表，还多给了一个字段 resourceVersion，值为 48211，表示这份快照对应的 etcd 修订版本。拿到它，kubelet 就知道自己已经掌握了截至这个版本的状态，接下来可以从这里继续监听。`,
      facts: [
        ["请求", "GET /api/v1/pods?fieldSelector=spec.nodeName=node-2"],
        ["条目数", "3 个（2 个 web，1 个工具 Pod）"],
        ["resourceVersion", "48211"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.kubelet"],
      events: [
        ev({
          id: "lw1", at: 0, src: KUBELET, dst: API, layer: "api", size: "0.3 KB", title: "列出本机 Pod", path: ["n2.kubelet", "n2.api"],
          says: "重启后的 kubelet 用一次请求获取本机的所有 Pod。",
          info: "GET /api/v1/pods?fieldSelector=spec.nodeName=node-2",
          decoded: [sec("HTTP/2 请求", [["请求方法", "GET"], ["fieldSelector", "spec.nodeName=node-2"], ["原因", "kubelet 只会看到分配给本机的 Pod"]])],
        }),
        ev({
          id: "lw2", at: 120, src: API, dst: KUBELET, layer: "api", size: "9.6 KB", title: "快照和版本 48211", path: ["n2.api", "n2.kubelet"],
          says: "响应既包含资源状态，也标出了这份状态对应的版本。",
          info: "200 OK · items: 3 · metadata.resourceVersion: 48211",
          decoded: [sec("响应", [["items", `${POD}, web-…-p8m4z, tool-…-g4n8s`], ["resourceVersion", "48211", true], ["含义", "对应 etcd 修订号 48211 时的状态"]])],
          note: "在本例的存储实现中，resourceVersion 来自 etcd 的 MVCC 修订号。集群里写入 Pod 事件或 ConfigMap 等资源都会推动修订号前进。客户端只需把版本值原样传回。",
        }),
      ],
    },
    {
      title: "开启 WATCH",
      subtitle: "保持一条长期连接",
      body: "拿到快照还不够，kubelet 还要及时知道后续变化。它马上带着 watch=true 和 resourceVersion=48211 再发一次请求，要求从 48211 之后开始接收变更。API Server 保持 HTTP/2 数据流打开，逐条推送 ADDED、MODIFIED、DELETED 等事件。各组件可以按资源类型保持这样的监听流，无需反复轮询。",
      facts: [
        ["请求", "GET …?watch=true&resourceVersion=48211"],
        ["事件类型", "ADDED · MODIFIED · DELETED · BOOKMARK"],
        ["连接", "持久 HTTP/2 数据流 · 心跳"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.kubelet"],
      events: [
        ev({
          id: "lw3", at: 150, src: KUBELET, dst: API, layer: "api", size: "0.2 KB", title: "从 48211 开始监听", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 从上次列出资源时的版本开始监听。",
          info: "GET /api/v1/pods?fieldSelector=…&watch=true&resourceVersion=48211",
          decoded: [sec("watch 请求", [["watch", "true · 持续发送事件流"], ["resourceVersion", "48211 · 从此版本之后开始", true], ["数据流", "HTTP/2，保持连接"]])],
        }),
        ev({
          id: "lw4", at: 170, src: API, dst: KUBELET, layer: "control", size: " - ", title: "数据流暂时安静", path: ["n2.api", "n2.kubelet"],
          says: "资源没有变化，就不会收到变更事件。",
          info: "空闲时约每 10 秒发一次心跳，避免中间设备断开连接",
          decoded: [sec("事件帧格式", [["type", "ADDED | MODIFIED | DELETED"], ["对象", "变更后的完整对象"], ["BOOKMARK", "定期发送的保活事件，只带资源版本号"]])],
        }),
      ],
    },
    {
      title: "一次写入，多处推送",
      subtitle: "事件如何分发",
      body: `现在你修改集群里的一个 Deployment。变更写入 etcd 后，API Server 通过自己对 etcd 的监听收到通知，再查找所有匹配的监听者并推送事件。Deployment Controller 先收到更新。随后产生的 Pod、调度绑定和端点变更，又分别通知 Scheduler、相应 Node 的 kubelet 和各 Node 上的 kube-proxy。一次变更可以有多个接收者，后续变更也沿用同样的分发方式。`,
      facts: [
        ["写入", "1 次（你提交的补丁）"],
        ["etcd 修订号", "48211 → 48212"],
        ["接收者", "Controller、Scheduler、kubelet、kube-proxy 等"],
        ["延迟", "约 5 ms 送达各匹配的监听者"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "etcd"],
      events: [
        ev({
          id: "lw5", at: 800, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "一份补丁", path: ["you", "api"],
          says: "你只修改了一个对象里的一个字段。",
          info: "PATCH …/deployments/web  replicas 3 → 4",
          decoded: [sec("HTTP/2 请求", [["请求方法", "PATCH"], ["resourceVersion", "48211 → 48212", true], ["已保存", "一次 etcd 事务，对应一个修订号"]])],
        }),
        ev({
          id: "lw6", at: 805, src: API, dst: "etcd", layer: "state", size: "0.4 KB", title: "监听 etcd", path: ["api", "etcd"],
          says: "API Server 一直在监听 etcd，现在它收到了刚才那次写入产生的事件。",
          info: "WatchResponse revision 48212",
          decoded: [sec("服务端内部", [["etcd 监听", "API Server 对 /registry/… 保持监听"], ["分发", "异步分发，按修订号排序"]])],
        }),
        ev({
          id: "lw7", at: 810, src: API, dst: "deployment ctrl", layer: "control", size: "1.3 KB", title: "推送 1 · Controller", path: ["api", "kcm"],
          says: "Deployment Controller 收到 MODIFIED 事件。",
          info: "WATCH MODIFIED Deployment web (rv 48212)",
          decoded: [sec("分发事件 · 第 1 路，共 3 路", [["Deployment Controller", "MODIFIED Deployment web", true], ["匹配结果", "它对 deployments 的监听"]])],
        }),
        ev({
          id: "lw8", at: 812, src: API, dst: KUBELET, layer: "control", size: "2.4 KB", title: "推送 2 · kubelet", path: ["api", "node2"],
          says: "示例中几秒后，新 Pod 的绑定结果沿原有的 Pod 监听流到达 node-2 的 kubelet。",
          info: "WATCH MODIFIED Pod web-…-t9c3k (nodeName node-2)",
          decoded: [sec("分发事件 · 第 2 路，共 3 路", [["对应的 watch", "pods，字段选择器 nodeName=node-2"], ["事件", "MODIFIED（Scheduler 已设置 nodeName）"]])],
        }),
        ev({
          id: "lw9", at: 814, src: API, dst: PROXY, layer: "control", size: "0.8 KB", title: "推送 3 · kube-proxy", path: ["api", "node1"],
          says: "随后 node-1 上的 kube-proxy 也收到了端点变更通知。",
          info: "WATCH MODIFIED EndpointSlice web-7xk2p",
          decoded: [sec("分发事件 · 第 3 路，共 3 路", [["node-1 上的 kube-proxy", "EndpointSlice 变更", true], ["它的响应", "改写 iptables（Pod 访问 Service 那节课中的规则链）"], ["是否需要轮询", "各方早已开始监听"]])],
        }),
      ],
    },
    {
      title: "Informer",
      subtitle: "客户端如何处理事件",
      body: `大多数 Kubernetes 组件无需自己编写底层的监听循环，可以复用 client-go 的 Informer。Reflector 负责维护监听流，事件先进入增量队列，Store 在内存中保存每个对象的最新版本，每次变更还会触发对应的回调函数。Controller 可以直接查询这份缓存。想知道当前有哪些 Pod，随时都能在本地得到答案，无需再向 API Server 发请求。`,
      facts: [
        ["Reflector", "维护监听流"],
        ["Store", "本地缓存 · 按 Namespace 和名称索引"],
        ["回调函数", "OnAdd / OnUpdate / OnDelete"],
        ["读取来源", "直接查本地缓存"],
      ],
      view: "node2",
      focus: ["n2.kubelet"],
      events: [
        ev({
          id: "lw10", at: 840, src: KUBELET, dst: KUBELET, layer: "control", size: " - ", title: "事件 → 缓存 → 回调", path: ["n2.kubelet", "n2.kubelet"],
          says: "每个推送来的事件都会更新本地缓存，并触发相应的处理函数。",
          info: "反射器 → 增量队列 → 本地存储 → 事件处理函数",
          decoded: [sec("Informer", [["反射器（Reflector）", "watch 事件流 → 增量队列"], ["本地存储", "新增或更新 Pod web-…-t9c3k", true], ["事件处理函数", "OnUpdate → syncPod()"], ["kubelet 的响应", "创建容器（前面的课程讲过）"]])],
          note: "缓存采用最终一致性，刚写入的内容可能过几毫秒才能读到。Controller 会反复检查当前状态，因此能容忍这种短暂的延迟。",
        }),
      ],
    },
    {
      title: "落后太多怎么办",
      subtitle: "410 和书签事件",
      body: "服务器保留的变更历史有限。如果监听者处理太慢，或者断线后带着过旧的 resourceVersion 重连，API Server 可能已经无法补发缺失的记录，这时就会返回 410 Gone。客户端需要重新执行 LIST 获取完整快照，再从新版本开始监听。BOOKMARK 书签事件可以减少这种情况。即使匹配的资源长时间没变化，服务器也可以只发送当前进度，让客户端更新手里的版本。",
      facts: [
        ["失败原因", "410 Gone · 旧的历史记录已被压缩清理"],
        ["恢复办法", "重新 LIST，再开始 WATCH"],
        ["书签", "没有变更时也可传递资源版本"],
      ],
      view: "node2",
      focus: ["n2.api", "n2.kubelet"],
      events: [
        ev({
          id: "lw11", at: 5000, src: API, dst: KUBELET, layer: "drop", size: "0.1 KB", title: "410 Gone", path: ["n2.api", "n2.kubelet"],
          says: "kubelet 带着过旧的版本重连。服务器无法从这里继续发送事件。",
          info: "从资源版本 48211 开始监听 → 410 Gone（历史已压缩）",
          decoded: [sec("拒绝原因", [["watch 缓存", "每种资源只保留最近一段时间的事件"], ["资源版本 48211", "已超出缓存窗口，etcd 也已压缩掉这段历史"], ["唯一安全的答复", "410 · 明确拒绝，避免漏报事件"]])],
        }),
        ev({
          id: "lw12", at: 5150, src: KUBELET, dst: API, layer: "api", size: "9.8 KB", title: "重新列出并监听", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 再次获取完整列表，从新版本建立一条监听流。",
          info: "LIST（资源版本 48470）→ 从 48470 开始 WATCH",
          decoded: [sec("恢复过程", [["重新获取列表（LIST）", "完整快照，资源版本 48470", true], ["重新建立 watch", "从 48470 开始"], ["开销", "一次大请求 · 很少发生，取决于资源多久没变化"], ["书签事件", "让客户端的资源版本保持更新，减少重新拉取的次数"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "LIST 获取快照", layer: "api", start: 0, duration: 120 },
    { value: "t2", label: "建立监听", layer: "api", start: 150, duration: 650 },
    { value: "t3", label: "一次修改，三处推送", layer: "control", start: 800, duration: 20 },
    { value: "t4", label: "Informer 更新缓存并回调", layer: "control", start: 840, duration: 60 },
    { value: "t5", label: "410 → 重新列出并监听", layer: "drop", start: 5000, duration: 160 },
  ],
  summary: {
    title: "由服务器推送变化",
    body: "用一次 LIST 获取已有状态，用一条 watch 数据流接收后续变化，再通过本地缓存供组件查询。API Server 连接着 etcd 的修订历史和大量监听流，把每次写入产生的事件推送给匹配的监听者。集群安静时，这些连接上传输的往往只有书签和心跳。",
    facts: [
      ["适用组件", "kubelet、Controller 和 kube-proxy 都使用这套机制"],
      ["一致性", "最终一致 · 可能滞后几毫秒"],
      ["下一课", "Scheduler 如何选择 Node"],
    ],
  },
}
