import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const POD = "web-…-x2kqp"
const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const RUNTIME = "runc"
const SNAP = "snapshotter"
const SCOPE = "kubepods-burstable-pod5a91f2….slice/cri-containerd-9c2f7a….scope"

export const startingAContainer: Lesson = {
  id: "starting-a-container",
  lang: "zh-CN",
  title: "启动一个容器",
  subtitle: "Linux namespace 与 cgroups",
  category: "node",
  seo: {
    title: "容器如何启动，命名空间和 cgroups 做了什么",
    description: "从 node-2 上一个 web 容器的启动过程，看 Linux 进程如何获得隔离的命名空间、分层的根文件系统和 cgroup 资源限制。",
  },
  actors: ["cp", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd", [SNAP]: "containerd",
    [RUNTIME]: "runc", [POD]: "Pod x2kqp",
  },
  overview: {
    body: "容器究竟是什么？它是一个拥有独立命名空间、受 cgroup 限制的进程。我们进入 node-2 的操作系统，回放一个 web 容器的启动过程。几个镜像层合成一棵目录树，clone() 带上一组选项，cgroup 里写入两份限制值。整个过程无需启动虚拟机。",
    facts: [
      ["容器", "web · registry.example.com/shop/web:1.4.2"],
      ["运行时", "containerd → runc (OCI)"],
      ["隔离方式", "命名空间和 cgroups v2 · 共享同一个内核"],
      ["启动到运行", "约 90 ms（镜像已在磁盘上）"],
    ],
  },
  steps: [
    {
      title: "准备 OCI 运行包",
      subtitle: "进程配置和镜像层",
      body: `进入 node-2。kubelet 已经拉好镜像并启动沙箱，现在请 containerd 创建应用容器。containerd 找到镜像对应的 OCI 配置，把各镜像层的摘要列表交给 Snapshotter。最终得到一个 OCI 运行包，包含根文件系统目录 rootfs 和一份准确描述进程如何启动的 config.json。`,
      facts: [
        ["请求", "CreateContainer (CRI gRPC)"],
        ["镜像", "sha256:41d0c8… · 5 层"],
        ["运行包", "rootfs/ + config.json"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "cx1", at: 0, src: KUBELET, dst: CONTAINERD, layer: "node", size: "1.0 KB", title: "创建容器", path: ["n2.kubelet", "n2.containerd"],
          says: "kubelet 请 containerd 在沙箱里创建 web 容器。",
          info: "CreateContainer web · 镜像 1.4.2 · 沙箱 c4d1e8…",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["请求方法", "CreateContainer"], ["沙箱", "c4d1e8…（pause 容器所在的网络命名空间）"], ["image", "…/web:1.4.2 → sha256:41d0c8…"], ["资源限制", "CPU 500m · 内存 256Mi（稍后写入 cgroup）"]])],
        }),
        ev({
          id: "cx2", at: 4, src: CONTAINERD, dst: SNAP, layer: "node", size: " - ", title: "准备快照", path: ["n2.containerd", "n2.containerd"],
          says: "containerd 的 Snapshotter 把镜像的五层合成一棵目录树。",
          info: "Prepare key=c9b2… parent=← 5 层中的第 5 层",
          decoded: [sec("Snapshotter", [["层数", "5 层，都已在拉取时写入磁盘"], ["叠放顺序", "sha256:9a41… → … → sha256:0b7c…", true], ["输出", "合并成一个目录（见下一步）"]])],
          note: "镜像的每一层都不可修改，可以共享。用同一镜像创建两个容器，二者共用五个只读层，各自再有一个私有的可写层。",
        }),
      ],
    },
    {
      title: "根文件系统",
      subtitle: "overlayfs 呈现出一个普通的根目录",
      body: "合并后的目录是一个 overlayfs 挂载点。五个镜像层依次叠放，作为只读下层，上面再加一个空的可写上层。应用看不到这些细节。在它看来，这就是一个普通的文件系统，里面有 /app/server 和 /etc/hostname。写入 /tmp 的数据落在上层，不会修改镜像。",
      facts: [
        ["下层", "5 个只读层（镜像）"],
        ["上层", "1 个可写层（当前容器）"],
        ["应用看到", "一个普通的根目录 /"],
      ],
      view: "node2",
      focus: ["n2.containerd"],
      events: [
        ev({
          id: "cx3", at: 9, src: SNAP, dst: SNAP, layer: "node", size: " - ", title: "挂载 overlayfs", path: ["n2.containerd", "n2.containerd"],
          says: "所有层挂载成一棵目录树，顶上是一个很小的可写层。",
          info: "mount -t overlay overlay …",
          decoded: [sec("挂载选项", [["lowerdir", "…/l/4FT2K9:…/l/7XB1QD:…（5 层，只读）"], ["upperdir", "…/snapshots/212/fs（可写）", true], ["workdir", "…/snapshots/212/work"], ["应用看到的内容", "/ · 普通文件系统"]])],
          note: "如果容器删除了镜像中原有的文件，overlayfs 可以在上层创建一个名为 whiteout 的特殊字符设备，用它遮住下层的原文件。镜像本身不用改。",
        }),
      ],
    },
    {
      title: "Linux 命名空间",
      subtitle: "clone() 如何改变进程能看到的内容",
      body: `containerd 把运行包交给 OCI 运行时 runc。runc 调用 clone() 时带上一组选项，新进程就看不到宿主机的 PID 树和挂载表了。另有三种命名空间刻意沿用现成的。沙箱的 pause 容器已经持有网络、IPC 和 UTS 命名空间，runc 用 setns() 加入它们。因此同一个 Pod 里的容器共用一块 eth0、一个 localhost 和同一个主机名。`,
      facts: [
        ["新建", "PID、挂载和 cgroup 命名空间"],
        ["加入", "沙箱的网络、IPC、UTS 命名空间"],
        ["主机名", "web-…-x2kqp · 来自沙箱的 UTS"],
      ],
      view: "node2",
      focus: ["n2.containerd", "n2.podA"],
      events: [
        ev({
          id: "cx4", at: 21, src: CONTAINERD, dst: RUNTIME, layer: "node", size: "0.3 KB", title: "runc create", path: ["n2.containerd", "n2.podA"],
          says: "containerd 调用 runc，由 runc 实际创建进程。",
          info: "runc create --bundle /run/containerd/…/c9b2…",
          decoded: [sec("OCI 运行时", [["运行时目录（bundle）", "rootfs/ + config.json"], ["config.json", "来自镜像的 OCI 配置和 Pod 的 spec"], ["下一步", "带命名空间标志的 clone()"]])],
        }),
        ev({
          id: "cx5", at: 27, src: RUNTIME, dst: RUNTIME, layer: "node", size: " - ", title: "调用 clone()", path: ["n2.podA", "n2.podA"],
          says: "新进程有了自己的 PID 树和挂载表，同时加入 Pod 的网络、IPC 和主机名所在的命名空间。",
          info: "clone(CLONE_NEWPID|CLONE_NEWNS|CLONE_NEWCGROUP) + setns(net, ipc, uts)",
          decoded: [sec("命令行参数", [["CLONE_NEWPID", "独立的进程编号 · 应用的 PID 将为 1", true], ["CLONE_NEWNS", "独立挂载表 · 接下来执行 pivot_root"], ["CLONE_NEWCGROUP", "独立的 /sys/fs/cgroup 视图"], ["setns(net)", "pause 的网络命名空间 · eth0 和 localhost", true], ["setns(ipc, uts)", "Pod 内共享内存和主机名"]])],
          note: "共享这些已有的命名空间，正是 Pod 中的容器能协作的关键。因为共用网络，一个容器可以通过 localhost:8080 访问另一个容器。",
        }),
        ev({
          id: "cx6", at: 31, src: RUNTIME, dst: RUNTIME, layer: "node", size: " - ", title: "切换根目录", path: ["n2.podA", "n2.podA"],
          says: "pivot_root 把新挂载表的根切换到 overlayfs，进程就看不到宿主机原来的文件系统了。",
          info: "pivot_root(\"/\") → 卸载旧根目录",
          decoded: [sec("挂载命名空间", [["之前", "根目录是 Node 文件系统"], ["之后", "根目录切换到 OverlayFS 合并目录", true], ["可见内容", "/app、/etc、/dev（由 runc 准备）"]])],
        }),
      ],
    },
    {
      title: "cgroups 资源限制",
      subtitle: "两个文件里的数字",
      body: `配置命名空间的同时，runc 也创建了容器的 cgroup，把 config.json 里的资源限制写入相应文件。memory.max 用字节表示内存上限，cpu.max 指定每个周期可用的 CPU 时间。CPU 请求量则换算成相对权重 cpu.weight。无需额外进程监视文件。内核的调度器和内存管理器每次分配资源时，都会按这些设置执行限制。`,
      facts: [
        ["cgroup", SCOPE],
        ["memory.max", "268435456 (256 Mi)"],
        ["cpu.max", "50000 100000 (500m)"],
      ],
      view: "node2",
      focus: ["n2.containerd"],
      events: [
        ev({
          id: "cx7", at: 34, src: RUNTIME, dst: "kernel", layer: "node", size: " - ", title: "写入限制", path: ["n2.containerd", "n2.containerd"],
          says: "Pod 规约中的两项上限变成了 cgroup 目录中两个文件里的数字。",
          info: `/sys/fs/cgroup/${SCOPE}`,
          decoded: [sec("cgroup v2 文件", [["memory.max", "268435456  ← limits.memory 256Mi", true], ["cpu.max", "50000 100000  ← limits.cpu 500m", true], ["cpu.weight", "20 ← requests.cpu 500m（相对权重）"], ["执行方", "每次计入用量时由内核检查"]])],
          note: "Kubernetes 指定数值，内核负责执行。如果这个 cgroup 的内存用量触及 memory.max 且无法回收足够内存，就可能出现 OOMKilled。后面有一课会详细演示。",
        }),
      ],
    },
    {
      title: "PID 1",
      subtitle: "同一个进程，两个编号",
      body: `现在 runc 通过 exec 启动应用。在自己的 PID 命名空间里，它是第一个进程，编号为 1，容器停止信号通常就发给它。在宿主机上，它是编号为 8412 的普通 /app/server 进程，用 ps 就能看到。两个编号都对，只是观察它的命名空间不同。它与沙箱共享网络命名空间，因此地址为 10.244.2.17 的 eth0 早已配置好。`,
      facts: [
        ["容器内 PID", "1（自己的命名空间）"],
        ["宿主机 PID", "8412（Node 的命名空间）"],
        ["监听地址", "0.0.0.0:8080 · eth0 10.244.2.17"],
      ],
      view: "pod",
      focus: ["p.pause", "p.app", "p.eth0"],
      events: [
        ev({
          id: "cx8", at: 40, src: RUNTIME, dst: POD, layer: "node", size: "0.1 KB", title: "执行应用", path: ["p.pause", "p.app"],
          says: "应用启动了。容器内的 PID 是 1，宿主机上则是普通进程 8412。",
          info: "execve(/app/server --port 8080)",
          decoded: [sec("进程", [["argv", "/app/server --port 8080"], ["容器内 PID", "1", true], ["宿主机 PID", "8412"], ["用户", "10001 (runAsNonRoot)"], ["网络命名空间", "与 pause 共用 · eth0 已就绪"]])],
        }),
        ev({
          id: "cx9", at: 80, src: POD, dst: "eth0 · Pod", layer: "net", size: "0.2 KB", title: "绑定 8080 端口", path: ["p.app", "p.eth0"],
          says: "应用在共享网络中绑定端口。执行 exec 约 40 ms 后，它就能提供服务了。",
          info: "listen(0.0.0.0:8080) · 监听队列长度 128",
          decoded: [sec("套接字", [["绑定", "0.0.0.0:8080"], ["网络接口", "eth0 · 10.244.2.17（CNI 在创建沙箱时分配）"], ["localhost", "与本 Pod 内的所有 Sidecar 共享"]])],
          note: "pause 持有网络命名空间，自己几乎不使用网络。它一直休眠，保留 eth0，这样即使应用容器重启，Pod 的 IP 也能保持不变。",
        }),
      ],
    },
    {
      title: "共享内核",
      subtitle: "容器隔离的边界",
      body: "这个 Node 上的所有容器都运行在同一个内核上。命名空间限制进程能看到什么，cgroup 限制能用多少资源。还有两种机制限制进程可以要求内核做什么。一是 Linux 权能，本例移除了 CAP_SYS_ADMIN、CAP_NET_ADMIN 等。二是 seccomp 系统调用过滤器。Linux 有三百多种系统调用，RuntimeDefault 配置会禁用其中数十种。这个 Pod 在 securityContext 中显式启用了它，未配置默认过滤的集群可能会让容器以 Unconfined 方式运行。PID 1 退出时，容器随之结束，内核清理其余进程。",
      facts: [
        ["共享", "一个内核 · 一个 Scheduler"],
        ["权能", "已移除 SYS_ADMIN、NET_ADMIN 等"],
        ["seccomp", "RuntimeDefault · 禁用数十种系统调用"],
        ["退出", "PID 1 退出 → 容器结束"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd", "n2.podA"],
      events: [
        ev({
          id: "cx10", at: 95, src: RUNTIME, dst: POD, layer: "node", size: " - ", title: "应用还拥有哪些权限", path: ["n2.containerd", "n2.podA"],
          says: "执行 execve 前，runc 已经移除部分权能并加载系统调用过滤器。这里看到的是应用最终保留的权限。",
          info: "cap_drop: ALL · cap_add: NET_BIND_SERVICE · seccomp RuntimeDefault",
          decoded: [sec("安全上下文", [["capabilities", "SYS_ADMIN ✗ · NET_ADMIN ✗ · NET_BIND_SERVICE ✓", true], ["seccomp", "RuntimeDefault 配置（允许列表）"], ["noNewPrivs", "true"]])],
        }),
        ev({
          id: "cx11", at: 120, src: KUBELET, dst: API, layer: "api", size: "1.8 KB", title: "进入 Running", path: ["n2.kubelet", "n2.api"],
          says: "kubelet 报告容器已处于 Running 状态。还要等就绪探针通过，才会变成 Ready。",
          info: `PATCH …/pods/${POD}/status  web state=Running`,
          decoded: [sec("状态补丁", [["containerStatuses[web].state", "running（startedAt 10:24:07）", true], ["ready", "false · 探测尚未通过"], ["restartCount", "0"]])],
          note: "即使像本例这样启动很快，容器也要通过就绪探针才开始接收服务流量。运行和就绪是两个独立的状态。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "CreateContainer → 运行包", layer: "node", start: 0, duration: 9 },
    { value: "t2", label: "挂载 overlayfs", layer: "node", start: 9, duration: 12 },
    { value: "t3", label: "runc 执行 clone 和 pivot_root", layer: "node", start: 21, duration: 13 },
    { value: "t4", label: "写入 cgroup 限制", layer: "node", start: 34, duration: 6 },
    { value: "t5", label: "执行应用 → 监听 :8080", layer: "node", start: 40, duration: 50 },
    { value: "t6", label: "状态上报 API", layer: "api", start: 95, duration: 25 },
  ],
  summary: {
    title: "容器里的进程",
    body: "把容器启动起来只需几项开销很小的操作。overlayfs 把多层共享文件呈现为根目录，clone() 配合命名空间让进程看不到宿主机的进程树和挂载表，两个 cgroup 文件让内核执行资源限制。耗时的大头是拉镜像。镜像就绪后，这里只花了 90 ms 就把进程启动了。",
    facts: [
      ["实际执行", "clone()、pivot_root、execve · 无需虚拟机"],
      ["耗时", "约 90 ms，镜像已在本机"],
      ["下一课", "拉取镜像"],
    ],
  },
}
