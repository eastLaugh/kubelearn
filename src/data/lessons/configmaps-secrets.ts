import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const APP = "web app"

export const configmapsSecrets: Lesson = {
  id: "configmaps-secrets",
  lang: "zh-CN",
  title: "ConfigMap 与 Secret",
  subtitle: "配置怎样进入 Pod",
  category: "app",
  seo: {
    title: "Kubernetes 中的 ConfigMap 与 Secret",
    description: "ConfigMap 和 Secret 可以通过环境变量或挂载文件进入 Pod。修改配置后，哪些值会自动刷新，哪些要等容器重启才能生效？",
  },
  actors: ["you", "cp", "node2", "app-cm", "app-secret"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd", [APP]: "Pod x2kqp",
  },
  overview: {
    body: "web 应用从环境变量读取日志级别，从文件读取功能开关。配置来自一个 ConfigMap 和一个 Secret，但传递方式不同，后续更新生效的条件也不同。弄清环境变量和挂载文件各自是怎么来的，就能解释很多配置修改后看似没有生效的现象。",
    facts: [
      ["对象", "ConfigMap web-config · Secret stripe-key"],
      ["方式一", "环境变量 · 创建容器时确定"],
      ["方式二", "挂载文件 · 可以原地刷新"],
      ["Secret 中的 Base64", "只做编码，不提供加密保护"],
    ],
  },
  steps: [
    {
      title: "两个配置对象",
      subtitle: "键值对与敏感数据",
      body: "你用 kubectl 一次提交同一份文件中的两个对象。ConfigMap 是普通键值对，这里存了日志级别和一份设置文件。Secret 看起来很相似，区别是 data 中的值使用 Base64 编码。这是 API 表示字节数据的方式，任何有权读取它的人都能立即解码。要保护 Secret 在存储中的内容，还得在集群层面配置静态加密。",
      facts: [
        ["ConfigMap", "web-config · 2 个键 · 1.2 KB"],
        ["Secret", "stripe-key · 值使用 Base64 编码"],
        ["读取权限", "同其他资源一样由 RBAC 控制"],
        ["静态存储", "未启用静态加密时，etcd 中的内容可直接读取"],
      ],
      view: "cluster",
      focus: ["you", "api", "app-cm", "app-secret"],
      events: [
        ev({
          id: "cf1", at: 0, src: "kubectl", dst: "kube-apiserver", layer: "api", size: "1.6 KB", title: "一起提交", path: ["you", "api"],
          says: "kubectl 用一次 apply 提交了 ConfigMap 和 Secret。",
          info: "POST …/configmaps/web-config · POST …/secrets/stripe-key",
          res: {
            "app-cm": { kind: "configmap", name: "ConfigMap web-config", sub: "LOG_LEVEL · settings.toml", state: "creating" },
            "app-secret": { kind: "secret", name: "Secret stripe-key", sub: "api-key · base64", state: "creating" },
          },
          decoded: [
            sec("请求体 · ConfigMap web-config", [["data.LOG_LEVEL", "debug"], ["data.settings\\.toml", "log_format = \"json\"\n[features]\ncart_ab = true"]]),
            sec("请求体 · Secret stripe-key", [["type", "Opaque"], ["data.api-key", "c2tfbGl2ZV80MXA… (base64)", true], ["是否加密", "否 · 仅作编码", true]]),
          ],
          note: "为 etcd 中的对象启用静态加密，需要给 API Server 配置加密提供方，再重写已有对象。无论是否加密，都应从一开始就用 RBAC 限制谁能读取 Secret。",
        }),
      ],
    },
    {
      title: "作为环境变量",
      subtitle: "容器创建时就确定了",
      body: `Pod 规约通过 valueFrom 引用 LOG_LEVEL 所需的值。创建容器时，kubelet 会先把它解析为实际的环境变量。runc 在执行应用时将这些值传给进程，进程拿到的是当时的一份副本。现在修改 ConfigMap，不会改变运行中进程的环境变量。容器重启或创建新 Pod 时，新容器才会读到更新值。当前进程会沿用旧值直到退出。`,
      facts: [
        ["规约字段", "env[].valueFrom.configMapKeyRef"],
        ["解析者", "kubelet · 创建容器时"],
        ["设置者", "runc · 执行 execve 时"],
        ["更新影响", "仅新创建的容器"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "cf2", at: 100, src: KUBELET, dst: KUBELET, layer: "node", size: " - ", title: "解析配置引用", path: ["n2.kubelet", "n2.kubelet"],
          says: "在创建容器之前，kubelet 把引用的键解析为具体的值。",
          info: "env[0]: valueFrom → LOG_LEVEL=debug",
          decoded: [sec("从配置到实际运行", [["spec", "valueFrom.configMapKeyRef web-config/LOG_LEVEL"], ["解析结果", "LOG_LEVEL=debug", true], ["已保存", "容器环境变量中现在存放的是一份副本"]])],
        }),
        ev({
          id: "cf3", at: 150, src: KUBELET, dst: CONTAINERD, layer: "node", size: "1.1 KB", title: "启动时传入环境", path: ["n2.kubelet", "n2.containerd"],
          says: "进程启动时获得环境变量，之后 ConfigMap 的修改不会自动反映到这个进程里。",
          info: "CreateContainer web · env [LOG_LEVEL=debug, …]",
          decoded: [sec("runc → execve", [["env", "已成为进程环境的一部分，不会随配置改变"], ["不监听 ConfigMap 变更", "没有组件为更新环境变量而重新读取它", true], ["之后打补丁时", "这个 Pod 会一直使用 debug，直到重启"]])],
        }),
      ],
    },
    {
      title: "作为文件",
      subtitle: "把配置挂载为卷",
      body: "设置文件走另一条路。Pod 把 web-config 挂载为卷，kubelet 在 Pod 的卷目录下为它生成真实文件，再把该目录绑定挂载到容器内的 /etc/web。对应用来说，读取它和读取普通文件一样。这个目录由 kubelet 管理，文件内容是配置对象在本机的投射。kubelet 可以更新投射内容，因此配置有机会在容器运行期间刷新。",
      facts: [
        ["挂载", "web-config → /etc/web"],
        ["Node 实际路径", "/var/lib/kubelet/pods/<uid>/…"],
        ["类型", "configMap 卷 · 文件位于 Node 磁盘"],
        ["应用读取", "/etc/web/settings.toml"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.podA"],
      events: [
        ev({
          id: "cf4", at: 200, src: KUBELET, dst: KUBELET, layer: "node", size: "2.1 KB", title: "写入配置文件", path: ["n2.kubelet", "n2.kubelet"],
          says: "kubelet 在 Pod 的卷目录里为 ConfigMap 的每个键写入一个文件。",
          info: "…/pods/5a91f2…/volumes/…/web-config/settings.toml",
          decoded: [sec("实际生成的文件", [["LOG_LEVEL", "…/web-config/LOG_LEVEL"], ["settings.toml", "…/web-config/settings\\.toml", true], ["文件权限", "0644"], ["接下来", "绑定挂载到容器内的 /etc/web"]])],
        }),
        ev({
          id: "cf5", at: 260, src: APP, dst: APP, layer: "node", size: "0.6 KB", title: "应用读取文件", path: ["n2.podA", "n2.podA"],
          says: "应用像读本地文件一样，从中读取功能开关。",
          info: "读取 /etc/web/settings.toml · cart_ab=true",
          decoded: [sec("应用看到的内容", [["路径", "/etc/web/settings.toml"], ["内容", "来自 ConfigMap，逐字节相同"], ["stat", "普通文件 · 挂载隐藏了底层实现"]])],
        }),
      ],
    },
    {
      title: "更新配置",
      subtitle: "符号链接悄悄换了目标",
      body: `你把 cart_ab 关掉，向 web-config 提交补丁。kubelet 通过监听收到变更，在同步时刷新卷，本例的同步间隔最长约一分钟。更新是原子的。它先写好一个带时间戳的新目录，再把 ..data 符号链接指向那里。文件路径没变，重新打开却能读到新内容。应用能否发现变化取决于它自己的实现。如果只在启动时读过一次，那么重新读取之前它仍会使用旧配置。`,
      facts: [
        ["修改", "cart_ab true → false"],
        ["生效时机", "kubelet 同步 · 本例不超过 60 秒"],
        ["机制", "写入 ..2026_… 目录，切换 ..data 符号链接"],
        ["应用需要", "重新读取文件"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.podA"],
      events: [
        ev({
          id: "cf6", at: 1000, src: "kubectl", dst: "kube-apiserver", layer: "api", size: "0.3 KB", title: "修改 ConfigMap", path: ["n2.api", "n2.api"],
          says: "你在 ConfigMap 里改了一个功能开关。",
          info: "PATCH …/configmaps/web-config  cart_ab=false",
          decoded: [sec("PATCH 补丁", [["data.settings\\.toml", "cart_ab=true → false", true]])],
        }),
        ev({
          id: "cf7", at: 46000, src: KUBELET, dst: KUBELET, layer: "node", size: "2.1 KB", title: "切换符号链接", path: ["n2.kubelet", "n2.kubelet"],
          says: "下次同步时，kubelet 写好新目录，把 ..data 指向它。",
          info: "..2026_11_22_10_58_04.41739321 → ..data (rename(2))",
          decoded: [sec("原子更新", [["新目录", "..2026_11_22_10_58_04.41739321", true], ["切换方式", "通过重命名原子替换 ..data"], ["读取方看到的内容", "要么全是旧内容，要么全是新内容，不会混在一起"], ["..data 符号链接", "这就是整个卷的更新方式"]])],
          note: "有个例外需要注意。用 subPath 单独挂载文件时，容器里的挂载会固定到原来的文件，后续的自动刷新不会传进来。",
        }),
        ev({
          id: "cf8", at: 46100, src: APP, dst: APP, layer: "node", size: " - ", title: "应用重新读取", path: ["n2.podA", "n2.podA"],
          says: "监听变化或定期重新读文件的应用可以不用重启就取得新开关。只在启动时读一次的应用则看不到更新。",
          info: "通过 inotify/fswatch 监听或重新读取 → cart_ab=false 立即生效",
          decoded: [sec("两种应用的处理方式", [["监听文件变化", "60 秒内读取新配置，无需重启"], ["仅启动时读取一次", "仍是 true · 需要滚动更新", true]])],
        }),
      ],
    },
    {
      title: "Secret 也能这样传递",
      subtitle: "还要考虑访问控制",
      body: `Stripe 密钥来自 Secret，同样可以通过环境变量或文件传入。本例是 Linux Node，Secret 卷使用内存文件系统 tmpfs，挂载内容不会写入普通 Node 磁盘，也能像 ConfigMap 一样刷新。文件权限默认并没有更严格，两者都是 0644。如果只有文件所有者需要读取，可以显式配置 defaultMode: 0400。还要用 RBAC 管好对象本身的访问权限，有权读取 Secret 的人就能拿到密钥，Base64 无法阻止这一点。`,
      facts: [
        ["传递方式", "环境变量或挂载文件"],
        ["Node 存储", "挂载时使用 tmpfs"],
        ["文件权限", "默认 0644 · 可设 defaultMode: 0400"],
        ["更新", "挂载的 Secret 也会刷新"],
      ],
      view: "pod",
      focus: ["p.app", "p.eth0"],
      events: [
        ev({
          id: "cf9", at: 47000, src: APP, dst: APP, layer: "node", size: " - ", title: "应用读取密钥", path: ["p.app", "p.app"],
          says: "应用像读取设置文件一样读取挂载的密钥文件，用它发起扣款请求。",
          info: "读取 /etc/stripe/api-key → sk_live_…（已解码）",
          decoded: [sec("投射的 Secret", [["挂载", "Secret stripe-key → /etc/stripe"], ["文件权限", "0400 · 来自 defaultMode（默认为 0644）", true], ["内存中", "tmpfs · 不写入磁盘"], ["轮换后", "替换 Secret → 60 秒内刷新文件"]])],
          note: "环境变量里的密钥在进程存活期间可能通过 /proc/<pid>/environ 暴露给有权限的读取者，也无法随 Secret 的修改自动轮换。需要轮换时可优先考虑文件挂载。",
        }),
        ev({
          id: "cf10", at: 47200, src: APP, dst: "Stripe", layer: "net", size: "0.5 KB", title: "使用密钥", path: ["p.app", "p.eth0"],
          says: "本例中密钥只应在为目标 API 请求认证时随请求发出。",
          info: "POST https://api.stripe.example.com/v1/charges",
          decoded: [sec("出站请求", [["Authorization", "Bearer sk_live_…"], ["不会出现在", "日志、其他 Pod 的环境变量转储、Git"]])],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "提交两个对象", layer: "api", start: 0, duration: 100 },
    { value: "t2", label: "环境变量在创建时确定", layer: "node", start: 100, duration: 100 },
    { value: "t3", label: "挂载时投射配置文件", layer: "node", start: 200, duration: 100 },
    { value: "t4", label: "提交变更 → 切换符号链接（本例 ≤ 60 秒）", layer: "control", start: 1000, duration: 45000 },
    { value: "t5", label: "从 tmpfs 读取 Secret", layer: "node", start: 47000, duration: 300 },
  ],
  summary: {
    title: "两种传递方式",
    body: "同一个 ConfigMap，作为环境变量传入时，进程拿到的是容器启动时的快照。作为卷挂载时，kubelet 可以持续刷新文件，应用重新读取后就能用上新值。Secret 也支持这两种方式，还要留意 RBAC、文件权限和内存卷的存储特点。允许一直使用启动时取值的配置适合环境变量，需要运行中更新的配置可以用文件。",
    facts: [
      ["环境变量", "按容器固定 · 新容器才能获取更新"],
      ["文件", "本例同步间隔不超过 60 秒 · subPath 挂载除外"],
      ["下一课", "StatefulSet 与持久存储"],
    ],
  },
}
