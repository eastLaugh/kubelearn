import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const NP = "CSI node plugin"
const POD = "web-…-t9c3k"
const PV = "pvc-3f8a91c2…"

export const mountingVolume: Lesson = {
  id: "mounting-volume",
  lang: "zh-CN",
  title: "挂载存储卷",
  subtitle: "CSI 如何挂接和挂载卷",
  category: "node",
  seo: {
    title: "Kubernetes 怎样通过 CSI 挂载存储卷",
    description: "从一份 PersistentVolumeClaim 到容器里的目录，逐步看看 Kubernetes 的 CSI 驱动如何创建卷、挂接设备、暂存并发布存储卷。",
  },
  actors: ["you", "cp", "node1", "node2", "uploads-pvc", "uploads-pv"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "node-2", [CONTAINERD]: "node-2",
    provisioner: "CSI driver", attacher: "CSI driver", [NP]: "CSI driver",
  },
  overview: {
    body: "web 要用 10 Gi 空间保存上传的文件。你在 PVC（PersistentVolumeClaim）里写明容量和 StorageClass，Kubernetes 怎样把这个请求变成容器里能读写的目录？跟着 CSI 驱动，看它怎样创建卷、把卷挂到机器上，再交给 Pod 使用。",
    facts: [
      ["PVC", "uploads · 10Gi · ReadWriteOnce"],
      ["StorageClass", "fast-nvme · WaitForFirstConsumer"],
      ["存储卷", `${PV} · 10 Gi`],
      ["容器内", "/uploads · ext4"],
    ],
  },
  steps: [
    {
      title: "提交 PVC",
      subtitle: "等第一个使用它的 Pod",
      body: "你提交的 PVC 要求 10 Gi 容量，访问模式为 ReadWriteOnce，StorageClass 是 fast-nvme。它配置了 WaitForFirstConsumer，所以 PVC 会保持 Pending，直到使用它的 Pod 开始调度。这样就能避免提前在一个无法运行该 Pod 的可用区创建磁盘。",
      facts: [
        ["PVC", "uploads · Pending"],
        ["绑定模式", "WaitForFirstConsumer"],
        ["等待对象", "需要挂载此卷的 Pod"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "uploads-pvc"],
      events: [
        ev({
          id: "mv1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.4 KB", title: "提交 PVC", path: ["you", "api"],
          says: "kubectl 提交 PVC，请求 fast-nvme 提供 10 Gi 空间。",
          info: "POST …/persistentvolumeclaims  uploads",
          res: { "uploads-pvc": { kind: "pvc", name: "PVC uploads", sub: "10Gi · fast-nvme · Pending", state: "creating" } },
          decoded: [sec("请求体 · PVC", [["metadata.name", "uploads"], ["spec.accessModes", "[ReadWriteOnce]"], ["spec.storageClassName", "fast-nvme"], ["spec.resources.requests.storage", "10Gi"]])],
        }),
        ev({
          id: "mv2", at: 400, src: "pv controller", dst: API, layer: "state", size: "0.3 KB", title: "有意保持 Pending", path: ["kcm", "uploads-pvc"],
          says: "PVC 处于 Pending，等第一个使用它的 Pod 出现。",
          info: "事件 WaitForFirstConsumer · 等待第一个使用者创建后再绑定",
          res: { "uploads-pvc": { kind: "pvc", name: "PVC uploads", sub: "10Gi · 等待 Pod" } },
          decoded: [sec("PV Controller", [["PVC", "uploads · Pending"], ["StorageClass", "fast-nvme · volumeBindingMode WaitForFirstConsumer", true], ["等待原因", "必须在 Pod 将要运行的地方创建磁盘"]])],
          note: "如果 volumeBindingMode 是 Immediate，驱动现在就会选一个可用区创建磁盘，之后 Pod 就得跟着磁盘到那里运行。",
        }),
      ],
    },
    {
      title: "由 Pod 决定位置",
      subtitle: "先选 Node，再制备卷",
      body: `Scheduler 根据 Pod 的资源请求和 fast-nvme 支持的可用区，选中 b 区的 node-2，把选择结果写到 PVC 上。一直监听 PVC 的 csi-provisioner 请 CSI 驱动在 b 区创建一个 10 Gi 的卷，再向 API Server 提交对应的 PV（PersistentVolume）。等 PVC 和 PV 绑定后，Scheduler 才把 Pod 正式绑定到 node-2。`,
      facts: [
        ["Pod", `${POD} · 卷建好前保持 Pending`],
        ["选中", "node-2（拓扑可用区 b）"],
        ["制备者", "csi-provisioner Sidecar → 存储后端"],
        ["PV", `${PV} · 10 Gi · Bound`],
      ],
      view: "cluster",
      focus: ["api", "sched", "uploads-pvc", "uploads-pv", "node1", "node2"],
      pods: { node2: ["other", "v1", "v1", "starting"] },
      events: [
        ev({
          id: "mv3", at: 2000, src: "kube-scheduler", dst: API, layer: "control", size: "0.4 KB", title: "带卷调度", path: ["sched", "uploads-pvc"],
          says: "Scheduler 考虑卷的拓扑约束，选中 node-2，把 Node 信息写入 PVC。",
          info: "PATCH …/persistentvolumeclaims/uploads  selected-node=node-2",
          res: { "uploads-pvc": { kind: "pvc", name: "PVC uploads", sub: "Pending · 选定 node-2" } },
          decoded: [sec("调度时考虑存储卷", [["Pod 的 spec", "卷 uploads → PVC uploads"], ["拓扑", "fast-nvme 覆盖可用区 a 和 b"], ["过滤", "两个 Node 都合适"], ["选择", "node-2", true], ["注解", "volume.kubernetes.io/selected-node: node-2", true]])],
        }),
        ev({
          id: "mv4", at: 2400, src: "provisioner", dst: API, layer: "state", size: "0.5 KB", title: "创建存储卷", path: ["uploads-pvc", "uploads-pv"],
          says: "csi-provisioner 根据选中的可用区请求创建卷，再提交 PV。",
          info: `POST …/persistentvolumes  ${PV}`,
          res: {
            "uploads-pv": { kind: "pv", name: "PV pvc-3f8a91c2…", sub: "10 Gi · b 区", state: "creating" },
            "uploads-pvc": { kind: "pvc", name: "PVC uploads", sub: "10Gi · Bound" },
          },
          decoded: [sec("动态制备", [["监听对象", "PVC uploads · selected-node node-2"], ["CreateVolume", "10 Gi · 可用区 b · NVMe 存储池 2"], ["PV", `${PV} · 已绑定到 uploads`, true]])],
          note: "动态制备让你无需手工创建 PV。这个 Sidecar 会反复执行同一套工作，发现 PVC、调用存储后端、写入 PV。",
        }),
        ev({
          id: "mv4b", at: 2500, src: API, dst: KUBELET, layer: "control", size: "2.4 KB", title: "kubelet 需要卷", path: ["api", "node2"],
          says: "Pod 已绑定到 node-2。这里的 kubelet 需要使用这个卷，但卷还没挂接到 Node 上。",
          info: `WATCH MODIFIED Pod ${POD} (nodeName node-2)`,
          decoded: [sec("kubelet 卷管理器", [["期望状态", "PVC uploads 挂载到 /uploads"], ["实际状态", "尚未挂接到 node-2"], ["容器启动", "暂缓启动 · Pod 显示 ContainerCreating", true]])],
        }),
      ],
    },
    {
      title: "挂接设备",
      subtitle: "Node 多了一块磁盘",
      body: `CSI 驱动的 Controller 部分由一个 Deployment 运行，负责与存储后端通信。它执行 ControllerPublishVolume，把 ${PV} 映射到 node-2。Node 上随即出现了新设备 /dev/nvme2n1。挂接由集群侧完成，同一个卷在每个 Node 上只需挂接一次，无论这个 Node 上有多少个 Pod 使用它。`,
      facts: [
        ["调用", "ControllerPublishVolume"],
        ["结果", "node-2 出现 /dev/nvme2n1"],
        ["设备状态", "空白 · 尚未格式化"],
      ],
      view: "cluster",
      focus: ["api", "uploads-pv", "node2"],
      events: [
        ev({
          id: "mv5", at: 2600, src: "attacher", dst: API, layer: "state", size: "0.4 KB", title: "把卷挂接到 Node", path: ["uploads-pv", "node2"],
          says: "驱动通过存储网络把卷挂接到 node-2。",
          info: `VolumeAttachment ${PV} → node-2`,
          res: { "uploads-pv": { kind: "pv", name: "PV pvc-3f8a91c2…", sub: "已挂接 → /dev/nvme2n1" } },
          decoded: [sec("CSI · Controller 端", [["请求方法", "ControllerPublishVolume"], ["后端", "NVMe 映射 · 卷 81288"], ["在 node-2 上", "/dev/nvme2n1", true], ["耗时", "≈ 1.5 s"]])],
        }),
        ev({
          id: "mv6", at: 4100, src: "attacher", dst: KUBELET, layer: "node", size: "0.1 KB", title: "挂接完成", path: ["node2", "node2"],
          says: "node-2 已经可以看到磁盘，kubelet 可以继续准备挂载了。",
          info: "VolumeAttachment status.attached=true",
          decoded: [sec("挂接完成", [["设备", "/dev/nvme2n1", true], ["kubelet 恢复执行", "接下来暂存"], ["说明", "同一个卷在每个 Node 只挂接一次"]])],
        }),
      ],
    },
    {
      title: "暂存和发布",
      subtitle: "格式化一次，按 Pod 分别挂载",
      body: `现在轮到驱动的 Node 部分，也就是 node-2 上由 DaemonSet 管理的 Pod。NodeStageVolume 负责每个卷在本机只需做一次的工作。首次使用时执行 mkfs.ext4，再挂载到 Node 的全局路径。NodePublishVolume 则负责每个 Pod 各自的工作，把暂存好的文件系统绑定挂载到 /var/lib/kubelet 下这个 Pod 的专属目录。这样同 Node 的第二个 Pod 只需几毫秒就能挂载，不必再次格式化。`,
      facts: [
        ["暂存", "mkfs.ext4 和 globalmount · 只做一次"],
        ["发布", "绑定挂载到 Pod 目录 · 每个 Pod 单独执行"],
        ["文件系统", "ext4 · 第 4.9 秒创建"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "mv7", at: 4200, src: KUBELET, dst: NP, layer: "node", size: " - ", title: "暂存卷", path: ["n2.kubelet", "n2.kubelet"],
          says: "Node 插件格式化空盘，在 Node 上准备好一份可供共用的文件系统。",
          info: `NodeStageVolume ${PV} · mkfs.ext4 /dev/nvme2n1`,
          decoded: [sec("CSI · 节点端", [["格式化", "mkfs.ext4（仅首次使用）", true], ["全局挂载点", `/var/lib/kubelet/plugins/…/${PV}/globalmount`], ["同 Node 的第二个 Pod", "跳过上述过程"]])],
        }),
        ev({
          id: "mv8", at: 5000, src: KUBELET, dst: NP, layer: "node", size: "0.1 KB", title: "发布到 Pod", path: ["n2.kubelet", "n2.podA"],
          says: "Pod 的卷目录中出现了指向暂存文件系统的绑定挂载。",
          info: "NodePublishVolume → …/pods/5b77…/volumes/…",
          decoded: [sec("CSI · 节点端", [["请求方法", "NodePublishVolume"], ["目标", `/var/lib/kubelet/pods/5b77f3…/volumes/kubernetes.io~csi/${PV}/mount`, true], ["类型", "对 globalmount 进行绑定挂载"]])],
        }),
      ],
    },
    {
      title: "进入容器",
      subtitle: "挂载命名空间中的一个目录",
      body: `kubelet 把挂载信息和 Pod 配置一起交给 containerd。runc 设置容器的挂载命名空间时，把 Pod 的卷目录绑定挂载到新根文件系统的 /uploads。应用打开 /uploads/logo.png 写入数据，字节沿着存储网络抵达 NVMe 存储池，而应用从始至终看到的只是一个本地目录。`,
      facts: [
        ["容器内路径", "/uploads（读写）"],
        ["应用写入", "/uploads/logo.png · 240 KB"],
        ["存储位置", "NVMe 存储池 2 · 卷 81288"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd", "n2.podA"],
      pods: { node2: ["other", "v1", "v1", "v2"] },
      events: [
        ev({
          id: "mv9", at: 5100, src: KUBELET, dst: CONTAINERD, layer: "node", size: "1.1 KB", title: "带卷创建容器", path: ["n2.kubelet", "n2.containerd"],
          says: "创建容器时，挂载列表里已经有了这个卷。",
          info: `CreateContainer web · mounts[/uploads]`,
          decoded: [sec("挂载情况", [["来源", `…/pods/5b77f3…/volumes/…/${PV}/mount`], ["目标", "/uploads", true], ["挂载传播", "rprivate（mountPropagation 为 None）"], ["执行方", "runc，在容器的挂载命名空间内"]])],
        }),
        ev({
          id: "mv10", at: 5900, src: POD, dst: NP, layer: "node", size: "240 KB", title: "首次写入", path: ["n2.podA", "n2.kubelet"],
          says: "应用保存了一个文件，数据发往存储后端。",
          info: "写入 /uploads/logo.png · 240 KB",
          decoded: [sec("数据存放位置", [["应用看到的内容", "/uploads 处的一块本地磁盘"], ["实际路径", "绑定挂载 → globalmount → /dev/nvme2n1 → 网络"], ["这些情况不影响数据", "Pod 删除、Node 故障、重新调度", true]])],
          note: "emptyDir 可以跳过上面的流程。它由 kubelet 在 Node 上创建，随 Pod 一同消失。持久卷经过这些环节，正是为了让数据在 Pod 消失后仍能保留。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "PVC 等待 Pod", layer: "state", start: 0, duration: 2000 },
    { value: "t2", label: "选择 Node → 制备 → 绑定", layer: "control", start: 2000, duration: 600 },
    { value: "t3", label: "挂接到 node-2", layer: "state", start: 2600, duration: 1500 },
    { value: "t4", label: "格式化、暂存、发布", layer: "node", start: 4200, duration: 900 },
    { value: "t5", label: "启动容器，首次写入", layer: "node", start: 5100, duration: 900 },
  ],
  summary: {
    title: "五个环节",
    body: "PVC 描述应用需要什么，PV 记录实际分配的卷。CSI 驱动把卷连接到 node-2，kubelet 再调用驱动把卷挂载到 Pod 的目录。等待调度时你会看到 Pending，准备容器时会看到 ContainerCreating。只有卷准备好了，应用容器才能启动。",
    facts: [
      ["流程", "PVC → PV → 挂接 → 暂存 → 发布 → 挂载"],
      ["最耗时", "挂接 1.5 秒 · 格式化 0.8 秒"],
      ["下一课", "Pod 如何申请 GPU"],
    ],
  },
}
