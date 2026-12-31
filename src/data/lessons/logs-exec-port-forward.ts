import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CRI = "containerd"
const POD = "web-6f7c9d8b4-x2kqp"
const UID = "8c41e2a7-…"
const LOGDIR = `/var/log/pods/default_${POD}_${UID}/web`
const KUBELET_URL = "https://10.0.1.12:10250"
const S = 1000

export const logsExecPortForward: Lesson = {
  id: "logs-exec-port-forward",
  lang: "zh-CN",
  title: "日志、exec 与端口转发",
  subtitle: "经过 kubelet 的数据流",
  category: "node",
  seo: {
    title: "kubectl logs、exec 和 port-forward 如何工作",
    description: "跟随三个 kubectl 命令从 API Server 到 kubelet，看看日志文件存在哪里、容器运行时怎样传输数据，以及 WebSocket 的作用。",
  },
  actors: ["you", "cp", "node1", "node2"],
  opens: { node2: "streams" },
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you",
    [API]: "API server",
    [KUBELET]: "kubelet",
    [CRI]: "containerd",
    "0.log": "log files",
    web: "web Pod", sh: "web Pod", "curl": "you",
  },
  overview: {
    body: "用 kubectl logs、kubectl exec 和 kubectl port-forward 时，感觉像是直接连进了容器。其实你的电脑连 node-2 都访问不到。三个命令都会先向 API Server 发请求。API Server 检查权限，再自己连接 Pod 所在 Node 的 kubelet。从这里开始，日志由 kubelet 从 Node 磁盘读取，exec 和 port-forward 则通过容器运行时建立数据流，通往 Pod 内部。我们用三个命令访问 node-2 上的同一个 Pod web-…-x2kqp，看看各自的开销和限制。",
    facts: [
      ["kubectl 唯一连接的地址", "10.0.0.10:6443 · API Server"],
      ["API Server 连接", `${KUBELET_URL} · kubelet`],
      ["日志", "node-2 上的文件 · kubelet 读取"],
      ["exec 和端口转发", "通过 WebSocket 到 API Server，再转到 containerd"],
    ],
  },
  steps: [
    {
      title: "同一个入口",
      subtitle: "kubectl 只需要知道 API Server",
      body: "kubectl logs web-…-x2kqp 对 Pod 的 log 子资源发起 GET 请求。API Server 先认证你的身份，再检查 RBAC 权限。读取日志需要对 pods/log 拥有 get 权限，能读取 Pod 的角色并不自动拥有这项权限。接下来 API Server 从 Pod 的 spec.nodeName 查到 node-2，找到 Node 地址，带上自己的客户端证书连接 kubelet 的 HTTPS 端口 10250。kubelet 验证证书，再询问 API Server 证书持有者能否使用 Node API。之后 API Server 只负责转发数据。你的电脑始终没有直接连接 node-2。",
      facts: [
        ["请求", `GET /api/v1/namespaces/default/pods/${POD}/log`],
        ["RBAC 权限", "对 pods/log 执行 get"],
        ["随后请求", `${KUBELET_URL}/containerLogs/default/${POD}/web`],
        ["使用身份", "kube-apiserver-kubelet-client · 客户端证书"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      events: [
        ev({
          id: "ks1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "kubectl logs", path: ["you", "api"],
          says: "你要查看 web 容器的日志。kubectl 向 API Server 发送一个 GET 请求。",
          info: `kubectl logs ${POD} --tail=20 -f  →  GET …/pods/${POD}/log?container=web&follow=true&tailLines=20`,
          decoded: [
            sec("HTTP/2 请求", [["路径", `/api/v1/namespaces/default/pods/${POD}/log`], ["查询", "container=web · follow=true · tailLines=20", true]]),
            sec("检查项", [["身份认证", "你的客户端证书 · 用户 jo"], ["RBAC", "允许在 default 中执行 get pods/log", true]]),
          ],
          note: "读取 Pod 和读取它的日志是两项独立权限。应用打印的内容都可能出现在日志里，包括令牌。因此许多团队会授予 pods 的读取权限，同时单独控制 pods/log。",
        }),
        ev({
          id: "ks2", at: 3, src: API, dst: KUBELET, layer: "api", size: "0.4 KB", title: "API Server 连接 kubelet", path: ["api", "node2"],
          says: "API Server 找到 Pod 所在的 Node，连接该 Node kubelet 的 10250 端口。",
          info: `GET ${KUBELET_URL}/containerLogs/default/${POD}/web?follow=true&tailLines=20`,
          frame: [layer("IPv4", "10.0.0.10 → 10.0.1.12", 20), layer("TCP", "51834 → 10250", 20), layer("TLS", "客户端证书 kube-apiserver-kubelet-client", 120), layer("HTTP/1.1", "GET /containerLogs/…", 180)],
          decoded: [
            sec("所在位置", [["Pod 的 spec.nodeName", "node-2"], ["Node 地址", "InternalIP 10.0.1.12 · kubelet 端口 10250"]]),
            sec("kubelet 检查调用方", [["身份认证", "客户端证书 · CN kube-apiserver-kubelet-client", true], ["鉴权", "通过 SubjectAccessReview 检查该用户能否对 node-2 执行 get nodes/proxy · 允许"]]),
          ],
          note: "能访问 10250 端口并获得 kubelet 相应授权的用户，可能读取这个 Node 上所有 Pod 的日志，甚至在容器里执行命令。因此这里关闭了匿名访问，授予 nodes/proxy 权限时也要格外谨慎。",
        }),
      ],
    },
    {
      title: "日志就是文件",
      subtitle: "kubelet 从磁盘读取",
      body: "进入 node-2。web 容器写入标准输出 stdout 时，内容进入管道，containerd 从另一端读出，逐行追加到文件，行首带着时间戳和输出流的名称。kubelet 直接读取这个文件来响应日志请求。先返回最后 20 行，因为你要求持续跟踪，之后每写入一行，它就再返回一行。这里每个文件达到 10 MiB 时轮转，保留五个文件，更早的日志会被淘汰。容器重启后会新开一个文件，之前那次运行的日志还能用 kubectl logs --previous 查看。",
      facts: [
        ["文件", `${LOGDIR}/0.log`],
        ["行格式", "时间戳 · stdout 或 stderr · F 或 P · 正文"],
        ["轮转", "由 kubelet 管理 · 10 MiB · 5 个文件"],
        ["--previous", "如果容器重启过，读取上次运行的文件"],
      ],
      view: "streams",
      focus: ["sx.api", "sx.kubelet", "sx.cri", "sx.logs", "sx.web"],
      events: [
        ev({
          id: "ks3", at: 4, src: "web", dst: "0.log", layer: "node", size: "0.1 KB", title: "标准输出写入文件", path: ["sx.web", "sx.logs"],
          says: "应用往 stdout 写了一行。containerd 从管道读出这行，追加到容器日志文件。",
          info: `write(1, "GET /api/orders 200 12ms\\n")  →  ${LOGDIR}/0.log`,
          decoded: [sec("0.log 中的一行", [["时间戳", "2026-12-05T10:00:01.482913077Z"], ["数据流", "stdout"], ["标记", "F · 完整的一行。P 表示长行的一部分"], ["文本", "GET /api/orders 200 12ms", true]])],
          note: "应用只需向 stdout 和 stderr 写入内容，Node 会处理剩下的事。Fluent Bit 等日志采集器也是在各 Node 读取这些文件。",
        }),
        ev({
          id: "ks4", at: 5, src: KUBELET, dst: "0.log", layer: "node", size: "2.1 KB", title: "kubelet 读取日志", path: ["sx.kubelet", "sx.logs"],
          says: "kubelet 找到 web 容器最新的日志文件，读出最后 20 行。",
          info: `打开 ${LOGDIR}/0.log · 定位到倒数第 20 行`,
          decoded: [
            sec("读取哪个文件", [["Pod UID 与容器", `${UID} · web`], ["重启次数", "0 → 0.log", true], ["--previous", "读取上一次容器的日志文件，编号为重启次数减 1"]]),
            sec("返回给 kubectl", [["已发送", "每行的正文 · 已去掉 CRI 前缀"], ["--timestamps", "把时间戳加回去"]]),
          ],
        }),
        ev({
          id: "ks5", at: 8, src: KUBELET, dst: API, layer: "api", size: "2.0 KB", title: "沿原路返回", path: ["sx.kubelet", "sx.api"],
          says: "日志行回到 API Server，再转发给 kubectl。之后连接仍保持打开。",
          info: "200 OK · Transfer-Encoding: chunked",
          decoded: [sec("持续跟踪", [["kubelet", "监听文件中新追加的行"], ["每个新行", "再发一段数据，经 API Server 到达你的终端", true], ["日志轮转时", "kubelet 会转而读取新文件"]])],
        }),
        ev({
          id: "ks6", at: 4 * S, src: "web", dst: "0.log", layer: "node", size: "0.1 KB", title: "新增一行", path: ["sx.web", "sx.logs"],
          says: "四秒后，应用又记录了一次请求。新日志很快就出现在你的终端里。",
          info: "GET /api/cart 200 9ms",
          decoded: [sec("一行日志的路径", [["应用 → 管道 → containerd → 文件", "在 node-2 上"], ["文件 → kubelet → API Server → kubectl", "经由两条已经建立的连接", true]])],
          note: "Node 丢失，这些文件也会一起丢失，kubectl logs 就无从读取。需要长期保存的日志应该采集到 Node 外的存储系统。",
        }),
      ],
    },
    {
      title: "执行命令 exec",
      subtitle: "升级为双向数据流",
      body: "kubectl exec -it web-…-x2kqp -- sh 需要一条能同时传入按键、传回 shell 输出的连接。kubectl 请求 API Server 将连接升级为 WebSocket，用不同编号的通道承载各路数据。这里需要对 pods/exec 拥有 create 权限。它能让你在容器中执行命令，权限比读取日志大得多。本例中，API Server 到 kubelet 这一段仍使用较早的 SPDY 协议，由 API Server 在两种协议间转换。kubelet 通过 CRI 请 containerd 准备执行命令，得到一个指向 Node 回环地址的一次性 URL。",
      facts: [
        ["请求", `POST …/pods/${POD}/exec?command=sh&stdin=true&stdout=true&tty=true`],
        ["RBAC 权限", "对 pods/exec 执行 create"],
        ["kubectl ↔ API Server", "WebSocket · v5.channel.k8s.io · 自 1.31 起"],
        ["kubelet → containerd", "CRI Exec · 返回流式连接的 URL"],
      ],
      view: "streams",
      focus: ["sx.api", "sx.kubelet", "sx.cri"],
      events: [
        ev({
          id: "ks7", at: 60 * S, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "升级到 WebSocket", path: ["sx.api", "sx.api"],
          says: "kubectl 请求 API Server 把 exec 请求升级为 WebSocket 连接。",
          info: `kubectl exec -it ${POD} -- sh  →  GET …/exec?… Upgrade: websocket`,
          decoded: [
            sec("握手", [["Upgrade", "websocket"], ["Sec-WebSocket-Protocol", "v5.channel.k8s.io", true], ["响应", "101 Switching Protocols"]]),
            sec("通道", [["0", "stdin"], ["1", "stdout"], ["2", "stderr"], ["3", "错误和退出状态"], ["4", "终端大小"]]),
            sec("基于角色的访问控制（RBAC）", [["create pods/exec", "允许"], ["含义", "以容器内用户的身份执行任意命令，可用容器的挂载和令牌"]]),
          ],
        }),
        ev({
          id: "ks8", at: 60 * S + 5, src: API, dst: KUBELET, layer: "api", size: "0.5 KB", title: "转给 kubelet", path: ["sx.api", "sx.kubelet"],
          says: "API Server 另开一条通往 kubelet 的数据流，负责在两端之间转换协议。",
          info: `POST ${KUBELET_URL}/exec/default/${POD}/web?command=sh&input=1&output=1&tty=1`,
          decoded: [sec("连接的两段", [["kubectl ↔ API Server", "WebSocket"], ["API Server ↔ kubelet", "SPDY/3.1 · kubelet 仍在使用的协议", true], ["1.31 之前", "全程使用 SPDY，许多代理和负载均衡器无法转发"]])],
        }),
        ev({
          id: "ks9", at: 60 * S + 8, src: KUBELET, dst: CRI, layer: "node", size: "0.3 KB", title: "调用 CRI Exec", path: ["sx.kubelet", "sx.cri"],
          says: "kubelet 请 containerd 准备执行命令，获得一个一次性 URL。",
          info: "gRPC runtime.v1.RuntimeService/Exec",
          decoded: [
            sec("ExecRequest", [["container_id", "3f9a1c…  (web)"], ["cmd", '["sh"]'], ["tty · stdin · stdout", "true · true · true"]]),
            sec("ExecResponse", [["url", "http://127.0.0.1:42371/exec/Hx7kR2pQ", true], ["适用范围", "一分钟内只能连接一次"]]),
          ],
          note: "随后 kubelet 自己连接这个 URL，把它与通往 API Server 的数据流接起来。containerd 的流式服务只监听回环地址，node-2 外部无法直接访问。",
        }),
      ],
    },
    {
      title: "进入容器",
      subtitle: "在已有的命名空间里启动新进程",
      body: "containerd 在 web 容器里启动 sh。它使用容器的挂载、网络、PID 等命名空间，加入同一个 cgroup，以容器用户身份运行。这里没有登录到另一台机器，只是在应用旁边多启动了一个进程。它可以看到应用的文件、环境变量和 /var/run/secrets 下的 ServiceAccount 令牌。每次按键都通过 0 号通道，经 API Server 和 kubelet 送入，shell 的回显通过 1 号通道返回。调整终端大小时，kubectl 用 4 号通道传送新尺寸。shell 退出时，退出码从 3 号通道传回，kubectl 随之以相同的退出码结束。",
      facts: [
        ["进程", "sh · 容器内 PID 为 14 · 应用 PID 为 1"],
        ["可见内容", "容器的文件系统、环境变量和令牌"],
        ["每次按键", "kubectl → API Server → kubelet → containerd → sh"],
        ["前提", "镜像里要有 shell · 常规 distroless 镜像不含 shell"],
      ],
      view: "streams",
      focus: ["sx.kubelet", "sx.cri", "sx.web"],
      events: [
        ev({
          id: "ks10", at: 60 * S + 30, src: CRI, dst: "sh", layer: "node", size: " - ", title: "容器里多了一个 shell", path: ["sx.cri", "sx.web"],
          says: "containerd 在容器原有的命名空间和 cgroup 中启动 sh。",
          info: "runc exec --tty 3f9a1c… sh",
          decoded: [sec("新进程", [["命名空间", "使用容器的 mnt、net、pid、ipc、uts", true], ["cgroup", "使用容器的 cgroup · 计入容器的内存用量"], ["用户", "容器内的用户 · UID 10001"], ["PID", "14 · 应用的 PID 为 1"]])],
        }),
        ev({
          id: "ks11", at: 63 * S, src: "kubectl", dst: "sh", layer: "net", size: "6 B", title: "输入按键", path: ["sx.kubelet", "sx.web"],
          says: "你输入 ls。每个按键通过 0 号通道进入 shell 的标准输入。",
          info: "通道 0 · 'l' 's' '\\r'",
          frame: [layer("TLS", "发往 API Server", 22), layer("WebSocket", "二进制帧", 6), layer("channel", "0 · 标准输入", 1), layer("data", "ls\\r", 3, true)],
          decoded: [sec("一次按键的路径", [["kubectl → API Server", "WebSocket 帧，通道 0"], ["API Server → kubelet", "SPDY 流：stdin"], ["kubelet → containerd → sh", "在 node-2 上", true]])],
        }),
        ev({
          id: "ks12", at: 63 * S + 20, src: "sh", dst: "kubectl", layer: "net", size: "0.2 KB", title: "输出返回", path: ["sx.web", "sx.kubelet"],
          says: "shell 的输出经 1 号通道沿原路返回。",
          info: "通道 1 · app  config  node_modules  package.json",
          decoded: [sec("标准输出（stdout）", [["通道", "1", true], ["设置 tty=true 时", "和普通终端一样，stderr 会合并到 stdout"]])],
        }),
        ev({
          id: "ks13", at: 75 * S, src: "sh", dst: "kubectl", layer: "net", size: "0.1 KB", title: "退出", path: ["sx.web", "sx.kubelet"],
          says: "你输入 exit。退出状态从 3 号通道返回，各段连接相继关闭。",
          info: "通道 3 · {\"status\": \"Success\"}",
          decoded: [sec("关闭连接", [["sh", "退出码 0", true], ["kubectl", "同样以 0 退出 · 非零退出码会以 NonZeroExitCode 为原因返回"], ["应用", "不受影响，应用没有参与"]])],
          note: "通过 exec 编辑普通文件或安装软件包，改动通常只保存在当前容器的可写层。下次重启又会从原始镜像开始。写入挂载卷的数据则取决于卷的生命周期。",
        }),
      ],
    },
    {
      title: "端口转发",
      subtitle: "通往 Pod 网络的隧道",
      body: "kubectl port-forward pod/web-…-x2kqp 8080:8080 在你的电脑上监听 8080 端口。每个接入的连接都对应一对通道，分别传输数据和错误。路径和 exec 一样，先通过 WebSocket 到 API Server，再通过 SPDY 到 kubelet，由 CRI PortForward 调用返回流式连接的 URL。最后，containerd 进入 Pod 的网络命名空间，在里面连接 127.0.0.1:8080。应用看到的是来自自身 localhost 的连接。数据没有经过 Pod 之间的网络，因此这条路径不经 Service、kube-proxy 规则或 NetworkPolicy。",
      facts: [
        ["你的电脑", "kubectl 监听 127.0.0.1:8080"],
        ["RBAC 权限", "对 pods/portforward 执行 create"],
        ["Pod 内部", "containerd 在 Pod 的网络命名空间中连接 127.0.0.1:8080"],
        ["不经过", "Services · kube-proxy · NetworkPolicy"],
      ],
      view: "streams",
      focus: ["sx.api", "sx.kubelet", "sx.cri", "sx.web"],
      events: [
        ev({
          id: "ks14", at: 120 * S, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "打开隧道", path: ["sx.api", "sx.kubelet"],
          says: "kubectl 请求打开端口转发数据流。API Server 和 kubelet 按与 exec 相同的方式建立连接。",
          info: `kubectl port-forward pod/${POD} 8080:8080  →  …/pods/${POD}/portforward · Upgrade: websocket`,
          decoded: [
            sec("传输路径", [["kubectl ↔ API Server", "WebSocket · 在其中封装 SPDY 流"], ["API Server ↔ kubelet", "SPDY"], ["kubelet → containerd", "CRI PortForward · pod_sandbox_id、端口 8080 → 流式连接 URL", true]]),
            sec("在你的电脑上", [["监听地址", "127.0.0.1:8080 和 [::1]:8080"], ["单条流", "每接收到一个连接就建立一条流"]]),
          ],
        }),
        ev({
          id: "ks15", at: 125 * S, src: "curl", dst: "web", layer: "net", size: "0.2 KB", title: "通过隧道请求", path: ["sx.kubelet", "sx.web"],
          says: "你运行 curl localhost:8080。请求穿过隧道，containerd 从 Pod 内部连接应用。",
          info: "GET /healthz · 数据通道，端口 8080",
          frame: [layer("TLS", "发往 API Server", 22), layer("WebSocket", "二进制帧", 6), layer("SPDY", "数据流 · 端口 8080", 8), layer("HTTP", "GET /healthz", 78, true)],
          decoded: [
            sec("在 Pod 内", [["containerd", "进入 Pod 的网络命名空间"], ["建立连接", "127.0.0.1:8080", true], ["应用看到的内容", "来自 127.0.0.1 的连接"]]),
            sec("未参与的组件", [["Service web", "–"], ["kube-proxy · iptables", "–"], ["NetworkPolicy", "– · 数据全程不经过 eth0"]]),
          ],
        }),
        ev({
          id: "ks16", at: 125 * S + 12, src: "web", dst: "curl", layer: "net", size: "0.2 KB", title: "收到回复", path: ["sx.web", "sx.kubelet"],
          says: "应用发出响应，回复沿隧道回到电脑上的 curl。",
          info: "HTTP/1.1 200 OK · ok",
          decoded: [sec("用途", [["适用范围", "临时查看某个 Pod、连接数据库控制台或访问调试端点"], ["不适用于", "承载实际业务流量 · 所有数据都经过 API Server，Pod 退出时隧道也会断开", true], ["port-forward svc/web", "只从 Service 后面选一次 Pod，之后一直连它"]])],
        }),
      ],
    },
    {
      title: "镜像里没有 shell",
      subtitle: "使用临时容器",
      body: "很多镜像有意不带 shell。这时 exec 还没启动进程就会失败，因为 containerd 在镜像中找不到 sh。kubectl debug 可以自带工具，通过专门的子资源给运行中的 Pod 添加一个临时容器，使用包含 shell 的镜像。加上 --target 可以让它共享 web 容器的进程命名空间，运行 ps 就能看到应用。kubelet 像启动其他容器一样启动它，kubectl 再通过同类数据流接入。临时容器不能从 Pod 规约中单独删除，这条记录会一直保留到 Pod 被替换。",
      facts: [
        ["exec 失败", 'exec: "sh": executable file not found in $PATH'],
        ["改用", `kubectl debug -it ${POD} --image=busybox:1.37 --target=web`],
        ["RBAC 权限", "对 pods/ephemeralcontainers 执行 patch"],
        ["保留时间", "留在 Pod 规约中，直到 Pod 被替换"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      events: [
        ev({
          id: "ks17", at: 300 * S, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "镜像里找不到 sh", path: ["you", "api"],
          says: "新版本改用 distroless 镜像后，同一条 exec 命令立即失败。",
          info: `kubectl exec -it ${POD} -- sh → 通道 3：exec failed`,
          decoded: [sec("错误", [["来自 containerd", 'exec: "sh": executable file not found in $PATH', true], ["kubectl", "打印错误并以非零退出码结束"], ["镜像", "gcr.io/distroless/nodejs22-debian12 · 没有 shell 和包管理器"]])],
        }),
        ev({
          id: "ks18", at: 310 * S, src: "kubectl", dst: API, layer: "api", size: "1.1 KB", title: "添加临时容器", path: ["you", "api"],
          says: "kubectl debug 给运行中的 Pod 添加一个自带 shell 的容器。",
          info: `PATCH /api/v1/namespaces/default/pods/${POD}/ephemeralcontainers`,
          decoded: [sec("spec.ephemeralContainers", [["name", "debugger-7k2xq"], ["image", "busybox:1.37"], ["targetContainerName", "web · 共享它的进程命名空间", true], ["未配置", "端口、探针和资源 · 这只是个临时容器"]])],
        }),
        ev({
          id: "ks19", at: 312 * S, src: API, dst: KUBELET, layer: "control", size: "3.4 KB", title: "kubelet 启动临时容器", path: ["api", "node2"],
          says: "node-2 上的 kubelet 在 Pod 规约中发现新容器，启动它，随后 kubectl 接入。",
          info: `WATCH MODIFIED Pod ${POD} · 随后 POST …/attach`,
          decoded: [
            sec("在 node-2 上", [["拉取的镜像", "busybox:1.37"], ["启动位置", "Pod 沙箱中，与 web 并排运行"], ["ps", "既能看到自己的进程，也能看到 web 的 node 进程", true]]),
            sec("接下来", [["attach", "使用和 exec 一样的流，连接新容器的 stdin 和 stdout"], ["退出后", "容器停止，仍保留在 spec 中"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "日志请求到首批日志返回", layer: "api", start: 0, duration: 8 },
    { value: "t2", label: "exec 从连接升级到 shell 启动", layer: "node", start: 60 * S, duration: 30 },
    { value: "t3", label: "端口转发的一次请求和响应", layer: "net", start: 125 * S, duration: 12 },
  ],
  timingNote: "时间取自一次示例运行，API Server 和 node-2 在同一数据中心。exec 和端口转发的每个字节都要多经过两跳，距离远时会感觉比直连慢。",
  summary: {
    title: "三个命令，一条共同路径",
    body: "kubectl logs、exec 和 port-forward 都先从你的电脑到 API Server，再由 API Server 联系 Pod 所在 Node 的 kubelet。日志是 kubelet 从本机磁盘读取的文件，所以会随 Node 一起消失。exec 和端口转发则由 API Server 中转数据流，再由容器运行时带进 Pod。前者在容器已有的命名空间中启动新进程，后者从 Pod 自己的 localhost 建立连接。三个命令各自需要不同的 Pod 子资源权限，尤其要慎重授予 exec，它能以应用身份执行命令。",
    facts: [
      ["路径", "kubectl → API Server → kubelet :10250 → containerd"],
      ["日志", "pods/log · 在 Node 磁盘上 · 随 Node 消失"],
      ["执行命令", "pods/exec · 容器内的新进程"],
      ["下一课", "挂载存储卷"],
    ],
  },
}
