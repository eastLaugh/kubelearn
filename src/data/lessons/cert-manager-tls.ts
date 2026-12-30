import type { Lesson, PodLayout, Resource } from "../types"
import { ev, layer, sec } from "./helpers"

const API = "kube-apiserver"
const CM = "cert-manager"
const LE = "Let's Encrypt"
const NGINX = "ingress-nginx"
const SOLVER = "acme solver"
const VISITOR = "198.51.100.7"
const ACME = "https://acme-v02.api.letsencrypt.org"
const ACCOUNT = `${ACME}/acme/acct/2318475093`
const TOKEN = "LoqXcYV8q5ONbJQxbmR7SCTNo3tiAXDfowyjxAjEuX0"
const THUMB = "9jg46WB3rR_AHD-EBXdN7cBkH1WOu0tA3M9fm21mqTI"
const CHALLENGE_PATH = `/.well-known/acme-challenge/${TOKEN}`
const ORDER = "tls-shop-1-3412853027"
const CHALLENGE = `${ORDER}-1898346719`
const NEXT_KEY = "tls-shop-7xk2p"
const SOLVER_POD = "cm-acme-http-solver-x7k9d"

const issuer = (sub: string, state?: Resource["state"]): Resource => ({ kind: "issuer", name: "ClusterIssuer letsencrypt-prod", sub, state })
const ing = (sub: string, state?: Resource["state"]): Resource => ({ kind: "ingress", name: "Ingress shop", sub, state })
const cert = (sub: string, state?: Resource["state"]): Resource => ({ kind: "certificate", name: "Certificate tls-shop", sub, state })
const cr = (n: number, sub: string, state?: Resource["state"]): Resource => ({ kind: "certificaterequest", name: `CertificateRequest tls-shop-${n}`, sub, state })
const order = (sub: string, state?: Resource["state"]): Resource => ({ kind: "order", name: "Order tls-shop-1-34128…", sub, state })
const challenge = (sub: string, state?: Resource["state"]): Resource => ({ kind: "challenge", name: "Challenge …-18983", sub, state })
const secret = (sub: string, state?: Resource["state"]): Resource => ({ kind: "secret", name: "Secret tls-shop", sub, state })

/** node-1 runs ingress-nginx and cert-manager (the two grey Pods) and one web Pod; node-2 the other two */
const PODS: PodLayout = { node1: ["other", "other", "v1"], node2: ["other", "v1", "v1"] }

const DAY = 86_400_000
const RENEW = 60 * DAY

export const certManagerTls: Lesson = {
  id: "cert-manager-tls",
  lang: "zh-CN",
  title: "向 Let's Encrypt 申请证书",
  subtitle: "cert-manager、ACME 与 HTTP-01",
  category: "security",
  seo: {
    title: "cert-manager 如何申请 Let's Encrypt 证书",
    description: "从 Ingress 上的注解到 TLS 证书，看看 cert-manager 怎样创建 ACME 订单，用临时 Pod 应答 HTTP-01 验证，再把证书交给 nginx。",
  },
  actors: ["you", "cp", "node1", "node2", "lb", "visitor", "letsencrypt", "cm-issuer", "shop-ing", "cm-cert", "cm-cr", "cm-order", "cm-challenge", "cm-secret"],
  opens: { node1: "certmanager" },
  pods: PODS,
  lanes: {
    kubectl: "you",
    [API]: "control plane",
    [CM]: "cert-manager",
    [LE]: "Let's Encrypt",
    "load balancer": "ingress-nginx", [NGINX]: "ingress-nginx",
    [SOLVER]: "solver Pod", "kubelet · node-1": "solver Pod",
    visitor: "visitor",
  },
  overview: {
    body: "在“Ingress 与 Gateway API”那一课中，ingress-nginx 为 shop.example.com 提供了 Let's Encrypt 签发的证书，保存在名为 tls-shop 的 Secret 里。这张证书是 cert-manager 自动申请的。为了拿到它，cert-manager 得向 Let's Encrypt 证明自己能控制 shop.example.com。先由 Ingress 上的一条注解生成 Certificate，再创建 ACME 订单。订单要求指定 URL 返回一段内容，一个小 Pod 负责应答。Let's Encrypt 从互联网访问这个 URL，验证通过后，签好的证书链写进 Secret。60 天后，整个过程还会自动再来一次。",
    facts: [
      ["cert-manager", "v1.20 · cert-manager Namespace · 位于 node-1"],
      ["签发方", "Let's Encrypt · 生产环境目录 · ACME"],
      ["证明方式", "HTTP-01 · 在 /.well-known/acme-challenge/ 下提供验证文件"],
      ["结果", "Secret tls-shop · 有效期 90 天 · 第 60 天续期"],
    ],
  },
  steps: [
    {
      title: "注册 Let's Encrypt 账号",
      subtitle: "配置 ClusterIssuer",
      body: "先告诉 cert-manager 去哪里申请证书。ClusterIssuer 是 cert-manager 安装的一种自定义资源。这里的配置指定了 Let's Encrypt 的生产环境目录、保存账号密钥的 Secret，以及证明域名控制权的方法，即通过 Ingress 类 nginx 完成 HTTP-01 验证。cert-manager 发现新的签发方配置后，生成私钥，向 Let's Encrypt 注册一个 ACME 账号。从此，它发给 Let's Encrypt 的相关请求都会用这把密钥签名。Let's Encrypt 通过对应的公钥识别这个账号。",
      facts: [
        ["资源类型", "ClusterIssuer · cert-manager.io/v1 · 任意 Namespace 可使用"],
        ["服务器", `${ACME}/directory`],
        ["账号密钥", "保存在 cert-manager Namespace 的 Secret letsencrypt-prod-account-key"],
        ["验证方式", "http01 · ingressClassName nginx"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "letsencrypt", "cm-issuer"],
      events: [
        ev({
          id: "cm1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "提交 ClusterIssuer", path: ["you", "api"],
          says: "你提交了一个指向 Let's Encrypt 的 ClusterIssuer。",
          info: "kubectl apply -f cluster-issuer.yaml  →  POST /apis/cert-manager.io/v1/clusterissuers",
          res: { "cm-issuer": issuer("尚未就绪", "creating") },
          decoded: [
            sec("ClusterIssuer letsencrypt-prod", [["spec.acme.server", `${ACME}/directory`, true], ["spec.acme.privateKeySecretRef", "letsencrypt-prod-account-key"], ["spec.acme.solvers[0]", "http01.ingress.ingressClassName: nginx"], ["spec.acme.email", "未填写"]]),
            sec("为什么用 ClusterIssuer", [["Issuer", "仅为本 Namespace 的 Certificate 签发证书"], ["ClusterIssuer", "为所有 Namespace 签发证书 · 自己的 Secret 保存在 cert-manager 的 Namespace 中"]]),
          ],
          note: "email 字段是可选的。Let's Encrypt 在 2025 年停止通过电子邮件发送证书到期提醒，所以这个地址主要用于账号相关的联系。",
        }),
        ev({
          id: "cm2", at: 400, src: CM, dst: API, layer: "api", size: "1.9 KB", title: "生成账号密钥", path: ["node1", "api"],
          says: "cert-manager 发现签发方配置，生成私钥并保存在 Secret 中。",
          info: "POST /api/v1/namespaces/cert-manager/secrets  letsencrypt-prod-account-key",
          decoded: [sec("Secret letsencrypt-prod-account-key", [["type", "Opaque"], ["data.tls.key", "一把 RSA 2048 私钥 · PEM 格式", true], ["丢失后", "cert-manager 重新注册账号，已经签发的证书仍可使用"]])],
        }),
        ev({
          id: "cm3", at: 600, src: CM, dst: LE, layer: "net", size: "1.4 KB", title: "注册账号", path: ["node1", "letsencrypt"],
          says: "cert-manager 用新生成的密钥签名，向 Let's Encrypt 提交账号注册请求。",
          info: `POST ${ACME}/acme/new-acct`,
          decoded: [
            sec("前置请求", [["GET /directory", "new-nonce、new-acct 和 new-order 的 URL"], ["HEAD /acme/new-nonce", "一枚 Replay-Nonce · 每次签名请求都会用掉一枚"]]),
            sec("JWS", [["protected.alg", "RS256"], ["protected.jwk", "账号公钥"], ["protected.nonce", "刚取到的那一枚"], ["载荷", '{"termsOfServiceAgreed": true}']]),
          ],
        }),
        ev({
          id: "cm4", at: 900, src: LE, dst: CM, layer: "net", size: "0.8 KB", title: "账号已创建", path: ["letsencrypt", "node1"],
          says: "Let's Encrypt 返回账号的 URL。后续请求都通过这个 URL 标识账号。",
          info: `201 Created  Location: ${ACCOUNT}`,
          decoded: [sec("响应", [["状态", "valid"], ["Location", ACCOUNT, true], ["从现在起", "之后请求携带 kid: <该 URL>，无需再传完整公钥"]])],
        }),
        ev({
          id: "cm5", at: 1000, src: CM, dst: API, layer: "api", size: "0.4 KB", title: "签发方就绪", path: ["node1", "api"],
          says: "cert-manager 把 ClusterIssuer 标为 Ready。",
          info: "PATCH /apis/cert-manager.io/v1/clusterissuers/letsencrypt-prod/status",
          res: { "cm-issuer": issuer("Ready") },
          decoded: [sec("状态", [["conditions[Ready]", "True · ACMEAccountRegistered", true], ["acme.uri", ACCOUNT]])],
        }),
      ],
    },
    {
      title: "从注解生成证书对象",
      subtitle: "ingress-shim 创建 Certificate",
      body: "商店的 Ingress 已经在 tls 下列出 shop.example.com，并指定 secretName 为 tls-shop。你再加一条注解 cert-manager.io/cluster-issuer: letsencrypt-prod，cert-manager 中的 ingress-shim 就会发现它。它根据 tls.hosts 取出域名，根据 secretName 取出目标 Secret 名，再从注解获取签发方，创建一个归这条 Ingress 所有的 Certificate 对象。负责 Certificate 的 Controller 发现 Secret tls-shop 还不存在，于是启动签发流程。它先生成一把新私钥，暂存在临时 Secret 里，然后用对应的公钥生成证书签名请求，并创建 CertificateRequest。",
      facts: [
        ["注解", "cert-manager.io/cluster-issuer: letsencrypt-prod"],
        ["Certificate", "tls-shop · dnsNames [shop.example.com] · 归 Ingress shop 所有"],
        ["私钥", `RSA 2048 · 暂存于 Secret ${NEXT_KEY}`],
        ["请求", "CertificateRequest tls-shop-1 · 第 1 版"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "shop-ing", "cm-cert", "cm-cr"],
      events: [
        ev({
          id: "cm6", at: 60000, src: "kubectl", dst: API, layer: "api", size: "1.1 KB", title: "给 Ingress 添加注解", path: ["you", "api"],
          says: "你给商店的 Ingress 加上指定签发方的注解。",
          info: "kubectl annotate ingress shop cert-manager.io/cluster-issuer=letsencrypt-prod",
          res: { "shop-ing": ing("shop.example.com") },
          decoded: [
            sec("Ingress shop", [["注解", "cert-manager.io/cluster-issuer: letsencrypt-prod", true], ["spec.ingressClassName", "nginx"], ["spec.tls[0].hosts", "[shop.example.com]"], ["spec.tls[0].secretName", "tls-shop · 尚不存在"]]),
            sec("与此同时", [["ingress-nginx", "为该主机名返回 Controller 自己的自签名证书"], ["浏览器", "Kubernetes Ingress Controller Fake Certificate · 浏览器显示警告页"]]),
          ],
        }),
        ev({
          id: "cm7", at: 60050, src: CM, dst: API, layer: "api", size: "1.3 KB", title: "创建 Certificate", path: ["node1", "api"],
          says: "cert-manager 的 ingress-shim 根据 Ingress 配置创建 Certificate。",
          info: "POST /apis/cert-manager.io/v1/namespaces/default/certificates  tls-shop",
          res: { "cm-cert": cert("Issuing", "creating") },
          decoded: [
            sec("Certificate tls-shop", [["spec.dnsNames", "[shop.example.com]", true], ["spec.secretName", "tls-shop"], ["spec.issuerRef", "ClusterIssuer letsencrypt-prod"], ["ownerReferences", "Ingress shop · 删除该 Ingress 时也会一并删除此对象"]]),
            sec("默认值", [["证书有效期", "由签发者决定 · 本例中 Let's Encrypt 签发 90 天的证书"], ["renewBefore", "提前有效期的三分之一 · 即第 60 天"], ["privateKey", "RSA 2048 · rotationPolicy Always"]]),
          ],
          note: "tls.hosts 每多列出一个名称，Certificate 就会多一个 DNS 名，后面也可能多一次授权验证和一个 Challenge。这里为方便演示只使用一个域名。",
        }),
        ev({
          id: "cm8", at: 60080, src: CM, dst: API, layer: "api", size: "0.4 KB", title: "缺少 Secret，开始签发", path: ["node1", "api"],
          says: "Certificate Controller 找不到 Secret tls-shop，把状态条件设为 Issuing。",
          info: "PATCH /apis/cert-manager.io/v1/namespaces/default/certificates/tls-shop/status",
          decoded: [sec("状态", [["conditions[Ready]", "False · DoesNotExist"], ["conditions[Issuing]", "True · Issuing certificate as Secret does not exist", true]])],
        }),
        ev({
          id: "cm9", at: 60120, src: CM, dst: API, layer: "api", size: "1.9 KB", title: "暂存新私钥", path: ["node1", "api"],
          says: "Controller 生成私钥，先保存在临时 Secret 中，等证书签好后再配对使用。",
          info: `POST /api/v1/namespaces/default/secrets  ${NEXT_KEY}`,
          decoded: [sec(`Secret ${NEXT_KEY}`, [["标签", "cert-manager.io/next-private-key: \"true\""], ["data.tls.key", "RSA 2048 · 新生成，尚未使用", true], ["为什么分开存放", "对应的证书尚未签发，不能先把这把私钥放进 tls-shop"]])],
        }),
        ev({
          id: "cm10", at: 60160, src: CM, dst: API, layer: "api", size: "2.2 KB", title: "创建 CertificateRequest", path: ["node1", "api"],
          says: "Controller 为 shop.example.com 创建证书签名请求，用刚生成的私钥签名。",
          info: "POST /apis/cert-manager.io/v1/namespaces/default/certificaterequests  tls-shop-1",
          res: { "cm-cr": cr(1, "Approved", "creating") },
          decoded: [
            sec("CertificateRequest tls-shop-1", [["spec.request", "-----BEGIN CERTIFICATE REQUEST----- … base64", true], ["CSR 主体", "无 CN · SAN 为 DNS:shop.example.com"], ["注解", `certificate-revision: "1" · private-key-secret-name: ${NEXT_KEY}`], ["spec.issuerRef", "ClusterIssuer letsencrypt-prod"]]),
            sec("批准签发", [["conditions[Approved]", "True · 由 cert-manager 自带的审批器批准"], ["也可以改用", "策略审批器，用它限制谁能为哪些域名申请证书"]]),
          ],
          note: "证书私钥始终留在集群内。Let's Encrypt 收到的 CSR 里有公钥、域名，以及证明请求者持有对应私钥的签名。",
        }),
      ],
    },
    {
      title: "创建 ACME 订单",
      subtitle: "Let's Encrypt 要求证明域名控制权",
      body: "CertificateRequest 指定了 ACME 签发方，于是由 cert-manager 的 ACME 组件接手。它创建 Order 自定义资源，对应 Let's Encrypt 那边的一份订单，再带上域名发送 new-order 请求。Let's Encrypt 返回一项签发前必须完成的授权验证，以及验证通过后提交 CSR 的 finalize URL。要证明自己能控制 shop.example.com，可以在网站放一个文件（HTTP-01）、在 DNS 中添加 TXT 记录（DNS-01），或响应一种特殊的 TLS 握手（TLS-ALPN-01）。签发方配置选的是 HTTP-01，因此 cert-manager 为它创建一个 Challenge。",
      facts: [
        ["订单", `${ORDER} · pending`],
        ["授权", "shop.example.com · pending · 提供 3 种验证方式"],
        ["选用", "HTTP-01 · 由签发方的 solver 配置指定"],
        ["验证任务", "一个令牌 · 一个 Challenge 资源"],
      ],
      view: "cluster",
      focus: ["api", "node1", "letsencrypt", "cm-cr", "cm-order", "cm-challenge"],
      events: [
        ev({
          id: "cm11", at: 60200, src: CM, dst: API, layer: "api", size: "2.4 KB", title: "创建订单", path: ["node1", "api"],
          says: "cert-manager 为 CertificateRequest 创建一个 Order 对象。",
          info: `POST /apis/acme.cert-manager.io/v1/namespaces/default/orders  ${ORDER}`,
          res: { "cm-cr": cr(1, "等待订单"), "cm-order": order("pending", "creating") },
          decoded: [sec(`Order ${ORDER}`, [["spec.dnsNames", "[shop.example.com]"], ["spec.request", "从 CertificateRequest 复制的 CSR"], ["ownerReferences", "CertificateRequest tls-shop-1"], ["name", "请求名称及其 spec 的哈希值", true]])],
        }),
        ev({
          id: "cm12", at: 60300, src: CM, dst: LE, layer: "net", size: "1.1 KB", title: "发送 new-order", path: ["node1", "letsencrypt"],
          says: "cert-manager 向 Let's Encrypt 申请 shop.example.com 的证书。",
          info: `POST ${ACME}/acme/new-order`,
          decoded: [sec("JWS", [["protected.kid", ACCOUNT], ["protected.url", `${ACME}/acme/new-order`], ["载荷", '{"identifiers": [{"type": "dns", "value": "shop.example.com"}]}', true]])],
        }),
        ev({
          id: "cm13", at: 60500, src: LE, dst: CM, layer: "net", size: "0.7 KB", title: "订单等待验证", path: ["letsencrypt", "node1"],
          says: "Let's Encrypt 建立订单，列出需要先完成的一项授权验证。",
          info: "201 Created  status: pending",
          decoded: [sec("ACME 订单", [["状态", "pending"], ["到期时间", "7 天后"], ["authorizations", `[${ACME}/acme/authz/2318475093/498120746263]`, true], ["finalize", `${ACME}/acme/finalize/2318475093/387611542021`]])],
        }),
        ev({
          id: "cm14", at: 60700, src: LE, dst: CM, layer: "net", size: "1.0 KB", title: "读取授权信息", path: ["letsencrypt", "node1"],
          says: "cert-manager 读取授权信息，得到三种验证方式，每种都带有令牌。",
          info: "POST-as-GET /acme/authz/2318475093/498120746263  →  200",
          decoded: [sec("授权", [["identifier", "dns · shop.example.com"], ["状态", "pending"], ["challenges[0]", `http-01 · token ${TOKEN}`, true], ["challenges[1]", "dns-01 · 同一枚令牌"], ["challenges[2]", "tls-alpn-01 · 同一枚令牌"]])],
          note: "Let's Encrypt 会在一段时间内记住已完成的授权。短期内再次为同一域名下单，有可能直接进入 finalize 阶段。这是第一次申请，所以授权还处于 pending。",
        }),
        ev({
          id: "cm15", at: 60800, src: CM, dst: API, layer: "api", size: "1.6 KB", title: "创建 Challenge", path: ["node1", "api"],
          says: "cert-manager 为 HTTP-01 创建一个 Challenge 对象，写入需要对外提供的应答内容。",
          info: `POST /apis/acme.cert-manager.io/v1/namespaces/default/challenges  ${CHALLENGE}`,
          res: { "cm-order": order("pending"), "cm-challenge": challenge("pending", "creating") },
          decoded: [
            sec("质询（Challenge）", [["spec.type", "HTTP-01"], ["spec.dnsName", "shop.example.com"], ["spec.token", TOKEN], ["spec.key", `${TOKEN}.${THUMB}`, true]]),
            sec("密钥授权字符串（key authorization）", [["具体内容", "令牌、一个点号和账号公钥的指纹"], ["结果", "验证端可据此核对质询令牌和申请证书的账号是否对应"]]),
          ],
        }),
      ],
    },
    {
      title: "准备应答服务",
      subtitle: "一个 Pod 只回答一个 URL",
      body: "进入 node-1，cert-manager 和 ingress-nginx 都在这里运行。要通过 HTTP-01，访问 http://shop.example.com/.well-known/acme-challenge/<token> 时必须返回规定的密钥授权字符串。cert-manager 为此创建三个对象。一个负责应答的 solver Pod 在 8089 端口返回这段字符串，一个 Service 指向它，一条 Ingress 只把验证路径转发到这个 Service。ingress-nginx 照常读取新 Ingress，把路径加入路由规则。通知 Let's Encrypt 之前，cert-manager 会先从公网地址绕出去，经负载均衡器再回来，按 Let's Encrypt 将要走的路径自查一次。",
      facts: [
        ["Pod", `${SOLVER_POD} · cert-manager-acmesolver · :8089`],
        ["Ingress", "单条路径，ImplementationSpecific · ingressClassName nginx"],
        ["自查", `GET http://shop.example.com${CHALLENGE_PATH.slice(0, 32)}…`],
        ["预期", "返回 200，密钥授权字符串逐字节一致"],
      ],
      view: "certmanager",
      focus: ["cm.ctrl", "cm.api", "cm.nginx", "cm.solver", "cm.lb"],
      events: [
        ev({
          id: "cm16", at: 61000, src: CM, dst: API, layer: "api", size: "4.8 KB", title: "为一个 URL 建三个对象", path: ["cm.ctrl", "cm.api"],
          says: "cert-manager 创建 solver Pod、指向它的 Service 和处理验证路径的 Ingress。",
          info: "POST pods · POST services · POST ingresses  (generateName cm-acme-http-solver-)",
          pods: { node1: ["other", "other", "v1", "starting"] },
          res: { "cm-challenge": challenge("已提供验证内容") },
          decoded: [
            sec("Pod", [["image", "quay.io/jetstack/cert-manager-acmesolver:v1.20"], ["args", `--listen-port=8089 --domain=shop.example.com --token=${TOKEN.slice(0, 10)}… --key=…`, true], ["resources", "10m CPU, 64Mi"]]),
            sec("请求入口", [["Service", "cm-acme-http-solver-9fz2q · NodePort · 端口 8089"], ["Ingress 路径", CHALLENGE_PATH, true], ["注解", "nginx.ingress.kubernetes.io/whitelist-source-range: 0.0.0.0/0,::/0"]]),
          ],
          note: "为什么单独建 Ingress？直接修改商店已有的 Ingress 可能影响原有路由。如果 Controller 会给每条 Ingress 分配独立 IP，可以用 acme.cert-manager.io/http01-edit-in-place 注解，让 cert-manager 改为在现有 Ingress 上添加路径。",
        }),
        ev({
          id: "cm17", at: 61050, src: API, dst: NGINX, layer: "control", size: "1.8 KB", title: "nginx 新增路径", path: ["cm.api", "cm.nginx"],
          says: "ingress-nginx 通过 watch 收到新 Ingress，为 shop.example.com 加入验证路径。",
          info: `WATCH ADDED Ingress cm-acme-http-solver-r5lwm`,
          decoded: [sec("NGINX 对 shop.example.com 的规则", [[CHALLENGE_PATH, "→ Service cm-acme-http-solver-9fz2q", true], ["/", "→ Service web，和之前一样"], ["端口 80 上", "这个路径通过明文 HTTP 提供服务，不重定向到 HTTPS"]])],
        }),
        ev({
          id: "cm18", at: 63000, src: "kubelet · node-1", dst: SOLVER, layer: "node", size: " - ", title: "应答服务已启动", path: ["cm.solver", "cm.solver"],
          says: "solver Pod 在 node-1 上启动，监听 8089 端口。",
          info: "acmesolver · 监听 :8089",
          pods: { node1: ["other", "other", "v1", "other"] },
          decoded: [sec("返回的内容", [[`GET ${CHALLENGE_PATH.slice(0, 40)}…`, "200 · 返回密钥授权字符串"], ["其他情况", "404"], ["Host 不是 shop.example.com 时", "404"]])],
        }),
        ev({
          id: "cm19", at: 63500, src: CM, dst: "load balancer", layer: "net", size: "0.3 KB", title: "从公网自查", path: ["cm.ctrl", "cm.solver"],
          says: "cert-manager 通过公网地址访问验证 URL，模拟 Let's Encrypt 随后发起的请求。",
          info: `GET http://shop.example.com${CHALLENGE_PATH}`,
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "10.0.1.11 → 203.0.113.50", 20), layer("TCP", "41822 → 80", 20), layer("HTTP", "GET /.well-known/acme-challenge/…", 210)],
          decoded: [sec("自检", [["解析", "shop.example.com → 203.0.113.50"], ["经过", "负载均衡器 → ingress-nginx → 应答质询的 Pod"], ["比较", "将响应正文与 spec.key 对比"]])],
          note: "自查失败时，Challenge 里会出现类似 Waiting for HTTP-01 challenge propagation: wrong status code '404', expected '200' 的消息。cert-manager 会自动重试，通过后才会通知 Let's Encrypt。证书签发卡住时，可以先运行 kubectl describe challenge。",
        }),
        ev({
          id: "cm20", at: 63520, src: SOLVER, dst: CM, layer: "net", size: "0.2 KB", title: "200，内容匹配", path: ["cm.solver", "cm.ctrl"],
          says: "solver 返回规定的密钥授权字符串，自查通过。",
          info: "HTTP/1.1 200 OK  text/plain",
          decoded: [sec("响应", [["状态", "200"], ["正文", `${TOKEN}.${THUMB}`, true], ["是否匹配 spec.key", "是 · 现在可以通知 ACME 服务器开始验证"]])],
        }),
      ],
    },
    {
      title: "Let's Encrypt 开始验证",
      subtitle: "从集群外发起请求",
      body: "cert-manager 现在通知 Let's Encrypt 可以验证了。Let's Encrypt 自行解析 shop.example.com，连接解析结果的 80 端口，请求令牌对应的路径。请求经过同一个负载均衡器和同一条 ingress-nginx 规则，到达 solver。验证还会从世界其他地区的网络发起，以免有人仅控制一条网络路径就能伪造答案。足够多的验证结果一致后，验证任务和授权都变为 valid。cert-manager 在下次轮询时发现结果，随后清理临时资源。",
      facts: [
        ["接受验证", "向验证 URL 发送正文为 {} 的 POST 请求"],
        ["访问方", "Let's Encrypt · 来自多个网络"],
        ["端口", "80，明文 HTTP · 仅跟随目标端口为 80 或 443 的重定向"],
        ["随后", "验证通过 · 删除 solver Pod、Service 和 Ingress"],
      ],
      view: "certmanager",
      focus: ["cm.ctrl", "cm.le", "cm.lb", "cm.nginx", "cm.solver"],
      events: [
        ev({
          id: "cm21", at: 63600, src: CM, dst: LE, layer: "net", size: "0.9 KB", title: "准备好了，请验证", path: ["cm.ctrl", "cm.le"],
          says: "cert-manager 通知 Let's Encrypt 验证路径已经可以访问。",
          info: `POST ${ACME}/acme/chall/2318475093/498120746263/Xc9ZqA`,
          decoded: [
            sec("JWS", [["protected.kid", ACCOUNT], ["载荷", "{}", true]]),
            sec("响应", [["状态", "processing"], ["type", "http-01"]]),
          ],
        }),
        ev({
          id: "cm22", at: 63900, src: LE, dst: SOLVER, layer: "net", size: "0.3 KB", title: "验证请求到达", path: ["cm.le", "cm.solver"],
          says: "Let's Encrypt 通过负载均衡器和 ingress-nginx，访问 shop.example.com 下令牌对应的路径。",
          info: `GET http://shop.example.com${CHALLENGE_PATH}`,
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", "Let's Encrypt → 203.0.113.50", 20), layer("TCP", "50214 → 80", 20), layer("HTTP", "GET /.well-known/acme-challenge/…", 260)],
          decoded: [
            sec("请求", [["Host", "shop.example.com"], ["User-Agent", "Mozilla/5.0 (compatible; Let's Encrypt validation server; +https://www.letsencrypt.org)"], ["路径", CHALLENGE_PATH, true]]),
            sec("入站路径", [["负载均衡器", "203.0.113.50:80 → node-1, NodePort"], ["ingress-nginx", "主机名 shop.example.com 和质询路径 → 应答质询的 Service"]]),
          ],
        }),
        ev({
          id: "cm23", at: 63920, src: SOLVER, dst: LE, layer: "net", size: "0.2 KB", title: "返回应答", path: ["cm.solver", "cm.le"],
          says: "solver 返回密钥授权字符串。Let's Encrypt 使用账号公钥核对它。",
          info: "HTTP/1.1 200 OK",
          decoded: [sec("Let's Encrypt 的检查", [["令牌", "它之前发出的那枚令牌"], ["指纹", "提交订单所用的账号公钥的指纹", true], ["结果", "匹配"]])],
        }),
        ev({
          id: "cm24", at: 64100, src: LE, dst: SOLVER, layer: "net", size: "0.3 KB", title: "其他网络也来验证", path: ["cm.le", "cm.solver"],
          says: "Let's Encrypt 从其他位置发起相同请求，得到一致的应答。",
          info: `GET http://shop.example.com${CHALLENGE_PATH} · 从多个远端地点验证`,
          decoded: [sec("从多个地点验证", [["原因", "仅劫持一条通往 203.0.113.50 的路由，不足以骗取证书"], ["规则", "其他地点的验证结果必须与首次验证一致，最多允许一处不符", true], ["还检查了", "从相同地点查询 example.com 的 CAA 记录"]])],
        }),
        ev({
          id: "cm25", at: 64500, src: LE, dst: CM, layer: "net", size: "0.6 KB", title: "验证通过", path: ["cm.le", "cm.ctrl"],
          says: "cert-manager 轮询发现验证任务已变为 valid，相应的授权也已通过。",
          info: "POST-as-GET /acme/chall/…/Xc9ZqA  →  status: valid",
          res: { "cm-challenge": challenge("valid") },
          decoded: [sec("状态", [["质询", "valid", true], ["授权", "valid"], ["订单", "ready · 所有授权均已完成"]])],
        }),
        ev({
          id: "cm26", at: 64600, src: CM, dst: API, layer: "api", size: "0.6 KB", title: "清理临时资源", path: ["cm.ctrl", "cm.api"],
          says: "cert-manager 删除 solver Pod 及其 Service 和 Ingress。ingress-nginx 移除验证路径。",
          info: "DELETE pod/cm-acme-http-solver-x7k9d · service/… · ingress/…",
          pods: { node1: ["other", "other", "v1", "terminating"] },
          decoded: [sec("已移除", [["Pod", SOLVER_POD, true], ["Service 和 Ingress", "cm-acme-http-solver-9fz2q · …-r5lwm"], ["Challenge 的 finalizer", "finalizer.acme.cert-manager.io · 应答组件已清理，可以移除 finalizer"]])],
        }),
      ],
    },
    {
      title: "证书签发",
      subtitle: "完成订单，写入 Secret",
      body: "回到集群视图。订单已准备好，cert-manager 把创建 CertificateRequest 时就备好的 CSR 发送到 finalize URL。Let's Encrypt 使用 CSR 中的公钥为 shop.example.com 签发一张有效期 90 天的证书，返回下载地址。cert-manager 下载包含站点证书和签发它的中间证书的证书链，再沿对象关系逐级更新状态。Order 变成 valid，CertificateRequest 进入 Ready，Certificate Controller 把证书链和先前暂存的私钥写入 Secret tls-shop，随后删除临时的私钥 Secret。",
      facts: [
        ["完成订单", "POST 提交 CSR · 订单从 processing 变为 valid"],
        ["证书", "CN shop.example.com · 90 天 · RSA 2048"],
        ["Secret", "tls-shop · tls.crt（站点和中间证书）· tls.key"],
        ["续期时间", "第 60 天 · 还剩三分之一有效期"],
      ],
      view: "cluster",
      focus: ["api", "node1", "letsencrypt", "cm-cert", "cm-cr", "cm-order", "cm-secret"],
      pods: PODS,
      events: [
        ev({
          id: "cm27", at: 64700, src: CM, dst: LE, layer: "net", size: "1.6 KB", title: "提交 CSR", path: ["node1", "letsencrypt"],
          says: "cert-manager 向订单的 finalize URL 发送 CSR。",
          info: `POST ${ACME}/acme/finalize/2318475093/387611542021`,
          decoded: [sec("JWS", [["protected.kid", ACCOUNT], ["payload.csr", "来自 tls-shop-1 的 CSR，采用 Base64URL 编码的 DER 格式", true], ["Let's Encrypt 检查的内容", "CSR 中的域名必须与订单中的完全一致"]])],
        }),
        ev({
          id: "cm28", at: 66200, src: LE, dst: CM, layer: "net", size: "0.6 KB", title: "订单签发成功", path: ["letsencrypt", "node1"],
          says: "Let's Encrypt 完成签发。订单状态变为 valid，给出了证书地址。",
          info: "status: valid",
          decoded: [sec("ACME 订单", [["状态", "processing → valid", true], ["证书", `${ACME}/acme/cert/04a1f3c2d9b87e65…`]])],
          note: "Let's Encrypt 在交付前会把签发的证书记入公开的证书透明度日志。任何人都可以在其中查询为你的域名签发过哪些证书。",
        }),
        ev({
          id: "cm29", at: 66400, src: LE, dst: CM, layer: "net", size: "3.6 KB", title: "下载证书链", path: ["letsencrypt", "node1"],
          says: "cert-manager 下载完整的站点证书链。",
          info: "POST-as-GET /acme/cert/04a1f3c2…  →  application/pem-certificate-chain",
          decoded: [
            sec("叶子证书", [["证书主体", "CN=shop.example.com"], ["SAN", "DNS:shop.example.com"], ["有效期", "90 天", true], ["公钥", "CSR 中的那把公钥"]]),
            sec("证书链", [["接下来", "为它签名的 Let's Encrypt 中间证书"], ["未发送的内容", "根证书 · 浏览器已经持有"]]),
          ],
        }),
        ev({
          id: "cm30", at: 66500, src: CM, dst: API, layer: "api", size: "4.1 KB", title: "订单和请求已完成", path: ["node1", "api"],
          says: "Order 已是 valid，对应的 Challenge 已删除。CertificateRequest 变为 Ready，状态中包含证书链。",
          info: "PATCH orders/…/status · DELETE challenges/… · PATCH certificaterequests/tls-shop-1/status",
          res: { "cm-order": order("valid"), "cm-challenge": null, "cm-cr": cr(1, "Ready · Issued") },
          decoded: [sec("状态", [["Order", "state 为 valid · 已写入 status.certificate"], ["Challenge", "订单完成后删除"], ["CertificateRequest", "conditions[Ready] True · Issued", true]])],
        }),
        ev({
          id: "cm31", at: 66600, src: CM, dst: API, layer: "api", size: "5.6 KB", title: "写入 tls-shop", path: ["node1", "api"],
          says: "cert-manager 把证书链和私钥写入 Secret tls-shop，Certificate 变为 Ready。",
          info: "POST /api/v1/namespaces/default/secrets  tls-shop",
          res: { "cm-secret": secret("kubernetes.io/tls", "creating"), "cm-cert": cert("Ready · 第 90 天到期") },
          decoded: [
            sec("Secret tls-shop", [["type", "kubernetes.io/tls"], ["data.tls.crt", "叶子证书和中间证书 · PEM 格式", true], ["data.tls.key", `私钥来自 ${NEXT_KEY}，这个临时 Secret 已删除`], ["注解", "cert-manager.io/certificate-name: tls-shop · issuer-name: letsencrypt-prod"]]),
            sec("证书状态", [["conditions[Ready]", "True"], ["notAfter", "第 90 天"], ["renewalTime", "第 60 天"], ["修订号", "1"]]),
          ],
        }),
      ],
    },
    {
      title: "开始提供证书",
      subtitle: "ingress-nginx 在内存中切换证书",
      body: "ingress-nginx 会监听各条 Ingress 引用的 Secret，tls-shop 也在其中。新 Secret 很快就送达了。Controller 把证书加载到内存，开始为 shop.example.com 提供它，无需重启或重新加载 nginx 配置。下一位访客在 TLS 握手中收到有效证书，浏览器的警告就消失了。这正是“Ingress 与 Gateway API”那一课开头用到的 Secret。",
      facts: [
        ["监听事件", "ADDED Secret tls-shop"],
        ["加载方式", "写入内存 · 无需重载 nginx"],
        ["SNI", "shop.example.com → tls-shop"],
        ["访客看到", "由 Let's Encrypt 签发 · 剩余 90 天"],
      ],
      view: "cluster",
      focus: ["api", "node1", "lb", "visitor", "shop-ing", "cm-secret"],
      events: [
        ev({
          id: "cm32", at: 66650, src: API, dst: NGINX, layer: "control", size: "5.7 KB", title: "收到 Secret", path: ["api", "node1"],
          says: "ingress-nginx 通过 watch 收到 Secret，开始使用其中的证书。",
          info: "WATCH ADDED Secret tls-shop",
          res: { "cm-secret": secret("kubernetes.io/tls") },
          decoded: [sec("ingress-nginx", [["shop.example.com 的证书", "临时自签名证书 → Let's Encrypt 证书", true], ["实现方式", "保存在内存里，每次握手时选择证书，无需重新加载配置"], ["私钥", "仅存放在 Secret 和这个 Pod 中"]])],
        }),
        ev({
          id: "cm33", at: 90000, src: "visitor", dst: NGINX, layer: "net", size: "337 B", title: "ClientHello", path: ["visitor", "node1"],
          says: "访客打开 https://shop.example.com，ClientHello 中带着主机名。",
          info: "TLS ClientHello · server_name = shop.example.com",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `${VISITOR} → 10.244.1.20`, 20), layer("TCP", "52910 → 443", 20), layer("TLS", "ClientHello", 283)],
          decoded: [sec("TLS ClientHello", [["server_name (SNI)", "shop.example.com", true], ["经过", "经负载均衡器转到 node-1 上的 Controller Pod"]])],
        }),
        ev({
          id: "cm34", at: 90012, src: NGINX, dst: "visitor", layer: "net", size: "3.4 KB", title: "新证书生效", path: ["node1", "visitor"],
          says: "ingress-nginx 发回 tls-shop 里的证书，浏览器验证通过。",
          info: "TLS ServerHello · Certificate · CertificateVerify · Finished",
          frame: [layer("Ethernet", "MAC 地址", 14), layer("IPv4", `10.244.1.20 → ${VISITOR}`, 20), layer("TCP", "443 → 52910", 20), layer("TLS", "ServerHello · Certificate · Finished", 3300)],
          decoded: [
            sec("证书", [["证书主体", "CN=shop.example.com"], ["签发者", "一张 Let's Encrypt 中间证书", true], ["有效期", "90 天"]]),
            sec("客户端的检查", [["链", "中间证书 → 浏览器已信任的根证书"], ["name", "匹配 shop.example.com"]]),
          ],
        }),
      ],
    },
    {
      title: "六十天后",
      subtitle: "自动再来一遍",
      body: "无需有人记住到期日期。到第 60 天，距离 notAfter 还剩三分之一有效期，Certificate 的 renewalTime 到了，Controller 再次设置 Issuing。因为 rotationPolicy 是 Always，它会生成一把新私钥，再创建下一版 CertificateRequest，名为 tls-shop-2。后面还是同样的流程，创建 Order 和 HTTP-01 Challenge，临时启动 solver，等待 Let's Encrypt 验证并签发新证书链。原来的 Secret tls-shop 被原地更新，从下一次握手起 ingress-nginx 就使用新证书。Let's Encrypt 计划逐步缩短证书有效期，到 2028 年缩至 45 天。按有效期的三分之二计算续期时间，仍然适用。",
      facts: [
        ["触发点", "renewalTime · notAfter 减去有效期的三分之一"],
        ["新建", "私钥 · CertificateRequest tls-shop-2 · Order · Challenge"],
        ["Secret", "原地更新 tls-shop"],
        ["失败时", "延长间隔后重试 · 本例距过期还有 30 天"],
      ],
      view: "cluster",
      focus: ["api", "node1", "letsencrypt", "cm-cert", "cm-cr", "cm-secret"],
      events: [
        ev({
          id: "cm35", at: RENEW, src: CM, dst: API, layer: "api", size: "0.4 KB", title: "到达续期时间", path: ["node1", "api"],
          says: "到了 renewalTime，Certificate Controller 再次设置 Issuing。",
          info: "PATCH certificates/tls-shop/status",
          res: { "cm-cert": cert("Issuing · 续期中") },
          decoded: [sec("状态", [["conditions[Issuing]", "True · Renewing certificate as renewal was scheduled", true], ["conditions[Ready]", "仍为 True · 旧证书还剩 30 天"]])],
        }),
        ev({
          id: "cm36", at: RENEW + 200, src: CM, dst: API, layer: "api", size: "2.2 KB", title: "新私钥和新请求", path: ["node1", "api"],
          says: "Controller 生成新私钥并创建 CertificateRequest tls-shop-2，重新开始 ACME 签发流程。",
          info: "POST secrets（下一个私钥）· POST certificaterequests tls-shop-2",
          res: { "cm-cr": cr(2, "Approved · 新订单", "creating") },
          decoded: [
            sec("第 2 版", [["私钥", "新密钥 · rotationPolicy 为 Always", true], ["CertificateRequest", "tls-shop-2 · 保留第 1 版，最多保留 revisionHistoryLimit 指定的份数"], ["接下来", "Order、授权、Challenge、启动应答组件、验证、提交 CSR"]]),
            sec("授权", [["第 0 天的那次授权", "早已过期"], ["结果", "和之前一样，发起一次新的 HTTP-01 质询"]]),
          ],
        }),
        ev({
          id: "cm37", at: RENEW + 6800, src: LE, dst: CM, layer: "net", size: "3.6 KB", title: "取得新证书链", path: ["letsencrypt", "node1"],
          says: "几秒后，新证书链返回，又有 90 天有效期。",
          info: "POST-as-GET /acme/cert/…  →  application/pem-certificate-chain",
          decoded: [sec("叶子证书", [["证书主体", "CN=shop.example.com"], ["有效期", "第 60 天至第 150 天", true], ["序列号", "新的序列号 · 不撤销旧证书，让它自然过期"]])],
        }),
        ev({
          id: "cm38", at: RENEW + 7000, src: CM, dst: API, layer: "api", size: "5.6 KB", title: "更新 Secret", path: ["node1", "api"],
          says: "cert-manager 原地更新 Secret tls-shop。ingress-nginx 通过 watch 收到变化。",
          info: "PUT /api/v1/namespaces/default/secrets/tls-shop",
          res: { "cm-cr": cr(2, "Ready · Issued"), "cm-cert": cert("Ready · 第 150 天到期"), "cm-secret": secret("已续期 · 第 2 版") },
          decoded: [
            sec("Secret tls-shop", [["tls.crt", "新证书链", true], ["tls.key", "新私钥"], ["下一次握手", "收到新证书"]]),
            sec("证书状态", [["修订号", "2"], ["notAfter", "第 150 天"], ["renewalTime", "第 120 天"]]),
          ],
          note: "ingress-nginx 已于 2026 年 3 月退役，后续不再发布新版本。cert-manager 也能通过 Gateway API 完成 HTTP-01，改用 HTTPRoute 指向 solver，再由 Gateway 的监听器引用 TLS Secret。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "注册账号", layer: "net", start: 0, duration: 1000 },
    { value: "t2", label: "从注解到 CertificateRequest", layer: "api", start: 60000, duration: 160 },
    { value: "t3", label: "从订单到验证通过", layer: "net", start: 60200, duration: 4300 },
    { value: "t4", label: "从 finalize 到写入 Secret", layer: "net", start: 64700, duration: 1900 },
  ],
  timingNote: "时间来自一次示例运行。主要耗时是启动 solver Pod 和等待 Let's Encrypt 从多处发起验证。繁忙时这两个环节都可能更久。",
  summary: {
    title: "先证明控制权，再签发证书",
    body: "cert-manager 把申请证书拆成一系列普通资源对象。Certificate 表达你需要什么，CertificateRequest 携带 CSR，Order 和 Challenge 对应与 Let's Encrypt 交互的订单和验证任务。Let's Encrypt 给出一个令牌，能控制 shop.example.com 的一方必须结合账号公钥的指纹生成应答，让互联网上的人能从指定 URL 读到它。临时的 solver Pod 和只含一条路径的 Ingress 负责这几秒钟的应答。证书私钥在集群内生成并始终留在里面。每一环都有可查看的对象状态，签发卡住时可以用 kubectl describe 定位。第 60 天续期时，再走一遍同样的流程。",
    facts: [
      ["对象", "Certificate → CertificateRequest → Order → Challenge → Secret"],
      ["证明方式", "HTTP-01 · 在 80 端口提供令牌和账号公钥指纹组成的应答"],
      ["证书私钥", "在集群内生成 · 只向外提交 CSR"],
      ["下一课", "Kyverno 策略"],
    ],
  },
}
