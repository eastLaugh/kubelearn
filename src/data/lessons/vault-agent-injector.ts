import type { Lesson, Resource } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const INJECTOR = "vault-agent-injector"
const VAULT = "Vault"
const INIT = "vault-agent-init"
const SIDE = "vault-agent"
const APP = "web"
const VSO = "vault-secrets-operator"
const VAULT_URL = "https://vault.kubelearn.internal:8200"
const K8S_HOST = "https://10.0.0.10:6443"
const TOKEN_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/token"
const SECRET_PATH = "secret/data/web/db"
const FILE = "/vault/secrets/db-config"
const POLICY = "web-db-read"
const POD = "web-6f7c9d8b4-x2kqp"
const PASSWORD = "pg-9f3a7c2e5b8d"
const TOKEN = "hvs.7d4e9b…"
const TEMPLATE = '{{ with secret "secret/data/web/db" }}{{ range $k, $v := .Data }}{{ $k }}: {{ $v }}'

const secret = (sub: string, state?: Resource["state"]): Resource => ({ kind: "secret", name: "Secret web-db", sub, state })

export const vaultAgentInjector: Lesson = {
  id: "vault-agent-injector",
  lang: "zh-CN",
  title: "Pod 如何从 Vault 获取密钥",
  subtitle: "Kubernetes 身份认证与 Vault Agent",
  category: "security",
  seo: {
    title: "Vault 如何把密钥交给 Kubernetes Pod",
    description: "跟着 Vault Agent Injector 看 Webhook 怎样添加两个容器，代理如何用 ServiceAccount 令牌登录，Vault 如何核实身份，最后写出应用能读取的文件。",
  },
  actors: ["you", "cp", "node1", "node2", "vault", "app-secret"],
  opens: { node2: "vault" },
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you", "vault cli": "you",
    [API]: "control plane", [KCM]: "control plane",
    [INJECTOR]: "injector",
    [VAULT]: "Vault",
    [INIT]: "vault agent", [SIDE]: "vault agent",
    [APP]: "web",
    [VSO]: "the operator",
    "serviceaccount/token": "vault agent", "db-config": "web", "kubelet · node-2": "node-2",
  },
  overview: {
    body: "前面我们用 Kubernetes Secret 把敏感数据交给 Pod。Secret 中的 Base64 数据可以由有读取权限的人解码，还要另外配置 etcd 静态加密。Vault 可以把这些敏感数据保存在集群外，要求请求者持有它签发的令牌才予以提供。Agent Injector 通过 Webhook 给 Pod 加入两个小容器，一个在应用启动前取到密钥，另一个负责持续更新。我们会追踪数据库密码怎样从 Vault 变成 web 应用读取的文件，看看 Vault 如何请 API Server 核实身份，最后再了解另一种方案 Vault Secrets Operator。",
    facts: [
      ["Vault", "v2.2 · Kubernetes 认证 · KV 第 2 版"],
      ["注入器", "vault-k8s 1.8 · 位于 node-1 的 Webhook"],
      ["Pod 收到", `${FILE} · 位于内存中`],
      ["应用拿不到", "Vault 令牌"],
    ],
  },
  steps: [
    {
      title: "准备工作",
      subtitle: "审核账号、角色和一份密钥",
      body: "Pod 登场前，先准备三样东西。第一，让 Vault 能向集群核实令牌。创建名为 vault-reviewer 的 ServiceAccount，绑定内置 ClusterRole system:auth-delegator，让它具备创建 TokenReview 的权限。再把集群 API Server 地址和这个 ServiceAccount 的令牌交给 Vault。第二，在 Vault 中设置角色，规定哪些 ServiceAccount 可以登录、令牌能使用多久。第三，把密码写入 Vault 的键值存储引擎，每次写入都会生成新版本。",
      facts: [
        ["审核账号", "ServiceAccount vault-reviewer · system:auth-delegator"],
        ["角色", "允许 default Namespace 中名为 web 的 ServiceAccount 登录"],
        ["令牌", `策略 ${POLICY} · 有效期 1 小时`],
        ["密钥", "secret/web/db · 第 3 版"],
      ],
      view: "cluster",
      focus: ["you", "api", "vault"],
      events: [
        ev({
          id: "vl1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.5 KB", title: "让 Vault 能校验令牌", path: ["you", "api"],
          says: "你给 Vault 的 ServiceAccount 绑定一个角色，允许它向集群核实令牌的真实性。",
          info: "kubectl create clusterrolebinding vault-reviewer --clusterrole=system:auth-delegator --serviceaccount=vault:vault-reviewer",
          decoded: [
            sec("ClusterRole system:auth-delegator", [["create · 验证令牌", "tokenreviews · authentication.k8s.io"], ["create · 检查权限", "subjectaccessreviews · authorization.k8s.io"], ["授予对象", "通过 ClusterRoleBinding 授予 ServiceAccount vault/vault-reviewer"]]),
            sec("原因", [["Vault 需要确认的事", "令牌是否真实且仍在有效期内"], ["谁能回答", "只有 API Server"]]),
          ],
        }),
        ev({
          id: "vl2", at: 4000, src: "vault cli", dst: VAULT, layer: "control", size: " - ", title: "认证方式与角色", path: ["vault", "vault"],
          says: "你在 Vault 中配置 Kubernetes 认证方法，指定集群地址，再为 web 创建角色。",
          info: "vault write auth/kubernetes/config kubernetes_host=… token_reviewer_jwt=…  ·  vault write auth/kubernetes/role/web …",
          decoded: [
            sec("配置", [["kubernetes_host", K8S_HOST, true], ["token_reviewer_jwt", "ServiceAccount vault-reviewer 的令牌"], ["签发者检查", "默认关闭 · 已由 TokenReview 检查"]]),
            sec("角色 web", [["bound_service_account_names", "[web]"], ["bound_service_account_namespaces", "[default]"], ["token_policies", `[${POLICY}]`], ["token_ttl", "1h"]]),
            sec(`策略 ${POLICY}`, [["路径", `"${SECRET_PATH}"`], ["capabilities", '["read"]']]),
          ],
          note: "如果 Vault 运行在集群内部，可以不设置 token_reviewer_jwt。Vault 会使用自己所在 Pod 的令牌，并在 kubelet 轮换令牌后重新读取。无论哪种方式，ServiceAccount 都需要相应的集群角色权限。",
        }),
        ev({
          id: "vl3", at: 5000, src: "vault cli", dst: VAULT, layer: "control", size: "0.3 KB", title: "写入密码", path: ["vault", "vault"],
          says: "你把数据库密码写入 Vault，这次写入产生了第 3 版。",
          info: `vault kv put secret/web/db username=web password=…  →  POST /v1/${SECRET_PATH}`,
          decoded: [sec("KV 版本 2", [["数据", "username: web · password: …"], ["结果", "版本 3", true], ["每次写入", "创建新版本 · 保留旧版本，可以回滚"]])],
        }),
      ],
    },
    {
      title: "注入器",
      subtitle: "Webhook 添加两个容器",
      body: "web 的 Deployment 在 Pod 模板中带了三条注解，分别用于开启注入、指定角色和指定要读取的密钥。注入器是一个可修改对象的 Webhook，由 node-1 上的 Deployment 运行。ReplicaSet Controller 请求创建 Pod 时，API Server 在保存前把 Pod 发给注入器。它返回一个补丁，加入一个 Init Container、一个 Sidecar、三个内存卷，并为应用添加挂载点。保存后的 Pod 有了三个容器，Deployment 清单里仍只声明了一个。",
      facts: [
        ["注解", "agent-inject: true · role: web · agent-inject-secret-db-config"],
        ["Webhook", `${INJECTOR} · failurePolicy Ignore`],
        ["新增", "Init Container · Sidecar · 3 个内存卷"],
        ["应用配置", "增加一个挂载点 /vault/secrets"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2"],
      events: [
        ev({
          id: "vl4", at: 60000, src: KCM, dst: API, layer: "control", size: "2.1 KB", title: "为 web 创建 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 请求创建一个 web Pod。规约里暂时只有一个容器。",
          info: `POST /api/v1/namespaces/default/pods  ${POD}`,
          decoded: [sec("Pod 的 spec", [["serviceAccountName", "web", true], ["containers", "[web]"], ["存储卷", "只有 ServiceAccount 令牌"], ["注解", "vault.hashicorp.com/agent-inject: \"true\" · …/role: \"web\" · …/agent-inject-secret-db-config: \"secret/data/web/db\""]])],
        }),
        ev({
          id: "vl5", at: 60020, src: API, dst: INJECTOR, layer: "control", size: "3.4 KB", title: "提交 AdmissionReview", path: ["api", "node1"],
          says: "保存 Pod 前，API Server 先把它交给 node-1 上的注入器。",
          info: "POST https://vault-agent-injector-svc.vault.svc:443/mutate",
          decoded: [sec("AdmissionReview", [["类型", "Pod · CREATE"], ["匹配", "vault.hashicorp.com/agent-inject: true"], ["缺少它时", "不生成补丁，Pod 按原配置启动"]])],
        }),
        ev({
          id: "vl6", at: 60040, src: INJECTOR, dst: API, layer: "control", size: "6.8 KB", title: "返回补丁", path: ["node1", "api"],
          says: "注入器返回补丁，加上两个容器、三个卷和 web 容器中的一个挂载点。",
          info: "JSON 补丁 · 7 项操作",
          decoded: [
            sec("新增内容", [["/spec/volumes", "home-init、home-sidecar 和 vault-secrets · 都是 medium 为 Memory 的 emptyDir"], ["/spec/containers/0/volumeMounts", "vault-secrets，挂载到 /vault/secrets"], ["/spec/initContainers", `${INIT} · hashicorp/vault:2.2.2`], ["/spec/containers", `${SIDE} · 使用相同镜像`]]),
            sec("同时发生的事", [["两个代理的运行身份", "UID 100，GID 1000 · 没有额外的 Linux 权能，根文件系统只读"], ["注解", "vault.hashicorp.com/agent-inject-status: injected"], ["failurePolicy", "Ignore · 注入器不可用时，Pod 不带代理直接启动"]]),
          ],
        }),
        ev({
          id: "vl7", at: 60060, src: API, dst: "kubelet · node-2", layer: "control", size: "6.4 KB", title: "修改后的 Pod 到达 node-2", path: ["api", "node2"],
          says: "node-2 的 kubelet 看到了保存后的 Pod，里面已经有三个容器。",
          info: `WATCH ADDED Pod ${POD} · 调度到 node-2`,
          pods: { node2: ["other", "v1", "v1", "starting"] },
          decoded: [sec("kubelet 看到的配置", [["initContainers", `[${INIT}]`], ["containers", "[web, vault-agent]"], ["存储卷", "共 4 个 · 令牌卷和 3 个内存卷"]])],
        }),
      ],
    },
    {
      title: "进入 Pod",
      subtitle: "Init Container 先运行",
      body: "看看 node-2 上的 Pod。kubelet 按顺序启动普通 Init Container，等它们都以退出码 0 结束后，才会启动常规容器。所以最先运行的是 vault-agent-init。它的工作只有一项，把密钥放到应用要读取的位置。首先，代理读取 kubelet 为这个 Pod 挂载的 ServiceAccount 令牌。这是一枚 JWT，声明了 Pod 使用的 ServiceAccount，也是它在这里向 Vault 证明身份的凭据。",
      facts: [
        ["顺序", `${INIT}，随后启动 web 和 vault-agent`],
        ["执行命令", "vault agent -config=/home/vault/config.json"],
        ["身份", "ServiceAccount default/web"],
        ["退出时机", "文件一写好就退出"],
      ],
      view: "vault",
      focus: ["v.init", "v.token", "v.web", "v.side", "v.file", "v.vault"],
      events: [
        ev({
          id: "vl8", at: 61000, src: INIT, dst: INIT, layer: "node", size: " - ", title: "先启动 Init Container", path: ["v.init", "v.init"],
          says: "kubelet 先只启动 Init Container。",
          info: "vault agent -config=/home/vault/config.json",
          decoded: [
            sec("注入器写入的配置", [["auto_auth.method", "kubernetes · 挂载点 auth/kubernetes · 角色 web"], ["templates[0]", `${SECRET_PATH} → ${FILE}`], ["exit_after_auth", "true · 仅此容器"]]),
            sec("运行期间", [["web", "尚未启动"], ["vault-agent", "同样尚未启动"], ["失败时", "kubelet 会重启它，应用一直无法启动"]]),
          ],
          note: "配置文件没有预置在镜像中。注入器把配置以 Base64 编码后放进环境变量 VAULT_CONFIG，容器的启动命令会先解码，再运行代理。",
        }),
        ev({
          id: "vl9", at: 61100, src: INIT, dst: "serviceaccount/token", layer: "node", size: "1.2 KB", title: "读取令牌", path: ["v.init", "v.token"],
          says: "代理读取 kubelet 为这个 Pod 的 ServiceAccount 挂载的令牌。",
          info: `cat ${TOKEN_PATH}`,
          decoded: [sec("JWT 声明", [["iss", K8S_HOST], ["sub", "system:serviceaccount:default:web", true], ["aud", K8S_HOST], ["exp", "kubelet 挂载令牌约一小时后"], ["kubernetes.io", "Namespace default · service-account.name 为 web"]])],
          note: "这枚令牌也是访问集群的真实凭据。拿到它的调用者可以行使 ServiceAccount web 拥有的权限。因此本例没有为 web 添加默认权限之外的授权。还可以使用专用投射令牌，并在角色中配置 audience，进一步限制令牌的适用范围。",
        }),
        ev({
          id: "vl10", at: 61200, src: INIT, dst: VAULT, layer: "net", size: "1.6 KB", title: "登录", path: ["v.init", "v.vault"],
          says: "代理把令牌和要使用的角色名一起发给 Vault。",
          info: `POST ${VAULT_URL}/v1/auth/kubernetes/login`,
          decoded: [sec("请求", [["role", "web", true], ["jwt", "eyJhbGciOiJSUzI1NiIs… · 文件中的原始内容"], ["tls", "用注入器传入的 CA 证书校验 Vault 的证书"]])],
        }),
      ],
    },
    {
      title: "审核令牌",
      subtitle: "Vault 向集群核实",
      body: "Vault 收到 JWT，先读出 Namespace 和 ServiceAccount 名称，和角色要求进行比较。default 中的 web 在允许范围内。但这只说明令牌里这样写了。要验证声明是否可信，Vault 以 vault-reviewer 的身份调用集群的 TokenReview API。API Server 检查签名和有效期，确认 ServiceAccount 仍存在，再返回通过验证的用户名。此时 Vault 才会签发自己的令牌。",
      facts: [
        ["从 JWT 读取", "system:serviceaccount:default:web"],
        ["web 角色", "名称 web，Namespace default · 允许"],
        ["请求", "POST /apis/authentication.k8s.io/v1/tokenreviews"],
        ["结果", "一枚 Vault 令牌 · 1 小时 · 一条策略"],
      ],
      view: "vault",
      focus: ["v.vault", "v.api"],
      events: [
        ev({
          id: "vl11", at: 61250, src: VAULT, dst: API, layer: "api", size: "3.1 KB", title: "提交 TokenReview", path: ["v.vault", "v.api"],
          says: "Vault 用审核账号的令牌发起请求，请 API Server 验证 Pod 提交的令牌。",
          info: `POST ${K8S_HOST}/apis/authentication.k8s.io/v1/tokenreviews`,
          decoded: [
            sec("请求", [["Authorization", "Bearer <vault-reviewer 的令牌>"], ["spec.token", "代理发来的 JWT"], ["使用的身份", "ServiceAccount vault/vault-reviewer"]]),
            sec("在此之前", [["name", "web · 在该角色允许的列表中"], ["Namespace", "default · 在该角色允许的列表中"], ["名称不符时", "403 service account name not authorized，根本不会调用集群 API"]]),
          ],
        }),
        ev({
          id: "vl12", at: 61330, src: API, dst: VAULT, layer: "api", size: "0.6 KB", title: "认证通过", path: ["v.api", "v.vault"],
          says: "API Server 检查了签名、有效期和 ServiceAccount，确认令牌有效。",
          info: "201 Created",
          decoded: [
            sec("响应", [["status.authenticated", "true", true], ["status.user.username", "system:serviceaccount:default:web"], ["status.user.uid", "b7c1… · 与 JWT 中的 UID 对比"]]),
            sec("如果结果为 false", [["ServiceAccount 已删除", "lookup failed: service account unauthorized"], ["令牌过期或伪造", "lookup failed: service account jwt not valid"]]),
          ],
        }),
        ev({
          id: "vl13", at: 61400, src: VAULT, dst: INIT, layer: "net", size: "1.9 KB", title: "取得 Vault 令牌", path: ["v.vault", "v.init"],
          says: "Vault 返回自己签发的令牌，有效期一小时，关联一条策略。",
          info: `{"auth": {"client_token": "${TOKEN}", "policies": ["${POLICY}"], …}}`,
          decoded: [sec("响应", [["auth.client_token", TOKEN, true], ["auth.policies", `[${POLICY}]`], ["auth.metadata", "service_account_name web · service_account_namespace default · role web"], ["auth.lease_duration · renewable", "3600 · true"]])],
          note: "这枚 Vault 令牌与登录时使用的 Kubernetes JWT 各有用途。Vault 令牌只在 Vault 中使用，一小时后到期，权限仅限读取一个路径。",
        }),
      ],
    },
    {
      title: "读取密钥",
      subtitle: "一次读取，一个文件",
      body: "拿到令牌，代理就可以读取密码了。它把 Vault 令牌保存在自己的文件 /home/vault/.vault-token 中，所在卷不会挂载给应用容器。接着它渲染模板，读取模板中引用的密钥。请求头里带着 Vault 令牌，Vault 根据令牌附带的策略检查路径。web-db-read 只允许读取 secret/data/web/db。Vault 返回数据和版本号。代理把渲染结果写进内存卷中的 /vault/secrets/db-config，随后退出。现在 web 就能启动了。",
      facts: [
        ["读取", `GET /v1/${SECRET_PATH}`],
        ["策略检查", `${POLICY} 允许读取 ${SECRET_PATH}`],
        ["写入", `${FILE} · 权限 0644`],
        ["随后", "退出码 0 · web 启动"],
      ],
      view: "vault",
      focus: ["v.init", "v.vault", "v.file", "v.web"],
      events: [
        ev({
          id: "vl14", at: 61450, src: INIT, dst: INIT, layer: "node", size: "0.2 KB", title: "保存令牌", path: ["v.init", "v.init"],
          says: "代理把 Vault 令牌写入自己的私有文件，应用容器无法读取。",
          info: "写入 /home/vault/.vault-token",
          decoded: [sec("令牌交给了谁", [["文件", "/home/vault/.vault-token"], ["卷", "home-init · 内存中的 emptyDir，仅挂载到这个容器"], ["web", "读不到 · web 没有挂载这个卷"]])],
        }),
        ev({
          id: "vl15", at: 61500, src: INIT, dst: VAULT, layer: "net", size: "0.9 KB", title: "读取密钥", path: ["v.init", "v.vault"],
          says: "代理在请求头中带上 Vault 令牌，读取模板指定的密钥。",
          info: `GET ${VAULT_URL}/v1/${SECRET_PATH}`,
          decoded: [sec("请求", [["X-Vault-Token", TOKEN], ["路径", SECRET_PATH], ["为什么带 /data", "KV 引擎第 2 版将数据和元数据分开存放"]])],
        }),
        ev({
          id: "vl16", at: 61540, src: VAULT, dst: VAULT, layer: "control", size: " - ", title: "检查策略", path: ["v.vault", "v.vault"],
          says: "Vault 检查这枚令牌的权限，确认它可以读取目标路径。",
          info: `${POLICY}: path "${SECRET_PATH}" { capabilities = ["read"] }`,
          decoded: [sec("访问控制列表（ACL）", [["令牌关联的策略", `[${POLICY}]`], ["请求路径", SECRET_PATH, true], ["capabilities", "read · 允许"], ["其他路径", "403 · permission denied"]])],
        }),
        ev({
          id: "vl17", at: 61580, src: VAULT, dst: INIT, layer: "net", size: "0.7 KB", title: "返回数据", path: ["v.vault", "v.init"],
          says: "Vault 返回第 3 版密钥。",
          info: `{"data": {"data": {"username": "web", "password": "…"}, "metadata": {"version": 3}}}`,
          decoded: [sec("响应", [["data.data.username", "web"], ["data.data.password", PASSWORD, true], ["data.metadata.version", "3"], ["租约", "无 · 静态密钥无需租约"]])],
        }),
        ev({
          id: "vl18", at: 61650, src: INIT, dst: "db-config", layer: "node", size: "0.1 KB", title: "渲染模板", path: ["v.init", "v.file"],
          says: "代理根据模板生成配置，将结果写入共享内存卷。",
          info: `渲染模板 → ${FILE}`,
          decoded: [
            sec("模板", [["文本", `${TEMPLATE}…`]]),
            sec("文件", [["username", "web"], ["password", PASSWORD, true], ["文件权限", "0644，文件原先不存在时的默认权限"], ["卷", "vault-secrets · 内存中的 emptyDir"]]),
          ],
        }),
        ev({
          id: "vl19", at: 62000, src: APP, dst: "db-config", layer: "node", size: " - ", title: "web 启动", path: ["v.web", "v.file"],
          says: "Init Container 已经退出，web 开始运行，像读取普通文件一样读取配置。",
          info: `readFileSync("${FILE}")`,
          pods: { node2: ["other", "v1", "v1", "v2"] },
          decoded: [sec("应用知道什么", [["它的配置", "一个只有两行内容的文件"], ["Vault", "无需知道 Vault 地址，也不需要令牌或客户端库"], ["etcd 里是否有密码", "没有存入"]])],
          note: "环境变量不适合这里的更新需求。运行中的进程无法自动获得环境变量的新值，但文件内容可以更新。这正是 Sidecar 要做的工作。",
        }),
      ],
    },
    {
      title: "常驻 Sidecar",
      subtitle: "在 Pod 运行期间持续更新",
      body: "应用启动的同时，Sidecar 也完成了相同的登录流程，把令牌放入自己的文件。它的 exit_after_auth 设为 false，因此会持续运行。它要维护两样东西。Vault 令牌一小时后到期，代理会提前续期，不能再续时就重新登录。密钥本身也可能变化。Vault 不主动推送这个静态密钥的变更，所以代理每五分钟再查询一次。数据库密码在 Vault 中轮换后，文件通常会在五分钟内跟着更新。应用能否用到新密码，还要看它是否重新读取文件。",
      facts: [
        ["令牌", "一小时内续期 · PUT /v1/auth/token/renew-self"],
        ["密钥", "每 5 分钟重新获取"],
        ["密码轮换", "Vault 生成第 4 版 → 文件更新"],
        ["应用", "重新读取文件才能看到新值"],
      ],
      view: "vault",
      focus: ["v.side", "v.vault", "v.file", "v.web"],
      events: [
        ev({
          id: "vl20", at: 600000, src: "vault cli", dst: VAULT, layer: "control", size: "0.3 KB", title: "轮换密码", path: ["v.vault", "v.vault"],
          says: "有人在 Vault 中修改数据库密码，生成第 4 版。",
          info: "vault kv put secret/web/db username=web password=… → 版本 4",
          decoded: [sec("Vault 中的内容", [["版本", "3 → 4", true], ["运行中的 Pod", "未收到通知"]])],
        }),
        ev({
          id: "vl21", at: 660000, src: SIDE, dst: VAULT, layer: "net", size: "0.9 KB", title: "五分钟后", path: ["v.side", "v.vault"],
          says: "到了定时查询时间，Sidecar 再次请求密钥。",
          info: `GET ${VAULT_URL}/v1/${SECRET_PATH}`,
          decoded: [
            sec("定时器", [["static_secret_render_interval", "5 分钟 · 代理的默认值"], ["检查内容", "与上次渲染的版本 3 不同的版本"]]),
            sec("代理的令牌", [["续期方式", "通过 PUT /v1/auth/token/renew-self 续期"], ["无法继续续期时", "重新登录"]]),
          ],
        }),
        ev({
          id: "vl22", at: 660040, src: VAULT, dst: SIDE, layer: "net", title: "第 4 版", size: "0.7 KB", path: ["v.vault", "v.side"],
          says: "Vault 返回第 4 版密钥。",
          info: `{"data": {"data": {"username": "web", "password": "…"}, "metadata": {"version": 4}}}`,
          decoded: [sec("响应", [["data.data.password", "pg-4d81e6b0a97f", true], ["data.metadata.version", "4"]])],
        }),
        ev({
          id: "vl23", at: 660100, src: SIDE, dst: "db-config", layer: "node", size: "0.1 KB", title: "重新渲染", path: ["v.side", "v.file"],
          says: "Sidecar 再次渲染模板，应用可以读取的配置文件随之更新。",
          info: `渲染模板 → ${FILE}`,
          decoded: [
            sec("文件", [["password", `${PASSWORD} → pg-4d81e6b0a97f`, true], ["web", "没有收到通知 · 只在启动时读文件的应用仍使用旧密码"]]),
            sec("Vault 不可用时", [["Sidecar", "重试，等待时间从 1 秒逐渐增加到 5 分钟"], ["文件", "文件内容不变，应用继续运行"]]),
          ],
        }),
      ],
    },
    {
      title: "另一种方式",
      subtitle: "Vault Secrets Operator",
      body: "使用注入器时，每个需要密钥的 Pod 都会多一个常驻容器，需要为它安排资源。应用启动前，Pod 还必须能连到 Vault。Vault Secrets Operator 则用一个 Deployment 服务整个集群。你给它两种自定义资源。VaultAuth 指定 ServiceAccount web 和角色，VaultStaticSecret 指定 Vault 中的路径和要写入的 Kubernetes Secret。Operator 向 API Server 申请 ServiceAccount web 的令牌，自己登录 Vault 并读取数据，再将结果写入普通 Secret。Pod 像“ConfigMap 与 Secret”那一课一样挂载它。有了已同步的 Secret，就无需 Sidecar，Vault 暂时不可用也不妨碍 Pod 启动。代价是密钥又存回了 etcd，需要依靠静态加密保护存储内容。",
      facts: [
        ["自定义资源", "VaultAuth · VaultStaticSecret · secrets.hashicorp.com/v1beta1"],
        ["Operator", "一个 Deployment · 以 ServiceAccount web 登录"],
        ["写入", "Secret web-db · 普通 Kubernetes Secret"],
        ["取舍", "无需 Sidecar，已同步时可离线启动 · 密钥存入 etcd"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "vault"],
      events: [
        ev({
          id: "vl24", at: 1200000, src: "kubectl", dst: API, layer: "api", size: "1.4 KB", title: "两个自定义资源", path: ["you", "api"],
          says: "你提交 VaultAuth 和 VaultStaticSecret，Operator 同时监听这两种对象。",
          info: "kubectl apply -f vault-auth.yaml -f vault-static-secret.yaml",
          decoded: [
            sec("VaultAuth web", [["挂载", "kubernetes"], ["kubernetes.serviceAccount", "web"], ["kubernetes.audiences", "[vault]"], ["kubernetes.roles", "[web]"]]),
            sec("VaultStaticSecret web-db", [["vaultAuthRef", "web"], ["mount · path · type", `secret · web/db · kv-v2`], ["目标", "name web-db · create true"], ["refreshAfter", "1h"]]),
          ],
        }),
        ev({
          id: "vl25", at: 1200050, src: VSO, dst: VAULT, layer: "net", size: "1.6 KB", title: "Operator 以 web 身份登录", path: ["node1", "vault"],
          says: "Operator 为 ServiceAccount web 申请令牌，用它登录 Vault 并读取密钥。",
          info: `TokenRequest → POST ${VAULT_URL}/v1/auth/kubernetes/login → GET /v1/${SECRET_PATH}`,
          decoded: [sec("为其他身份申请令牌", [["POST …/serviceaccounts/web/token", "audiences [vault] · 有效期 600 秒"], ["接下来", "和代理一样，用角色 web 登录"], ["Operator 自己的 ServiceAccount", "可以为 web 申请令牌，也可以创建 Secret"]])],
        }),
        ev({
          id: "vl26", at: 1200200, src: VSO, dst: API, layer: "api", size: "0.6 KB", title: "写入普通 Secret", path: ["node1", "api"],
          says: "Operator 把读到的数据写入 Kubernetes Secret，供需要它的 Pod 挂载。",
          info: "POST /api/v1/namespaces/default/secrets  web-db",
          res: { "app-secret": secret("Vault · 第 4 版") },
          decoded: [
            sec("Secret web-db", [["数据", "username: d2Vi · password: cGct… · base64"], ["读取方", "任何获准读取 default Namespace 中 Secret 的人"]]),
            sec("持续同步", [["refreshAfter", "1 小时后再次读取"], ["rolloutRestartTargets", "Deployment web · 密钥变更时滚动重启"]]),
          ],
          note: "还有一种方案是 Secrets Store CSI 驱动。它把 Vault 中的密钥直接作为卷提供给 Pod，不启用 Secret 同步时无需写入 etcd。代价是每个 Node 都要运行特权 Pod，Vault 无法访问时，新 Pod 也无法完成挂载。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "创建 Pod，应用补丁", layer: "control", start: 60000, duration: 60 },
    { value: "t2", label: "Init Container 登录、读取并渲染", layer: "node", start: 61000, duration: 1000 },
    { value: "t3", label: "密码轮换后更新文件", layer: "net", start: 600000, duration: 60100 },
  ],
  timingNote: "时间来自一次示例运行。这里静态密钥默认每 5 分钟查询一次，角色签发的令牌有效期为 1 小时。",
  summary: {
    title: "用令牌换来一份文件",
    body: "Pod 用已有的 ServiceAccount 令牌证明身份。Vault 请集群验证令牌，再签发一枚有效期短、只允许读取一个路径的 Vault 令牌。应用始终拿不到这枚令牌，它拿到的是一份文件。注入器让 Init Container 在应用启动前准备好文件，再用 Sidecar 持续更新。这样敏感数据不必存入 etcd，代价是每个需要它的 Pod 都要多运行一个容器。",
    facts: [
      ["身份证明", "Pod 的 ServiceAccount 令牌 · 经 TokenReview 验证"],
      ["Vault 令牌", "1 小时 · 一条策略 · 不交给应用"],
      ["应用看到", `${FILE} · 内存中的文件`],
      ["下一课", "向 Let's Encrypt 申请证书"],
    ],
  },
}
