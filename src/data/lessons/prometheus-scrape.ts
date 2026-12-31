import type { Lesson, Resource } from "../types"
import { ev, layer, sec } from "./helpers"

const API = "kube-apiserver"
const OP = "prometheus-operator"
const RELOAD = "config-reloader"
const PROM = "prometheus"
const AM = "Alertmanager"
const JOB = "serviceMonitor/default/web/0"
const S = 1000
const MIN = 60_000

const sm = (sub: string, state?: Resource["state"]): Resource => ({ kind: "servicemonitor", name: "ServiceMonitor web", sub, state })
const rule = (sub: string, state?: Resource["state"]): Resource => ({ kind: "prometheusrule", name: "PrometheusRule web", sub, state })
const config = (sub: string, state?: Resource["state"]): Resource => ({ kind: "secret", name: "Secret prometheus-k8s", sub, state })

export const prometheusScrape: Lesson = {
  id: "prometheus-scrape",
  lang: "zh-CN",
  title: "用 Prometheus 采集指标",
  subtitle: "ServiceMonitor、抓取与告警",
  category: "app",
  seo: {
    title: "Prometheus 如何采集 Kubernetes Pod 的指标",
    description: "跟着一个 ServiceMonitor 生成采集配置，从 EndpointSlice 找到各个 Pod，逐个抓取指标，再用 rate() 计算请求速率并触发告警。",
  },
  actors: ["you", "cp", "node1", "node2", "web-svc", "web-sm", "prom-config", "web-rule"],
  opens: { node1: "prom" },
  pods: { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] },
  res: { "web-svc": { kind: "service", name: "Service web", sub: "端口 http、metrics" } },
  lanes: {
    kubectl: "you",
    [API]: "API server",
    [OP]: "operator",
    [RELOAD]: "Prometheus Pod", [PROM]: "Prometheus Pod",
    web: "web Pods",
    you: "you", TSDB: "Prometheus Pod",
    [AM]: "Alertmanager",
  },
  overview: {
    body: "应用用内存里的几个计数器统计自己的请求。有人访问 /metrics 时，它就用文本输出这些数字。来访问的正是 Prometheus。它每 30 秒分别访问一次 web 的各个 Pod，记录每个数值和采集时间，让你能跨 Pod 查询。很多集群通过 Prometheus Operator 配置采集任务，无需手写 Prometheus 配置。我们从 web 的 ServiceMonitor 开始，依次看配置文件、采集目标、抓取过程、时间序列、查询和告警。",
    facts: [
      ["监控组件", "Prometheus 3 · Prometheus Operator · Alertmanager · 位于 node-1"],
      ["应用", "web · 3 个 Pod · 在名为 metrics 的 8081 端口提供 /metrics"],
      ["频率", "每 30 秒 · 各 Pod 单独采集"],
      ["拉取方式", "Prometheus 主动请求，应用只需应答"],
    ],
  },
  steps: [
    {
      title: "ServiceMonitor",
      subtitle: "用自定义资源声明采集目标",
      body: "web 的 Service 已有两个端口，一个叫 http，另一个叫 metrics，端口号是 8081。你添加一个 ServiceMonitor，要求每 30 秒访问一次带 app=web 标签的 Service 的各个端点，使用名为 metrics 的端口和 /metrics 路径。这个自定义资源由 Prometheus Operator 读取。Operator 收集 Prometheus 实例选中的所有 ServiceMonitor，把每一个转换成 Prometheus 配置中的抓取任务，再用 gzip 压缩后写入 Secret。真正的采集配置就放在这个 Secret 里。",
      facts: [
        ["选择器", "default Namespace 中带 app=web 标签的 Service"],
        ["端点", "端口 metrics · 路径 /metrics · 间隔 30 秒"],
        ["Operator 写入", "Secret prometheus-k8s · prometheus.yaml.gz"],
        ["任务名", JOB],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "web-svc", "web-sm", "prom-config"],
      events: [
        ev({
          id: "pm1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "提交 ServiceMonitor", path: ["you", "api"],
          says: "你为 web 提交了一份 ServiceMonitor。",
          info: "kubectl apply -f servicemonitor.yaml  →  POST /apis/monitoring.coreos.com/v1/namespaces/default/servicemonitors",
          res: { "web-sm": sm("端口 metrics · 30 秒", "creating") },
          decoded: [
            sec("ServiceMonitor web", [["标签", "release: kube-prometheus-stack · 这个 Prometheus 据此选中它"], ["spec.selector.matchLabels", "app: web", true], ["spec.endpoints[0]", "port: metrics · path: /metrics · interval: 30s"]]),
            sec("指向的对象", [["Service web", "按标签选择，与名称无关"], ["端口 metrics", "8081 · 通过端口名引用，端口号可以变化"]]),
          ],
        }),
        ev({
          id: "pm2", at: 300, src: OP, dst: API, layer: "api", size: "3.4 KB", title: "Operator 生成配置", path: ["node1", "api"],
          says: "Operator 发现它，重新生成 Prometheus 配置并写入 Secret。",
          info: "PUT /api/v1/namespaces/monitoring/secrets/prometheus-k8s",
          res: { "web-sm": sm("端口 metrics · 30 秒"), "prom-config": config("prometheus.yaml.gz", "creating") },
          decoded: [
            sec("新增的抓取任务", [["job_name", JOB, true], ["kubernetes_sd_configs", "role: endpointslice · namespaces: [default]"], ["为什么用 EndpointSlice", "这个 Prometheus 设置了 serviceDiscoveryRole: EndpointSlice · Operator 默认仍使用 Endpoints"], ["scrape_interval", "30s"], ["relabel_configs", "保留标签为 app=web 的 Service · 保留名为 metrics 的端口等"]]),
            sec("存放配置的 Secret", [["数据", "prometheus.yaml.gz · 所有 ServiceMonitor 生成的全部抓取任务"], ["能否手动编辑", "不能 · Operator 下次生成配置时会覆盖手动修改"]]),
          ],
          note: "不用 Operator 时，你需要在 prometheus.yml 里自己编写抓取任务。有了 ServiceMonitor，负责 web 的团队就能把采集设置与 Deployment 一起发布。",
        }),
      ],
    },
    {
      title: "重新加载",
      subtitle: "Sidecar 发现文件变化",
      body: "进入 node-1。Prometheus Pod 把这个 Secret 挂载为卷。Secret 变化时，kubelet 会刷新挂载的文件，本例中大约需要一分钟。Pod 里还有第二个容器 config-reloader。它检测到文件变化，把配置解压到 Prometheus 读取的路径，调用 Prometheus 的重新加载接口。Prometheus 无需重启就能读入新配置，保留已有数据并启动新任务。",
      facts: [
        ["挂载", "Secret prometheus-k8s · 由 kubelet 刷新"],
        ["重载容器", "解压到 /etc/prometheus/config_out/prometheus.env.yaml"],
        ["随后", "POST http://localhost:9090/-/reload"],
        ["Prometheus", "无需重启 · 新任务已生效"],
      ],
      view: "prom",
      focus: ["pr.api", "pr.op", "pr.reload", "pr.prom"],
      events: [
        ev({
          id: "pm3", at: 45 * S, src: API, dst: RELOAD, layer: "control", size: "3.4 KB", title: "文件变化", path: ["pr.api", "pr.reload"],
          says: "kubelet 刷新挂载的 Secret，重载容器发现文件变化。",
          info: "/etc/prometheus/config/prometheus.yaml.gz · 已修改",
          decoded: [sec("Secret 卷", [["更新方", "node-1 上的 kubelet 在下次同步时更新 · 最多约 1 分钟"], ["重载器", "监听这个文件", true], ["解压到", "/etc/prometheus/config_out/prometheus.env.yaml · 两个容器共享的卷"]])],
        }),
        ev({
          id: "pm4", at: 45 * S + 50, src: RELOAD, dst: PROM, layer: "control", size: "0.1 KB", title: "重新加载", path: ["pr.reload", "pr.prom"],
          says: "重载容器通知 Prometheus 重新读取配置。",
          info: "POST http://localhost:9090/-/reload",
          decoded: [sec("Prometheus", [["读取", "新配置 · 先校验再启用", true], ["配置出错时", "拒绝新配置，继续使用旧配置"], ["已存储的数据", "未改动"], ["抓取任务", "+ " + JOB]])],
        }),
      ],
    },
    {
      title: "寻找采集目标",
      subtitle: "监听 EndpointSlice",
      body: "新任务里没有直接列出地址，而是告诉 Prometheus 如何发现它们。Prometheus 开始监听 default Namespace 中的 EndpointSlice，这也是 kube-proxy 查找 Pod 端点的依据。每个端点都带着一组元标签，包括 Service 名称和标签、端口名、Pod 名和所在 Node。任务的重标签规则会筛选出带 app=web 标签的 Service 和名为 metrics 的端口，再把其他所需信息转为目标标签。三个 Pod 就是三个采集目标。Pod 被替换时，监听流会收到变化，几秒内目标列表也会更新。",
      facts: [
        ["监听", "default Namespace 的 discovery.k8s.io/v1 EndpointSlice"],
        ["保留", "服务标签 app=web · 端口名 metrics"],
        ["目标", "10.244.1.12:8081 · 10.244.2.17:8081 · 10.244.2.18:8081"],
        ["标签", "job web · namespace · pod · service · instance"],
      ],
      view: "prom",
      focus: ["pr.prom", "pr.api"],
      events: [
        ev({
          id: "pm5", at: 46 * S, src: PROM, dst: API, layer: "api", size: "0.3 KB", title: "监听 EndpointSlice", path: ["pr.prom", "pr.api"],
          says: "Prometheus 以自己的 ServiceAccount 身份，监听 default 中的 EndpointSlice。",
          info: "GET /apis/discovery.k8s.io/v1/namespaces/default/endpointslices?watch=true",
          decoded: [sec("请求", [["使用的身份", "ServiceAccount monitoring/prometheus-k8s"], ["RBAC", "对 endpointslices、services、pods 执行 list 和 watch 的权限 · 由监控组件的 Role 授予"], ["保持连接", "和其他 Controller 的 watch 一样", true]])],
        }),
        ev({
          id: "pm6", at: 46 * S + 40, src: API, dst: PROM, layer: "api", size: "2.2 KB", title: "三个端点", path: ["pr.api", "pr.prom"],
          says: "监听流发来 web 的 EndpointSlice。经过重标签处理，三个端点变成三个采集目标。",
          info: "ADDED EndpointSlice web-x7k2p · 3 个端点 · 端口 http 8080、metrics 8081",
          decoded: [
            sec("服务发现得到的一个端点", [["__address__", "10.244.2.17:8081"], ["__meta_kubernetes_service_label_app", "web"], ["__meta_kubernetes_endpointslice_port_name", "metrics"], ["__meta_kubernetes_pod_name", "web-6f7c9d8b4-x2kqp"]]),
            sec("重新标记后", [["目标", "3 个 · 每个 Pod 一个", true], ["标签", 'job="web" · namespace="default" · pod="web-…-x2kqp" · instance="10.244.2.17:8081"'], ["__meta_ 标签", "已丢弃"]]),
          ],
          note: "目标地址直接使用 Pod IP。如果通过 Service 的 ClusterIP 抓取，每次可能随机访问不同的 Pod，三个 Pod 的数字就会混在一起。",
        }),
      ],
    },
    {
      title: "抓取指标",
      subtitle: "每 30 秒给每个 Pod 发一次 GET",
      body: "Prometheus 每 30 秒向每个目标的 Pod IP 直接发送 GET /metrics。应用的指标库返回纯文本，每条时间序列一行，依次是指标名、花括号中的标签和当前值。http_requests_total 这样的计数器在进程运行期间只增不减。经典直方图则用一组计数器，分别统计落入各个耗时区间的请求。Prometheus 每次都读取全部数值，标上本次抓取时间，再加上自己的指标，比如抓取成功时 up 为 1，scrape_duration_seconds 记录耗时。node-2 上的两个 Pod 也一样，通过 Pod 网络各自抓取。",
      facts: [
        ["请求", "GET http://10.244.1.12:8081/metrics"],
        ["格式", "文本格式 · 应用支持时也可用 protobuf"],
        ["计数器", "http_requests_total{method, code} · 只增不减"],
        ["附加指标", "up · scrape_duration_seconds · scrape_samples_scraped"],
      ],
      view: "prom",
      focus: ["pr.prom", "pr.web", "pr.tsdb"],
      events: [
        ev({
          id: "pm7", at: 60 * S, src: PROM, dst: "web", layer: "net", size: "0.3 KB", title: "GET /metrics", path: ["pr.prom", "pr.web"],
          says: "Prometheus 直接访问 node-1 上 web Pod 的地址，请求它的指标。",
          info: "GET http://10.244.1.12:8081/metrics",
          frame: [layer("IPv4", "10.244.1.30 → 10.244.1.12", 20), layer("TCP", "45120 → 8081", 20), layer("HTTP", "GET /metrics", 260)],
          decoded: [sec("请求", [["目标", "10.244.1.12:8081 · 直接访问 Pod，绕过 Service", true], ["Accept", "application/openmetrics-text;version=1.0.0, text/plain;version=0.0.4, …"], ["X-Prometheus-Scrape-Timeout-Seconds", "10"]])],
        }),
        ev({
          id: "pm8", at: 60 * S + 14, src: "web", dst: PROM, layer: "net", size: "18 KB", title: "返回数值", path: ["pr.web", "pr.prom"],
          says: "应用逐行返回文本，列出它维护的各项指标。",
          info: "200 OK · text/plain; version=0.0.4 · 412 行",
          decoded: [
            sec("部分内容", [['http_requests_total{method="GET",code="200"}', "184237", true], ['http_requests_total{method="GET",code="500"}', "312"], ['http_request_duration_seconds_bucket{le="0.1"}', "179820"], ["process_resident_memory_bytes", "1.38e+08"]]),
            sec("应用做了什么", [["保留的内容", "从启动时开始保存在内存中的计数器"], ["本次请求", "只把已有值输出出来"]]),
          ],
          note: "应用不会主动上报。如果进程在两次抓取之间退出，Prometheus 要等下次抓取失败才会察觉，这个目标的 up 会变为 0。",
        }),
        ev({
          id: "pm9", at: 60 * S + 20, src: PROM, dst: PROM, layer: "state", size: " - ", title: "加时间戳并写入", path: ["pr.prom", "pr.tsdb"],
          says: "Prometheus 给每个数值标上抓取时间，追加到数据库中。",
          info: "10:01:00.000 追加 415 个样本",
          decoded: [sec("样本", [["来自应用", "412 个 · 每行一个"], ["由 Prometheus 添加", 'up=1 · scrape_duration_seconds=0.014 · scrape_samples_scraped=412', true], ["每条样本的标签", "job=\"web\"、instance=\"10.244.1.12:8081\"、pod=…，再加上应用自己的标签"]])],
        }),
        ev({
          id: "pm10", at: 60 * S + 900, src: PROM, dst: "web", layer: "net", size: "36 KB", title: "再抓取 node-2 上的两个 Pod", path: ["pr.prom", "pr.prom"],
          says: "Prometheus 通过 Pod 网络访问 node-2 上的两个 Pod，每个目标各自间隔 30 秒抓取一次。",
          info: "GET http://10.244.2.17:8081/metrics · GET http://10.244.2.18:8081/metrics",
          decoded: [sec("错开抓取时间", [["每个目标", "各自在 30 秒内选一个偏移量，错开抓取", true], ["路由", "node-1 → VXLAN → node-2 · 和普通 Pod 间调用一样"], ["3 个 Pod", "每项指标 3 条时间序列，用 pod 和 instance 区分"]])],
        }),
      ],
    },
    {
      title: "存储与查询",
      subtitle: "时间序列数据库和 rate()",
      body: "一条时间序列由指标名和标签组合标识，里面是一串时间与数值的配对。最近约两小时的样本放在内存中的 Head 块，同时写入卷上的预写日志（WAL），以便重启后恢复。大约每两小时生成一个磁盘数据块，旧块会逐步合并，本例保留 15 天。直接看到 Pod 启动后共处理了 184237 个请求，意义有限。PromQL 的 rate() 可以算出一段时间内平均每秒处理多少请求，还能处理进程重启导致的计数器归零。按状态码汇总三个 Pod 的速率，就能看到整个应用每秒有多少请求出错。",
      facts: [
        ["Head", "最近约 2 小时在内存 · WAL 在磁盘"],
        ["数据块", "每块初始 2 小时 · 后续合并 · 保留 15 天"],
        ["查询", 'sum by (code) (rate(http_requests_total{job="web"}[5m]))'],
        ["计数器重置", "Pod 重启后计数归零 · rate() 会处理"],
      ],
      view: "prom",
      focus: ["pr.prom", "pr.tsdb"],
      events: [
        ev({
          id: "pm11", at: 60 * S + 1000, src: PROM, dst: "TSDB", layer: "state", size: "6 KB", title: "写入 WAL 和 Head", path: ["pr.prom", "pr.tsdb"],
          says: "样本进入内存中的 Head，也写进磁盘上的预写日志。",
          info: "/prometheus/wal/00000142 · 追加写入",
          decoded: [sec("卷上的数据", [["wal/", "按顺序写入每个样本 · 重启后重放", true], ["chunks_head/", "Head 中已经写满的数据块"], ["01JF…/", "较早的两小时数据块，包含 index、chunks 和 meta.json"]])],
        }),
        ev({
          id: "pm12", at: 10 * MIN, src: "you", dst: PROM, layer: "api", size: "0.4 KB", title: "执行 PromQL 查询", path: ["pr.prom", "pr.tsdb"],
          says: "你查询过去五分钟内 web 三个 Pod 的合计请求速率，并按状态码分组。",
          info: 'GET /api/v1/query?query=sum by (code) (rate(http_requests_total{job="web"}[5m]))',
          decoded: [
            sec("计算过程", [["选择", "3 个 Pod × 2 种状态码 = 6 条时间序列"], ["rate(…[5m])", "每条序列在 5 分钟内的增量 ÷ 300 秒"], ["sum by (code)", "把 3 个 Pod 的结果相加"]]),
            sec("结果", [['code="200"', "41.8 /s"], ['code="500"', "0.4 次/秒 · 约 1%", true]]),
          ],
          note: "Grafana 仪表盘也是反复向同一个 API 发送 PromQL 查询，把结果画成曲线。",
        }),
      ],
    },
    {
      title: "触发告警",
      subtitle: "条件要持续满足五分钟",
      body: "回到集群视图。你添加一个 PrometheusRule，Operator 把它转成规则文件，重载容器再次通知 Prometheus 加载。之后 Prometheus 每 30 秒计算一次 web 请求中 5xx 响应的比例。一次发布后，错误占比猛增到 12%。表达式第一次成立时，告警先进入 pending。规则要求条件持续成立五分钟，以免短暂波动就把人叫醒。五分钟后仍超标，告警进入 firing。Prometheus 将它发给 Alertmanager，由后者分组，向团队频道发送一条通知。告警持续时还会按配置重复通知。",
      facts: [
        ["规则", "WebHighErrorRate · 5xx 占比超过 5% · 持续 5 分钟"],
        ["计算频率", "Prometheus 每 30 秒计算一次"],
        ["状态", "inactive → pending → firing"],
        ["通知方", "Alertmanager · 先分组，再按路由发送"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "web-rule", "prom-config"],
      events: [
        ev({
          id: "pm13", at: 20 * MIN, src: "kubectl", dst: API, layer: "api", size: "0.7 KB", title: "提交规则", path: ["you", "api"],
          says: "你添加一个 PrometheusRule。Operator 生成规则文件，供 Prometheus 加载。",
          info: "POST /apis/monitoring.coreos.com/v1/namespaces/default/prometheusrules  web",
          res: { "web-rule": rule("1 条告警 · inactive", "creating"), "prom-config": config("新增规则 ConfigMap") },
          decoded: [sec("告警 WebHighErrorRate", [["expr", 'sum(rate(http_requests_total{job="web",code=~"5.."}[5m])) / sum(rate(http_requests_total{job="web"}[5m])) > 0.05', true], ["for", "5m"], ["标签", "severity: page"]])],
        }),
        ev({
          id: "pm14", at: 40 * MIN, src: PROM, dst: PROM, layer: "control", size: " - ", title: "进入 pending", path: ["node1", "node1"],
          says: "一次有问题的发布后，错误占比升到 12%。表达式成立，告警进入等待状态。",
          info: "WebHighErrorRate · 当前值 0.12 · pending",
          res: { "web-rule": rule("1 条告警 · pending") },
          decoded: [sec("规则求值", [["值", "0.12 · 超过 0.05", true], ["状态", "inactive → pending"], ["持续 5 分钟", "连续 5 分钟内每次求值都必须为真"]])],
        }),
        ev({
          id: "pm15", at: 45 * MIN, src: PROM, dst: AM, layer: "net", size: "1.2 KB", title: "进入 firing", path: ["node1", "node1"],
          says: "五分钟后条件依旧成立，告警正式触发，Prometheus 将它发给 Alertmanager。",
          info: "POST http://alertmanager-main.monitoring:9093/api/v2/alerts",
          res: { "web-rule": rule("1 条告警 · firing") },
          decoded: [
            sec("告警", [["标签", 'alertname="WebHighErrorRate" · severity="page" · namespace="default"'], ["startsAt", "10:45:00 · 开始触发告警，10:40 起处于 pending 状态"], ["状态", "pending → firing", true]]),
            sec("Alertmanager", [["分组依据", "alertname, namespace"], ["等待时间", "group_wait 30s，等待相关告警"], ["发送给", "向 #web-oncall 发一条消息 · 只要告警仍在触发，每 4 小时重发一次"]]),
          ],
          note: "只要告警仍在触发，Prometheus 就会持续发送。Alertmanager 把每次更新理解为条件仍然成立。条件解除时，Prometheus 会将告警标为 resolved，再次通知 Alertmanager。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "从 ServiceMonitor 到配置重载", layer: "control", start: 0, duration: 45 * S + 50 },
    { value: "t2", label: "从发现目标到第一次抓取", layer: "api", start: 46 * S, duration: 14 * S + 20 },
    { value: "t3", label: "一次抓取", layer: "net", start: 60 * S, duration: 20 },
    { value: "t4", label: "pending 持续 5 分钟", layer: "drop", start: 40 * MIN, duration: 5 * MIN },
  ],
  timingNote: "时间来自一次示例运行。最初等得最久的是 kubelet 刷新挂载的 Secret。30 秒的抓取间隔和告警规则中 5 分钟的 for 都来自本课的配置。",
  summary: {
    title: "拉取、标记和查询",
    body: "应用维护计数器，在收到请求时输出。Prometheus 每 30 秒直接访问各个 Pod IP，把采到的每个数值和时间、来源标签一起存下。目标来自 API Server 提供的 EndpointSlice，和 kube-proxy 使用的是同一批信息，再由重标签规则筛选。部署了 Prometheus Operator 的集群中，ServiceMonitor 描述要怎么采集，PrometheusRule 描述何时告警。仪表盘等查询都可以用 PromQL 从存储的时间序列中取数。",
    facts: [
      ["配置流程", "ServiceMonitor → Operator → Secret → 重载容器"],
      ["目标", "EndpointSlice · 每个 Pod 单独采集"],
      ["抓取", "GET /metrics · 每 30 秒 · 成功时 up=1"],
      ["下一课", "自动扩缩容"],
    ],
  },
}
