import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const ARGO = "argo-rollouts"
const RS = "replicaset ctrl"
const NGINX = "ingress-nginx"
const PROM = "prometheus"
const OLD = "web-6f7c9d8b4"
const NEW = "web-7b5d4c9f6"
const BAD = "web-5c8d9e7a1"
const IMAGE = "registry.example.com/shop/web"
const CANARY_ING = "web-shop-canary"
const QUERY = 'sum(rate(http_requests_total{service="web-canary",code!~"5.."}[2m])) / sum(rate(http_requests_total{service="web-canary"}[2m]))'
const S = 1000
const MIN = 60 * S

export const canaryRollout: Lesson = {
  id: "canary-rollout",
  lang: "zh-CN",
  title: "金丝雀发布",
  subtitle: "用 Argo Rollouts 先把 20% 的流量分给新版本",
  category: "app",
  seo: {
    title: "用 Argo Rollouts 做金丝雀发布",
    description: "看 Argo Rollouts 如何通过 ingress-nginx 把 20% 的流量引向新版本，再根据 Prometheus 的请求成功率，决定扩大流量还是中止发布。",
  },
  actors: ["you", "visitor", "lb", "cp", "node1", "node2", "web-ro", "web-at", "web-ar", "web-rs", "web-rs2", "web-rs3", "web-svc", "web-canary-svc", "shop-ing", "shop-ing-canary"],
  pods: { node1: ["other"], node2: ["other"] },
  res: {
    "web-svc": { kind: "service", name: "Service web", sub: "稳定版 · :80" },
    "shop-ing": { kind: "ingress", name: "Ingress shop", sub: "shop.example.com → web" },
  },
  lanes: {
    "kubelet · node-1": "kubelets", "kubelet · node-2": "kubelets",
    [`${NEW}-h4vzn`]: "web Pods", [`${OLD}-p8m4z`]: "web Pods",
  },
  overview: {
    body: "滚动更新会逐步替换旧 Pod。即使新 Pod 通过了就绪探测，用户发起的请求也可能失败。金丝雀发布先让一小部分真实请求走新版本，观察效果再决定要不要全面切换。这里用 Argo Rollouts 的 Rollout 替代 Deployment。Controller 通过 ingress-nginx 调整流量比例，向 Prometheus 查询请求成功率，发现异常时自动把流量切回稳定版。",
    facts: [
      ["替换对象", "Deployment web → Rollout web"],
      ["流量分配", "由 ingress-nginx 读取第二个 Ingress 的权重"],
      ["发布步骤", "20% → 分析 → 50% → 暂停 → 100%"],
      ["判定指标", "Prometheus 中的请求成功率 ≥ 99%"],
    ],
  },
  steps: [
    {
      title: "改用 Rollout",
      subtitle: "沿用 Pod 模板，换一个 Controller 执行发布",
      body: "安装 Argo Rollouts Controller，把 web 的 Deployment 换成 Rollout。两者用同一份 Pod 模板，Rollout 还列出了发布步骤，指定了稳定版服务 web、金丝雀服务 web-canary，以及把流量转到 web 的 Ingress。Controller 先像 Deployment Controller 一样创建 ReplicaSet，再由 ReplicaSet Controller 创建 3 个 Pod。然后，Controller 为两个 Service 分别指定要选中的 ReplicaSet，并为金丝雀创建第二个 Ingress，初始流量为零。",
      facts: [
        ["Controller", "argo-rollouts，在独立 Namespace 中以 Deployment 运行"],
        ["Rollout", "web · 3 个副本 · canary 策略"],
        ["服务", "web → 稳定版，web-canary → 金丝雀版"],
        ["金丝雀入口", `${CANARY_ING} · 权重 0`],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "web-ro", "web-at", "web-rs", "web-svc", "web-canary-svc", "shop-ing", "shop-ing-canary"],
      events: [
        ev({
          id: "ro1", at: 0, src: "kubectl", dst: API, layer: "api", size: "3.8 KB", title: "提交 Rollout", path: ["you", "api"],
          says: "为 web 提交 Rollout、第二个 Service 和一份分析模板 AnalysisTemplate。",
          info: "POST /apis/argoproj.io/v1alpha1/namespaces/default/rollouts",
          res: {
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.5.0 · 金丝雀发布", state: "creating" },
            "web-canary-svc": { kind: "service", name: "Service web-canary", sub: "金丝雀版 · :80", state: "creating" },
            "web-at": { kind: "analysistemplate", name: "AnalysisTemplate success-rate", sub: "Prometheus · ≥ 99%", state: "creating" },
          },
          decoded: [
            sec("spec.strategy.canary", [["stableService", "web"], ["canaryService", "web-canary"], ["trafficRouting.nginx.stableIngress", "shop", true]]),
            sec("发布步骤", [["1", "setWeight: 20"], ["2", "analysis: templateName success-rate", true], ["3", "setWeight: 50"], ["4", "pause: duration 2m"], ["接下来", "步骤执行完毕，切换到 100%"]]),
          ],
          note: "这里从 Deployment 原样复制了 Pod 模板。也可以用 workloadRef 引用现有的 Deployment，把模板留在原处。",
        }),
        ev({
          id: "ro2", at: 200, src: API, dst: ARGO, layer: "control", size: "4.1 KB", title: "Controller 收到通知", path: ["api", "node1"],
          says: "Argo Rollouts Controller 监听 Rollout 对象，收到了 web 的创建通知。",
          info: "WATCH ADDED Rollout web",
          decoded: [sec("首次比较期望状态和实际状态", [["已有的 ReplicaSet", "暂无"], ["Pod 模板哈希", OLD.slice(4)], ["结果", "尚无旧版本可比较，直接创建全部副本"]])],
        }),
        ev({
          id: "ro3", at: 260, src: ARGO, dst: API, layer: "api", size: "3.2 KB", title: "创建 ReplicaSet", path: ["node1", "api"],
          says: "Controller 根据模板创建一个归这个 Rollout 管理的 ReplicaSet。",
          info: "POST /apis/apps/v1/namespaces/default/replicasets",
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3 · v1.5.0", state: "creating" } },
          decoded: [sec("ReplicaSet", [["name", OLD], ["ownerReferences", "Rollout web", true], ["replicas", "3"], ["label", `rollouts-pod-template-hash: ${OLD.slice(4)}`]])],
        }),
        ev({
          id: "ro4", at: 2600, src: RS, dst: API, layer: "api", size: "2.4 KB", title: "创建 3 个 Pod", path: ["kcm", "api"],
          says: "接下来和普通部署一样，由 ReplicaSet Controller 创建 Pod。",
          info: "POST /api/v1/namespaces/default/pods ×3",
          pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3/3 · v1.5.0" } },
          decoded: [sec("常规启动流程", [["ReplicaSet Controller", "3 个 Pod"], ["Scheduler", "node-1 · node-2 · node-2"], ["node-1 上的另一个 Pod", "argo-rollouts 和 ingress-nginx，图中合并展示"], ["各 Node 的 kubelet", "拉取镜像、启动容器、等待就绪"]])],
        }),
        ev({
          id: "ro5", at: 9000, src: ARGO, dst: API, layer: "api", size: "1.6 KB", title: "指定后端并添加入口", path: ["node1", "api"],
          says: "Controller 把模板哈希写进两个 Service 的选择器，再创建权重为 0 的金丝雀 Ingress。",
          info: `PATCH services/web · services/web-canary  ·  POST ingresses/${CANARY_ING}`,
          res: {
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.5.0 · Healthy" },
            "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 0", state: "creating" },
          },
          decoded: [
            sec("Service 选择器", [["web", `app=web, rollouts-pod-template-hash=${OLD.slice(4)}`, true], ["web-canary", `app=web, rollouts-pod-template-hash=${OLD.slice(4)}`]]),
            sec(`Ingress ${CANARY_ING.toUpperCase()}`, [["复制来源", "Ingress shop · 沿用域名和路径"], ["backend", "Service web-canary"], ["nginx.ingress.kubernetes.io/canary", "\"true\"", true], ["nginx.ingress.kubernetes.io/canary-weight", "\"0\""]]),
          ],
          note: "两个 ReplicaSet 的 Pod 都有 app=web 标签。选择器再匹配模板哈希，就能让两个 Service 各自选中指定版本的 Pod。",
        }),
      ],
    },
    {
      title: "先启动一个新版 Pod",
      subtitle: "发布第 1 步，将权重设为 20",
      body: "把镜像更新到 1.6.0 后，Pod 模板发生变化，Controller 开始执行 setWeight 20。它为新模板创建第二个 ReplicaSet。3 的 20% 向上取整为 1，所以先创建 1 个新 Pod，稳定版保留 3 个。等新 Pod 就绪，Controller 让 web-canary 选中新模板对应的 Pod，把金丝雀 Ingress 的权重设为 20。稳定版服务 web 保持原样，仍然只选中旧 Pod。",
      facts: [
        ["命令", "kubectl argo rollouts set image web web=…:1.6.0"],
        ["稳定版", "ReplicaSet …d8b4 · 保持 3 个 Pod"],
        ["金丝雀版", "ReplicaSet …c9f6 · 1 个 Pod"],
        ["权重", "金丝雀 Ingress 设为 20"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "web-ro", "web-rs", "web-rs2", "web-canary-svc", "shop-ing-canary"],
      events: [
        ev({
          id: "ro6", at: 60 * S, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "更新镜像", path: ["you", "api"],
          says: "你用 kubectl 插件把镜像改为 1.6.0，插件发送的是普通的 PATCH 请求。",
          info: `kubectl argo rollouts set image web web=${IMAGE}:1.6.0  →  PATCH rollouts/web`,
          res: { "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.6.0 · 第 1/4 步" } },
          decoded: [sec("PATCH 补丁", [["spec.template.spec.containers[0].image", "…/web:1.5.0 → 1.6.0", true], ["新模板哈希", NEW.slice(4)]])],
        }),
        ev({
          id: "ro7", at: 60 * S + 200, src: ARGO, dst: API, layer: "api", size: "3.2 KB", title: "创建金丝雀 ReplicaSet", path: ["node1", "api"],
          says: "Controller 为新模板创建 ReplicaSet，按 20% 的比例计算副本数。",
          info: "POST /apis/apps/v1/namespaces/default/replicasets",
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "1 · v1.6.0", state: "creating" } },
          decoded: [
            sec("第 1 步 · setWeight 20", [["金丝雀副本数", "ceil(3 × 20%) = 1", true], ["稳定版副本数", "3 · 已配置流量路由，稳定版暂不缩容"]]),
            sec("ReplicaSet", [["name", NEW], ["ownerReferences", "Rollout web"]]),
          ],
        }),
        ev({
          id: "ro8", at: 61 * S, src: RS, dst: API, layer: "api", size: "2.4 KB", title: "创建金丝雀 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 创建金丝雀 Pod，Scheduler 把它分配到 node-1。",
          info: "POST /api/v1/namespaces/default/pods",
          pods: { node1: ["other", "v1", "starting"] },
          decoded: [sec("Pod", [["name", `${NEW}-h4vzn`], ["image", "…/web:1.6.0"], ["node", "node-1"]])],
        }),
        ev({
          id: "ro9", at: 72 * S, src: "kubelet · node-1", dst: API, layer: "node", size: "0.8 KB", title: "金丝雀 Pod 就绪", path: ["node1", "api"],
          says: "新 Pod 通过就绪探测。",
          info: `PATCH pods/${NEW}-h4vzn/status · Ready=True`,
          pods: { node1: ["other", "v1", "v2"] },
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "1/1 · v1.6.0" } },
          decoded: [sec("就绪检查", [["探测", "GET /healthz → 200"], ["Ready", "True", true], ["普通滚动更新的检查到此结束", "金丝雀版接下来还要用真实流量验证"]])],
        }),
        ev({
          id: "ro10", at: 72 * S + 300, src: ARGO, dst: API, layer: "api", size: "0.6 KB", title: "切换金丝雀服务", path: ["node1", "api"],
          says: "web-canary 现在只选中新 Pod。",
          info: "PATCH services/web-canary",
          res: { "web-canary-svc": { kind: "service", name: "Service web-canary", sub: "→ …c9f6 · 1 个 Pod" } },
          decoded: [sec("选择器", [["rollouts-pod-template-hash", `${OLD.slice(4)} → ${NEW.slice(4)}`, true], ["endpoints", "10.244.1.14"]])],
        }),
        ev({
          id: "ro11", at: 72 * S + 400, src: ARGO, dst: API, layer: "api", size: "0.5 KB", title: "权重设为 20", path: ["node1", "api"],
          says: "Controller 把金丝雀 Ingress 的权重设为 20。",
          info: `PATCH ingresses/${CANARY_ING}`,
          res: { "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 20" } },
          decoded: [sec("注解", [["nginx.ingress.kubernetes.io/canary-weight", "\"0\" → \"20\"", true], ["读取方", "ingress-nginx 通过 watch 监听 Ingress"]])],
          note: "Controller 会等金丝雀 Pod 就绪后再调高权重。如果先放流量，约 20% 的请求就会被转给还不能响应的 Pod。",
        }),
      ],
    },
    {
      title: "平均每五个请求分一个",
      subtitle: "ingress-nginx 按请求分配流量",
      body: "访客仍像往常一样访问网站，请求到达 ingress-nginx。它读取 shop.example.com 的两条 Ingress 规则，一条是主入口，另一条是权重为 20 的金丝雀入口。每次请求都随机取一个 0 到 99 的整数。小于 20 时转发到 web-canary 对应的 Pod，其余请求发给稳定版。因此同一位访客在一分钟内就可能看到两个版本。测试人员还可以用指定的请求头强制访问金丝雀版。",
      facts: [
        ["分流方式", "每个请求按权重随机选择"],
        ["金丝雀版", "约 20% → web-canary 的后端 Pod"],
        ["稳定版", "约 80% → web 的后端 Pod"],
        ["定向测试", "用 canary-by-header 指定走金丝雀版"],
      ],
      view: "cluster",
      focus: ["visitor", "lb", "node1", "node2", "shop-ing", "shop-ing-canary", "web-svc", "web-canary-svc"],
      events: [
        ev({
          id: "ro12", at: 120 * S, src: "visitor", dst: NGINX, layer: "net", size: "0.4 KB", title: "访客发起请求", path: ["visitor", "node1"],
          says: "访客打开商店页面，请求到达 node-1 上的 ingress-nginx。",
          info: "GET / · Host: shop.example.com",
          decoded: [sec("ingress-nginx", [["host", "shop.example.com"], ["rules", "Ingress shop 及其金丝雀入口"], ["金丝雀权重", "20 / 100"]])],
        }),
        ev({
          id: "ro13", at: 120 * S + 1, src: NGINX, dst: NGINX, layer: "net", size: " - ", title: "随机取数", path: ["node1", "node1"],
          says: "ingress-nginx 抽到 13，小于 20，这次请求走金丝雀版。",
          info: "canary-weight 20 · 抽到 13 → 金丝雀版",
          decoded: [sec("本次请求", [["随机数", "13 · 小于 20", true], ["upstream", "default-web-canary-80"], ["Pod", `${NEW}-h4vzn · 10.244.1.14:8080`]])],
        }),
        ev({
          id: "ro14", at: 120 * S + 9, src: NGINX, dst: `${NEW}-h4vzn`, layer: "net", size: "0.5 KB", title: "转发给金丝雀版", path: ["node1", "node1"],
          says: "ingress-nginx 把请求直接转给本机上的金丝雀 Pod。",
          info: "GET / → 10.244.1.14:8080 · 200 OK · v1.6.0",
          decoded: [sec("响应", [["status", "200"], ["响应版本", "1.6.0", true]])],
        }),
        ev({
          id: "ro15", at: 121 * S, src: NGINX, dst: `${OLD}-p8m4z`, layer: "net", size: "0.5 KB", title: "下一次走稳定版", path: ["node1", "node2"],
          says: "同一访客的下一个请求抽到 64，被转给 node-2 上的稳定版 Pod。",
          info: "canary-weight 20 · 抽到 64 → 稳定版 · 10.244.2.17:8080",
          decoded: [
            sec("本次请求", [["随机数", "64 · 大于等于 20"], ["upstream", "default-web-80 · 3 个稳定版 Pod"], ["响应版本", "1.5.0", true]]),
            sec("一分钟内", [["请求总数", "1,000"], ["发往金丝雀版", "≈ 200"], ["发往稳定版", "≈ 800"]]),
          ],
          note: "没有流量路由时，Argo Rollouts 只能用 Pod 数量近似控制比例，例如 4 个旧 Pod 加 1 个新 Pod，新版约占 20%。使用带权重的 Ingress，分流概率就不再受 Pod 数量限制。",
        }),
      ],
    },
    {
      title: "检查请求成功率",
      subtitle: "发布第 2 步，自动分析金丝雀版的表现",
      body: "Controller 根据 AnalysisTemplate 创建一次分析任务 AnalysisRun。它每分钟查询一次 Prometheus，统计金丝雀版的请求成功率。连续 3 次达到 99% 才算通过，一次低于门槛就中止。这次结果都接近 99.8%，分析通过，Controller 进入第 3 步，把金丝雀 ReplicaSet 扩到 2 个 Pod，再把入口权重调到 50。",
      facts: [
        ["分析任务", "来自 success-rate 模板"],
        ["查询频率", "每分钟查一次 Prometheus，共 3 次"],
        ["通过条件", "结果 ≥ 0.99，failureLimit 为 0"],
        ["下一步", "setWeight 50 · 2 个金丝雀 Pod"],
      ],
      view: "cluster",
      focus: ["api", "node1", "node2", "web-ro", "web-at", "web-ar", "web-rs2", "shop-ing-canary"],
      events: [
        ev({
          id: "ro16", at: 130 * S, src: ARGO, dst: API, layer: "api", size: "1.9 KB", title: "创建分析任务", path: ["node1", "api"],
          says: "Controller 执行第 2 步，根据模板创建 AnalysisRun。",
          info: "POST /apis/argoproj.io/v1alpha1/namespaces/default/analysisruns",
          res: {
            "web-ar": { kind: "analysisrun", name: "AnalysisRun web-…-2", sub: "Running · 0/3", state: "creating" },
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.6.0 · 第 2/4 步" },
          },
          decoded: [
            sec("指标 success-rate", [["provider", "prometheus · http://prometheus-k8s.monitoring:9090"], ["query", QUERY], ["interval · count", "1m · 3"], ["successCondition", "result[0] >= 0.99", true], ["failureLimit", "0"]]),
          ],
        }),
        ev({
          id: "ro17", at: 131 * S, src: ARGO, dst: PROM, layer: "net", size: "0.6 KB", title: "查询 Prometheus", path: ["node1", "node1"],
          says: "Controller 向 Prometheus 查询，金丝雀版的请求成功率为 99.8%。",
          info: "GET /api/v1/query?query=sum(rate(…web-canary…)) → 0.998",
          decoded: [sec("第 1 次测量", [["value", "0.998", true], ["≥ 0.99", "Successful"], ["统计范围", "金丝雀版最近 2 分钟收到的请求"]])],
          note: "流量太少时，抽取其中的 20% 可能只有几个请求，结论就不可靠。可以设置最小样本量，或延长观察时间。",
        }),
        ev({
          id: "ro18", at: 251 * S, src: ARGO, dst: API, layer: "api", size: "1.2 KB", title: "三次全部通过", path: ["node1", "api"],
          says: "接下来每隔一分钟测一次，另外两次也达标，AnalysisRun 成功。",
          info: "PATCH analysisruns/web-…-2/status · phase Successful",
          res: { "web-ar": { kind: "analysisrun", name: "AnalysisRun web-…-2", sub: "Successful · 3/3" } },
          decoded: [sec("测量结果", [["1", "0.998"], ["2", "0.997"], ["3", "0.998"], ["phase", "Successful", true]])],
        }),
        ev({
          id: "ro19", at: 252 * S, src: ARGO, dst: API, layer: "api", size: "0.9 KB", title: "第 3 步，分流 50%", path: ["node1", "api"],
          says: "Controller 把金丝雀版扩到 2 个 Pod，等两者都就绪后把权重提高到 50。",
          info: `PATCH replicasets/${NEW} · replicas 2  ·  PATCH ingresses/${CANARY_ING} · canary-weight "50"`,
          pods: { node2: ["other", "v1", "v1", "v2"] },
          res: {
            "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "2/2 · v1.6.0" },
            "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 50" },
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.6.0 · 第 4/4 步 · 暂停" },
          },
          decoded: [sec("第 3 步 · setWeight 50", [["金丝雀副本数", "ceil(3 × 50%) = 2", true], ["weight", "20 → 50"], ["第 4 步", "暂停 2 分钟"]])],
        }),
      ],
    },
    {
      title: "新版成为稳定版",
      subtitle: "将全部流量切到 1.6.0",
      body: "暂停两分钟后，发布步骤执行完毕，接下来要让新版承接全部流量。Controller 把新 ReplicaSet 扩到 3 个 Pod。等它们就绪后，让稳定版服务 web 选中新模板，并把金丝雀权重重置为 0。所有流量又都经由 web 到达 1.6.0。旧 ReplicaSet 多保留 30 秒，给 ingress-nginx 留出更新转发配置的时间，然后缩容到 0。Rollout 进入 Healthy 状态，1.6.0 成为稳定版。",
      facts: [
        ["稳定版服务", `web → …${NEW.slice(-4)}`],
        ["金丝雀权重", "重置为 0"],
        ["旧 ReplicaSet", "30 秒后缩到 0，保留以便回滚"],
        ["Rollout", "Healthy · 1.6.0"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "node1", "node2", "web-ro", "web-rs", "web-rs2", "web-svc", "shop-ing-canary"],
      events: [
        ev({
          id: "ro20", at: 372 * S, src: ARGO, dst: API, layer: "api", size: "0.4 KB", title: "补足全部副本", path: ["node1", "api"],
          says: "暂停结束，发布步骤已全部执行。金丝雀 ReplicaSet 扩到 3 个副本，新增 Pod 落在 node-1。",
          info: `PATCH replicasets/${NEW} · replicas 3`,
          pods: { node1: ["other", "v1", "v2", "v2"] },
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "3/3 · v1.6.0" } },
          decoded: [sec("发布步骤结束", [["相当于", "setWeight 100"], ["金丝雀副本数", "3", true], ["稳定版副本数", "仍为 3 个，继续承担 50% 的流量"]])],
        }),
        ev({
          id: "ro21", at: 384 * S, src: ARGO, dst: API, layer: "api", size: "0.9 KB", title: "切换稳定版服务", path: ["node1", "api"],
          says: "新 Pod 全部就绪。稳定版服务切换到这些 Pod，金丝雀权重降为 0。",
          info: `PATCH services/web  ·  PATCH ingresses/${CANARY_ING} · canary-weight "0"`,
          res: {
            "web-svc": { kind: "service", name: "Service web", sub: "稳定版 → …c9f6 · v1.6.0" },
            "web-canary-svc": { kind: "service", name: "Service web-canary", sub: "→ …c9f6 · 与稳定版相同" },
            "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 0" },
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.6.0 · Healthy" },
          },
          decoded: [
            sec("Service web", [["rollouts-pod-template-hash", `${OLD.slice(4)} → ${NEW.slice(4)}`, true]]),
            sec("Rollout 状态", [["stableRS", NEW.slice(4), true], ["phase", "Healthy"]]),
          ],
        }),
        ev({
          id: "ro22", at: 414 * S, src: ARGO, dst: API, layer: "api", size: "0.4 KB", title: "移除旧 Pod", path: ["node1", "api"],
          says: "30 秒后，Controller 把旧 ReplicaSet 的副本数降到 0。",
          info: `PATCH replicasets/${OLD} · replicas 0`,
          pods: { node1: ["other", "terminating", "v2", "v2"], node2: ["other", "terminating", "terminating", "v2"] },
          res: { "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "0 · v1.5.0" } },
          decoded: [sec("缩容", [["scaleDownDelaySeconds", "30 · 配置流量路由时的默认值", true], ["等待原因", "ingress-nginx 短时间内可能仍向这些 Pod 转发请求"], ["保留的 ReplicaSet", "缩到 0 个副本，保留以备回滚"]])],
        }),
        ev({
          id: "ro23", at: 444 * S, src: "kubelet · node-2", dst: API, layer: "node", size: "0.3 KB", title: "全面启用 1.6.0", path: ["node2", "api"],
          says: "旧 Pod 都已退出，3 个 1.6.0 版本的 Pod 接收全部流量。",
          info: "DELETE pods ×3 · 宽限期结束",
          pods: { node1: ["other", "v2", "v2"], node2: ["other", "v2"] },
          decoded: [sec("当前状态", [["稳定版", "1.6.0 · 3 个 Pod"], ["金丝雀版", "无 · 权重为 0"], ["从设置镜像算起", "约 6 分钟，大部分是发布策略安排的等待时间"]])],
        }),
      ],
    },
    {
      title: "遇到问题自动切回",
      subtitle: "下一次发布没有通过分析",
      body: "发布 1.7.0 也从 1 个 Pod、20% 的流量开始。它能通过就绪探测，但大约每 11 个请求就有 1 个失败。首次测得成功率只有 91%。允许失败次数为 0，因此 AnalysisRun 立即失败，Controller 中止发布。它先把金丝雀权重降为 0，再移除新 Pod，将 Rollout 标记为 Degraded。稳定版 1.6.0 始终在服务。只有约一分钟内的 20% 请求流向了有问题的版本。",
      facts: [
        ["测量结果", "0.91，低于 0.99"],
        ["分析任务", "Failed · 失败 1 次，超过 failureLimit 0"],
        ["Rollout", "已中止 · Degraded"],
        ["影响范围", "约一分钟内的 20% 请求"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "web-ro", "web-ar", "web-rs2", "web-rs3", "shop-ing-canary"],
      events: [
        ev({
          id: "ro24", at: 30 * MIN, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "发布 1.7.0", path: ["you", "api"],
          says: "你把镜像更新到 1.7.0。",
          info: `kubectl argo rollouts set image web web=${IMAGE}:1.7.0`,
          res: { "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.7.0 · 第 1/4 步" } },
          decoded: [sec("PATCH 补丁", [["image", "…/web:1.6.0 → 1.7.0", true], ["新模板哈希", BAD.slice(4)]])],
        }),
        ev({
          id: "ro25", at: 30 * MIN + 200, src: ARGO, dst: API, layer: "api", size: "3.2 KB", title: "分配 20% 流量", path: ["node1", "api"],
          says: "和上次一样，先启动 1 个新 Pod，等它就绪后将权重调到 20。",
          info: `POST replicasets ${BAD}  ·  PATCH ingresses/${CANARY_ING} · canary-weight "20"`,
          pods: { node1: ["other", "v2", "v2", "starting"] },
          res: {
            "web-rs3": { kind: "replicaset", name: "ReplicaSet …e7a1", sub: "1 · v1.7.0", state: "creating" },
            "web-canary-svc": { kind: "service", name: "Service web-canary", sub: "→ …e7a1 · 1 个 Pod" },
            "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 20" },
          },
          decoded: [sec("金丝雀版", [["ReplicaSet", BAD], ["就绪探测", "通过 · /healthz 没有触发这个缺陷", true], ["weight", "20"]])],
        }),
        ev({
          id: "ro26", at: 30 * MIN + 80 * S, src: ARGO, dst: PROM, layer: "drop", size: "0.6 KB", title: "成功率仅 91%", path: ["node1", "node1"],
          says: "AnalysisRun 第一次测得金丝雀版的请求成功率只有 91%。",
          info: "GET /api/v1/query?query=sum(rate(…web-canary…)) → 0.912",
          res: { "web-ar": { kind: "analysisrun", name: "AnalysisRun web-…-3", sub: "Failed · 0/1" } },
          decoded: [sec("第 1 次测量", [["value", "0.912", true], ["successCondition", "result[0] >= 0.99 → false"], ["失败次数", "1 · failureLimit 0", true], ["phase", "Failed"]])],
        }),
        ev({
          id: "ro27", at: 30 * MIN + 81 * S, src: ARGO, dst: API, layer: "drop", size: "1.1 KB", title: "中止发布", path: ["node1", "api"],
          says: "Controller 先把金丝雀权重调到 0，再移除金丝雀 Pod。",
          info: `PATCH ingresses/${CANARY_ING} · canary-weight "0"  ·  PATCH replicasets/${BAD} · replicas 0`,
          pods: { node1: ["other", "v2", "v2", "terminating"] },
          res: {
            "shop-ing-canary": { kind: "ingress", name: `Ingress ${CANARY_ING}`, sub: "金丝雀权重 0" },
            "web-rs3": { kind: "replicaset", name: "ReplicaSet …e7a1", sub: "0 · v1.7.0" },
            "web-canary-svc": { kind: "service", name: "Service web-canary", sub: "→ …c9f6 · 恢复稳定版" },
            "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.7.0 · Degraded" },
          },
          decoded: [
            sec("Rollout 状态", [["abort", "true", true], ["phase", "Degraded"], ["message", "RolloutAborted: Metric \"success-rate\" assessed Failed due to failed (1) > failureLimit (0)"]]),
            sec("执行顺序", [["首先", "权重调到 0，不再向 1.7.0 发送新请求"], ["接下来", "等待 abortScaleDownDelaySeconds 指定的 30 秒后，移除金丝雀 Pod"]]),
          ],
        }),
        ev({
          id: "ro28", at: 30 * MIN + 140 * S, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "恢复到 1.6.0", path: ["you", "api"],
          says: "你把镜像改回 1.6.0，正好与稳定版模板一致，无需再次发布。",
          info: `kubectl argo rollouts undo web  →  PATCH rollouts/web · image …:1.6.0`,
          pods: { node1: ["other", "v2", "v2"] },
          res: { "web-ro": { kind: "rollout", name: "Rollout web", sub: "1.6.0 · Healthy" } },
          decoded: [sec("这一步的作用", [["中止后", "spec 仍指定 1.7.0，Rollout 保持 Degraded"], ["改回稳定版模板", "立即恢复 Healthy，无需新建 Pod", true], ["另一种做法", "修复缺陷，用相同流程发布 1.7.1"]])],
          note: "中止发布能保护用户，但不会改写你声明的目标版本。只要 spec 里仍是 1.7.0，重试就会再次发布这个版本。",
        }),
      ],
    },
  ],
  timingNote: "图中时间用于展示事件顺序和大致耗时。具体暂停时长和分析间隔由 Rollout 和 AnalysisTemplate 指定。",
  timing: [
    { value: "t1", label: "提交 Rollout，等待就绪", layer: "api", start: 0, duration: 9000 },
    { value: "t2", label: "金丝雀权重 20", layer: "control", start: 60 * S, duration: 12400 },
    { value: "t3", label: "分析 3 次", layer: "net", start: 130 * S, duration: 122 * S },
    { value: "t4", label: "权重 50，暂停 2 分钟", layer: "control", start: 252 * S, duration: 120 * S },
    { value: "t5", label: "转为稳定版，移除旧 Pod", layer: "api", start: 372 * S, duration: 72 * S },
    { value: "t6", label: "检测并中止 1.7.0", layer: "drop", start: 30 * MIN, duration: 81 * S },
  ],
  summary: {
    title: "先用少量流量验证新版",
    body: "Rollout 同时管理两个 ReplicaSet，按你写的步骤调低或调高权重、检查指标并等待。实际分配流量的是 ingress-nginx，它读取额外那条 Ingress 上的权重。Controller 根据 Prometheus 返回的指标自动决定是否继续，无需人工盯着仪表盘。如果第一次分析就失败，新版只接触到最初分给它的那部分请求，稳定版始终在提供服务。",
    facts: [
      ["两个服务", "按模板哈希分别选中稳定版和金丝雀版"],
      ["流量权重", "由 ingress-nginx 读取金丝雀 Ingress"],
      ["放量条件", "AnalysisRun 查询 Prometheus 并判定达标"],
      ["下一课", "用 Argo CD 从 Git 部署"],
    ],
  },
}
