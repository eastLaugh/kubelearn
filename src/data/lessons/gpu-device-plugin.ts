import type { Lesson, PodLayout, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const KCM = "kube-controller-manager"
const OPERATOR = "gpu-operator"
const NFD = "nfd-worker · node-2"
const DRIVER = "nvidia-driver-daemonset"
const TOOLKIT = "nvidia-container-toolkit-daemonset"
const KUBELET = "kubelet · node-2"
const PLUGIN = "nvidia-device-plugin"
const CONTAINERD = "containerd · node-2"
const CDI = "CDI spec"
const GPU = "NVIDIA L4"
const POD = "llm"

const UUID = "GPU-5f3c2a9e-…-7d41"
const CDI_NAME = `k8s.device-plugin.nvidia.com/gpu=${UUID}`
const SOCKET = "nvidia-gpu-4c1e9a07.sock"

const card = (sub: string, state?: Resource["state"]): Resource => ({ kind: "daemonset", name: "nvidia-device-plugin", sub, state, nodes: ["node2"] })

/** web runs two Pods on node-1 and one on node-2; the GPU Operator's Pods are the grey slot added on node-2 */
const BEFORE: PodLayout = { node1: ["other", "v1", "v1"], node2: ["other", "v1"] }
const OPERATOR_UP: PodLayout = { node2: ["other", "v1", "other"] }

export const gpuDevicePlugin: Lesson = {
  id: "gpu-device-plugin",
  lang: "zh-CN",
  title: "Pod 如何申请 GPU",
  subtitle: "设备插件与扩展资源",
  category: "node",
  seo: {
    title: "Kubernetes 如何为 Pod 分配 GPU",
    description: "从 NVIDIA 设备插件向 kubelet 注册和公布 nvidia.com/gpu，到 Scheduler 选 Node，再看 CDI 如何让容器使用 GPU。",
  },
  actors: ["you", "cp", "node1", "node2", "gpu-plugin-ds"],
  opens: { node2: "gpu" },
  pods: BEFORE,
  res: {},
  lanes: {
    helm: "you", kubectl: "you",
    [API]: "control plane", [SCHED]: "control plane", [KCM]: "control plane",
    [OPERATOR]: "GPU Operator", [NFD]: "GPU Operator", [DRIVER]: "GPU Operator", [TOOLKIT]: "GPU Operator",
    [KUBELET]: "kubelet",
    [PLUGIN]: "device plugin",
    [CONTAINERD]: "containerd", [CDI]: "containerd",
    [POD]: "llm Pod",
    [GPU]: "GPU", "NVIDIA driver": "GPU",
  },
  overview: {
    body: "Kubernetes 会自己统计 CPU 和内存，但它并不了解 GPU 的具体用法。要支持这类硬件，需要在 Node 上运行设备插件，由它告诉 kubelet 有哪些设备、如何交给容器使用。node-2 有一张 NVIDIA L4。我们从驱动程序出发，经过设备插件和 Scheduler，最后在申请了 nvidia.com/gpu: 1 的 Pod 内运行 nvidia-smi，看看这张卡。",
    facts: [
      ["GPU", "NVIDIA L4 · 24 GB · 位于 node-2"],
      ["资源名", "nvidia.com/gpu · 本例按整卡分配"],
      ["安装工具", "NVIDIA GPU Operator v26.7"],
      ["Kubernetes", "v1.37 · 设备插件 API v1beta1"],
    ],
  },
  steps: [
    {
      title: "GPU Operator",
      subtitle: "把一组 DaemonSet 部署到有卡的 Node",
      body: "在 Pod 能使用 GPU 之前，node-2 上必须准备好 NVIDIA 内核驱动、支持把 GPU 加入容器的运行时和设备插件。NVIDIA GPU Operator 通过一组 DaemonSet 安装这些组件。首先要找出哪些 Node 有 GPU。Node Feature Discovery 扫描每个 Node 的 PCI 设备，发现 node-2 上有厂商编号为 10de 的卡，也就是 NVIDIA 的设备，于是给 Node 打上标签。Operator 根据标签选择 Node，因此 node-1 上不会运行这些 GPU 组件。",
      facts: [
        ["安装", "helm install gpu-operator -n gpu-operator"],
        ["识别 GPU", "PCI 厂商编号 10de · Node 标签"],
        ["node-2 上", "驱动 · 工具包 · 设备插件 · GFD · DCGM exporter"],
        ["node-1 上", "没有 GPU，无需安装"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node2", "gpu-plugin-ds"],
      events: [
        ev({
          id: "gp1", at: 0, src: "helm", dst: API, layer: "api", size: "96 KB", title: "安装 GPU Operator", path: ["you", "api"],
          says: "你通过 Helm Chart 安装了 GPU Operator。",
          info: "helm install --wait gpu-operator -n gpu-operator --create-namespace nvidia/gpu-operator --version=v26.7.3",
          decoded: [
            sec("Chart 创建的资源", [["Deployment", "gpu-operator · Operator 自身", true], ["DaemonSet", "node-feature-discovery 工作进程 · 每个 Node 一个"], ["ClusterPolicy", "cluster-policy · 指定安装哪些部分以及如何安装"]]),
            sec("ClusterPolicy 默认值", [["driver.enabled", "true · 在容器中安装驱动"], ["toolkit.enabled", "true"], ["devicePlugin.enabled", "true"], ["cdi.enabled", "true · 从 v25.10.0 起的默认值"]]),
          ],
        }),
        ev({
          id: "gp2", at: 6000, src: NFD, dst: API, layer: "api", size: "1.8 KB", title: "标记 GPU Node", path: ["node2", "api"],
          says: "node-2 上的 Node Feature Discovery 在 PCI 总线上发现 NVIDIA 显卡，给 Node 打上标签。",
          info: "PATCH /api/v1/nodes/node-2  labels feature.node.kubernetes.io/pci-10de.present=true",
          decoded: [
            sec("node-2 的标签", [["feature.node.kubernetes.io/pci-10de.present", "true", true], ["10de", "NVIDIA 的 PCI 厂商 ID"]]),
            sec("node-1", [["NVIDIA 设备", "无 · 没有标签"]]),
          ],
        }),
        ev({
          id: "gp3", at: 9000, src: OPERATOR, dst: API, layer: "api", size: "24 KB", title: "为 GPU Node 创建 DaemonSet", path: ["api", "api"],
          says: "Operator 把 node-2 标为 GPU Node，再为每个组件创建一个匹配该标签的 DaemonSet。",
          info: "POST …/namespaces/gpu-operator/daemonsets × 6",
          res: { "gpu-plugin-ds": card("DaemonSet · 0/1 就绪", "creating") },
          decoded: [
            sec("node-2 的标签", [["nvidia.com/gpu.present", "true", true]]),
            sec("DaemonSet 列表", [["nvidia-driver-daemonset", "加载内核驱动"], ["nvidia-container-toolkit-daemonset", "为 containerd 配置 GPU 支持"], ["nvidia-device-plugin-daemonset", "向 kubelet 报告 GPU", true], ["gpu-feature-discovery", "用标签标明型号、显存和驱动"], ["nvidia-dcgm-exporter", "供 Prometheus 采集的 GPU 指标"], ["nvidia-operator-validator", "检查各组件是否正常运行"]]),
            sec("Node 选择器", [["匹配", "仅 node-2"]]),
          ],
        }),
        ev({
          id: "gp4", at: 9400, src: KCM, dst: API, layer: "control", size: "4.1 KB", title: "给 node-2 创建 Pod", path: ["kcm", "api"],
          says: "DaemonSet Controller 在 node-2 上为每个组件创建一个 Pod，node-1 上没有这些 Pod。",
          info: "POST …/pods  nvidia-device-plugin-daemonset-8zk2q · nodeName node-2",
          pods: { node2: ["other", "v1", "starting"] },
          decoded: [sec("DaemonSet Controller", [["期望数量", "1 · 符合选择器的 Node 数"], ["node-2", "每个 DaemonSet 的一个 Pod", true], ["node-1", "无"], ["调度方式", "根据 Node 名设置 Node 亲和性"]])],
        }),
        ev({
          id: "gp5", at: 9800, src: API, dst: KUBELET, layer: "control", size: "4.1 KB", title: "kubelet 发现新 Pod", path: ["api", "node2"],
          says: "node-2 的 kubelet 通过 watch 发现新 Pod，开始启动它们。最先启动的是驱动。",
          info: "WATCH ADDED Pod nvidia-driver-daemonset-r7d4m · nodeName=node-2",
          decoded: [sec("node-2 上的执行顺序", [["首先", "驱动", true], ["接下来", "容器工具包"], ["最后", "设备插件、GFD、DCGM 导出器"], ["实现方式", "每个 Pod 的 Init Container 都要等前一个组件就绪"]])],
        }),
      ],
    },
    {
      title: "先加载驱动",
      subtitle: "内核模块和设备文件",
      body: "进入 node-2。驱动 Pod 加载 NVIDIA 内核模块，Linux 为显卡创建设备文件。/dev/nvidia0 代表 GPU 本身，/dev/nvidiactl 和 /dev/nvidia-uvm 供驱动使用。无论程序是否运行在容器中，使用 GPU 都要经过这些文件。接下来，工具包 Pod 配置 containerd。借助容器设备接口（CDI），containerd 可以读取一份规格文件，知道容器使用这个设备需要哪些东西。",
      facts: [
        ["驱动", "580.95.05 · 模块 nvidia、nvidia-uvm、nvidia-modeset"],
        ["设备文件", "/dev/nvidia0 · /dev/nvidiactl · /dev/nvidia-uvm"],
        ["CDI 规格目录", "/etc/cdi · /var/run/cdi"],
        ["已装驱动时", "设为 driver.enabled=false 跳过"],
      ],
      view: "gpu",
      focus: ["gp.containerd", "gp.cdi", "gp.driver", "gp.gpu"],
      events: [
        ev({
          id: "gp6", at: 95000, src: DRIVER, dst: GPU, layer: "node", size: " - ", title: "加载驱动", path: ["gp.driver", "gp.gpu"],
          says: "驱动 Pod 加载 NVIDIA 内核模块，显卡以 /dev/nvidia0 的形式出现。",
          info: "modprobe nvidia · nvidia-uvm · nvidia-modeset",
          decoded: [
            sec("内核模块", [["nvidia", "显卡驱动", true], ["nvidia-uvm", "CUDA 所需的统一内存"], ["nvidia-modeset", "显示功能，本例未用到"]]),
            sec("设备文件", [["/dev/nvidia0", "第一块 GPU", true], ["/dev/nvidiactl", "驱动的控制文件"], ["/dev/nvidia-uvm", "统一内存"]]),
            sec("一并安装到宿主机的组件", [["库", "libcuda.so · libnvidia-ml.so"], ["工具", "nvidia-smi"]]),
          ],
          note: "驱动容器为 node-2 的内核构建模块，或使用预编译的模块。这可能需要几分钟。许多托管 GPU Node 的系统镜像已带驱动，这时可以设置 driver.enabled=false。",
        }),
        ev({
          id: "gp7", at: 120000, src: TOOLKIT, dst: CONTAINERD, layer: "node", size: "2.2 KB", title: "让 containerd 支持 CDI", path: ["gp.containerd", "gp.containerd"],
          says: "工具包 Pod 配置并重启 containerd。现在 containerd 可以读取 CDI 规格了。",
          info: "/etc/containerd/config.toml · 重启 containerd",
          decoded: [
            sec("containerd", [["CDI", "已开启", true], ["cdi_spec_dirs", "/etc/cdi · /var/run/cdi"], ["RuntimeClass nvidia", "仍会创建，已不再是默认选项"]]),
            sec("未使用 CDI 时", [["v25.10 之前", "nvidia 运行时封装了 runc，并读取 NVIDIA_VISIBLE_DEVICES"]]),
          ],
          note: "重启 containerd 不会停掉正在运行的容器，每个容器都有独立的 shim 进程负责维持运行。",
        }),
      ],
    },
    {
      title: "注册设备插件",
      subtitle: "插件主动联系 kubelet",
      body: "设备插件启动后，通过 NVML 库向驱动查询本机的 GPU，得到一张 L4。它在 /var/run/cdi 下为这张卡写入 CDI 规格，再到 /var/lib/kubelet/device-plugins/ 目录中，通过自己的套接字启动 gRPC 服务。随后它连接同一目录中的 kubelet.sock，调用 kubelet 的 Registration 服务。请求中写明 API 版本、插件套接字和它提供的资源名 nvidia.com/gpu。",
      facts: [
        ["kubelet 套接字", "/var/lib/kubelet/device-plugins/kubelet.sock"],
        ["插件套接字", SOCKET],
        ["资源名", "nvidia.com/gpu"],
        ["API", "deviceplugin v1beta1 · gRPC"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.plugin", "gp.cdi", "gp.driver"],
      pods: OPERATOR_UP,
      res: { "gpu-plugin-ds": card("DaemonSet · 0/1 就绪") },
      events: [
        ev({
          id: "gp8", at: 150000, src: PLUGIN, dst: "NVIDIA driver", layer: "node", size: " - ", title: "发现 GPU", path: ["gp.plugin", "gp.driver"],
          says: "插件询问驱动，node-2 上有哪些 GPU。",
          info: "nvmlInit · nvmlDeviceGetCount → 1",
          decoded: [sec("GPU 0", [["name", "NVIDIA L4"], ["uuid", UUID, true], ["显存", "24 GB"], ["MIG", "L4 不支持"]])],
        }),
        ev({
          id: "gp9", at: 150200, src: PLUGIN, dst: CDI, layer: "node", size: "3.4 KB", title: "写入 CDI 规格", path: ["gp.plugin", "gp.cdi"],
          says: "插件把容器使用这张 GPU 所需的配置写进 CDI 规格，用一个名称标识它们。",
          info: "/var/run/cdi/k8s.device-plugin.nvidia.com-gpu.json",
          decoded: [
            sec("期望配置（spec）", [["类型", "k8s.device-plugin.nvidia.com/gpu"], ["设备名", UUID, true]]),
            sec("容器配置变更", [["deviceNodes", "/dev/nvidia0 · /dev/nvidiactl · /dev/nvidia-uvm"], ["mounts", "libcuda.so、libnvidia-ml.so、nvidia-smi，来自宿主机"], ["hooks", "刷新容器的动态链接库缓存"]]),
          ],
        }),
        ev({
          id: "gp10", at: 150400, src: PLUGIN, dst: KUBELET, layer: "control", size: "0.1 KB", title: "注册", path: ["gp.plugin", "gp.kubelet"],
          says: "插件调用 kubelet 的 Registration 服务，告诉它自己的套接字地址，以及自己提供 nvidia.com/gpu 资源。",
          info: "通过 kubelet.sock 调用 Registration/Register",
          decoded: [
            sec("RegisterRequest", [["版本", "v1beta1"], ["端点", SOCKET, true], ["resource_name", "nvidia.com/gpu", true]]),
            sec("选项", [["get_preferred_allocation_available", "true"], ["pre_start_required", "false"]]),
          ],
          note: "插件必须先开始监听自己的套接字，再注册，因为 kubelet 随即就会回连。kubelet 重启时会清理这个目录下的套接字。插件发现自己的套接字消失后，就会重新注册。",
        }),
        ev({
          id: "gp11", at: 150410, src: KUBELET, dst: PLUGIN, layer: "control", size: " - ", title: "kubelet 回连", path: ["gp.kubelet", "gp.plugin"],
          says: "kubelet 的设备管理器连接到插件的套接字。",
          info: `dial unix /var/lib/kubelet/device-plugins/${SOCKET}`,
          decoded: [sec("DevicePlugin 服务", [["GetDevicePluginOptions", "插件支持哪些功能"], ["ListAndWatch", "以数据流形式发送设备列表", true], ["GetPreferredAllocation", "优先分配哪些设备"], ["Allocate", "如何把这些设备交给容器"], ["PreStartContainer", "按需在每次启动前执行的钩子"]])],
        }),
      ],
    },
    {
      title: "公布资源",
      subtitle: "Node 状态里多了一种资源",
      body: "kubelet 发起 ListAndWatch 调用，保持数据流打开。插件发来设备列表，一张 GPU，状态 Healthy。kubelet 现在知道 node-2 有一个 nvidia.com/gpu，就把它和 CPU、内存一起写入 Node 状态。Scheduler 通过这个资源字段只看到一个名称和一个整数。这类扩展资源不能拆成小数，也不能超额分配。Pod 在 limits 下申请它们。",
      facts: [
        ["容量 capacity", "nvidia.com/gpu: 1"],
        ["可分配量 allocatable", "nvidia.com/gpu: 1"],
        ["单位", "只接受整数 · 不能申请 0.5 张 GPU"],
        ["Pod 中的配置", "填写 limits · requests 默认与之相同"],
      ],
      view: "gpu",
      focus: ["gp.api", "gp.kubelet", "gp.plugin"],
      events: [
        ev({
          id: "gp12", at: 150420, src: KUBELET, dst: PLUGIN, layer: "control", size: " - ", title: "开启 ListAndWatch", path: ["gp.kubelet", "gp.plugin"],
          says: "kubelet 打开一条数据流，插件运行期间会一直保持它。",
          info: "DevicePlugin/ListAndWatch · 服务端数据流",
          decoded: [sec("数据流", [["发起方", "kubelet"], ["插件发送的内容", "先发完整列表，每次变化时再发完整列表", true]])],
        }),
        ev({
          id: "gp13", at: 150430, src: PLUGIN, dst: KUBELET, layer: "control", size: "0.1 KB", title: "一张健康的 GPU", path: ["gp.plugin", "gp.kubelet"],
          says: "数据流里的第一条消息显示一个设备，状态为 Healthy。",
          info: `ListAndWatchResponse devices=[${UUID} Healthy]`,
          decoded: [sec("设备", [["ID", UUID, true], ["健康状况", "Healthy"], ["拓扑", "NUMA Node 0"]])],
        }),
        ev({
          id: "gp14", at: 151000, src: KUBELET, dst: API, layer: "api", size: "1.2 KB", title: "Node 新增资源", path: ["gp.kubelet", "gp.api"],
          says: "kubelet 把 nvidia.com/gpu 写进 node-2 的 capacity 和 allocatable。",
          info: "PATCH /api/v1/nodes/node-2/status",
          res: { "gpu-plugin-ds": card("DaemonSet · 1/1 就绪", "active") },
          decoded: [
            sec("node-2 状态", [["capacity.nvidia.com/gpu", "1", true], ["allocatable.nvidia.com/gpu", "1", true]]),
            sec("扩展资源的规则", [["数量", "整数"], ["超额分配", "不允许"], ["只指定 limits", "将请求量设为限制值"], ["同时指定两项", "两者必须相等"]]),
          ],
          note: "gpu-feature-discovery 还会用 Node 标签补充数量以外的信息，例如 nvidia.com/gpu.product=NVIDIA-L4，Pod 可以用 Node 选择器指定型号。",
        }),
      ],
    },
    {
      title: "污点与调度",
      subtitle: "让普通 Pod 避开 GPU Node",
      body: "GPU Node 成本高，你给它加上污点，避免普通 Pod 占用它。NoSchedule 只阻止新 Pod 调度过来，已经在 node-2 上运行的 web Pod 继续保留。接着你创建 llm，申请一张 GPU，并声明容忍这个污点。Scheduler 的 NodeResourcesFit 过滤插件像检查其他资源一样比较 nvidia.com/gpu 的数量。node-1 没有 GPU，被排除。node-2 有一张空闲卡，llm 又能容忍它的污点，因此 Scheduler 把 llm 绑定到 node-2。",
      facts: [
        ["污点", "nvidia.com/gpu=present:NoSchedule"],
        ["Pod", "llm · limits nvidia.com/gpu: 1"],
        ["node-1", "Insufficient nvidia.com/gpu"],
        ["绑定到", "node-2"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "node1", "node2"],
      pods: OPERATOR_UP,
      events: [
        ev({
          id: "gp15", at: 200000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "给 node-2 加污点", path: ["you", "api"],
          says: "你给 node-2 加上污点，使 Scheduler 只把能容忍这个污点的 Pod 放到这里。",
          info: "kubectl taint nodes node-2 nvidia.com/gpu=present:NoSchedule",
          decoded: [
            sec("node-2 的 spec", [["taints[0].key", "nvidia.com/gpu", true], ["taints[0].value", "present"], ["taints[0].effect", "NoSchedule"]]),
            sec("Node 上已有的 Pod", [["web-…-x2kqp", "保留 · NoSchedule 不驱逐已有 Pod"], ["GPU Operator 的 Pod", "容忍 nvidia.com/gpu 污点"]]),
          ],
          note: "在同时有其他节点池的 GKE 集群里，GPU 节点池会被打上同样的污点。ExtendedResourceToleration 准入插件会给申请 nvidia.com/gpu 的 Pod 自动加上对应的容忍度。",
        }),
        ev({
          id: "gp16", at: 230000, src: "kubectl", dst: API, layer: "api", size: "0.8 KB", title: "创建 Pod llm", path: ["you", "api"],
          says: "你创建 llm，在 limits 下申请一张 GPU，并声明容忍这个污点。",
          info: "POST /api/v1/namespaces/default/pods  llm",
          decoded: [
            sec("容器", [["image", "registry.example.com/ml/llm:1.0 · 基于 CUDA 13.0 构建"], ["command", "nvidia-smi && sleep infinity"]]),
            sec("资源", [["limits.nvidia.com/gpu", "1", true], ["requests.nvidia.com/gpu", "1 · 从限制值复制"], ["requests.cpu · memory", "2 · 8Gi"]]),
            sec("容忍度", [["key", "nvidia.com/gpu"], ["operator", "Exists"], ["effect", "NoSchedule"]]),
          ],
        }),
        ev({
          id: "gp17", at: 230050, src: SCHED, dst: SCHED, layer: "control", size: " - ", title: "过滤 Node", path: ["sched", "sched"],
          says: "node-1 没有 GPU，被过滤掉。node-2 有一张空闲卡，llm 能容忍它的污点。",
          info: "NodeResourcesFit · TaintToleration",
          decoded: [
            sec("node-1", [["可分配的 nvidia.com/gpu", "0"], ["NodeResourcesFit", "✗ Insufficient nvidia.com/gpu", true]]),
            sec("node-2", [["可分配的 nvidia.com/gpu", "1 · 已用 0"], ["NodeResourcesFit", "✓"], ["TaintToleration", "✓ 容忍 nvidia.com/gpu 污点"]]),
          ],
          note: "如果没加容忍度，llm 会一直处于 Pending，提示为 0/2 nodes are available: 1 Insufficient nvidia.com/gpu, 1 node(s) had untolerated taint {nvidia.com/gpu: present}。",
        }),
        ev({
          id: "gp18", at: 230060, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-2", path: ["sched", "api"],
          says: "Scheduler 把 llm 绑定到 node-2。",
          info: "POST …/pods/llm/binding · 目标 node-2",
          pods: { node2: ["other", "v1", "other", "starting"] },
          decoded: [sec("绑定", [["target.name", "node-2", true], ["具体哪块 GPU", "这里暂不选择，交给 kubelet 决定"]])],
        }),
      ],
    },
    {
      title: "分配设备",
      subtitle: "kubelet 选择具体哪张卡",
      body: "Scheduler 只统计数量，llm 具体用哪张卡由 node-2 决定。启动 Pod 容器前，kubelet 的设备管理器要选出一张空闲、健康的卡。它先询问插件推荐哪些设备，再带着选好的设备 ID 调用 Allocate。插件告诉它怎样让容器使用 GPU，本例返回的是一个 CDI 设备名。kubelet 把分配结果写进检查点文件，即使重启，也知道这张卡已被占用。",
      facts: [
        ["选中设备", UUID],
        ["返回结果", "一个 CDI 设备名"],
        ["检查点文件", "/var/lib/kubelet/device-plugins/kubelet_internal_checkpoint"],
        ["剩余空闲卡", "node-2 上为 0"],
      ],
      view: "gpu",
      focus: ["gp.api", "gp.kubelet", "gp.plugin"],
      events: [
        ev({
          id: "gp19", at: 230100, src: API, dst: KUBELET, layer: "control", size: "3.0 KB", title: "node-2 收到 Pod", path: ["gp.api", "gp.kubelet"],
          says: "kubelet 发现 llm 已绑定到 node-2。",
          info: "WATCH MODIFIED Pod llm · nodeName=node-2",
          decoded: [sec("准入检查", [["nvidia.com/gpu", "申请 1 块 · 空闲 1 块", true], ["CPU 与内存", "满足要求"]])],
        }),
        ev({
          id: "gp20", at: 230110, src: KUBELET, dst: PLUGIN, layer: "control", size: " - ", title: "查询首选分配方案", path: ["gp.kubelet", "gp.plugin"],
          says: "有多张空闲 GPU 时，GetPreferredAllocation 可以让插件推荐拓扑位置相近的卡给同一 Pod。这里只有一张。",
          info: `available=[${UUID}] size=1`,
          decoded: [sec("分配偏好", [["可用设备", "1 个设备"], ["首选设备", UUID, true], ["何时起作用", "Node 有多块 GPU，且一个 Pod 申请多块 GPU 时"]])],
        }),
        ev({
          id: "gp21", at: 230120, src: KUBELET, dst: PLUGIN, layer: "control", size: " - ", title: "调用 Allocate", path: ["gp.kubelet", "gp.plugin"],
          says: "kubelet 告诉插件，自己为 llm 的容器选了哪张 GPU。",
          info: `DevicePlugin/Allocate devices_ids=[${UUID}]`,
          decoded: [sec("ContainerAllocateRequest", [["devices_ids", UUID, true]])],
        }),
        ev({
          id: "gp22", at: 230130, src: PLUGIN, dst: KUBELET, layer: "control", size: "0.2 KB", title: "交给容器的方式", path: ["gp.plugin", "gp.kubelet"],
          says: "插件返回这张 GPU 的 CDI 设备名。",
          info: `cdi_devices=[${CDI_NAME}]`,
          decoded: [
            sec("ContainerAllocateResponse", [["cdi_devices", CDI_NAME, true], ["envs · mounts · devices", "为空"]]),
            sec("其他策略", [["envvar", "NVIDIA_VISIBLE_DEVICES=GPU-…，由 nvidia 运行时读取"], ["volume-mounts", "把设备 ID 作为挂载路径"], ["此 API 中的 CDI 名称", "从 Kubernetes v1.31 起正式可用"]]),
          ],
        }),
        ev({
          id: "gp23", at: 230140, src: KUBELET, dst: KUBELET, layer: "state", size: "0.4 KB", title: "记录检查点", path: ["gp.kubelet", "gp.kubelet"],
          says: "kubelet 记下这个 GPU 分给了哪个 Pod，防止重启后重复分配。",
          info: "/var/lib/kubelet/device-plugins/kubelet_internal_checkpoint",
          decoded: [sec("记录", [["Pod", "llm"], ["容器", "llm"], ["资源", "nvidia.com/gpu"], ["设备", UUID, true]])],
        }),
      ],
    },
    {
      title: "放进容器",
      subtitle: "CDI 加入设备文件和驱动库",
      body: "沙箱建好、镜像拉取完成后，kubelet 调用 containerd 的 CreateContainer，附上 CDI 设备名。containerd 在 /var/run/cdi 查到该名称，按规格把设备文件放进容器，配置设备 cgroup 允许访问，再挂载宿主机上的驱动库。镜像自带 CUDA，驱动则来自 Node。nvidia-smi 启动，通过 /dev/nvidia0 访问显卡，输出 L4 的信息。",
      facts: [
        ["CRI 字段", "ContainerConfig.CDIDevices"],
        ["加入设备", "/dev/nvidia0 · /dev/nvidiactl · /dev/nvidia-uvm"],
        ["挂载内容", "libcuda.so · libnvidia-ml.so · nvidia-smi"],
        ["识别结果", "NVIDIA L4 · 驱动 580.95.05 · CUDA 13.0"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.containerd", "gp.cdi", "gp.llm", "gp.gpu"],
      events: [
        ev({
          id: "gp24", at: 236000, src: KUBELET, dst: CONTAINERD, layer: "node", size: "6 KB", title: "创建容器", path: ["gp.kubelet", "gp.containerd"],
          says: "kubelet 请求 containerd 创建容器，请求里包含 CDI 设备名。",
          info: `RuntimeService/CreateContainer  CDIDevices=[${CDI_NAME}]`,
          decoded: [
            sec("ContainerConfig", [["image", "registry.example.com/ml/llm:1.0"], ["CDIDevices[0].name", CDI_NAME, true]]),
            sec("已完成的工作", [["沙箱、网络与镜像拉取", "和前面几课一样"]]),
          ],
        }),
        ev({
          id: "gp25", at: 236010, src: CONTAINERD, dst: CDI, layer: "node", size: "3.4 KB", title: "解析 CDI 设备名", path: ["gp.containerd", "gp.cdi"],
          says: "containerd 在 CDI 规格中找到名称，按其中的要求修改容器的 OCI 配置。",
          info: "/var/run/cdi/k8s.device-plugin.nvidia.com-gpu.json",
          decoded: [sec("OCI 配置变更", [["linux.devices", "/dev/nvidia0 · /dev/nvidiactl · /dev/nvidia-uvm", true], ["设备 cgroup", "允许访问这些设备号"], ["mounts", "宿主机上的 libcuda.so、libnvidia-ml.so、nvidia-smi"], ["hooks", "更新动态链接库缓存"]])],
          note: "设备 cgroup 也必须允许访问。即使容器里看得到设备文件，只要 cgroup 不允许，进程就打不开它。",
        }),
        ev({
          id: "gp26", at: 236300, src: CONTAINERD, dst: POD, layer: "node", size: " - ", title: "启动容器", path: ["gp.containerd", "gp.llm"],
          says: "runc 启动容器，里面已经有了 GPU 设备文件和驱动库。",
          info: "runc create · start  llm",
          pods: { node2: ["other", "v1", "other", "v2"] },
          decoded: [sec("容器内", [["/dev", "nvidia0 · nvidiactl · nvidia-uvm", true], ["/dev/nvidia1…", "不存在 · 未分配"], ["libcuda.so", "来自宿主机，与内核驱动匹配"]])],
        }),
        ev({
          id: "gp27", at: 237000, src: POD, dst: GPU, layer: "node", size: " - ", title: "容器识别出 L4", path: ["gp.llm", "gp.gpu"],
          says: "nvidia-smi 打开 /dev/nvidiactl 和 /dev/nvidia0，驱动返回显卡信息。",
          info: "NVIDIA L4 · Driver Version: 580.95.05 · CUDA Version: 13.0",
          decoded: [sec("输出", [["GPU 0", "NVIDIA L4", true], ["驱动", "580.95.05"], ["CUDA 版本", "13.0 · 这个驱动支持的最高版本"], ["进程", "暂无"]])],
          note: "如果镜像使用的 CUDA 版本超出驱动支持范围，容器可能正常启动，第一次调用 CUDA 时才报 cudaErrorInsufficientDriver。支持范围由 Node 驱动决定。",
        }),
        ev({
          id: "gp28", at: 237500, src: KUBELET, dst: API, layer: "api", size: "1.3 KB", title: "上报 Running", path: ["gp.kubelet", "gp.api"],
          says: "kubelet 报告 llm 已进入 Running 状态。",
          info: "PATCH /api/v1/namespaces/default/pods/llm/status  phase=Running",
          decoded: [sec("状态", [["phase", "Running", true], ["node-2 上的 nvidia.com/gpu", "可分配 1 块 · 已用 1 块"]])],
        }),
      ],
    },
    {
      title: "一张卡，一个 Pod",
      subtitle: "还有哪些共享方式",
      body: "本例的设备插件按整卡分配。llm 占着 L4 时，即便只用了很少的算力，第二个申请 nvidia.com/gpu: 1 的 Pod 也只能 Pending。还有其他分配方式。时间切片让插件把一张卡公布为多个可用资源，Pod 之间没有显存隔离。MIG 能把 A100、H100 等支持的 GPU 划成各自拥有独立显存的实例，L4 不支持。还有从 Kubernetes v1.34 起正式可用的动态资源分配（DRA），它通过资源申领描述需求，让驱动按设备属性匹配。",
      facts: [
        ["第二个 Pod", "Pending · 2 Insufficient nvidia.com/gpu"],
        ["时间切片", "replicas: 4 → nvidia.com/gpu: 4 · 共享显存"],
        ["MIG", "A100、A30、H100、H200、B200 等 · L4 不支持"],
        ["DRA", "resource.k8s.io/v1 · ResourceClaim · DeviceClass"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "node1", "node2"],
      events: [
        ev({
          id: "gp29", at: 300000, src: "kubectl", dst: API, layer: "api", size: "0.8 KB", title: "再创建一个 GPU Pod", path: ["you", "api"],
          says: "你创建 llm-2，它也需要一张 GPU。",
          info: "POST /api/v1/namespaces/default/pods  llm-2 · nvidia.com/gpu: 1",
          decoded: [sec("资源", [["limits.nvidia.com/gpu", "1", true], ["tolerations", "nvidia.com/gpu · Exists"]])],
        }),
        ev({
          id: "gp30", at: 300060, src: SCHED, dst: API, layer: "drop", size: "0.4 KB", title: "没有空闲 GPU", path: ["sched", "api"],
          says: "两个 Node 都没有空闲 GPU，llm-2 只能保持 Pending。",
          info: "PodScheduled=False · Unschedulable",
          decoded: [
            sec("状况", [["原因", "Unschedulable"], ["message", "0/2 nodes are available: 2 Insufficient nvidia.com/gpu.", true]]),
            sec("时间分片", [["config", "sharing.timeSlicing.resources: name nvidia.com/gpu, replicas 4"], ["node-2 公布的资源", "nvidia.com/gpu: 4", true], ["隔离", "无隔离 · 共享显存，故障会相互影响"]]),
            sec("多实例 GPU（MIG）", [["内容", "切分出彼此隔离的实例，各有独立的显存和算力"], ["资源名称", "nvidia.com/mig-1g.10gb 等"], ["L4", "不支持"]]),
            sec("动态资源分配", [["正式可用（GA）", "Kubernetes v1.34 · resource.k8s.io/v1"], ["驱动发布的内容", "ResourceSlice · 包含每个设备的属性"], ["Pod 引用的对象", "一个 ResourceClaim · 使用 CEL 表达式选择"]]),
          ],
          note: "使用时间切片时，一个 Pod 可能耗尽全部 24 GB 显存，导致其他 Pod 运行失败。插件文档也明确说明了这项限制。",
        }),
      ],
    },
    {
      title: "GPU 发生故障",
      subtitle: "状态变为 Unhealthy，可分配量下降",
      body: "插件一直监听驱动报告的严重错误，也就是 Xid 错误。一小时后，显卡从 PCI 总线上脱离，驱动报告 Xid 79。插件把该设备标为 Unhealthy，通过一直打开的 ListAndWatch 数据流发来新列表。kubelet 把 allocatable 降为 0，capacity 仍为 1。Scheduler 不会再把新 Pod 分给这张卡。llm 仍保有原来的分配记录，下次访问 GPU 时就会崩溃。",
      facts: [
        ["错误", "Xid 79 · GPU 已从总线脱离"],
        ["默认忽略", "Xid 13、31、32、43、45、68、69 · 应用相关错误"],
        ["容量", "1 · 不变"],
        ["可分配量", "1 → 0"],
      ],
      view: "gpu",
      focus: ["gp.api", "gp.kubelet", "gp.plugin", "gp.driver", "gp.gpu"],
      events: [
        ev({
          id: "gp31", at: 3900000, src: "NVIDIA driver", dst: PLUGIN, layer: "drop", size: " - ", title: "Xid 79", path: ["gp.driver", "gp.plugin"],
          says: "驱动报告显卡严重错误，正在监听的插件收到了通知。",
          info: "NVML 事件 XidCriticalError · Xid 79",
          decoded: [sec("NVML 事件", [["type", "XidCriticalError"], ["Xid", "79 · GPU has fallen off the bus（GPU 已从总线断开）", true], ["设备", UUID]]), sec("设备插件", [["忽略的 Xid", "13、31、32、43、45、68、69 · 由应用引发"], ["79", "未忽略 → Unhealthy", true], ["DP_DISABLE_HEALTHCHECKS", "未设置"]])],
        }),
        ev({
          id: "gp32", at: 3900010, src: PLUGIN, dst: KUBELET, layer: "drop", size: "0.1 KB", title: "标为 Unhealthy", path: ["gp.plugin", "gp.kubelet"],
          says: "已打开的数据流上收到新消息，同一张 GPU 现在是 Unhealthy。",
          info: `ListAndWatchResponse devices=[${UUID} Unhealthy]`,
          decoded: [sec("设备", [["ID", UUID], ["健康状况", "Healthy → Unhealthy", true]])],
          note: "本例中的插件不会自动把设备重新标为 Healthy。它会保持 Unhealthy，通常要等修好 Node 后再重启插件。",
        }),
        ev({
          id: "gp33", at: 3900500, src: KUBELET, dst: API, layer: "api", size: "1.2 KB", title: "可分配量降为 0", path: ["gp.kubelet", "gp.api"],
          says: "kubelet 将 node-2 可分配的 GPU 数量降为 0，Scheduler 不再把新的 GPU Pod 放到这里。",
          info: "PATCH /api/v1/nodes/node-2/status",
          decoded: [
            sec("node-2 状态", [["capacity.nvidia.com/gpu", "1 · 没有变化"], ["allocatable.nvidia.com/gpu", "1 → 0", true]]),
            sec("llm 容器", [["分配结果", "保留"], ["下次 CUDA 调用", "调用失败 · 按 restartPolicy 重启"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "安装 → 在 node-2 创建 Pod", layer: "api", start: 0, duration: 9800 },
    { value: "t2", label: "加载驱动", layer: "node", start: 9800, duration: 85200 },
    { value: "t3", label: "配置 containerd 支持 CDI", layer: "node", start: 95000, duration: 25000 },
    { value: "t4", label: "注册并公布资源", layer: "control", start: 150000, duration: 1000 },
    { value: "t5", label: "调度 llm", layer: "control", start: 230000, duration: 60 },
    { value: "t6", label: "分配并写入检查点", layer: "control", start: 230100, duration: 40 },
    { value: "t7", label: "创建沙箱、拉镜像、启动", layer: "node", start: 230140, duration: 7360 },
  ],
  timingNote: "时间来自一次示例运行。需要现场构建内核模块时，驱动安装会更久。拉取镜像的时间取决于镜像大小，CUDA 镜像往往有几 GB。",
  summary: {
    title: "一个名称，一个数字",
    body: "对 Scheduler 来说，GPU 扩展资源是一个名称和一个数字。驱动和工具包让 Node 能使用显卡，设备插件通过 Unix 套接字注册，在持续的数据流上报告设备，最终 Node 上就有了 nvidia.com/gpu。Scheduler 比较数量，kubelet 选择具体设备，再询问插件怎样交给容器。CDI 告诉 containerd 需要加入哪些设备文件和驱动库。在整卡计数之外，还可以考虑共享、切分和按属性申领。",
    facts: [
      ["插件 API", "Register · ListAndWatch · Allocate"],
      ["Scheduler 看到", "nvidia.com/gpu: 1 · 资源数量"],
      ["容器获得", "通过 CDI 加入设备文件和宿主机驱动库"],
      ["下一课", "List 和 Watch"],
    ],
  },
}
