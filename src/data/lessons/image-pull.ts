import type { Lesson } from "../types"
import { ev, layer, sec } from "./helpers"

const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const SNAP = "snapshotter"
const REG = "registry.example.com"
const REGISTRY = `${REG}/shop/web`

export const imagePull: Lesson = {
  id: "image-pull",
  lang: "zh-CN",
  title: "拉取镜像",
  subtitle: "镜像清单、分层与缓存",
  category: "node",
  seo: {
    title: "Kubernetes 如何拉取容器镜像",
    description: "跟着 containerd 解析镜像标签，只下载 Node 上缺少的镜像层并解包，看看为什么在同一台 Kubernetes Node 上再次拉取会快得多。",
  },
  actors: ["cp", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd", [SNAP]: "containerd",
    [REG]: "registry",
  },
  overview: {
    body: "containerd 如何找到、下载并解开镜像层？为什么第二次拉取几乎瞬间完成？我们跟着 node-2 拉取 1.5.0。它的五层里，有三层在拉取 1.4.2 时就已经存到磁盘上，所以这次只要下载 6.1 MB，无需下载完整的 48 MB。下次再拉取同一个未变的标签，连一层都不用下载。",
    facts: [
      ["镜像", `${REGISTRY}:1.5.0`],
      ["镜像层", "共 5 层 · 本地有 3 层 · 需下载 2 层"],
      ["下载量", "共 48.3 MB，下载 6.1 MB"],
      ["摘要", "每个数据块都以其内容的 SHA-256 摘要为地址"],
    ],
  },
  steps: [
    {
      title: "解析和认证",
      subtitle: "谁有权拉取镜像",
      body: `kubelet 向 containerd 发出 PullImage 请求。containerd 先通过 DNS 解析 ${REG}，再连接 443 端口建立 HTTPS 连接。镜像仓库对第一个请求返回 401，并告知令牌服务的地址。containerd 证明自己有权拉取 shop/web，取得一个仅限指定权限的 Bearer 令牌。公共仓库也会走类似流程，只是可以使用匿名令牌。`,
      facts: [
        ["主机", `${REG}:443 · HTTPS`],
        ["令牌权限范围", "repository:shop/web:pull"],
        ["耗时", "约 80 ms"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "pu1", at: 0, src: KUBELET, dst: CONTAINERD, layer: "node", size: "0.2 KB", title: "拉取镜像", path: ["n2.kubelet", "n2.containerd"],
          says: "kubelet 请 containerd 拉取 1.5.0 版镜像。",
          info: `PullImage ${REGISTRY}:1.5.0`,
          decoded: [sec("gRPC · runtime.v1.ImageService", [["请求方法", "PullImage"], ["image", `${REGISTRY}:1.5.0`], ["调用原因", "kubelet 使用 IfNotPresent 策略 · 本地还没有 1.5.0"]])],
        }),
        ev({
          id: "pu2", at: 6, src: CONTAINERD, dst: REG, layer: "net", size: "0.6 KB", title: "认证并获取令牌", path: ["n2.containerd", "n2.eth0"],
          says: "镜像仓库要求验证身份，令牌服务给 containerd 签发了访问令牌。",
          info: "GET /v2/ → 401 WWW-Authenticate → 获取令牌",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.0.1.12 → 203.0.113.20", 20), layer("TCP", "49822 → 443 [TLS]", 40), layer("HTTP/2", "GET /v2/", 8)],
          decoded: [sec("认证握手", [["401", "Bearer realm=…/token"], ["授予的权限", "repository:shop/web:pull", true], ["令牌", "已签发，有效期约 5 分钟"]])],
        }),
      ],
    },
    {
      title: "镜像清单",
      subtitle: "按摘要列出每一层",
      body: "首先要获取的是镜像清单（manifest）。这份 JSON 用内容摘要逐层列出镜像。对于多架构镜像，先取列出各平台的索引，再从中找到 arm64 对应的清单。每个摘要都是对其指向的数据逐字节计算得到的 SHA-256 值。所以同一个摘要既能用来查缓存，也能用来验证内容。",
      facts: [
        ["先取索引", "index · 包含 6 个平台条目"],
        ["再取清单", "manifest · linux/arm64"],
        ["镜像层", "5 个摘要 · sha256:…"],
        ["耗时", "约 60 ms"],
      ],
      view: "node2",
      focus: ["n2.containerd"],
      events: [
        ev({
          id: "pu3", at: 85, src: CONTAINERD, dst: REG, layer: "net", size: "2.1 KB", title: "获取清单", path: ["n2.containerd", "n2.eth0"],
          says: "containerd 先获取索引，再取其中 arm64 对应的清单。",
          info: `GET /v2/shop/web/manifests/1.5.0 → 镜像索引 → linux/arm64`,
          decoded: [sec("OCI 镜像索引", [["mediaType", "application/vnd.oci.image.index.v1+json"], ["平台", "amd64, arm64, s390x, …"], ["选中", "linux/arm64 → 清单 sha256:8a71d4…", true]])],
        }),
        ev({
          id: "pu4", at: 110, src: CONTAINERD, dst: CONTAINERD, layer: "node", size: "1.3 KB", title: "五个摘要", path: ["n2.containerd", "n2.containerd"],
          says: "清单用每层内容的哈希值标识这五层。",
          info: "layers[0..4] · config sha256:b3e5a0…",
          decoded: [sec("镜像清单 · linux/arm64", [["第 1 层", "sha256:9a41b2… · 36.1 MB · 基础操作系统"], ["第 2 层", "sha256:c07e31… · 5.0 MB · 运行时"], ["第 3 层", "sha256:0b7c55… · 1.1 MB · 依赖"], ["第 4 层", "sha256:e19d70… · 6.1 MB · 应用"], ["第 5 层", "sha256:4a90cc… · 0.2 KB · 配置文件"]])],
          note: "标签 1.5.0 指向的内容可以变化，摘要则标识确定的内容。使用 image@sha256:… 指定镜像，就能锁定这一份数据。",
        }),
      ],
    },
    {
      title: "计算下载量",
      subtitle: "跳过三层，下载两层",
      body: "下载前，containerd 先检查本地内容存储，看看哪些摘要已经存在。第 1、2、3 层和 1.4.2 完全相同，基础操作系统和运行时都没有变，直接跳过。第 4、5 层是新的。containerd 并行下载这两层，边接收边计算哈希值。只要结果与清单不符，就中止拉取。",
      facts: [
        ["跳过", "第 1 至 3 层 · 与 1.4.2 共享"],
        ["下载", "第 4、5 层 · 压缩后 6.1 MB"],
        ["验证", "边下载边计算 SHA-256"],
        ["耗时", "6.1 MB 约需 400 ms"],
      ],
      view: "node2",
      focus: ["n2.containerd"],
      events: [
        ev({
          id: "pu5", at: 130, src: CONTAINERD, dst: CONTAINERD, layer: "node", size: " - ", title: "检查本地存储", path: ["n2.containerd", "n2.containerd"],
          says: "五层中已有三层在磁盘上，内容逐字节相同。",
          info: "5 层中需要下载 2 层",
          decoded: [sec("内容存储", [["第 1 层", "本地已有（拉取 1.4.2 时下载）"], ["第 2 层", "本地已有"], ["第 3 层", "本地已有"], ["第 4 至 5 层", "本地缺失 · 需要下载", true]])],
        }),
        ev({
          id: "pu6", at: 140, src: CONTAINERD, dst: REG, layer: "net", size: "6.1 MB", title: "下载数据块", path: ["n2.containerd", "n2.eth0"],
          says: "只有两个新层需要走网络。两层并行下载，收到数据时同步校验哈希值。",
          info: "GET /v2/shop/web/blobs/sha256:e19d70… · 4a90cc…",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.0.1.12 → 203.0.113.20", 20), layer("TCP", "49822 → 443 [TLS]", 40), layer("HTTP/2", "两条流 · 正文用 gzip 压缩", 24)],
          decoded: [sec("下载内容", [["e19d70…", "6.1 MB · 收到后已校验", true], ["4a90cc…", "0.2 KB · 已校验"], ["并发下载流", "2 条流，共用一条 HTTP/2 连接并行下载"], ["校验不符时", "中止拉取并报错"]])],
          note: "不同版本共用基础镜像，发布时就能省下不少流量。这里 36.1 MB 的操作系统层只在第一个 1.4.x Pod 到达 Node 时下载过一次。",
        }),
      ],
    },
    {
      title: "解包",
      subtitle: "快照和删除标记",
      body: "内容存储里的数据还不能直接当文件系统用。Snapshotter 把每个新层的 tar 包解到独立快照目录，叠在 1.4.2 已有的三层快照上。后续层里的 usr/local/.wh.tmp 是个删除标记（whiteout），表示构建镜像时删除了这个路径。解包时，它会隐藏下层的 usr/local/tmp。层的顺序也很重要，同一路径在第 1 层和第 5 层都有时，以第 5 层为准。",
      facts: [
        ["解包顺序", "在前 3 层上依次解开第 4、5 层"],
        ["删除标记", ".wh.<name> 隐藏下层的同名文件"],
        ["结果", "5 层快照，复用 3 层 · 可交给 overlayfs"],
        ["耗时", "约 150 ms"],
      ],
      view: "node2",
      focus: ["n2.containerd"],
      events: [
        ev({
          id: "pu7", at: 545, src: CONTAINERD, dst: SNAP, layer: "node", size: "6.1 MB", title: "解开镜像层", path: ["n2.containerd", "n2.containerd"],
          says: "两个新层各自解到独立目录，叠在已有的三层上面。",
          info: "解包 sha256:e19d70…、4a90cc… → 快照 207 至 208",
          decoded: [sec("Snapshotter", [["解包", "第 4 至 5 层 → 快照 207 至 208"], ["复用的内容", "快照 204 至 206 · 来自 1.4.2 的前 3 层", true], ["冲突", "后面的层覆盖前面的层"], ["删除标记（whiteout）", "usr/local/.wh.tmp 隐藏旧目录"], ["挂载预览", "OverlayFS 的只读下层目录（下节课中的 rootfs）"]])],
        }),
        ev({
          id: "pu8", at: 640, src: CONTAINERD, dst: KUBELET, layer: "node", size: "0.3 KB", title: "镜像就绪", path: ["n2.containerd", "n2.kubelet"],
          says: "镜像已经存储、解包并建立索引。总共 690 ms，大部分时间花在下载那 6.1 MB 上。",
          info: `PullImage → imageRef sha256:8a71d4…`,
          decoded: [sec("元数据存储", [["image", `${REGISTRY}:1.5.0 → sha256:8a71d4…`, true], ["内容", "已校验 5 个数据块"], ["快照", "已就绪（OverlayFS 的基础层）"], ["合计", "≈ 690 ms"]])],
        }),
      ],
    },
    {
      title: "再次拉取",
      subtitle: "镜像层下载量为零",
      body: `同一 Node 再拉一次相同的标签，比如容器重启时配置了 imagePullPolicy: Always，这次要做的事就很少了。containerd 重新获取清单，确认标签当前指向什么。摘要和本地内容存储一致，所有镜像层都能跳过，几十毫秒就返回了。回滚时也是同样的道理，1.4.2 的各层都还在。`,
      facts: [
        ["重新获取", "仅清单 · 2.1 KB"],
        ["下载层数", "0"],
        ["耗时", "约 55 ms"],
        ["对滚动更新的影响", "这个 Node 上临时增开的 Pod 无需下载镜像层"],
      ],
      view: "node2",
      focus: ["n2.kubelet", "n2.containerd"],
      events: [
        ev({
          id: "pu9", at: 800, src: KUBELET, dst: CONTAINERD, layer: "node", size: "0.2 KB", title: "再拉一次", path: ["n2.kubelet", "n2.containerd"],
          says: "第二次 PullImage 请求指定了同一个标签。",
          info: `PullImage ${REGISTRY}:1.5.0（本地已有）`,
          decoded: [sec("快速路径", [["获取清单（GET）", "是 · 标签可能已指向其他版本"], ["摘要是否匹配", "sha256:8a71d4… 与本地存储的摘要相同", true], ["下载的数据块", "无"], ["耗时", "≈ 55 ms，其中约 50 ms 用于请求和接收清单"]])],
          note: "这就是 Always 的成本通常可以接受的原因。每次都重新解析标签，但只有摘要变化且本地缺少对应内容时，才需要下载镜像层。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "DNS 与认证令牌", layer: "net", start: 0, duration: 85 },
    { value: "t2", label: "索引和清单", layer: "net", start: 85, duration: 45 },
    { value: "t3", label: "跳过 3 层，下载 2 层", layer: "net", start: 130, duration: 415 },
    { value: "t4", label: "解包生成快照", layer: "node", start: 545, duration: 150 },
    { value: "t5", label: "第二次只取清单", layer: "net", start: 800, duration: 55 },
  ],
  summary: {
    title: "按内容寻址",
    body: "理解镜像分发，只要抓住一点，每个数据块都用内容的哈希值命名。摘要相同，内容就相同，下载一次即可共享。接收数据时顺便计算哈希值，就能校验内容。第二次拉取时，仓库清单里每层的摘要都能在本地找到，因此只需往返取一次清单。",
    facts: [
      ["镜像层下载量", "首次 6.1 MB · 第二次为 0"],
      ["共享内容", "与本机所有 1.4.x Pod 共享前 3 层"],
      ["下一课", "探针与重启"],
    ],
  },
}
