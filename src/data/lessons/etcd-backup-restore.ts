import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const ETCD = "etcd"
const CP = "cp-1"
const K1 = "kubelet · node-1"
const K2 = "kubelet · node-2"
const TLS = "--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key"
const SNAP = "/backup/etcd-2026-11-26-0200.db"
const SNAP_REV = "2,814,307"
const LAST_REV = "2,951,822"

export const etcdBackupRestore: Lesson = {
  id: "etcd-backup-restore",
  lang: "zh-CN",
  title: "备份和恢复 etcd",
  subtitle: "从快照恢复后，Controller 如何接手",
  category: "control",
  seo: {
    title: "在 Kubernetes 中备份和恢复 etcd",
    description: "为 kubeadm 集群创建 etcd 快照，误删 shop Namespace 后用 etcdutl 恢复，观察 Controller 和 kubelet 如何处理恢复出来的旧状态。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1", "v2", "other"], node2: ["other", "v1", "v1", "v2"] },
  lanes: {
    kubectl: "you",
    [API]: "control plane", [KCM]: "control plane", [ETCD]: "control plane",
    "etcdctl · cp-1": "cp-1", "etcdutl · cp-1": "cp-1", [`kubelet · ${CP}`]: "cp-1", [`kubeadm · ${CP}`]: "cp-1",
    [K1]: "node-1", [K2]: "node-2",
    "s3://kubelearn-backups": "S3",
  },
  overview: {
    body: "集群的 API 对象都保存在 etcd 中。凌晨 02:00，系统创建了一份快照。10:41，有人误删 shop Namespace，店铺应用的 Deployment、Service、Secret 和 Pod 随之消失。你决定恢复 02:00 的快照。快照里究竟有什么？为什么要停掉 API Server 才能替换 etcd 数据？恢复之后，客户端如何处理时间倒退的问题？这段时间里的其他改动又会怎样？",
    facts: [
      ["快照", `02:00 · 修订号 ${SNAP_REV}`],
      ["事故", "10:41 · kubectl delete namespace shop"],
      ["恢复", "etcdutl snapshot restore · 创建新的数据目录"],
      ["丢失内容", "02:00 之后的所有 API 状态变更"],
    ],
  },
  steps: [
    {
      title: "etcd 里有什么",
      subtitle: "保存的是 API 对象",
      body: "etcd 把每个对象保存在 /registry 下的一个键里，例如 /registry/pods/shop/cart-…、/registry/secrets/shop/db-password。每次写入都会获得一个修订号，也就是这里客户端看到的 resourceVersion。快照记录的是这些对象。容器镜像在镜像仓库里，卷数据在磁盘上，日志在 Node 上。如果 Secret 启用了静态加密，还需要 API Server 的加密配置和密钥才能读出来。这些信息不在 etcd 里，必须单独备份。",
      facts: [
        ["键名", "/registry/<resource>/<namespace>/<name>"],
        ["修订号", "整个集群共用一个计数器"],
        ["etcd 中不包含", "镜像 · 卷数据 · 日志"],
        ["单独备份", "加密配置和密钥、/etc/kubernetes/pki"],
      ],
      view: "cluster",
      focus: ["api", "etcd"],
      events: [
        ev({
          id: "eb1", at: 0, src: API, dst: ETCD, layer: "state", size: "1.8 KB", title: "一个对象对应一个键", path: ["api", "etcd"],
          says: "每个 API 对象都对应 etcd 中的一个键。写入 Pod 时会写入相应的键，同时提高修订号。",
          info: "PUT /registry/pods/shop/cart-…-9fh2k",
          decoded: [
            sec("本集群中的键", [["/registry/pods/…", "Pod"], ["/registry/deployments/…", "Deployment"], ["/registry/secrets/…", "Secret · 如已配置加密则加密存放"], ["/registry/namespaces/shop", "Namespace 本身"]]),
            sec("未存入 etcd 的内容", [["容器镜像", "存放在镜像仓库，Node 上有缓存"], ["持久卷数据", "数据在磁盘上，etcd 里只有 PV 对象", true], ["日志与指标", "在 Node 上或监控系统中"]]),
          ],
          note: "如果丢失 API Server EncryptionConfiguration 所需的密钥，即使有快照也读不出其中的加密数据。要把密钥与快照分开妥善保存。",
        }),
      ],
    },
    {
      title: "创建快照",
      subtitle: "取同一修订版本，复制到 Node 外",
      body: "02:00，cp-1 上的 CronJob 使用 etcd 自己的 CA 和客户端证书运行 etcdctl snapshot save。etcd 以数据流的形式发来整个数据库在某个修订版本上的副本，所以即使期间还有写入，快照内容也保持一致。etcdutl snapshot status 可以显示快照的哈希值、修订号、键的数量和文件大小。只放在 cp-1 上的快照可能跟着 cp-1 一起丢失，所以还要把它复制出去。",
      facts: [
        ["命令", "etcdctl snapshot save"],
        ["快照对应", `修订号 ${SNAP_REV}`],
        ["大小", "48 MB · 3,912 个键"],
        ["存放位置", "Node 外的对象存储"],
      ],
      view: "cluster",
      focus: ["etcd"],
      events: [
        ev({
          id: "eb2", at: 1000, src: "etcdctl · cp-1", dst: ETCD, layer: "state", size: "48 MB", title: "保存快照", path: ["etcd", "etcd"],
          says: "etcdctl 向 etcd 请求快照，并把收到的数据写入文件。",
          info: `etcdctl ${TLS} snapshot save ${SNAP}`,
          decoded: [
            sec("gRPC", [["服务", "Maintenance/Snapshot · 数据流"], ["内容", "某个修订号对应的完整数据库", true], ["运行期间", "etcd 继续提供读写服务"]]),
            sec("TLS", [["--cacert", "/etc/kubernetes/pki/etcd/ca.crt · etcd 自己的 CA"], ["--cert · --key", "该 CA 签发的客户端证书"]]),
          ],
        }),
        ev({
          id: "eb3", at: 4000, src: "etcdutl · cp-1", dst: "etcdutl · cp-1", layer: "state", size: " - ", title: "检查快照", path: ["etcd", "etcd"],
          says: "etcdutl 读取快照文件，打印其中的概要信息。",
          info: `etcdutl --write-out=table snapshot status ${SNAP}`,
          decoded: [sec("快照状态", [["HASH", "7ef3a1c9"], ["REVISION", SNAP_REV, true], ["TOTAL KEYS", "3,912"], ["TOTAL SIZE", "48 MB"]])],
          note: "etcdctl snapshot status 已弃用。现在由 etcdutl 直接读取文件，无需运行中的 etcd 服务。",
        }),
        ev({
          id: "eb4", at: 9000, src: "etcdctl · cp-1", dst: "s3://kubelearn-backups", layer: "net", size: "48 MB", title: "复制到 Node 外", path: ["etcd", "etcd"],
          says: "快照被上传到独立的存储中，即使 cp-1 损坏也能保留。",
          info: `aws s3 cp ${SNAP} s3://kubelearn-backups/etcd/`,
          decoded: [sec("需要一同保存的内容", [["快照", "在 Node 之外按版本保存", true], ["/etc/kubernetes/pki", "集群的 CA 证书和密钥"], ["EncryptionConfiguration", "连同它的密钥单独保存"]])],
        }),
      ],
    },
    {
      title: "发生误删",
      subtitle: "kubectl delete namespace shop",
      body: "10:41，有人在错误的集群上运行了 kubectl delete namespace shop。Namespace 变成 Terminating。Controller Manager 里的 Namespace Controller 开始逐类删除其中的 Deployment、ReplicaSet、Service、ConfigMap、Secret 和 Pod。kubelet 停止 shop 的各个 Pod。等里面的资源清空，Controller 移除 Namespace 的 kubernetes finalizer，Namespace 本身也消失了。Kubernetes 没有直接撤销这次删除的功能。",
      facts: [
        ["10:41", "kubectl delete namespace shop"],
        ["阶段", "Terminating，随后消失"],
        ["执行删除", "Namespace Controller · 清理内部所有资源"],
        ["当前 etcd 修订号", LAST_REV],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2"],
      events: [
        ev({
          id: "eb5", at: 31000000, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "删除 shop Namespace", path: ["you", "api"],
          says: "Namespace 被标记删除，进入 Terminating 状态。",
          info: "DELETE /api/v1/namespaces/shop",
          decoded: [sec("Namespace shop", [["metadata.deletionTimestamp", "10:41:07", true], ["status.phase", "Active → Terminating"], ["spec.finalizers", "[kubernetes] · 清空 Namespace 后才允许删除"]])],
        }),
        ev({
          id: "eb6", at: 31000400, src: KCM, dst: API, layer: "control", size: "6 KB", title: "清空 Namespace", path: ["kcm", "api"],
          says: "Namespace Controller 按类型逐一清理 shop 里的所有对象。",
          info: "DELETE /apis/apps/v1/namespaces/shop/deployments · …/services · …/secrets · …/pods",
          decoded: [sec("shop 中已删除的资源", [["Deployment", "cart · checkout", true], ["Service", "cart · checkout"], ["Secret 和 ConfigMap", "db-password · cart-config"], ["Pod", "cart-…-9fh2k · checkout-…-r2x7m"]])],
        }),
        ev({
          id: "eb7", at: 31000600, src: API, dst: K1, layer: "control", size: "2.4 KB", title: "停止 shop 的 Pod", path: ["api", "node1"],
          says: "各 Node 的 kubelet 看到自己负责的 shop Pod 被删除，开始停止它们。",
          info: "WATCH MODIFIED Pod cart-…-9fh2k (deletionTimestamp)",
          pods: { node1: ["other", "v1", "terminating", "other"], node2: ["other", "v1", "v1", "terminating"] },
          decoded: [sec("Node 列表", [["node-1", "cart-…-9fh2k · SIGTERM", true], ["node-2", "checkout-…-r2x7m · SIGTERM"]])],
        }),
        ev({
          id: "eb8", at: 31035000, src: KCM, dst: API, layer: "control", size: "0.3 KB", title: "shop 消失", path: ["kcm", "api"],
          says: "Namespace 内部已经清空，Controller 移除 finalizer，Namespace 随之消失。",
          info: "PUT /api/v1/namespaces/shop/finalize · spec.finalizers []",
          pods: { node1: ["other", "v1", "other"], node2: ["other", "v1", "v1"] },
          decoded: [sec("etcd", [["/registry/namespaces/shop", "已删除", true], ["修订号", LAST_REV], ["02:00 的快照", `修订号 ${SNAP_REV} · shop 仍在其中`]])],
        }),
      ],
    },
    {
      title: "恢复快照",
      subtitle: "停掉 API Server，创建新数据目录",
      body: "恢复操作会替换 etcd 数据，因此不能再让任何组件往里面写。你在 cp-1 上把 kube-apiserver 的清单移出 /etc/kubernetes/manifests，kubelet 随即停止 API Server。etcdutl snapshot restore 根据快照建出一份全新的数据目录，使用新的集群 ID。你把 etcd 清单中的数据卷指向新目录，kubelet 便用它重启 etcd。然后再把 API Server 清单移回原处。",
      facts: [
        ["停止", "将 kube-apiserver.yaml 移出 /etc/kubernetes/manifests"],
        ["恢复", "etcdutl snapshot restore --data-dir /var/lib/etcd-restore"],
        ["etcd 清单", "hostPath etcd-data → /var/lib/etcd-restore"],
        ["有多个 etcd 成员时", "所有成员都要从同一份快照恢复"],
      ],
      view: "cluster",
      focus: ["api", "etcd"],
      events: [
        ev({
          id: "eb9", at: 31500000, src: `kubelet · ${CP}`, dst: API, layer: "drop", size: " - ", title: "停止 API Server", path: ["api", "api"],
          says: "你把 API Server 清单移到目录外。cp-1 的 kubelet 停止对应的 Pod，集群 API 暂时不可用。",
          info: "mv /etc/kubernetes/manifests/kube-apiserver.yaml /root/",
          decoded: [sec("原因", [["恢复操作", "会替换 etcd 正在使用的数据"], ["是否有 API Server 在运行", "会写入 etcd，导致客户端状态混乱", true], ["运行中的 Pod", "继续运行 · 它们不依赖 API"]])],
        }),
        ev({
          id: "eb10", at: 31560000, src: "etcdutl · cp-1", dst: ETCD, layer: "state", size: "48 MB", title: "从快照恢复", path: ["etcd", "etcd"],
          says: "etcdutl 读取快照并写出新的数据目录。",
          info: `etcdutl --data-dir /var/lib/etcd-restore snapshot restore ${SNAP} --bump-revision 1000000000 --mark-compacted`,
          decoded: [
            sec("恢复结果", [["数据", `修订号 ${SNAP_REV} 对应的数据库`, true], ["成员 ID 和集群 ID", "生成新的 ID，避免意外重新加入旧集群"]]),
            sec("Kubernetes 需要的额外处理", [["--bump-revision 1000000000", "新写入的修订号远大于客户端见过的所有修订号"], ["--mark-compacted", "终止从较新修订号开始的 watch，客户端必须重新获取列表"]]),
          ],
          note: "etcdctl snapshot restore 已弃用。从 etcd v3.6 起，恢复快照由 etcdutl 负责。",
        }),
        ev({
          id: "eb11", at: 31600000, src: `kubelet · ${CP}`, dst: ETCD, layer: "state", size: " - ", title: "让 etcd 使用恢复的数据", path: ["etcd", "etcd"],
          says: "你把 etcd 清单指向新目录，kubelet 用这份数据重新启动 etcd。",
          info: "/etc/kubernetes/manifests/etcd.yaml  volumes[etcd-data].hostPath.path=/var/lib/etcd-restore",
          decoded: [sec("etcd.yaml", [["etcd-data 的 hostPath", "/var/lib/etcd → /var/lib/etcd-restore", true], ["kubeadm-config", "还要设置 etcd.local.dataDir，否则下次 kubeadm 升级会把旧路径写回去"]])],
        }),
        ev({
          id: "eb12", at: 31660000, src: `kubelet · ${CP}`, dst: API, layer: "api", size: " - ", title: "API Server 恢复", path: ["api", "etcd"],
          says: "你把 API Server 清单移回原处。它重新启动，从恢复后的 etcd 读取数据。",
          info: "mv /root/kube-apiserver.yaml /etc/kubernetes/manifests/",
          decoded: [sec("API Server", [["/readyz", "ok"], ["Namespace shop", "Active · 与 02:00 时一致", true]])],
        }),
      ],
    },
    {
      title: "时间倒退了",
      subtitle: "客户端缓存比集群状态更新",
      body: `恢复前，监听 API 的客户端已经看到修订号 ${LAST_REV}，而恢复出来的 etcd 只有 02:00 的数据。如果不加额外参数，新写入可能复用客户端曾经见过的修订号，导致监听悄悄漏掉变更。这里用 --bump-revision 推高修订号，再用 --mark-compacted 把之前的历史标为已压缩。旧的监听就会收到错误，API Server 返回 410 Gone，客户端重新列出资源并重建缓存。文档还建议重启 Controller Manager、Scheduler 和 kubelet，避免继续根据过时的数据采取行动。`,
      facts: [
        ["客户端见过", `修订号 ${LAST_REV}`],
        ["恢复后的 etcd", `保留修订号 ${SNAP_REV} 时的状态 · 新写入从 1,002,814,307 之后开始`],
        ["旧的监听请求", "410 Gone → 重新列出资源"],
        ["重启组件", "Controller Manager、Scheduler 和 kubelet"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "sched", "node1", "node2"],
      events: [
        ev({
          id: "eb13", at: 31661000, src: K1, dst: API, layer: "drop", size: "0.3 KB", title: "410 Gone", path: ["node1", "api"],
          says: "node-1 的 kubelet 尝试从上次看到的修订号恢复监听。这个版本现在已标记为压缩清理。",
          info: "GET /api/v1/pods?watch=true&resourceVersion=2951790 → 410 Gone",
          decoded: [sec("watch 监听", [["resourceVersion", "2951790 · 恢复前见到的版本"], ["etcd", "已标记为压缩，无法重放"], ["应答", "410 Gone · too old resource version", true]])],
        }),
        ev({
          id: "eb14", at: 31661200, src: K1, dst: API, layer: "api", size: "8 KB", title: "重新获取列表", path: ["node1", "api"],
          says: "kubelet 从头列出本机 Pod，再从新修订号开始监听。",
          info: "GET /api/v1/pods?fieldSelector=spec.nodeName=node-1 → resourceVersion 1002814309",
          decoded: [sec("重新获取列表", [["resourceVersion", "1002814309 · 高于之前见过的所有版本", true], ["包含的内容", "再次出现 cart-…-9fh2k · 来自快照"]])],
          note: "Controller Manager、Scheduler、CoreDNS 和 kube-proxy 中的 Informer 也会经历同样的过程。和“List 和 Watch”那一课一样，410 表示需要重新获取列表。",
        }),
        ev({
          id: "eb15", at: 31700000, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "重启 Controller", path: ["kcm", "api"],
          says: "你重启 Controller Manager 和 Scheduler，它们重新取得领导者租约，再次列出所需资源。",
          info: "kubectl -n kube-system delete pod kube-controller-manager-cp-1 kube-scheduler-cp-1",
          decoded: [sec("为什么重启", [["Informer 缓存", "基于恢复前的事件构建", true], ["选举用的 Lease", "恢复到 02:00 的状态 · 持有者进程可能早已不存在"], ["文档建议", "重启 kube-scheduler、kube-controller-manager 和 kubelet"]])],
        }),
      ],
    },
    {
      title: "Controller 重新检查集群状态",
      subtitle: "shop 回来了，02:00 到 10:41 的改动没了",
      body: "恢复后的 etcd 里有 shop Namespace 和里面的所有对象，包括仍绑定到原 Node 的 Pod 对象。kubelet 发现这些本应运行的 Pod，重新启动它们的容器。Controller 把恢复出来的期望状态与 Node 现状对比，处理剩下的差异。02:00 以后的改动已从 API 中消失。09:15 修改过的 ConfigMap 回到了旧值。08:30 创建的调试 Pod 在恢复后的记录里从未存在，负责它的 kubelet 会把它停掉。",
      facts: [
        ["shop", "已恢复 · Pod 重新启动"],
        ["02:00 后修改的对象", "修改丢失 · 回到 02:00 的值"],
        ["02:00 后创建的对象", "API 中没有记录 · kubelet 停止相应 Pod"],
        ["可能丢失", "上次快照以来的所有对象变更"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2"],
      events: [
        ev({
          id: "eb16", at: 31702000, src: API, dst: K1, layer: "control", size: "2.4 KB", title: "cart 恢复", path: ["api", "node1"],
          says: "node-1 的 kubelet 发现 cart-…-9fh2k 分配给自己，再次启动它。",
          info: "cart-…-9fh2k · nodeName=node-1 · 本机没有运行这个 Pod",
          pods: { node1: ["other", "v1", "starting", "other"], node2: ["other", "v1", "v1", "starting"] },
          decoded: [sec("从快照恢复的内容", [["Pod cart-…-9fh2k", "名称和 UID 不变，仍绑定到 node-1", true], ["状态", "显示 Running · kubelet 更新之前仍是旧状态"], ["kubelet", "创建新的沙箱和容器"]])],
        }),
        ev({
          id: "eb17", at: 31702500, src: K1, dst: K1, layer: "drop", size: " - ", title: "API 里消失的 Pod", path: ["node1", "node1"],
          says: "node-1 还运行着一个 08:30 创建的 Pod。快照里没有它的记录，kubelet 将它停止。",
          info: "debug · API 中已无记录 · 已终止",
          pods: { node1: ["other", "v1", "starting", "terminating"] },
          decoded: [sec("node-1", [["Pod debug", "kubectl run debug --image=busybox · 08:30", true], ["恢复后的 etcd 中", "否"], ["kubelet", "停止找不到对应 API 对象的 Pod"]])],
        }),
        ev({
          id: "eb18", at: 31730000, src: K1, dst: API, layer: "api", size: "1.4 KB", title: "状态重新稳定", path: ["node1", "api"],
          says: "shop 的 Pod 再次运行并就绪。现在的集群状态以 02:00 的快照为基础，又叠加了恢复后各 Controller 做出的调整。",
          info: "PATCH …/pods/cart-…-9fh2k/status  Ready=True",
          pods: { node1: ["other", "v1", "v2"], node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("丢失的内容", [["ConfigMap cart-config", "回到 02:00 的值 · 09:15 的修改已丢失"], ["Pod debug", "已消失 · 它是 08:30 才创建的"], ["卷上的数据", "未改变 · etcd 从未存储过这份数据"]])],
          note: "PersistentVolume 上的数据不会随 etcd 一起回滚。即使数据库的 PVC 恢复到了 02:00，只要原来的卷还在，数据库看到的仍可能是 10:41 的数据。两者能否配合需要核对，这也是卷数据要单独备份的原因。",
        }),
      ],
    },
    {
      title: "另一种常见故障，证书过期",
      subtitle: "运行 kubeadm init 一年后",
      body: "时间还可能以另一种方式让 kubeadm 集群的 Control Plane 失去响应。默认情况下，kubeadm 签发的普通证书有效期一年，CA 证书十年。如果一直没有续期，某天 kubectl 就会报 x509: certificate has expired，API Server 也可能无法再连接 etcd 或 kubelet。kubeadm upgrade 默认会续签它管理的证书。平时可用 kubeadm certs check-expiration 查看剩余时间，必要时运行 kubeadm certs renew all，再重启 Control Plane 的静态 Pod 并更新使用中的 admin.conf 副本。",
      facts: [
        ["有效期", "普通证书 1 年 · CA 证书 10 年"],
        ["检查", "kubeadm certs check-expiration"],
        ["处理", "kubeadm certs renew all · 重启静态 Pod"],
        ["kubelet", "自行轮换客户端证书"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd"],
      events: [
        ev({
          id: "eb19", at: 31800000, src: "kubectl", dst: API, layer: "drop", size: " - ", title: "证书已过期", path: ["you", "api"],
          says: "集群已经一年没有升级或续签证书，kubectl 的 TLS 握手失败。",
          info: "tls: failed to verify certificate: x509: certificate has expired or is not yet valid",
          decoded: [sec("过期的证书", [["apiserver.crt", "API Server 的服务端证书", true], ["admin.conf", "文件内的客户端证书"], ["apiserver-etcd-client.crt", "API Server 也无法访问 etcd"]])],
        }),
        ev({
          id: "eb20", at: 31860000, src: `kubeadm · ${CP}`, dst: `kubeadm · ${CP}`, layer: "control", size: " - ", title: "检查并续期", path: ["api", "api"],
          says: "你在 cp-1 上用 kubeadm 找出过期证书并续签。",
          info: "kubeadm certs check-expiration · kubeadm certs renew all",
          decoded: [
            sec("检查有效期 · check-expiration", [["列", "CERTIFICATE · EXPIRES · RESIDUAL TIME · CERTIFICATE AUTHORITY · EXTERNALLY MANAGED"], ["apiserver", "已过期", true], ["ca", "还剩 9 年"]]),
            sec("执行 renew all 后", [["重启", "Control Plane 的静态 Pod · 它们只在启动时读取证书"], ["你", "cp /etc/kubernetes/admin.conf ~/.kube/config"], ["kubelet.conf", "由 kubelet 自动轮换，kubeadm 不负责续期"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "创建、检查并复制快照", layer: "state", start: 1000, duration: 8000 },
    { value: "t2", label: "Namespace 被删除", layer: "control", start: 31000000, duration: 35000 },
    { value: "t3", label: "API Server 停止", layer: "drop", start: 31500000, duration: 160000 },
    { value: "t4", label: "重新列出资源并重启 Controller", layer: "control", start: 31661000, duration: 39000 },
    { value: "t5", label: "shop 的 Pod 再次就绪", layer: "node", start: 31702000, duration: 28000 },
  ],
  timingNote: "时间来自一次示例运行。恢复快照真正的代价在于上次快照和事故之间的时间差，这期间的对象变更都会丢失。",
  summary: {
    title: "快照只代表一个时间点",
    body: "etcd 快照记录了整个集群在某个修订版本上的 API 对象。恢复时先停止 API Server，用 etcdutl 建立新数据目录，再让 etcd 使用这份数据启动。难点是客户端已经见过更新的状态。推高修订号并标记旧历史已压缩，可以让客户端重新获取列表。重启 Control Plane 组件则能丢弃旧缓存。快照之后的对象变更无法靠这份快照找回。对长期没有升级的 kubeadm 集群，还要留意证书是否过期。",
    facts: [
      ["快照", "etcdctl snapshot save · 复制到 Node 外"],
      ["恢复", "etcdutl · --bump-revision · --mark-compacted"],
      ["恢复后", "410 Gone · 重新列出资源 · 重启 Control Plane 组件"],
      ["下一课", "GKE 如何工作"],
    ],
  },
}
