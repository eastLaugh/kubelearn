import type { Lesson, PodLayout, ResourcePatch } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const POD = "web-…-x2kqp"
const KERNEL = "kernel · node-2"
const PROBE = "eBPF probe"
const RING = "ring buffer"
const LIBS = "falco · libs"
const META = "falco · container plugin"
const RULES = "falco · rules"
const OUT = "falco · outputs"
const SIDEKICK = "falcosidekick"
const SLACK = "Slack"
const TALON = "Falco Talon"

const SHELL_RULE = "Terminal shell in container"
const DROP_RULE = "Drop and execute new binary in container"
const CID = "9c2f7a41d0e8"

/** node-1 also gets Falcosidekick; Falco's own Pod is the last grey one on each node */
const WATCHED: PodLayout = { node1: ["other", "v1", "other", "other"], node2: ["other", "v1", "v1", "other"] }
const DS: ResourcePatch = { "falco-ds": { kind: "daemonset", name: "DaemonSet falco", sub: "2/2 就绪", state: "active" } }

export const falcoAlerts: Lesson = {
  id: "falco-alerts",
  lang: "zh-CN",
  title: "用 Falco 发现运行时异常",
  subtitle: "监听内核事件",
  category: "security",
  seo: {
    title: "Falco 如何发出 Kubernetes 运行时告警",
    description: "跟着两次异常事件，看 Falco 如何通过内核中的 eBPF 探针收集事件、匹配规则，由 Falcosidekick 转发告警并让 Talon 响应。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you", helm: "you",
    [API]: "control plane", "kube-controller-manager": "control plane",
    [KUBELET]: "kubelet", [CONTAINERD]: "kubelet",
    [POD]: "web Pod",
    [KERNEL]: "kernel", [PROBE]: "kernel", [RING]: "kernel",
    [LIBS]: "Falco", [META]: "Falco", [RULES]: "Falco", [OUT]: "Falco",
    [SIDEKICK]: "Falcosidekick", [TALON]: "Talon",
  },
  overview: {
    body: "RBAC、准入检查和 NetworkPolicy 决定哪些操作可以发生，却看不到容器启动后程序具体做了什么。Falco 负责观察这个阶段。它在每个 Node 上监听 Linux 内核事件，用规则逐条检查，匹配时发出告警。我们跟着两次告警从内核走到接收者。第一次有人在 web Pod 中打开了 shell，第二次运行了一个镜像里原本没有的程序。",
    facts: [
      ["运行方式", "DaemonSet · 每个 Node 一个 Pod"],
      ["监听方式", "Node 内核中的 eBPF 探针"],
      ["会主动阻止吗", "不会 · 负责检测和报告"],
      ["版本", "Falco 0.45 · Helm chart 9.2"],
    ],
  },
  steps: [
    {
      title: "每个 Node 一个 Pod",
      subtitle: "每台机器都有自己的内核",
      body: "同一 Node 上的所有容器共享一个内核。要监听这个内核，就得在该 Node 上运行探针。因此 Falco 使用 DaemonSet，每个 Node 一个 Pod，新 Node 加入时也会自动添加。你的应用 Pod 无需做任何改动。Helm Chart 还可以安装两个辅助组件，Falcosidekick 负责转发告警，Talon 可以根据告警采取行动。二者都是可选的普通 Deployment。",
      facts: [
        ["安装", "helm install falco falcosecurity/falco -n falco"],
        ["Falco", "DaemonSet · 2 个 Node，2 个 Pod"],
        ["辅助组件", "Falcosidekick · Falco Talon"],
        ["应用 Pod", "保持原样 · 不加 Sidecar，无需重启"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2"],
      events: [
        ev({
          id: "fa1", at: 0, src: "helm", dst: API, layer: "api", size: "18 KB", title: "安装 Falco", path: ["you", "api"],
          says: "你通过 Helm Chart 安装 Falco，同时启用 Falcosidekick 和 Talon。",
          info: "helm install falco … --set falcosidekick.enabled=true",
          res: { "falco-ds": { kind: "daemonset", name: "DaemonSet falco", sub: "0/2 就绪", state: "creating" } },
          decoded: [
            sec("在 falco Namespace 中创建的资源", [["DaemonSet", "falco · 镜像 falcosecurity/falco:0.45.2", true], ["Deployment · 转发告警", "falco-falcosidekick · Service :2801"], ["Deployment · 响应告警", "falco-talon · :2803 (responseActions.enabled)"], ["ConfigMap", "falco.yaml · 自定义规则"]]),
            sec("容忍度", [["Control Plane 污点", "已容忍此污点，因此也能监控 Control Plane Node"]]),
          ],
        }),
        ev({
          id: "fa2", at: 250, src: API, dst: KUBELET, layer: "control", size: "4.2 KB", title: "为 node-2 创建 Pod", path: ["api", "node2"],
          says: "DaemonSet Controller 给每个 Node 创建了一个 Pod。node-2 上的 kubelet 发现分配给自己的那个。",
          info: "WATCH ADDED Pod falco-x9k2v · nodeName=node-2",
          pods: { node1: ["other", "v1", "starting", "other"], node2: ["other", "v1", "v1", "starting"] },
          decoded: [
            sec("Pod 的 spec", [["securityContext.privileged", "true", true], ["hostPath · 进程信息", "/proc → /host/proc · Node 上的进程"], ["hostPath · 运行时", "容器运行时的套接字"], ["Init Container", "falcoctl 获取规则 · falco-driver-loader 选择驱动"]]),
          ],
          note: "即便是安全工具，以特权模式运行也会获得很大的权限。Chart 的 driver.modernEbpf.leastPrivileged 选项可以改为只授予 CAP_BPF、CAP_PERFMON 等少数必要权能。",
        }),
        ev({
          id: "fa3", at: 20800, src: KUBELET, dst: API, layer: "api", size: "1.4 KB", title: "Falco 启动", path: ["node2", "api"],
          says: "两个 Falco Pod 都已运行。上报 Ready 之前，还有一些准备工作。",
          info: "PATCH …/pods/falco-x9k2v/status  phase=Running",
          pods: WATCHED, res: { "falco-ds": { kind: "daemonset", name: "DaemonSet falco", sub: "0/2 就绪", state: "active" } },
          decoded: [
            sec("运行情况", [["DaemonSet", "期望 2 个，当前就绪 0 个", true], ["就绪探测", "GET :8765/healthz"], ["node-1", "falco-b4n7q"], ["node-2", "falco-x9k2v"]]),
          ],
        }),
      ],
    },
    {
      title: "挂接内核探针",
      subtitle: "Falco 启动时做什么",
      body: "进入 node-2。就绪之前，Falco 要做三件事。先加载规则，确定需要监听哪些内核事件。然后加载 eBPF 程序，挂到内核提供的跟踪点（tracepoint）上。最后摸清 Node 上已经在运行什么，从 /proc 读取进程信息，从 containerd 获取容器列表。只有把事件对应到具体进程和容器，它才知道是谁做了什么。",
      facts: [
        ["规则", "falco_rules.yaml · 25 条稳定规则"],
        ["探针", "现代 eBPF 驱动 · 无需构建内核模块"],
        ["环境要求", "大多数发行版需 Linux 5.8 以上并支持 BTF"],
        ["监听范围", "仅监听规则和维护内部状态所需的事件"],
      ],
      view: "falco",
      focus: ["f.containerd", "f.sys", "f.probe", "f.ring", "f.libs", "f.meta", "f.rules"],
      events: [
        ev({
          id: "fa4", at: 21000, src: RULES, dst: RULES, layer: "control", size: "64 KB", title: "加载规则", path: ["f.rules", "f.rules"],
          says: "Falco 编译规则，确定它们依赖哪些内核事件。",
          info: "/etc/falco/falco_rules.yaml · 25 条规则",
          decoded: [
            sec("按加载顺序列出的规则文件", [["1", "/etc/falco/falco_rules.yaml · 默认规则"], ["2", "/etc/falco/falco_rules.local.yaml"], ["3", "/etc/falco/rules.d/ · 来自 ConfigMap 的自定义规则"]]),
            sec("所需事件", [["规则所需", "execve, connect, openat, ptrace…"], ["维护状态所需", "clone, close, setuid…", true], ["未采集的事件", "read、write 等调用过于频繁，采集成本太高"]]),
          ],
          note: "默认规则文件只包含标记为 maturity_stable 的规则。标为 incubating 和 sandbox 的其他规则单独发布，可以按需添加。",
        }),
        ev({
          id: "fa5", at: 21040, src: LIBS, dst: KERNEL, layer: "node", size: " - ", title: "挂接探针", path: ["f.probe", "f.sys"],
          says: "Falco 加载 eBPF 程序，每当相应跟踪点触发，内核就会执行这些程序。",
          info: "bpf() · 挂载到 sys_exit、sched_process_exec 等",
          decoded: [
            sec("挂载到", [["sys_exit", "系统调用返回"], ["sched_process_exec", "进程开始执行一个新程序", true], ["sched_process_fork · exit", "进程创建或退出"]]),
            sec("安全措施", [["验证器", "内核在每个程序运行前进行检查"], ["允许的操作", "读取和复制"], ["禁止的操作", "无限循环、访问无效内存"]]),
          ],
          note: "Chart 的 driver 默认设为 auto。内核支持时使用现代 eBPF 探针，不支持时则回退到构建内核模块的方式。",
        }),
        ev({
          id: "fa6", at: 21090, src: META, dst: CONTAINERD, layer: "node", size: "6 KB", title: "列出容器", path: ["f.meta", "f.containerd"],
          says: "Falco 询问 containerd，当前运行着哪些容器，它们分别属于哪个 Pod。",
          info: "/run/containerd/containerd.sock · 列出并订阅",
          decoded: [
            sec("缓存条目", [["container.id", CID, true], ["container.name", "web"], ["container.image", "registry.example.com/shop/web:1.4.2"], ["k8s.pod.name", POD], ["k8s.ns.name", "default"]]),
            sec("从此以后", [["新容器", "创建时由 containerd 报告"]]),
          ],
        }),
        ev({
          id: "fa7", at: 21120, src: LIBS, dst: LIBS, layer: "node", size: "180 KB", title: "建立进程表", path: ["f.libs", "f.libs"],
          says: "Falco 将 Node 上已有的进程记入表中。准备工作完成，它开始持续监听。",
          info: "/host/proc · 214 个进程",
          decoded: [
            sec("进程表", [["PID 48211", "web 应用 · 父进程为 containerd-shim"], ["对应的 cgroup", `…/cri-containerd-${CID.slice(0, 6)}….scope`, true], ["更新方式", "fork、exec 和 exit 事件"]]),
          ],
        }),
      ],
    },
    {
      title: "有人打开 shell",
      subtitle: "获准的操作也值得关注",
      body: "假设你的 kubeconfig 被复制，其他人用它对一个 web Pod 运行 kubectl exec。API Server 验证证书，检查 RBAC，确认这个用户拥有 exec 权限，就把连接转给 kubelet。已有的各项检查都正常工作，也都允许了请求。此后 API Server 只在键盘和进程之间转发字节。在 shell 内敲入的命令不会逐条变成 API 请求，因此这些准入规则也看不到它们。",
      facts: [
        ["命令", `kubectl exec -it ${POD} -- sh`],
        ["身份认证", "你的证书 · 有效"],
        ["RBAC", "create pods/exec · 允许"],
        ["键盘输入", "对 API Server 而言只是一条字节流"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      pods: WATCHED, res: DS,
      events: [
        ev({
          id: "fa8", at: 600000, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "kubectl exec", path: ["you", "api"],
          says: "有人使用你的凭据，通过 kubectl 请求在 web Pod 里启动 shell。",
          info: `GET …/pods/${POD}/exec?command=sh&stdin=true&tty=true`,
          decoded: [
            sec("请求", [["Upgrade", "websocket"], ["command", "sh"], ["tty", "true", true], ["用户", "kubernetes-admin · 来自你的 kubeconfig"]]),
            sec("检查项", [["身份认证", "客户端证书 ✓"], ["RBAC", "create pods/exec ✓"], ["准入", "没有准入组件拒绝请求"]]),
          ],
          note: "启用 API Server 审计日志后，可以从记录中查到这个请求和用户名。Falco 也可以通过 k8saudit 插件读取审计日志。仅靠内核事件，只能知道容器内的用户。",
        }),
        ev({
          id: "fa9", at: 600030, src: API, dst: KUBELET, layer: "api", size: "0.5 KB", title: "转到 kubelet", path: ["api", "node2"],
          says: "API Server 把数据流接到 node-2 上的 kubelet，kubelet 让容器运行时在容器里启动 shell。",
          info: "POST https://10.0.1.12:10250/exec/default/…/web → CRI Exec",
          decoded: [
            sec("在 Node 上", [["kubelet → containerd", "Exec · 容器 web · tty=true"], ["containerd-shim → runc", "加入容器的命名空间"], ["接下来", "execve(\"/bin/sh\")", true]]),
          ],
        }),
      ],
    },
    {
      title: "内核通知 Falco",
      subtitle: "从 execve 到环形缓冲区",
      body: "为了启动 shell，容器中的一个进程调用 execve，内核将它执行的程序替换成 /bin/sh。就在这一刻，sched_process_exec 跟踪点触发，Falco 的探针随即在内核中运行。它把需要的信息复制到与 Falco 共享的环形缓冲区中，包括参数、用户、终端、cgroup，以及可执行文件来自哪里。随后 shell 照常运行。Falco 只观察和报告，程序无需等待它作出放行决定。",
      facts: [
        ["跟踪点", "sched_process_exec"],
        ["复制内容", "约 30 个字段"],
        ["缓冲区", "每个 8 MB · 每 2 个 CPU 一个"],
        ["shell 状态", "已经运行"],
      ],
      view: "falco",
      focus: ["f.web", "f.sys", "f.probe", "f.ring"],
      events: [
        ev({
          id: "fa10", at: 600090, src: POD, dst: KERNEL, layer: "node", size: " - ", title: "执行 execve", path: ["f.web", "f.sys"],
          says: "容器中的进程开始执行 sh。这个操作由内核完成，因此内核能观察到它。",
          info: "execve(\"/bin/sh\", [\"sh\"]) = 0",
          decoded: [
            sec("系统调用", [["name", "execve · 在 x86-64 上的系统调用号为 59"], ["文件", "/bin/sh → /bin/busybox"], ["结果", "0 · 新程序已就位", true]]),
          ],
        }),
        ev({
          id: "fa11", at: 600090.01, src: KERNEL, dst: PROBE, layer: "node", size: " - ", title: "触发探针", path: ["f.sys", "f.probe"],
          says: "跟踪点触发，内核运行 Falco 探针，读取新程序的进程信息。",
          info: "tp_btf/sched_process_exec · pid 51877",
          decoded: [
            sec("从内核读取的内容", [["command", "sh"], ["父进程 PID", "48190"], ["uid", "0"], ["tty", "34816 · /dev/pts/0", true], ["cgroup", `…/cri-containerd-${CID.slice(0, 6)}….scope`, true], ["标志位", "EXE_WRITABLE | EXE_LOWER_LAYER"]]),
          ],
          note: "EXE_LOWER_LAYER 表示文件来自镜像的只读层。EXE_UPPER_LAYER 则表示文件位于容器的可写上层，通常是在容器创建后写入的。稍后这个区别就会派上用场。",
        }),
        ev({
          id: "fa12", at: 600090.02, src: PROBE, dst: RING, layer: "node", size: "1.1 KB", title: "写入缓冲区", path: ["f.probe", "f.ring"],
          says: "探针向环形缓冲区写入一条事件，本次执行结束。",
          info: "bpf_ringbuf_output · execve 事件",
          decoded: [
            sec("环形缓冲区", [["大小", "8 MB (buf_size_preset 4)"], ["共享它的 CPU", "2 (cpus_for_each_buffer)"], ["缓冲区满时", "事件被丢弃，并记入计数器", true]]),
          ],
        }),
      ],
    },
    {
      title: "是哪个 Pod",
      subtitle: "从编号找到名称",
      body: "内核并不了解 Pod。Falco 从缓冲区读到的是进程 ID、一些数字和一条 cgroup 路径。它的程序库解码事件，更新进程表，从表里找到父进程名称。接着从 cgroup 路径提取容器 ID，容器插件再用这个 ID 查询之前从 containerd 获取的列表。现在这条事件有了镜像、Pod 名和 Namespace，规则就能按名字匹配。",
      facts: [
        ["内核提供", "PID, uid, tty, cgroup"],
        ["进程表补充", "父进程及其祖先进程"],
        ["containerd 补充", "镜像 · Pod · Namespace"],
        ["逐条事件需要查询谁", "无需额外请求 · 信息已在内存中"],
      ],
      view: "falco",
      focus: ["f.containerd", "f.ring", "f.libs", "f.meta"],
      events: [
        ev({
          id: "fa13", at: 600090.4, src: RING, dst: LIBS, layer: "node", size: "1.1 KB", title: "读取并解码", path: ["f.ring", "f.libs"],
          says: "Falco 读取事件，把字节解码成规则可以使用的字段。",
          info: "evt.type=execve proc.name=sh proc.pname=containerd-shim",
          decoded: [
            sec("字段", [["evt.type", "execve"], ["proc.name", "sh"], ["proc.exepath", "/bin/busybox"], ["proc.pname", "containerd-shim · 来自进程表", true], ["proc.tty", "34816"], ["user.name", "root"]]),
          ],
          note: "父进程是个重要线索。若 shell 由应用启动，父进程通常就是应用。本例的 shell 则是由外部的容器运行时启动的。",
        }),
        ev({
          id: "fa14", at: 600090.5, src: LIBS, dst: META, layer: "node", size: " - ", title: "确定 Pod 名称", path: ["f.libs", "f.meta"],
          says: "根据 cgroup 路径中的容器 ID 找到了缓存记录，对应的是名称以 x2kqp 结尾的 Pod 中的 web 容器。",
          info: `container.id=${CID} → ${POD}`,
          decoded: [
            sec("查询结果", [["container.id", CID], ["container.name", "web"], ["container.image.tag", "1.4.2"], ["k8s.pod.name", POD, true], ["k8s.ns.name", "default", true]]),
          ],
          note: "这些名称来自容器运行时。若还需要所属 Deployment 或 Namespace 标签等信息，可以使用可选的 k8smeta 插件。",
        }),
      ],
    },
    {
      title: "命中检测规则",
      subtitle: "用文本写出判断条件",
      body: "每条规则包含一个条件、一段输出消息和一个优先级。条件根据事件字段得出真或假。默认规则 Terminal shell in container 对这个事件检查六项条件，本次全部成立。默认配置只采用第一条匹配的规则。它的优先级只是 Notice，因为日常运维也经常有充分的理由使用 kubectl exec。",
      facts: [
        ["规则", SHELL_RULE],
        ["优先级", "Notice"],
        ["rule_matching", "first · 每个事件最多一条告警"],
        ["标签", "mitre_execution · T1059"],
      ],
      view: "falco",
      focus: ["f.libs", "f.rules"],
      events: [
        ev({
          id: "fa15", at: 600090.6, src: LIBS, dst: RULES, layer: "control", size: " - ", title: "六项条件", path: ["f.libs", "f.rules"],
          says: "逐项检查事件是否符合规则，六项条件全部成立。",
          info: `${SHELL_RULE} · 6 项条件全部满足`,
          decoded: [
            sec("状况", [["spawned_process", "evt.type in (execve, execveat) ✓"], ["容器", "container.id != host ✓"], ["shell_procs", "sh 在 shell_binaries 列表中 ✓"], ["proc.tty != 0", "已连接终端 ✓"], ["container_entrypoint", "父进程为 containerd-shim ✓"], ["not user_expected_terminal_…", "未设置例外条件 ✓"]]),
          ],
          note: "条件里的部分名称是宏，也就是可供多条规则复用的条件片段。许多默认规则都使用 spawned_process 和 container。",
        }),
        ev({
          id: "fa16", at: 600090.7, src: RULES, dst: OUT, layer: "drop", size: "0.9 KB", title: "产生告警", path: ["f.rules", "f.out"],
          says: "规则命中。Falco 把事件信息填入规则的消息模板，将告警放进队列。",
          info: `Notice · ${SHELL_RULE}`,
          decoded: [
            sec("告警", [["规则", SHELL_RULE], ["优先级", "Notice", true], ["输出", "A shell was spawned in a container with an attached terminal | user=root process=sh parent=containerd-shim …"]]),
            sec("每条告警都会附加的信息", [["container_name", "web"], ["k8s_pod_name", POD], ["k8s_ns_name", "default"]]),
          ],
        }),
      ],
    },
    {
      title: "告警离开 Node",
      subtitle: "先输出，再由转发器分发",
      body: "Falco 把告警写到标准输出，日志采集器可以像采集其他 Pod 的日志一样读到它。同时，Falco 把 JSON 格式的告警发给 Falcosidekick，汇集各 Node 的告警。Falcosidekick 可以转发到多个目的地，每个目的地都有自己的最低优先级。本例中 Slack 的门槛是 Warning，这次只有 Notice，因此没有打扰值班人员。记录仍会留在日志中，方便以后追查这个 Pod 上的其他事件。",
      facts: [
        ["默认开启", "stdout · syslog"],
        ["HTTP 输出", "POST http://falco-falcosidekick:2801"],
        ["Slack", "minimumpriority: warning"],
        ["本次告警", "Notice · 写入日志，未发往 Slack"],
      ],
      view: "falco",
      focus: ["f.rules", "f.out", "f.sidekick", "f.slack"],
      events: [
        ev({
          id: "fa17", at: 600091, src: OUT, dst: OUT, layer: "control", size: "1.0 KB", title: "写入日志", path: ["f.out", "f.out"],
          says: "告警输出到标准输出，用 kubectl logs 也能看到。",
          info: "kubectl logs -n falco falco-x9k2v",
          decoded: [
            sec("标准输出中的 JSON", [["hostname", "node-2"], ["优先级", "Notice"], ["规则", SHELL_RULE], ["来源", "syscall"], ["tags", "container, maturity_stable, mitre_execution, shell, T1059"]]),
          ],
        }),
        ev({
          id: "fa18", at: 600093, src: OUT, dst: SIDEKICK, layer: "net", size: "1.4 KB", title: "发送给 Falcosidekick", path: ["f.out", "f.sidekick"],
          says: "告警也会发给 Falcosidekick，它接收每个 Node 上的 Falco Pod 发来的消息。",
          info: "POST / HTTP/1.1 · Host falco-falcosidekick:2801",
          decoded: [
            sec("请求体", [["规则", SHELL_RULE], ["output_fields", "proc.name, proc.pname, k8s.pod.name, k8s.ns.name, …", true], ["time", "2026-11-24T18:24:07.114Z"]]),
          ],
          note: "这也是普通的 Pod 间通信，通过服务名找到 ClusterIP，再发出 POST。如果 NetworkPolicy 拦住这条路径，Falco 仍能检测到事件，但告警无法这样转发出去。",
        }),
        ev({
          id: "fa19", at: 600094, src: SIDEKICK, dst: SIDEKICK, layer: "control", size: " - ", title: "低于通知门槛", path: ["f.sidekick", "f.sidekick"],
          says: "Slack 只接收 Warning 及以上的告警。这次是 Notice，转发到此为止。",
          info: "Slack · notice < warning，已跳过",
          decoded: [
            sec("路由", [["slack.minimumpriority", "warning"], ["告警", "notice · 跳过", true], ["顺序", "debug < informational < notice < warning < error < critical < alert < emergency"]]),
          ],
        }),
      ],
    },
    {
      title: "镜像里原本没有的文件",
      subtitle: "打开 shell 之后发生了什么",
      body: "两分钟后，shell 中的用户把一个程序下载到 /tmp 并运行。容器的文件系统可写，而且能够访问互联网，所以这次操作成功了。镜像的只读层是固定的，一个原本不存在的程序得先写入容器的可写层。内核知道文件来自哪一层，探针会把这个信息带给 Falco。正好有条规则专门检查这种情况。",
      facts: [
        ["终端记录", "wget -O /tmp/x … · chmod +x /tmp/x · /tmp/x"],
        ["镜像层", "下层 · 只读"],
        ["/tmp/x", "上层 · 容器启动后写入"],
        ["优先级", "Critical"],
      ],
      view: "falco",
      focus: ["f.web", "f.sys", "f.probe", "f.ring", "f.libs", "f.rules"],
      events: [
        ev({
          id: "fa20", at: 720000, src: POD, dst: KERNEL, layer: "node", size: " - ", title: "运行 /tmp/x", path: ["f.web", "f.sys"],
          says: "下载的程序启动，触发了相同的系统调用和跟踪点。",
          info: "execve(\"/tmp/x\", [\"/tmp/x\"]) = 0",
          decoded: [
            sec("执行命令（exec）", [["父进程", "sh · 前面启动的 shell"], ["tty", "34816"], ["文件", "/tmp/x · 4 秒前写入", true]]),
          ],
          note: "如果 /tmp 位于根文件系统中且未单独挂载可写卷，设置 readOnlyRootFilesystem: true 就能阻止这次写入。先做好预防，再用检测发现仍然发生的异常。",
        }),
        ev({
          id: "fa21", at: 720000.03, src: PROBE, dst: LIBS, layer: "node", size: "1.1 KB", title: "来自可写上层", path: ["f.probe", "f.libs"],
          says: "探针发现程序文件位于容器的可写层。",
          info: "flags=EXE_WRITABLE|EXE_UPPER_LAYER",
          decoded: [
            sec("OverlayFS", [["之前的 sh", "EXE_LOWER_LAYER · 来自镜像"], ["/tmp/x", "EXE_UPPER_LAYER · 不在原始镜像中", true], ["对应字段", "proc.is_exe_upper_layer=true"]]),
          ],
        }),
        ev({
          id: "fa22", at: 720000.5, src: LIBS, dst: RULES, layer: "drop", size: " - ", title: "命中 Critical 规则", path: ["f.libs", "f.rules"],
          says: "这个程序不是 shell，前一条规则没有命中。另一条优先级为 Critical 的规则却匹配了。",
          info: `Critical · ${DROP_RULE}`,
          decoded: [
            sec("状况", [["spawned_process", "✓"], ["容器", "✓"], ["proc.is_exe_upper_layer=true", "✓", true], ["不属于已知镜像或活动", "✓ 例外列表为空"]]),
            sec("告警", [["优先级", "Critical", true], ["输出", "Executing binary not part of base image | process=x proc_exepath=/tmp/x parent=sh …"], ["tags", "mitre_persistence · PCI_DSS_11.5.1"]]),
          ],
          note: "这条规则依赖 overlayfs 的分层信息。对 emptyDir 等单独挂载的卷，需要另外考虑检测覆盖。可以结合 noexec 挂载选项或专用规则补上相应的控制。",
        }),
      ],
    },
    {
      title: "一条告警，两个接收者",
      subtitle: "值班人员和响应程序",
      body: "这次告警沿相同路径发出，优先级超过了所有通知门槛。Falcosidekick 把它发到 Slack，值班人员可以看到 Pod、命令和父进程 shell。它还把告警发给响应引擎 Talon。Talon 自己有一条规则，收到这类告警就终止对应的 Pod。Falco 的职责仍然是发现事件，是否行动以及如何行动由接收方决定。",
      facts: [
        ["Slack", "critical ≥ warning · 已发送"],
        ["Talon 规则", "本次告警 → kubernetes:terminate"],
        ["需要的字段", "k8s.ns.name · k8s.pod.name"],
        ["执行到 Slack 通知", "本例约 0.25 秒"],
      ],
      view: "falco",
      focus: ["f.out", "f.sidekick", "f.slack", "f.talon"],
      events: [
        ev({
          id: "fa23", at: 720003, src: OUT, dst: SIDEKICK, layer: "net", size: "1.6 KB", title: "转发给 Falcosidekick", path: ["f.out", "f.sidekick"],
          says: "这条 Critical 告警沿着第一次告警的路径离开 Node。",
          info: `POST / · rule=${DROP_RULE}`,
          decoded: [
            sec("请求体", [["优先级", "Critical", true], ["output_fields.proc.exepath", "/tmp/x"], ["output_fields.proc.pname", "sh"], ["output_fields.k8s.pod.name", POD], ["output_fields.k8s.ns.name", "default"]]),
          ],
        }),
        ev({
          id: "fa24", at: 720006, src: SIDEKICK, dst: TALON, layer: "net", size: "1.6 KB", title: "发送给 Talon", path: ["f.sidekick", "f.talon"],
          says: "Talon 收到一份告警，匹配的响应动作是终止 Pod。",
          info: "POST http://falco-talon:2803/",
          decoded: [
            sec("Talon 规则", [["match.rules", DROP_RULE, true], ["action", "Terminate Pod"], ["actionner", "kubernetes:terminate"], ["grace_period_seconds", "5"], ["min_healthy_replicas", "33%"]]),
          ],
          note: "自动删除也会丢失部分现场证据，误报时还会损失一个健康 Pod。可以选择较温和的动作，例如用 kubernetes:label 标记 Pod，用 kubernetes:networkpolicy 隔离网络，或先用 kubernetes:log 保存日志。",
        }),
        ev({
          id: "fa25", at: 720240, src: SIDEKICK, dst: SLACK, layer: "net", size: "2.3 KB", title: "发送到 Slack", path: ["f.sidekick", "f.slack"],
          says: "Slack 中出现通知，包含开始排查所需的信息。",
          info: "POST https://hooks.slack.com/services/…",
          decoded: [
            sec("消息", [["规则", DROP_RULE], ["优先级", "Critical", true], ["command", "/tmp/x · 父进程为 sh"], ["Pod", `default/${POD}`], ["hostname", "node-2"]]),
          ],
        }),
      ],
    },
    {
      title: "替换 Pod",
      subtitle: "通过普通的 Kubernetes 操作响应",
      body: "Talon 没有特殊权限通道。它是一个使用 ServiceAccount 的 Pod，绑定的 ClusterRole 允许删除 Pod，因此它像其他客户端一样向 API Server 提交请求。kubelet 停止容器，其中的 shell 和下载的程序也随之结束。ReplicaSet Controller 发现三个副本只剩两个，就用干净的镜像创建一个新 Pod。不过之前泄露的 kubeconfig 仍然有效，这部分需要看到 Slack 告警的值班人员处理。",
      facts: [
        ["请求", `DELETE pods/${POD} · 宽限期 5 秒`],
        ["授权来源", "RBAC · Talon 的 ClusterRole"],
        ["替代 Pod", "web-…-t6n9c · 使用干净镜像"],
        ["还需处理", "撤销访问权限 · 排查其他异常"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2"],
      pods: WATCHED, res: DS,
      events: [
        ev({
          id: "fa26", at: 720300, src: TALON, dst: API, layer: "api", size: "0.4 KB", title: "删除 Pod", path: ["node1", "api"],
          says: "Talon 以自己的 ServiceAccount 身份请求 API Server 删除这个 Pod。",
          info: `DELETE …/pods/${POD}  gracePeriodSeconds=5`,
          decoded: [
            sec("请求", [["用户", "system:serviceaccount:falco:falco-talon"], ["RBAC", "delete pods ✓ · 来自其 ClusterRole", true], ["gracePeriodSeconds", "5"]]),
          ],
        }),
        ev({
          id: "fa27", at: 720340, src: API, dst: KUBELET, layer: "drop", size: "3.8 KB", title: "停止容器", path: ["api", "node2"],
          says: "node-2 上的 kubelet 停止 Pod，其中的所有进程一起结束，包括入侵者启动的进程。",
          info: "WATCH MODIFIED Pod · 已设置 deletionTimestamp",
          pods: { node1: WATCHED.node1, node2: ["other", "terminating", "v1", "other"] },
          decoded: [
            sec("kubelet", [["SIGTERM", "发送给 web 应用"], ["最多 5 秒后", "向所有剩余进程发送 SIGKILL"], ["sh 和 /tmp/x", "随容器一起终止", true], ["可写层", "已删除 · /tmp/x 也随之消失"]]),
          ],
          note: "终止 Pod 无法撤销程序在运行期间做过的事。比如 Pod 令牌可能已经被读取并传出，还需要进一步核查和处置。",
        }),
        ev({
          id: "fa28", at: 720400, src: "kube-controller-manager", dst: API, layer: "control", size: "2.1 KB", title: "补回三个副本", path: ["kcm", "api"],
          says: "ReplicaSet Controller 发现少了一个 Pod，于是创建新副本。",
          info: "POST …/pods  web-…-t6n9c",
          pods: { node1: WATCHED.node1, node2: ["other", "starting", "v1", "other"] },
          decoded: [
            sec("ReplicaSet web", [["期望数量", "3"], ["现有数量", "2 个 · x2kqp 正在终止", true], ["create", "web-…-t6n9c · 调度到 node-2"]]),
          ],
        }),
        ev({
          id: "fa29", at: 724000, src: KUBELET, dst: API, layer: "api", size: "1.2 KB", title: "重新就绪", path: ["node2", "api"],
          says: "新的 Pod 已经就绪，Falco 也已经在观察它。",
          info: "PATCH …/pods/web-…-t6n9c/status  Ready=True",
          pods: WATCHED,
          decoded: [
            sec("替换结果", [["端点", "10.244.2.24:8080，已加入 EndpointSlice"], ["image", "仍是 web:1.4.2 · 如果问题出在应用上，原来的风险依然存在", true]]),
          ],
        }),
      ],
    },
    {
      title: "减少误报，了解盲区",
      subtitle: "让告警值得处理",
      body: "经常误报的规则容易被人忽略，因此运行 Falco 也需要持续调整规则。保留默认文件，在自己的规则文件里覆盖指定的部分。比如这里把专门用于调试的 Namespace 中打开的 shell 视为预期行为。还要了解 Falco 可能漏掉什么。Node 过于繁忙时，环形缓冲区可能写满，事件会丢失，Falco 也会为此发出告警。此外，它只会检查规则关注的事件，内核探针也看不到部署范围外的活动。",
      facts: [
        ["调整手段", "宏 · 列表 · 例外条件"],
        ["自定义文件", "/etc/falco/rules.d/ · Chart 中用 customRules"],
        ["事件丢失", "一秒内超过 10% → 告警"],
        ["其他来源", "k8saudit 等插件"],
      ],
      view: "falco",
      focus: ["f.probe", "f.ring", "f.libs", "f.rules", "f.out"],
      events: [
        ev({
          id: "fa30", at: 3600000, src: RULES, dst: RULES, layer: "control", size: "0.3 KB", title: "加入例外条件", path: ["f.rules", "f.rules"],
          says: "你补上规则预留的宏，说明 debug Namespace 内经批准的 shell 操作属于预期行为。",
          info: "helm upgrade … customRules → rules.d/shells.yaml",
          decoded: [
            sec("shells.yaml", [["macro", "user_expected_terminal_shell_in_container_conditions"], ["状况", "(k8s.ns.name = \"debug\")", true], ["override", "condition: replace"]]),
            sec("产生的变化", [["debug Namespace", "不告警"], ["其他位置", "没有变化"], ["应用后", "DaemonSet 逐个 Node 滚动更新 Pod"]]),
          ],
          note: "例外条件要尽可能具体。如果仅凭镜像名或程序名就整类排除，可能会漏掉其中的异常活动。",
        }),
        ev({
          id: "fa31", at: 3700000, src: PROBE, dst: RING, layer: "drop", size: " - ", title: "缓冲区已满", path: ["f.probe", "f.ring"],
          says: "Node 非常繁忙，探针找不到可用空间，就把这条事件计为丢失，继续处理后续事件。",
          info: "n_drops_buffer += 1",
          decoded: [
            sec("处理方式", [["是否等待腾出空间", "从不等待 · 否则会拖慢 Node 上的每个程序"], ["丢弃并计数", "是", true]]),
            sec("如果持续出现这种情况", [["扩大缓冲区", "buf_size_preset"], ["减少事件", "精简规则集 · base_syscalls"], ["增加 CPU", "Chart 的上限为 1 核 CPU"]]),
          ],
        }),
        ev({
          id: "fa32", at: 3701000, src: RULES, dst: OUT, layer: "drop", size: "0.5 KB", title: "监控告警系统本身", path: ["f.rules", "f.out"],
          says: "上一秒丢失的事件超过十分之一，Falco 发出提醒。",
          info: "Debug · Falco internal: syscall event drop",
          decoded: [
            sec("告警", [["规则", "Falco internal: syscall event drop", true], ["优先级", "Debug"], ["阈值", "0.1 · 10% 的事件"], ["频率上限", "每 30 秒一条"]]),
          ],
          note: "这条告警的优先级只有 Debug。设置了更高门槛的 Falcosidekick 输出不会转发它，因此还应监控 Falco 指标中的事件丢失计数器。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "安装 → 开始监听", layer: "api", start: 0, duration: 21120 },
    { value: "t2", label: "启动 shell → Notice 写入日志", layer: "node", start: 600000, duration: 94 },
    { value: "t3", label: "新程序 → Critical", layer: "drop", start: 720000, duration: 3 },
    { value: "t4", label: "告警发往 Talon 和 Slack", layer: "net", start: 720003, duration: 237 },
    { value: "t5", label: "删除并补建 Pod", layer: "control", start: 720300, duration: 3700 },
  ],
  timingNote: "时间来自一次示例运行。告警送达速度取决于 Node 负载和网络情况。",
  summary: {
    title: "从内核观察应用",
    body: "同一 Node 上的容器共享内核，因此内核中的一个探针就能观察它们，无需给每个容器安装工具。Falco 把事件解析为字段，补上 Pod 名称，再匹配规则。命中后，它发出告警。Falcosidekick 根据配置决定通知谁，值班人员或 Talon 再决定如何响应。打开 shell 的请求通过了 API Server 的所有检查，Falco 仍能发现它，因为启动程序总要经过内核。",
    facts: [
      ["检测路径", "跟踪点 → 探针 → 环形缓冲区 → 规则 → 告警"],
      ["预防措施", "RBAC · 准入检查 · seccomp · 只读根文件系统"],
      ["运行时检测", "Falco"],
      ["课程结束", "全部课程已完成"],
    ],
  },
}
