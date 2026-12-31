import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const K1 = "kubelet · node-1"
const POD = "report pod"

export const rbacTokens: Lesson = {
  id: "rbac-tokens",
  lang: "zh-CN",
  title: "RBAC 与 ServiceAccount",
  subtitle: "谁能做什么",
  category: "security",
  seo: {
    title: "Kubernetes RBAC 与 ServiceAccount 令牌",
    description: "看看 Pod 怎样用投射到容器内的 ServiceAccount 令牌证明身份，以及 Role 和 RoleBinding 如何决定每次 API 请求能否通过。",
  },
  actors: ["you", "cp", "node1"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [K1]: "node-1",
    [POD]: "Pod",
  },
  overview: {
    body: "Pod 如何向 API Server 证明自己的身份？RBAC 又怎样决定是否放行？容器内有一份 JWT 令牌文件，kubelet 负责定期更新。ServiceAccount 是 Pod 使用的身份，Role 列出允许的操作，RoleBinding 把这些权限授给这个身份。每次请求都要经过检查。我们用同一个 Pod 读取两类资源，一次获准，一次被拒，看看相同的检查过程如何得出不同结果。",
    facts: [
      ["ServiceAccount", "report-runner · default Namespace"],
      ["令牌", "投射的 JWT · RS256 · 3607 秒"],
      ["Role", "report-reader · 对 deployments 执行 get、list、watch"],
      ["被拒绝", "secrets → 403 · 没有允许规则"],
    ],
  },
  steps: [
    {
      title: "定义身份",
      subtitle: "ServiceAccount、Role 和 RoleBinding",
      body: "Pod 创建之前，它的身份就已经存在了，即 default Namespace 中名为 report-runner 的 ServiceAccount。名为 report-reader 的 Role 只对一种资源授予三项操作权限，允许对 deployments 执行 get、list 和 watch。名为 report-list 的 RoleBinding 把 ServiceAccount 与角色关联起来。角色说明可以做什么，绑定说明把这些权限给谁。如果 Pod 没指定 ServiceAccount，就使用所在 Namespace 的 default 账号。",
      facts: [
        ["ServiceAccount", "report-runner · default Namespace"],
        ["Role", "report-reader · 可对 deployments 执行 get、list、watch"],
        ["绑定", "report-list → ServiceAccount report-runner"],
        ["默认 ServiceAccount", "Pod 未指定账号时使用"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd"],
      events: [
        ev({
          id: "rb1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.9 KB", title: "提交三个对象", path: ["you", "api"],
          says: "kubectl 创建 ServiceAccount、角色，以及把它们关联起来的绑定。",
          info: "POST ×3 · serviceaccounts, roles, rolebindings",
          decoded: [
            sec("RBAC 对象", [["ServiceAccount", "report-runner"], ["Role", "report-reader（仅在 Namespace 内有效）"], ["RoleBinding", "report-list"]]),
            sec("Role · report-reader", [["rules[0].verbs", "[get list watch]", true], ["rules[0].resources", "[\"deployments\"]", true], ["rules[0].apiGroups", "[\"apps\"]"]]),
          ],
        }),
        ev({
          id: "rb2", at: 8, src: API, dst: "etcd", layer: "state", size: "0.8 KB", title: "保存完成", path: ["api", "etcd"],
          says: "三个对象和其他资源一样，都写入 etcd。",
          info: "put /registry/rolebindings/default/report-list …",
          decoded: [sec("存储键", [["serviceaccounts/default/report-runner", "已保存"], ["roles/default/report-reader", "已保存"], ["rolebindings/default/report-list", "已保存"]])],
        }),
      ],
    },
    {
      title: "取得令牌",
      subtitle: "投射到容器，有效期内自动刷新",
      body: "进入运行报表 Pod 的 node-1。Pod 指定了 serviceAccountName: report-runner，默认启用 automountServiceAccountToken。因此，在启动容器前，kubelet 通过 TokenRequest API 请求签发一枚绑定到这个 Pod 的令牌，请求的有效期为 3607 秒。随后它把令牌作为文件投射到容器中。这种令牌会过期，kubelet 会在请求的有效期过去约 80% 时申请新令牌，替换原文件。",
      facts: [
        ["令牌路径", "/var/run/secrets/kubernetes.io/serviceaccount/token"],
        ["请求有效期", "3607 秒 · RS256"],
        ["刷新", "约到 80% 时由 kubelet 重新申请"],
        ["绑定对象", "当前 Pod · UID 4c1e…"],
      ],
      view: "node1",
      focus: ["n1.api", "n1.kubelet", "n1.podA"],
      pods: { node1: ["other", "v1", "starting"] },
      events: [
        ev({
          id: "rb3", at: 60, src: API, dst: K1, layer: "control", size: "2.1 KB", title: "kubelet 发现 Pod", path: ["n1.api", "n1.kubelet"],
          says: "kubelet 看到这个 Pod，也知道它要以哪个 ServiceAccount 的身份访问 API。",
          info: "WATCH ADDED Pod report-77b4c (nodeName node-1)",
          decoded: [sec("Pod 的 spec", [["serviceAccountName", "report-runner", true], ["automountServiceAccountToken", "未设置 → true"], ["volumes[0]", "投射卷（serviceAccountToken）"]])],
        }),
        ev({
          id: "rb4", at: 400, src: K1, dst: API, layer: "api", size: "0.4 KB", title: "申请令牌", path: ["n1.kubelet", "n1.api"],
          says: "kubelet 请 API Server 为这个账号签发短期令牌。",
          info: "POST /api/v1/namespaces/default/serviceaccounts/report-runner/token",
          decoded: [sec("TokenRequest", [["expirationSeconds", "3607", true], ["audience", "https://10.0.0.10:6443"], ["绑定到", "Pod report-77b4c · uid 4c1e…"], ["返回内容", "已签名的 JWT"]])],
        }),
        ev({
          id: "rb5", at: 460, src: K1, dst: POD, layer: "node", size: "0.9 KB", title: "投射令牌文件", path: ["n1.kubelet", "n1.podA"],
          says: "令牌以文件形式出现在容器挂载的 tmpfs 中。",
          info: "投射卷 → /var/run/secrets/kubernetes.io/serviceaccount/token",
          decoded: [sec("投射卷", [["路径", "/var/run/secrets/kubernetes.io/serviceaccount/token (tmpfs)", true], ["来源", "serviceAccountToken"], ["刷新", "kubelet 在有效期过去 80% 时重新申请令牌，约为 48 分钟", true]])],
          pods: { node1: ["other", "v1", "v2"] },
          note: "绑定令牌有有效期，早期 Pod 挂载的静态 Secret 令牌通常不会过期。两者在容器中的文件路径相同，所以应用的读取方式可以保持不变。",
        }),
      ],
    },
    {
      title: "读取 JWT",
      subtitle: "用点分隔的三段 Base64url 数据",
      body: "应用读取文件，拿到由点分隔的三段 Base64url 数据。头部说明使用 RS256 算法。载荷列出身份声明，包括签发者、主体 system:serviceaccount:default:report-runner、受众、签发时间，以及建议何时替换令牌，这里是 3607 秒后。关键在于签名。签发需要集群持有的签名私钥，应用拿到令牌后可以出示它来证明身份，却不能自行签发其他身份的令牌。",
      facts: [
        ["头部", "alg RS256 · kid sa-key-2026-3"],
        ["主体", "system:serviceaccount:default:report-runner"],
        ["有效期", "请求 3607 秒 · 见 exp 的说明"],
        ["签名", "RS256 · 仅持有令牌无法签发新令牌"],
      ],
      view: "cluster",
      focus: ["api", "node1"],
      events: [
        ev({
          id: "rb6", at: 500, src: POD, dst: POD, layer: "node", size: "0.9 KB", title: "读取令牌", path: ["node1", "node1"],
          says: "应用从文件中读到一枚 JWT，包含头部、载荷和签名。",
          info: "cat /var/run/secrets/kubernetes.io/serviceaccount/token → eyJhbGciOi…",
          decoded: [
            sec("JWT · 头部", [["alg", "RS256"], ["kid", "sa-signing-key-2026-3"], ["接下来", "用 ServiceAccount 签名密钥对 header.payload 生成的签名"]]),
            sec("JWT · 载荷", [["iss", "https://10.0.0.10:6443"], ["sub", "system:serviceaccount:default:report-runner", true], ["aud", "[\"https://10.0.0.10:6443\"]"], ["iat", "1795320000"], ["warnafter", "1795323607 · iat + 3607 s", true], ["exp", "一年后 · API Server 延长了有效期"]]),
          ],
          note: "有个兼容性细节。为让不会重新读取文件的旧客户端继续工作，默认配置下，API Server 可能把这类自动挂载令牌的 exp 延至一年。超过 warnafter 仍在使用旧令牌时会记录警告。kubelet 仍会提前更新文件。",
        }),
        ev({
          id: "rb7", at: 520, src: POD, dst: API, layer: "api", size: "0.3 KB", title: "发出请求", path: ["node1", "api"],
          says: "应用请求列出 Deployment，同时在请求头中携带 Bearer 令牌，声明自己的身份。",
          info: "GET /apis/apps/v1/namespaces/default/deployments",
          decoded: [sec("HTTP/2 请求", [["请求方法", "GET"], ["路径", "/apis/apps/v1/namespaces/default/deployments"], ["主机", "10.96.0.1:443 (kubernetes.default.svc → 10.0.0.10:6443)"], ["Authorization", "Bearer eyJhbGciOi…", true]])],
        }),
      ],
    },
    {
      title: "两道检查",
      subtitle: "先认证，再授权",
      body: "API Server 按顺序回答两个问题。第一，请求者是谁？用 ServiceAccount 的验签密钥验证签名，确认令牌未过期，且受众包含当前服务器，就能认定主体是 system:serviceaccount:default:report-runner。第二，它能做这件事吗？RBAC 汇总当前 Namespace 里的 RoleBinding 和整个集群里的 ClusterRoleBinding，合并适用于该主体的授权规则。report-list 绑定到 report-reader，允许列出 deployments，于是服务器返回 Deployment 列表。",
      facts: [
        ["身份认证", "签名 ✓ · exp ✓ · aud ✓"],
        ["主体", "system:serviceaccount:default:report-runner"],
        ["权限检查", "RoleBinding report-list → Role report-reader"],
        ["决定", "允许 → 200 · 3 个 Deployment"],
      ],
      view: "cluster",
      focus: ["api", "node1"],
      events: [
        ev({
          id: "rb8", at: 530, src: API, dst: API, layer: "api", size: " - ", title: "认证", path: ["api", "api"],
          says: "先确认令牌是否真实且仍然有效。检查通过。",
          info: "身份认证 · 校验 JWT 签名、exp 和 aud",
          decoded: [sec("结果", [["签名", "有效 · kid 为 sa-signing-key-2026-3"], ["exp", "尚未到期"], ["aud", "本 API Server"], ["用户", "system:serviceaccount:default:report-runner", true], ["组", "system:serviceaccounts · system:serviceaccounts:default · system:authenticated"]])],
        }),
        ev({
          id: "rb9", at: 531, src: API, dst: API, layer: "api", size: " - ", title: "RBAC 授权", path: ["api", "api"],
          says: "再确认这个主体能否列出当前 Namespace 的 Deployment。绑定授予了这项权限。",
          info: "鉴权 · RoleBinding report-list → Role report-reader → 允许",
          decoded: [sec("RBAC 权限判定", [["请求主体", "system:serviceaccount:default:report-runner"], ["RoleBinding", "report-list（Namespace default）"], ["Role 规则", "[get list watch] × [deployments.apps]", true], ["决策", "允许", true]])],
        }),
        ev({
          id: "rb10", at: 545, src: API, dst: POD, layer: "api", size: "2.8 KB", title: "200 OK", path: ["api", "node1"],
          says: "列表返回，共有三个 Deployment。",
          info: "200 OK · DeploymentList · 3 个对象",
          decoded: [sec("HTTP/2 响应", [["状态", "200 OK"], ["items", "web · web-cache · web-worker"], ["resourceVersion", "48211"]])],
        }),
      ],
    },
    {
      title: "拒绝访问",
      subtitle: "没有对应的允许规则",
      body: "同一个 Pod 现在想列出 Namespace 中的 Secret。令牌依然有效，所以认证照常通过。授权却失败了。RBAC 检查适用于这个主体的所有绑定，只找到对 deployments 的 get、list、watch 权限，没有任何规则允许它读取 secrets。RBAC 只写允许规则，默认拒绝。规则没有先后顺序，也没有显式拒绝项。所有绑定授予的权限取并集，如果没有一项能允许这次操作，就返回 403，响应正文中会写明具体原因。",
      facts: [
        ["请求", "GET /api/v1/namespaces/default/secrets"],
        ["匹配规则", "无"],
        ["授权模型", "只授予权限 · 绑定取并集 · 默认拒绝"],
        ["结果", "403 Forbidden"],
      ],
      view: "cluster",
      focus: ["api", "node1"],
      events: [
        ev({
          id: "rb11", at: 600, src: POD, dst: API, layer: "api", size: "0.2 KB", title: "请求列出 Secret", path: ["node1", "api"],
          says: "同一个 Pod 带着同一枚令牌，这次请求列出 Secret。",
          info: "GET /api/v1/namespaces/default/secrets",
          decoded: [sec("HTTP/2 请求", [["请求方法", "GET"], ["路径", "/api/v1/namespaces/default/secrets"], ["Authorization", "Bearer eyJhbGciOi…（同一枚令牌）"]])],
        }),
        ev({
          id: "rb12", at: 601, src: API, dst: API, layer: "api", size: " - ", title: "找不到允许规则", path: ["api", "api"],
          says: "认证再次通过。授权检查没有找到允许该主体读取 secrets 的规则。",
          info: "鉴权 · 没有绑定授予 list secrets 权限 → 拒绝",
          decoded: [sec("RBAC 权限判定", [["请求主体", "system:serviceaccount:default:report-runner"], ["绑定权限的并集", "get list watch × deployments · 未授予 secrets 相关权限"], ["拒绝规则", "不存在 · 无需检查", true], ["决策", "拒绝（默认结果）", true]])],
          note: "RBAC 规则没有顺序和优先级之分。每个匹配的绑定都会增加可用权限。合并之后仍不包含目标操作，就无法放行。",
        }),
        ev({
          id: "rb13", at: 610, src: API, dst: POD, layer: "drop", size: "0.4 KB", title: "403 Forbidden", path: ["api", "node1"],
          says: "响应状态码为 403，具体原因写在正文里。",
          info: "403 Forbidden · User \"…report-runner\" cannot list resource \"secrets\"",
          decoded: [sec("HTTP/2 响应", [["状态", "403 Forbidden", true], ["原因", "Forbidden"], ["message", "…cannot list resource \"secrets\" in API group \"\" in the namespace \"default\""]])],
        }),
      ],
    },
    {
      title: "减少不必要的权限",
      subtitle: "按需挂载，按应用授权",
      body: "可以从两个习惯开始。第一，不调用 Kubernetes API 的 Pod 设置 automountServiceAccountToken: false，这样就不会自动创建令牌文件，容器内也不会多出一份可能泄露的凭据。第二，每个应用使用独立的 ServiceAccount，只授予必要的 Role。所有未指定账号的 Pod 都会使用所在 Namespace 的 default 账号，授予它的权限也会被这些 Pod 共用。相同的绑定机制也适用于 User 和 Group。拥有相应权限的管理员还可以使用 kubectl --as 模拟指定身份，检查实际能执行哪些操作。",
      facts: [
        ["自动挂载", "无需访问 API 时设为 false"],
        ["每个应用一个账号", "避免共用 Namespace 的 default 账号"],
        ["主体类型", "User · Group · ServiceAccount"],
        ["预查权限", "kubectl auth can-i --as（模拟身份）"],
      ],
      view: "cluster",
      focus: ["you", "api"],
      events: [
        ev({
          id: "rb14", at: 700, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "关闭自动挂载", path: ["you", "api"],
          says: "web Pod 从不调用 Kubernetes API，因此模板里关掉了令牌自动挂载。",
          info: "PATCH …/deployments/web  template: automountServiceAccountToken=false",
          decoded: [sec("Pod 模板", [["automountServiceAccountToken", "false", true], ["影响", "不发 TokenRequest，/var/run/secrets/kubernetes.io/serviceaccount 下没有令牌文件"], ["适用对象", "大部分 Pod · 它们不需要访问 API"]])],
        }),
        ev({
          id: "rb15", at: 780, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "用 --as 预查", path: ["you", "api"],
          says: "有模拟权限时，不用拿到目标身份的凭据也能检查它可以执行哪些操作。",
          info: "kubectl --as=system:serviceaccount:default:report-runner auth can-i --list",
          decoded: [sec("模拟其他身份", [["请求头", "Impersonate-User: system:serviceaccount:default:report-runner", true], ["身份认证", "仍是你本人 · 使用你的客户端证书"], ["第 1 次鉴权", "你有权模拟该身份"], ["第 2 次鉴权", "然后由目标身份的权限绑定决定"]])],
          note: "这里有两次授权检查，先检查你能否模拟这个身份，再检查该身份能否发起目标请求。可以在正式启用前用 kubectl auth can-i --as 验证角色权限。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "对象写入 etcd", layer: "api", start: 0, duration: 8 },
    { value: "t2", label: "kubelet 申请并投射令牌", layer: "node", start: 60, duration: 400 },
    { value: "t3", label: "应用读取并发送 JWT", layer: "node", start: 500, duration: 30 },
    { value: "t4", label: "认证 → 授权 → 返回列表", layer: "api", start: 530, duration: 25 },
    { value: "t5", label: "请求 Secret → 403", layer: "drop", start: 600, duration: 10 },
    { value: "t6", label: "收紧权限并预查", layer: "api", start: 700, duration: 90 },
  ],
  summary: {
    title: "每次请求都验证身份和权限",
    body: "Pod 使用的 JWT 由 kubelet 申请、投射并定期刷新。它有有效期，并且绑定到具体 Pod。API Server 在每次请求时验证令牌，再由 RBAC 检查该主体的所有绑定合起来是否允许它对目标资源执行指定操作。没有匹配的允许规则，就默认拒绝并返回 403。RBAC 不负责检查对象内部的配置。Deployment 中允许写入什么内容，要由后面的准入环节判断。",
    facts: [
      ["身份凭据", "投射的 JWT · 请求 3607 秒 · 约 80% 时刷新"],
      ["授权", "仅允许规则 · 权限取并集 · 默认拒绝"],
      ["下一课", "Pod 如何获取 AWS 凭据"],
    ],
  },
}
