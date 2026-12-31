import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const SCHED = "kube-scheduler"
const KUBEADM = "kubeadm · cp-1"
const KCP = "kubelet · cp-1"
const K1 = "kubelet · node-1"
const K2 = "kubelet · node-2"
const FROM = "v1.36.6"
const TO = "v1.37.2"
const APT = "apt-get install -y kubeadm='1.37.2-*'"

export const upgradingTheCluster: Lesson = {
  id: "upgrading-the-cluster",
  lang: "zh-CN",
  title: "升级集群",
  subtitle: "先升级 Control Plane，再逐个升级 Node",
  category: "control",
  seo: {
    title: "如何使用 kubeadm 升级 Kubernetes 集群",
    description: "跟着 kubeadm 将集群升级一个次版本，了解版本偏差策略、upgrade plan 和 apply、API Server 重启，以及依次排空各个 Node 的过程。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you",
    [KUBEADM]: "cp-1", [KCP]: "cp-1",
    [API]: "control plane", [KCM]: "control plane", [SCHED]: "control plane", etcd: "control plane",
    [K1]: "node-1", "kubeadm · node-1": "node-1",
    [K2]: "node-2",
  },
  overview: {
    body: `这个集群正在运行 Kubernetes ${FROM}，现在要升级到 ${TO}。各组件要分别升级，顺序必须符合版本偏差策略。先升级 Control Plane，从 API Server 开始。接着逐个升级 Node 上的 kubelet，每次都要先排空 Node。这里的 Control Plane 以静态 Pod 形式运行在同一台机器 cp-1 上，所以有一小段时间整个 API 都不可用，但原有的应用 Pod 仍能继续提供服务。`,
    facts: [
      ["版本变化", `${FROM} → ${TO} · 升级一个次版本`],
      ["工具", "kubeadm · 静态 Pod 位于 cp-1（10.0.0.10）"],
      ["顺序", "API Server → Controller → kubelet"],
      ["应用状态", "持续提供服务 · 每次先从待升级的 Node 迁出"],
    ],
  },
  steps: [
    {
      title: "版本偏差策略",
      subtitle: "哪些版本可以同时运行",
      body: "升级期间，不同版本的组件会同时运行，版本偏差策略规定了哪些组合受支持。API Server 应先升级，保持在最新的版本，每次只跨一个次版本，不能直接从 1.36 升到 1.38。Controller Manager 和 Scheduler 最多可比 API Server 低一个次版本，不能比它新。kubelet 最多可低三个次版本，也不能更新。kubectl 则可以高或低一个次版本。所以即使所有 kubelet 都还在 1.36，Control Plane 也能先升级到 1.37。",
      facts: [
        ["API Server", "最先升级 · 每次一个次版本"],
        ["Controller、Scheduler", "不能比 API Server 新 · 最多低一个次版本"],
        ["kubelet", "不能更新 · 最多低三个次版本"],
        ["kubectl", "与 API Server 相差不超过一个次版本"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2"],
      events: [
        ev({
          id: "up1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "查看当前版本", path: ["you", "api"],
          says: `你检查了各组件的版本，当前都是 ${FROM}。`,
          info: "kubectl version · kubectl get nodes",
          decoded: [
            sec("GET /version", [["gitVersion", FROM, true]]),
            sec("Node 列表", [["cp-1", `control-plane · ${FROM}`], ["node-1", FROM], ["node-2", FROM]]),
          ],
        }),
        ev({
          id: "up2", at: 400, src: "kubectl", dst: "kubectl", layer: "control", size: " - ", title: "确认兼容组合", path: ["you", "you"],
          says: "版本偏差策略允许 Control Plane 比各 Node 的 kubelet 高一个次版本，因此可以分阶段升级。",
          info: `目标版本 ${TO} · kubelet 可以先留在 1.36，轮到它时再升级`,
          decoded: [sec("升级期间允许的版本差异", [["API Server 1.37，kubelet 1.36", "✓ kubelet 可以更旧", true], ["API Server 1.36，Controller Manager 1.37", "✗ 不能比 API Server 更新"], ["kubectl 1.37，API Server 1.36", "✓ 允许相差一个次版本"], ["从 1.36 直接升到 1.38", "✗ 不能跳过次版本"]])],
        }),
      ],
    },
    {
      title: "规划升级",
      subtitle: "先更新 kubeadm，再预览变更",
      body: `先在 cp-1 上升级 kubeadm 本身。Kubernetes 软件包来自 pkgs.k8s.io，每个次版本有独立仓库，所以安装 kubeadm 1.37.2 前，先把 apt 软件源指向 v1.37。随后运行 kubeadm upgrade plan。它会检查集群健康状况，从 kubeadm-config 这个 ConfigMap 读取配置，列出计划中的变更。它不会替你找出还在使用新版已移除 API 的资源清单。你得另外检查这些清单，API Server 也提供了相应指标。`,
      facts: [
        ["软件源", "pkgs.k8s.io/core:/stable:/v1.37/deb/"],
        ["kubeadm", "1.37.2 · 最先安装"],
        ["计划检查", "健康状况、当前和目标版本、配置"],
        ["未检查", "你的资源清单使用的 API 版本"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd"],
      events: [
        ev({
          id: "up3", at: 60000, src: KUBEADM, dst: KUBEADM, layer: "node", size: " - ", title: "安装 kubeadm 1.37.2", path: ["api", "api"],
          says: "你在 cp-1 上将软件源切换到 v1.37，安装新版 kubeadm。",
          info: `apt-mark unhold kubeadm && apt-get update && ${APT} && apt-mark hold kubeadm`,
          decoded: [
            sec("/etc/apt/sources.list.d/kubernetes.list", [["之前", "https://pkgs.k8s.io/core:/stable:/v1.36/deb/ /"], ["之后", "https://pkgs.k8s.io/core:/stable:/v1.37/deb/ /", true]]),
            sec("为什么锁定版本", [["apt-mark hold", "避免日常执行 apt upgrade 时自动升级 Kubernetes 软件包"]]),
          ],
        }),
        ev({
          id: "up4", at: 75000, src: KUBEADM, dst: API, layer: "api", size: "8 KB", title: "预览升级计划", path: ["api", "api"],
          says: "kubeadm 检查集群，打印升级到 1.37.2 会产生的变更。",
          info: "kubeadm upgrade plan",
          decoded: [
            sec("检查项", [["API Server", "可以访问"], ["Node", "全部处于 Ready 状态"], ["Control Plane", "健康"], ["config", "kube-system/kubeadm-config"]]),
            sec("各组件版本", [["kube-apiserver", `${FROM} → ${TO}`, true], ["kube-controller-manager", `${FROM} → ${TO}`], ["kube-scheduler", `${FROM} → ${TO}`], ["kube-proxy", `${FROM} → ${TO}`], ["CoreDNS · etcd", "使用该发行版随附的版本"], ["kubelet", "手动逐个 Node 升级"]]),
            sec("接下来要执行的命令", [["下一步", `kubeadm upgrade apply ${TO}`]]),
          ],
        }),
        ev({
          id: "up5", at: 90000, src: "kubectl", dst: API, layer: "api", size: "1.1 KB", title: "谁还在用旧 API", path: ["you", "api"],
          says: "你查询 API Server，看看客户端最近调用过哪些已弃用的 API。",
          info: "kubectl get --raw /metrics | grep apiserver_requested_deprecated_apis",
          decoded: [
            sec("指标", [["apiserver_requested_deprecated_apis", "每种被调用的已弃用 API 组、版本和资源组合各有一条时间序列"], ["removed_release 标签", "移除该 API 的版本", true]]),
            sec("同时发生的事", [["客户端", "每次调用已弃用的 API 都会收到 Warning 响应头"], ["弃用指南", "列出各版本会移除的内容"]]),
          ],
          note: "如果资源清单使用的 API 版本被移除，升级后就无法再提交这份清单。继续调用该版本的 Controller 会收到 404。已经存进 etcd 的对象通常仍在，API Server 可以通过还支持的版本提供这些对象。",
        }),
      ],
    },
    {
      title: "执行升级",
      subtitle: "备份、续签证书、更新清单",
      body: "kubeadm upgrade apply v1.37.2 会再次检查集群，确认能拉取新镜像，把当前静态 Pod 清单和 etcd 数据备份到 /etc/kubernetes/tmp。默认还会续签 Control Plane 证书。之后它逐个改写 /etc/kubernetes/manifests 下的静态 Pod 清单。实际启动容器的是 cp-1 上的 kubelet。它监视这个目录，文件一变就替换相应的 Pod。kubeadm 每次都会等这个组件恢复健康，再继续下一个。",
      facts: [
        ["命令", `kubeadm upgrade apply ${TO}`],
        ["备份位置", "/etc/kubernetes/tmp/kubeadm-backup-*"],
        ["证书", "默认续签 · 可用 --certificate-renewal=false 跳过"],
        ["清单", "/etc/kubernetes/manifests · cp-1 的 kubelet 读取"],
      ],
      view: "cluster",
      focus: ["api", "etcd", "kcm", "sched"],
      events: [
        ev({
          id: "up6", at: 120000, src: KUBEADM, dst: API, layer: "api", size: "2 KB", title: "预检和拉取镜像", path: ["api", "api"],
          says: "kubeadm 再次检查集群，把 1.37.2 的镜像拉到 cp-1。",
          info: `kubeadm upgrade apply ${TO}`,
          decoded: [
            sec("预检", [["API Server", "可以访问"], ["Node", "全部处于 Ready 状态"], ["版本差异", `${FROM} → ${TO} · 相差一个次版本 ✓`, true]]),
            sec("镜像", [["registry.k8s.io/kube-apiserver", TO], ["registry.k8s.io/kube-controller-manager", TO], ["registry.k8s.io/kube-scheduler", TO], ["registry.k8s.io/kube-proxy", TO]]),
          ],
        }),
        ev({
          id: "up7", at: 150000, src: KUBEADM, dst: "etcd", layer: "state", size: " - ", title: "备份", path: ["etcd", "etcd"],
          says: "kubeadm 复制现有清单和 etcd 数据目录，方便某一步失败时回滚。",
          info: "/etc/kubernetes/tmp/kubeadm-backup-manifests-… · kubeadm-backup-etcd-…",
          decoded: [
            sec("备份", [["kubeadm-backup-manifests-<date>-<time>", "4 份静态 Pod 清单", true], ["kubeadm-backup-etcd-<date>-<time>", "/var/lib/etcd 的一份副本"], ["清理", "手动清理 · kubeadm 会保留它们"]]),
            sec("etcd", [["升级结果", "仅当新版本使用更新的 etcd 时才升级 · --etcd-upgrade"], ["重启期间", "发给 API Server 的请求会暂停"]]),
          ],
          note: "这些备份用于 kubeadm 回滚当前步骤。升级前仍应自行创建 etcd 快照并复制到其他机器，下一课会演示怎么做。",
        }),
        ev({
          id: "up8", at: 152000, src: KUBEADM, dst: KUBEADM, layer: "control", size: " - ", title: "续签证书", path: ["api", "api"],
          says: "kubeadm 续签 Control Plane 证书，一年的有效期从现在重新计算。",
          info: "/etc/kubernetes/pki · 续期 1 年",
          decoded: [sec("续期结果", [["apiserver.crt · apiserver-kubelet-client.crt", "从现在起 1 年", true], ["front-proxy-client.crt 与 etcd 证书", "从现在起 1 年"], ["admin.conf · controller-manager.conf · scheduler.conf", "内部换成了新客户端证书"], ["CA 证书", "不变 · 10 年"]])],
        }),
        ev({
          id: "up9", at: 155000, src: KUBEADM, dst: KCP, layer: "node", size: "4 KB", title: "更新 API Server 清单", path: ["api", "api"],
          says: "kubeadm 写入新的 kube-apiserver 清单。cp-1 上的 kubelet 发现了文件变化。",
          info: "/etc/kubernetes/manifests/kube-apiserver.yaml  image → kube-apiserver:v1.37.2",
          decoded: [
            sec("kube-apiserver.yaml", [["image", `registry.k8s.io/kube-apiserver:${FROM} → ${TO}`, true], ["启动参数", "根据 kubeadm-config 重新生成"]]),
            sec("cp-1 上的 kubelet", [["监听对象", "/etc/kubernetes/manifests"], ["文件变化时", "停止旧静态 Pod，启动新的静态 Pod"]]),
          ],
        }),
      ],
    },
    {
      title: "API 短暂中断",
      subtitle: "原有应用仍在服务",
      body: "这里只有一个 Control Plane Node，新 API Server 启动期间，kubectl、各个 Controller 和 kubelet 的连接都会被拒绝。不过本例中已经运行的应用无需实时访问 API。Pod 继续提供服务，kube-proxy 写入内核的 iptables 规则还在，发给 web 的请求照常得到响应。新 API Server 启动后，kubelet 会重新建立监听。随后 kubeadm 替换 Controller Manager 和 Scheduler，两个组件都要先重新取得各自的领导者租约，才开始工作。",
      facts: [
        ["API 不可用", "本例约 30 秒 · 只有一个 Control Plane Node"],
        ["Pod 与 Service", "继续运行 · 现有数据路径无需访问 API"],
        ["监听连接", "重新连接 · 继续监听或重新列出资源"],
        ["领导者租约", "kube-system/kube-controller-manager · kube-scheduler"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "sched", "node1", "node2"],
      events: [
        ev({
          id: "up10", at: 156000, src: KCP, dst: API, layer: "drop", size: " - ", title: "API Server 重启", path: ["api", "api"],
          says: "cp-1 上的 kubelet 停止旧 API Server。新服务器能应答前，所有 API 调用都会失败。",
          info: "dial tcp 10.0.0.10:6443: connect: connection refused",
          decoded: [sec("停机期间", [["kubectl", "connection refused", true], ["各 Node 的 kubelet", "无法上报状态 · 继续维持各自的 Pod 运行"], ["Controller 与 Scheduler", "无法读取或写入"], ["etcd", "不受影响"]])],
        }),
        ev({
          id: "up11", at: 170000, src: K2, dst: K2, layer: "net", size: " - ", title: "web 仍有响应", path: ["node2", "node2"],
          says: "就在这段时间里，一个发往 web 的请求通过 Service 抵达 node-2 上的 Pod，正常收到回复。",
          info: "GET / → 10.96.120.15:80 → 10.244.2.17:8080 · 200 OK",
          decoded: [sec("是否需要访问 API", [["该 Pod", "不需要 · 它是 node-2 上的一个进程"], ["kube-proxy 的规则", "不需要 · 规则已写入内核"], ["DNS", "不需要 · CoreDNS 从缓存中应答"], ["新的操作", "需要 · API 恢复前无法创建新 Pod，也无法更新端点"]])],
          note: "要是此时有 Node 故障，Control Plane 得等 API 恢复后才能处理。这也是高可用集群通常运行三个 Control Plane Node 并逐个升级的原因。",
        }),
        ev({
          id: "up12", at: 186000, src: K1, dst: API, layer: "control", size: "0.6 KB", title: "重新建立监听", path: ["node1", "api"],
          says: "新 API Server 已经就绪，各 Node 的 kubelet 重新建立监听。",
          info: "WATCH /api/v1/pods?fieldSelector=spec.nodeName=node-1&resourceVersion=…",
          decoded: [sec("重新连接", [["/readyz", "ok · kube-apiserver v1.37.2", true], ["watch", "从上次看到的 resourceVersion 继续"], ["如果版本太旧", "410 Gone → 重新列出对象，然后继续监听"]])],
        }),
        ev({
          id: "up13", at: 200000, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "Controller Manager 重新当选", path: ["kcm", "api"],
          says: "kubeadm 换上新版 Controller Manager。它先取得领导者租约，再启动各个 Controller。",
          info: "PUT kube-system/leases/kube-controller-manager · 持有者 cp-1_…",
          decoded: [sec("选举领导者", [["Lease", "kube-system/kube-controller-manager", true], ["holderIdentity", "cp-1_<新进程 ID>"], ["原因", "有多个副本时，只有持有租约的实例运行 Controller"]])],
        }),
        ev({
          id: "up14", at: 215000, src: SCHED, dst: API, layer: "control", size: "0.4 KB", title: "Scheduler 重新当选", path: ["sched", "api"],
          says: "接着轮到新 Scheduler，它同样要先取得租约。",
          info: "PUT kube-system/leases/kube-scheduler",
          decoded: [sec("选举领导者", [["Lease", "kube-system/kube-scheduler", true], ["版本", TO]])],
        }),
        ev({
          id: "up15", at: 230000, src: KUBEADM, dst: API, layer: "api", size: "12 KB", title: "升级插件，报告成功", path: ["api", "api"],
          says: "kubeadm 上传新配置，随后升级 CoreDNS 和 kube-proxy，报告升级成功。",
          info: `[upgrade/successful] SUCCESS! Your cluster was upgraded to "${TO}". Enjoy!`,
          decoded: [
            sec("上传内容", [["kube-system/kubeadm-config", TO], ["kube-system/kubelet-config", "1.37 版 kubelet 配置"]]),
            sec("附加组件", [["DaemonSet kube-proxy", `镜像 → ${TO} · 在所有 Node 滚动更新`, true], ["Deployment coredns", "Kubernetes 1.37 随附的 CoreDNS 版本"], ["时间", "最后一个 Control Plane Node 升级之后 · 本例只有一个"]]),
          ],
        }),
      ],
    },
    {
      title: "Control Plane Node 的 kubelet",
      subtitle: "Control Plane 到了 1.37，本机 kubelet 还没升",
      body: "Control Plane 已经运行 1.37，但负责运行这些静态 Pod 的 cp-1 上的 kubelet 仍是 1.36。跨次版本升级 kubelet 前需要先排空 Node。因此你先排空 cp-1，把 CoreDNS 等少数普通 Pod 迁出。然后安装新版 kubelet 和 kubectl 软件包，重启 kubelet，最后恢复调度。静态 Pod 不会被迁走，它们仍由本机的 kubelet 管理，重启后也由它接管。",
      facts: [
        ["排空", "kubectl drain cp-1 --ignore-daemonsets"],
        ["软件包", "kubelet 1.37.2 · kubectl 1.37.2"],
        ["重启", "systemctl daemon-reload · restart kubelet"],
        ["Node cp-1", `kubeletVersion ${TO}`],
      ],
      view: "cluster",
      focus: ["you", "api"],
      events: [
        ev({
          id: "up16", at: 300000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "排空 cp-1", path: ["you", "api"],
          says: "你排空 cp-1。和上一课一样，先禁止调度，再驱逐普通 Pod。",
          info: "kubectl drain cp-1 --ignore-daemonsets",
          decoded: [sec("在 cp-1 上", [["静态 Pod", "跳过 · API 不能删除静态 Pod"], ["kube-proxy, kube-flannel", "跳过 · 由 DaemonSet 管理"], ["coredns-…", "已驱逐 · 重新调度到 node-1", true]])],
        }),
        ev({
          id: "up17", at: 330000, src: KCP, dst: API, layer: "api", size: "1.4 KB", title: "cp-1 换上新版 kubelet", path: ["api", "api"],
          says: "安装新软件包后，kubelet 重启并上报新版本。",
          info: `PATCH /api/v1/nodes/cp-1/status  kubeletVersion ${TO}`,
          decoded: [
            sec("在 cp-1 上", [["apt", "kubelet='1.37.2-*' kubectl='1.37.2-*'"], ["接下来", "systemctl daemon-reload && systemctl restart kubelet"]]),
            sec("Node cp-1", [["status.nodeInfo.kubeletVersion", `${FROM} → ${TO}`, true], ["静态 Pod", "由新版 kubelet 重新启动"]]),
          ],
          note: "升级指南提醒，升级 kubelet 后，容器可能因为规约哈希值的计算方式变化而重启。先排空 Node，就能避免正在服务的应用受影响。",
        }),
        ev({
          id: "up18", at: 335000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "恢复 cp-1 调度", path: ["you", "api"],
          says: "你解除 cp-1 的不可调度标记。",
          info: "kubectl uncordon cp-1",
          decoded: [sec("Node cp-1", [["spec.unschedulable", "true → false", true], ["允许调度的 Pod", "和之前一样，只允许容忍 Control Plane 污点的 Pod"]])],
        }),
      ],
    },
    {
      title: "逐个升级 Worker Node",
      subtitle: "排空、升级、恢复调度，再换下一个",
      body: "现在轮到 Worker Node。每次只升级一个，让其余 Node 接手流量。先排空 node-1，它上面的 web Pod 会由 node-2 上的新副本替代。升级 kubeadm 后运行 kubeadm upgrade node。在 Worker Node 上，这条命令会从集群获取 1.37 的 kubelet 配置并写入磁盘。升级 kubelet 软件包，重启服务，Node 就会上报新版本。恢复调度。再对 node-2 重复相同过程，这一次它的应用 Pod 会在 node-1 上重建。",
      facts: [
        ["逐个进行", "先 node-1，再 node-2"],
        ["kubeadm upgrade node", "写入 /var/lib/kubelet/config.yaml"],
        ["先排空", "跨次版本升级 kubelet 前需要排空 Node"],
        ["最终版本", `所有 Node 都运行 ${TO}`],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2"],
      events: [
        ev({
          id: "up19", at: 400000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "排空 node-1", path: ["you", "api"],
          says: "你排空 node-1。它的 web Pod 被驱逐，替代 Pod 在 node-2 上启动。",
          info: "kubectl drain node-1 --ignore-daemonsets",
          pods: { node1: ["other"], node2: ["other", "v1", "v1", "v1"] },
          decoded: [sec("排空 Node", [["web-…-kq9tw", "已驱逐 · 在 node-2 上补建", true], ["DaemonSet 管理的 Pod", "留在原处"], ["PodDisruptionBudgets", "若 web 配置了中断预算，就遵守该预算"]])],
        }),
        ev({
          id: "up20", at: 420000, src: "kubeadm · node-1", dst: API, layer: "api", size: "2.6 KB", title: "更新 Node 配置", path: ["node1", "api"],
          says: "node-1 上的新版 kubeadm 取得 1.37 的 kubelet 配置，写入磁盘。",
          info: "kubeadm upgrade node",
          decoded: [sec("在 Worker Node 上", [["读取", "kube-system/kubelet-config"], ["写入", "/var/lib/kubelet/config.yaml", true], ["Control Plane", "这里无需操作"]])],
        }),
        ev({
          id: "up21", at: 450000, src: K1, dst: API, layer: "api", size: "1.4 KB", title: "node-1 升到 1.37", path: ["node1", "api"],
          says: "升级并重启 kubelet 后，node-1 上报 v1.37.2。",
          info: `PATCH /api/v1/nodes/node-1/status  kubeletVersion ${TO}`,
          decoded: [sec("node-1", [["apt", "kubelet='1.37.2-*' · 然后重启"], ["kubeletVersion", `${FROM} → ${TO}`, true], ["kube-proxy", `已是 ${TO} · 在更新附加组件时完成`]])],
        }),
        ev({
          id: "up22", at: 455000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "恢复 node-1 调度", path: ["you", "api"],
          says: "你恢复 node-1 的调度。原来的 Pod 不会自行迁回。",
          info: "kubectl uncordon node-1",
          decoded: [sec("node-1", [["spec.unschedulable", "true → false", true], ["Pod", "只有 DaemonSet 管理的 Pod，直到有新 Pod 被调度过来"]])],
        }),
        ev({
          id: "up23", at: 500000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "排空 node-2", path: ["you", "api"],
          says: "现在轮到 node-2。它的三个 web Pod 陆续被驱逐，替代副本都落在 node-1。",
          info: "kubectl drain node-2 --ignore-daemonsets",
          pods: { node1: ["other", "v1", "v1", "v1"], node2: ["other"] },
          decoded: [sec("排空 Node", [["node-2 上的 web Pod", "3 个 · 驱逐后在 node-1 上补建", true], ["node-1", `已是 ${TO}`]])],
        }),
        ev({
          id: "up24", at: 560000, src: K2, dst: API, layer: "api", size: "1.4 KB", title: "node-2 升到 1.37", path: ["node2", "api"],
          says: "执行 kubeadm upgrade node，升级并重启 kubelet 后，node-2 上报 v1.37.2。你恢复了它的调度。",
          info: `PATCH /api/v1/nodes/node-2/status  kubeletVersion ${TO}`,
          decoded: [sec("Node 列表", [["cp-1", TO], ["node-1", TO], ["node-2", `${FROM} → ${TO}`, true]])],
        }),
      ],
    },
    {
      title: "升级之外还要检查什么",
      subtitle: "插件、托管集群和多集群",
      body: "kubeadm 只升级它自己安装的组件。集群里的 CNI 插件、Ingress Controller、CSI 驱动和各类 Operator 都有自己的版本及兼容范围。最好在动手前就逐个确认它们支持 1.37。托管服务处理 Node 的方式通常不同，会先增加运行新版的 Node，再排空并删除旧 Node。管理很多集群时，可以先升级少数集群，观察无误后再分批推进。",
      facts: [
        ["兼容性检查", "CNI、Ingress、CSI、Operator 是否支持 1.37"],
        ["托管 Node", "通常用新 Node 替换旧 Node"],
        ["多个集群", "分批升级 · 每批后检查"],
        ["下个次版本", "1.38 · 再走同样的流程"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2"],
      events: [
        ev({
          id: "up25", at: 600000, src: "kubectl", dst: API, layer: "api", size: "1.2 KB", title: "全部升到 1.37", path: ["you", "api"],
          says: "本次升级的组件都上报 1.37.2。其他独立安装的组件仍保留各自原来的版本。",
          info: "kubectl get nodes · kubectl version",
          decoded: [
            sec("Node 列表", [["cp-1 · node-1 · node-2", `Ready · ${TO}`, true], ["服务端", TO]]),
            sec("kubeadm 不负责的部分", [["kube-flannel", "查看发行说明，确认是否支持 1.37"], ["Ingress Controller 与 CSI 驱动", "同样查阅发行说明"], ["自建的 Operator", "检查它们使用的客户端库和调用的 API"]]),
            sec("托管集群", [["Control Plane", "由服务商升级"], ["Node", "滚动替换 · 先加入运行 1.37 的新 Node，再腾空并移除旧 Node"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "安装 kubeadm，预览计划", layer: "node", start: 60000, duration: 60000 },
    { value: "t2", label: "执行预检、备份、续签证书", layer: "control", start: 120000, duration: 35000 },
    { value: "t3", label: "API Server 不可用", layer: "drop", start: 156000, duration: 30000 },
    { value: "t4", label: "Controller 和插件", layer: "control", start: 186000, duration: 44000 },
    { value: "t5", label: "cp-1 的 kubelet", layer: "node", start: 300000, duration: 35000 },
    { value: "t6", label: "先 node-1，再 node-2", layer: "node", start: 400000, duration: 165000 },
  ],
  timingNote: "时间来自一次小集群的示例升级。真实集群往往把大部分时间花在排空 Node 上。API 中断多久取决于 API Server 的启动速度和 etcd 的情况。",
  summary: {
    title: "一次升级一个组件",
    body: "按照版本偏差策略允许的顺序逐个替换组件。先更新 kubeadm，再升级 API Server、Controller 和插件，最后依次排空 Node 并升级各自的 kubelet。对于 Control Plane，kubeadm 改写静态 Pod 清单，由 cp-1 的 kubelet 负责重启组件。唯一的 API Server 重启时，暂时无法通过 API 更改集群，现有工作负载仍可继续运行。独立安装的其他组件还需要单独检查。",
    facts: [
      ["顺序", "kubeadm → API Server → Controller → 插件 → kubelet"],
      ["Control Plane", "逐个改写静态 Pod 清单"],
      ["Node", "逐个排空、升级、恢复调度"],
      ["下一课", "备份和恢复 etcd"],
    ],
  },
}
