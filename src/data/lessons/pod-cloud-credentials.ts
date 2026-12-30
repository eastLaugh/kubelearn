import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const KCM = "kube-controller-manager"
const WEBHOOK = "pod-identity-webhook"
const K1 = "kubelet · node-1"
const APP = "uploader"
const STS = "sts.eu-west-1.amazonaws.com"
const ISSUER = "https://kubelearn-oidc.s3.eu-west-1.amazonaws.com"
const ISSUER_HOST = "kubelearn-oidc.s3.eu-west-1.amazonaws.com"
const S3 = "kubelearn-uploads.s3.eu-west-1.amazonaws.com"
const ROLE = "arn:aws:iam::111122223333:role/uploader-s3"
const POD = "uploader-…-w7r4d"
const TOKEN_PATH = "/var/run/secrets/eks.amazonaws.com/serviceaccount/token"

export const podCloudCredentials: Lesson = {
  id: "pod-cloud-credentials",
  lang: "zh-CN",
  title: "Pod 如何获取 AWS 凭据",
  subtitle: "投射令牌与 OIDC",
  category: "security",
  seo: {
    title: "Kubernetes Pod 如何获取 AWS 凭据",
    description: "一步步了解IAM Roles for Service Accounts（IRSA），从投射的身份令牌、OIDC 签发者和 STS 角色申请，到给 S3 上传请求签名。",
  },
  actors: ["you", "cp", "node1", "node2", "oidc", "sts", "s3"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    kubectl: "you", aws: "you",
    [API]: "control plane", [KCM]: "control plane",
    [WEBHOOK]: "webhook",
    [K1]: "node-1",
    [APP]: "uploader Pod",
    [STS]: "AWS STS",
    [ISSUER_HOST]: "OIDC issuer",
    [S3]: "S3",
  },
  overview: {
    body: "uploader 应用要把文件写入 S3 存储桶，但集群中没有预存 AWS 访问密钥。Pod 从 Kubernetes 获取一枚短期令牌，声明自己使用哪个 ServiceAccount。由于 IAM 角色信任集群的令牌签发者，AWS 会用这枚令牌换发临时凭据。这就是IAM Roles for Service Accounts（IRSA）。我们从信任策略开始，跟到一条已签名的 PutObject 请求。",
    facts: [
      ["Pod", `${POD} · ServiceAccount shop/uploader`],
      ["角色", "uploader-s3 · 可写入 kubelearn-uploads"],
      ["令牌", "投射到容器 · 受众 sts.amazonaws.com · 24 小时"],
      ["凭据", "临时凭据 · 1 小时 · 无需长期保存"],
    ],
  },
  steps: [
    {
      title: "建立信任",
      subtitle: "AWS 怎样认可集群的令牌",
      body: `API Server 用自己的密钥签发 ServiceAccount 令牌，在令牌中将签发者标为 ${ISSUER}。要让 AWS 信任这些令牌，签发者要公开一份 OpenID Connect 发现文档和相应的公钥，本例放在 S3 存储桶中。你把这个签发者注册为 IAM 身份提供商，再创建 uploader-s3 角色。角色的信任策略要求令牌来自这个提供商，受众是 sts.amazonaws.com，主体是 system:serviceaccount:shop:uploader。最后，给 ServiceAccount 添加一条注解，注明要使用的角色。`,
      facts: [
        ["签发者", ISSUER],
        ["信任条件", "sub = system:serviceaccount:shop:uploader"],
        ["受众", "aud = sts.amazonaws.com"],
        ["注解", "eks.amazonaws.com/role-arn"],
      ],
      view: "cluster",
      focus: ["you", "api", "oidc", "sts"],
      events: [
        ev({
          id: "pc1", at: 0, src: "aws", dst: STS, layer: "net", size: "1.4 KB", title: "注册签发者", path: ["you", "sts"],
          says: "你把集群的令牌签发者注册为 IAM 的 OpenID Connect 身份提供商。",
          info: `iam:CreateOpenIDConnectProvider  Url=${ISSUER} · ClientIDList=sts.amazonaws.com`,
          decoded: [
            sec("API Server 启动参数", [["--service-account-issuer", ISSUER, true], ["--service-account-key-file", "用于验证令牌签名的公钥"], ["--service-account-signing-key-file", "用于签发令牌的私钥"]]),
            sec("签发者公开的信息", [["/.well-known/openid-configuration", "issuer, jwks_uri, RS256"], ["/keys.json", "以 JWKS 格式公开的公钥"]]),
          ],
          note: "EKS 已为每个集群提供一个签发者，地址为 https://oidc.eks.<region>.amazonaws.com/id/<ID>。只需将它注册到 IAM。",
        }),
        ev({
          id: "pc2", at: 2000, src: "aws", dst: STS, layer: "net", size: "1.1 KB", title: "创建信任它的角色", path: ["you", "sts"],
          says: "你创建 uploader-s3 角色，限制只有这个 ServiceAccount 的令牌才能用来申请该角色。",
          info: "iam:CreateRole uploader-s3 · AssumeRolePolicyDocument",
          decoded: [
            sec("信任策略", [["Principal.Federated", `arn:aws:iam::111122223333:oidc-provider/${ISSUER_HOST}`], ["Action", "sts:AssumeRoleWithWebIdentity", true], [`${ISSUER_HOST}:sub`, "system:serviceaccount:shop:uploader", true], [`${ISSUER_HOST}:aud`, "sts.amazonaws.com"]]),
            sec("权限", [["s3:PutObject", "arn:aws:s3:::kubelearn-uploads/*"]]),
          ],
        }),
        ev({
          id: "pc3", at: 4000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "给 ServiceAccount 加注解", path: ["you", "api"],
          says: "你在 ServiceAccount 的注解中写入这个角色的 ARN。",
          info: `kubectl annotate serviceaccount -n shop uploader eks.amazonaws.com/role-arn=${ROLE}`,
          decoded: [sec("ServiceAccount shop/uploader", [["eks.amazonaws.com/role-arn", ROLE, true], ["读取方", "由 Pod 身份 Webhook 读取，Kubernetes 本身不读取"]])],
        }),
      ],
    },
    {
      title: "Webhook 修改 Pod",
      subtitle: "创建时加入一个卷和三个环境变量",
      body: "你部署 uploader，只指定 serviceAccountName: uploader，里面没有 AWS 配置。ReplicaSet Controller 请求创建 Pod 时，API Server 把请求发给集群中运行的 Amazon EKS Pod Identity Webhook。这是一个可以修改对象的准入 Webhook。它读到 Pod 所用 ServiceAccount 上的角色注解，就给 Pod 补上一个投射卷，在每个容器中挂载受众为 sts.amazonaws.com 的 ServiceAccount 令牌。同时添加环境变量，告诉 AWS SDK 令牌文件在哪里、要使用哪个角色。",
      facts: [
        ["Webhook", "amazon-eks-pod-identity-webhook · 可修改对象"],
        ["卷", "投射的 serviceAccountToken · aud 为 sts.amazonaws.com"],
        ["环境变量", "AWS_ROLE_ARN · AWS_WEB_IDENTITY_TOKEN_FILE"],
        ["你写的清单", "只需指定 serviceAccountName"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1"],
      events: [
        ev({
          id: "pc4", at: 60000, src: KCM, dst: API, layer: "control", size: "2.1 KB", title: "创建 uploader Pod", path: ["kcm", "api"],
          says: "ReplicaSet 请求创建 uploader Pod，里面还没有任何 AWS 配置。",
          info: `POST /api/v1/namespaces/shop/pods  ${POD}`,
          decoded: [sec("Pod 的 spec", [["serviceAccountName", "uploader", true], ["env", "没有 AWS 相关内容"], ["存储卷", "没有 AWS 相关内容"]])],
        }),
        ev({
          id: "pc5", at: 60020, src: API, dst: WEBHOOK, layer: "control", size: "3.4 KB", title: "发送 AdmissionReview", path: ["api", "node1"],
          says: "API Server 把 Pod 交给运行在 node-1 上的身份 Webhook。",
          info: "POST https://pod-identity-webhook.kube-system.svc:443/mutate",
          decoded: [sec("AdmissionReview", [["类型", "Pod"], ["Namespace", "shop"], ["serviceAccountName", "uploader"], ["Webhook 查询的内容", "ServiceAccount 上的 role-arn 注解", true]])],
        }),
        ev({
          id: "pc6", at: 60040, src: WEBHOOK, dst: API, layer: "control", size: "1.2 KB", title: "返回补丁", path: ["node1", "api"],
          says: "Webhook 返回补丁，添加令牌卷和 SDK 会读取的环境变量。",
          info: "AdmissionReview 响应 · patchType JSONPatch",
          pods: { node1: ["other", "v1", "starting"] },
          decoded: [
            sec("卷 aws-token", [["projected.serviceAccountToken.audience", "sts.amazonaws.com", true], ["expirationSeconds", "86400"], ["挂载位置", "/var/run/secrets/eks.amazonaws.com/serviceaccount/"]]),
            sec("环境变量", [["AWS_ROLE_ARN", ROLE, true], ["AWS_WEB_IDENTITY_TOKEN_FILE", TOKEN_PATH], ["AWS_REGION · AWS_DEFAULT_REGION", "eu-west-1 · 已为 Webhook 设置 region 参数"], ["AWS_STS_REGIONAL_ENDPOINTS", "regional"]]),
          ],
        }),
      ],
    },
    {
      title: "签发令牌",
      subtitle: "绑定到 Pod，由 kubelet 刷新",
      body: "node-1 上的 kubelet 开始准备 Pod 的卷。为了投射令牌，它调用 TokenRequest API，请求为 ServiceAccount uploader 签发一枚受众为 sts.amazonaws.com、有效期 24 小时且绑定当前 Pod 的令牌。API Server 签发 JWT，kubelet 将它写入卷中。解码后能看到是谁签发的、令牌代表谁、谁可以接收它。Kubernetes 验证时会检查绑定的 Pod 是否还在。kubelet 则会在令牌到期前提前换新。",
      facts: [
        ["请求", "TokenRequest · 受众 sts.amazonaws.com"],
        ["绑定对象", `Pod ${POD} 的 UID`],
        ["有效期", "24 小时 · 约 80% 时刷新"],
        ["文件", TOKEN_PATH],
      ],
      view: "cluster",
      focus: ["api", "node1"],
      events: [
        ev({
          id: "pc7", at: 61000, src: K1, dst: API, layer: "api", size: "0.4 KB", title: "请求令牌", path: ["node1", "api"],
          says: "kubelet 请 API Server 为这个 Pod 签发令牌，并指定 STS 要求的受众。",
          info: "POST /api/v1/namespaces/shop/serviceaccounts/uploader/token",
          decoded: [sec("TokenRequest 的 spec", [["audiences", "[sts.amazonaws.com]", true], ["expirationSeconds", "86400"], ["boundObjectRef", `Pod ${POD} · uid 5c1e…`]])],
        }),
        ev({
          id: "pc8", at: 61010, src: API, dst: K1, layer: "api", size: "1.1 KB", title: "已签名的 JWT", path: ["api", "node1"],
          says: "API Server 签发令牌，kubelet 把它写入 Pod 的卷。",
          info: `${TOKEN_PATH} · eyJhbGciOiJSUzI1NiIs…`,
          decoded: [
            sec("头部", [["alg", "RS256"], ["kid", "密钥 ID · 在 JWKS 中公布"]]),
            sec("声明（claims）", [["iss", ISSUER, true], ["sub", "system:serviceaccount:shop:uploader", true], ["aud", "[sts.amazonaws.com]", true], ["exp", "当前时间 + 24 小时"], ["kubernetes.io", `Namespace shop · Pod ${POD} 及其 UID · ServiceAccount uploader 及其 UID`]]),
          ],
          note: "绑定的 Pod 删除后，API Server 会停止接受对应令牌。STS 不会回头查询 Kubernetes，因此 AWS 仍有可能接受这枚令牌，直到它的 exp 到期。",
        }),
      ],
    },
    {
      title: "申请角色",
      subtitle: "SDK 拿令牌换凭据",
      body: "uploader 启动并创建 S3 客户端。AWS SDK 按固定顺序寻找凭据，发现环境中的 AWS_ROLE_ARN 和 AWS_WEB_IDENTITY_TOKEN_FILE。它读取令牌文件，通过 HTTPS 调用 STS 的 AssumeRoleWithWebIdentity 接口，提交角色、会话名和令牌。这个请求无需 AWS 签名，令牌本身就是身份证明。应用自己的业务代码无需参与这些步骤。",
      facts: [
        ["调用", "AssumeRoleWithWebIdentity · 无需 AWS 签名"],
        ["端点", STS],
        ["发送内容", "RoleArn · RoleSessionName · WebIdentityToken"],
        ["应用代码", "s3.put_object(…) · 无需处理凭据"],
      ],
      view: "cluster",
      focus: ["node1", "sts"],
      events: [
        ev({
          id: "pc9", at: 66000, src: APP, dst: STS, layer: "net", size: "1.6 KB", title: "申请临时角色凭据", path: ["node1", "sts"],
          says: "SDK 把令牌交给 STS，请求以 uploader-s3 角色访问资源。",
          info: `POST https://${STS}/ Action=AssumeRoleWithWebIdentity`,
          decoded: [sec("请求", [["RoleArn", ROLE, true], ["RoleSessionName", "botocore-session-1764140766"], ["WebIdentityToken", "文件中的 JWT"], ["DurationSeconds", "默认 3600"], ["Authorization", "无 · 这次调用不签名"]])],
          note: "默认凭据链会先检查环境变量中的访问密钥，再检查 Web 身份令牌。如果 Pod 环境中还留有 AWS_ACCESS_KEY_ID 等完整的访问密钥配置，SDK 可能优先使用它们，导致这里的角色没有生效。",
        }),
      ],
    },
    {
      title: "STS 验证",
      subtitle: "签名、签发者、受众和主体",
      body: "STS 无需调用集群。它获取并缓存签发者的发现文档和公钥，按令牌头部指定的密钥验证签名。然后检查 iss 是否是已注册的提供商、aud 是否属于它的客户端 ID、令牌是否过期，以及 sub 和 aud 是否满足角色信任策略。全部通过后，STS 返回一组有效期一小时的临时凭据，包括访问密钥 ID、秘密访问密钥和会话令牌。",
      facts: [
        ["读取", "/.well-known/openid-configuration · keys.json"],
        ["检查", "签名 · iss · aud · exp · 信任策略"],
        ["返回", "AccessKeyId ASIA… · SecretAccessKey · SessionToken"],
        ["过期时间", "1 小时后 · SDK 会提前刷新"],
      ],
      view: "cluster",
      focus: ["sts", "oidc", "node1"],
      events: [
        ev({
          id: "pc10", at: 66040, src: STS, dst: ISSUER_HOST, layer: "net", size: "1.8 KB", title: "获取公钥", path: ["sts", "oidc"],
          says: "STS 获取签发者的发现文档和公钥。",
          info: `GET ${ISSUER}/.well-known/openid-configuration · GET …/keys.json`,
          decoded: [sec("OIDC 发现", [["签发者", ISSUER], ["jwks_uri", `${ISSUER}/keys.json`], ["keys[0].kid", "与令牌头部中的值匹配", true], ["已缓存", "是 · 无需每次调用都取一次"]])],
        }),
        ev({
          id: "pc11", at: 66090, src: STS, dst: STS, layer: "control", size: " - ", title: "验证令牌", path: ["sts", "sts"],
          says: "签名、签发者、受众、有效期和信任策略条件全部通过。",
          info: "RS256 签名有效 · 匹配信任策略",
          decoded: [sec("检查项", [["签名", "用 kid 为 … 的密钥验证通过", true], ["iss", "已注册的 OIDC 身份提供商 ✓"], ["aud", "sts.amazonaws.com · 在 ClientIDList 中 ✓"], ["exp", "尚未到期 ✓"], ["sub", "system:serviceaccount:shop:uploader · 符合信任策略 ✓", true]])],
          note: "如果令牌属于其他 ServiceAccount，或受众是 Kubernetes API 自己，这里就会收到 InvalidIdentityToken 或 AccessDenied。",
        }),
        ev({
          id: "pc12", at: 66120, src: STS, dst: APP, layer: "net", size: "1.9 KB", title: "临时凭据", path: ["sts", "node1"],
          says: "STS 返回 uploader-s3 角色的凭据，有效期为一小时。",
          info: "AssumeRoleWithWebIdentityResponse · Credentials",
          decoded: [
            sec("凭证", [["AccessKeyId", "ASIAQ3EXAMPLE7KZ2W4M · ASIA 表示临时凭证", true], ["SecretAccessKey", "…"], ["SessionToken", "… · 使用这些密钥时必须同时提供"], ["Expiration", "当前时间 + 1 小时"]]),
            sec("同时发生的事", [["SubjectFromWebIdentityToken", "system:serviceaccount:shop:uploader"], ["AssumedRoleUser", "assumed-role/uploader-s3/botocore-session-1764140766"]]),
          ],
        }),
      ],
    },
    {
      title: "发起调用",
      subtitle: "已签名的 PutObject",
      body: "SDK 使用临时密钥按 AWS Signature Version 4 为上传请求签名，同时带上会话令牌。S3 验证签名，并通过 IAM 权限检查确认该角色可以向 kubelearn-uploads 写入对象。启用相应数据事件记录后，CloudTrail 会留下发起调用的角色会话信息，审计时可据此追溯对应的 ServiceAccount。一小时到期前，SDK 会重新读取由 kubelet 持续更新的令牌文件，再次调用 STS。",
      facts: [
        ["请求", "PUT /orders/8812.pdf · kubelearn-uploads"],
        ["签名方式", "SigV4 · 使用临时密钥"],
        ["授权依据", "uploader-s3 的权限策略"],
        ["审计", "CloudTrail · 角色会话名称"],
      ],
      view: "cluster",
      focus: ["node1", "s3", "sts"],
      events: [
        ev({
          id: "pc13", at: 66300, src: APP, dst: S3, layer: "net", size: "184 KB", title: "上传对象", path: ["node1", "s3"],
          says: "SDK 用临时凭据签名，把文件上传到 S3。",
          info: `PUT https://${S3}/orders/8812.pdf`,
          decoded: [sec("头部字段", [["Authorization", "AWS4-HMAC-SHA256 Credential=ASIAQ3EXAMPLE7KZ2W4M/…/eu-west-1/s3/aws4_request …", true], ["X-Amz-Security-Token", "SessionToken 的值"], ["X-Amz-Date", "当前时间 · 签名会过期"]])],
        }),
        ev({
          id: "pc14", at: 66380, src: S3, dst: APP, layer: "net", size: "0.3 KB", title: "200 OK", path: ["s3", "node1"],
          says: "S3 检查签名和角色权限，保存文件。",
          info: "200 OK · ETag \"9b2cf535f27731c974343645a3985328\"",
          decoded: [sec("获得授权的身份", [["主体", "assumed-role/uploader-s3/botocore-session-1764140766", true], ["action", "s3:PutObject · 允许"]]), sec("CloudTrail", [["userIdentity.type", "AssumedRole"], ["sessionIssuer", "角色 uploader-s3"]])],
        }),
      ],
    },
    {
      title: "其他选择",
      subtitle: "为什么不直接存一把访问密钥",
      body: "EKS 还提供 Pod Identity，可以省去配置 OIDC 提供商的步骤。它通过 DaemonSet 在各 Node 部署代理，在链路本地地址响应凭据请求，再通过 EKS API 将角色关联到 ServiceAccount，无需在信任策略中指定集群的 OIDC 签发者。Google Cloud 的 GKE 工作负载身份联合和 Azure 的 Workload ID 思路也相近。这些方式都能避免在 Secret 中长期存放访问密钥，减少密钥泄露、忘记轮换或遗留旧密钥的风险。",
      facts: [
        ["EKS Pod Identity", "代理在 169.254.170.23 · 无需 OIDC 提供商"],
        ["GKE", "工作负载身份联合"],
        ["把访问密钥放进 Secret", "要等有人主动轮换或停用"],
        ["本例方式", "令牌 24 小时，凭据 1 小时 · 两者都自动更新"],
      ],
      view: "cluster",
      focus: ["api", "node1", "sts", "s3"],
      events: [
        ev({
          id: "pc15", at: 3666000, src: APP, dst: STS, layer: "net", size: "1.6 KB", title: "一小时后", path: ["node1", "sts"],
          says: "SDK 使用当前令牌再次换取凭据。期间无需持久保存 AWS 长期访问密钥。",
          info: "AssumeRoleWithWebIdentity · 新凭证",
          decoded: [
            sec("续期结果", [["令牌", "约 19 小时后由 kubelet 重新写入"], ["凭证", "每次过期前由 SDK 自动更新", true]]),
            sec("EKS Pod Identity", [["代理", "一个 DaemonSet · 169.254.170.23"], ["角色关联", "通过 Pod 身份关联绑定 · 信任主体为 pods.eks.amazonaws.com"], ["OIDC 身份提供商", "不需要"]]),
            sec("把访问密钥放入 Secret", [["有效期", "一直有效，直到有人轮换它"], ["谁能读到", "任何有权读取该 Secret 或通过 exec 进入 Pod 的人"]]),
          ],
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "建立信任", layer: "net", start: 0, duration: 4000 },
    { value: "t2", label: "Webhook 给 Pod 打补丁", layer: "control", start: 60000, duration: 40 },
    { value: "t3", label: "通过 TokenRequest 申请令牌", layer: "api", start: 61000, duration: 10 },
    { value: "t4", label: "调用 AssumeRoleWithWebIdentity", layer: "net", start: 66000, duration: 120 },
    { value: "t5", label: "上传 PutObject", layer: "net", start: 66300, duration: 80 },
  ],
  timingNote: "时间来自一次示例运行。STS 会缓存签发者的公钥，因此大部分调用都可以跳过获取公钥的步骤。",
  summary: {
    title: "用令牌换取角色凭据",
    body: "Pod 无需预存 AWS 长期密钥。API Server 签发面向 STS 的短期令牌，写明 Pod 的 ServiceAccount。kubelet 负责刷新它，Webhook 告诉 SDK 去哪里读取它。AWS 能够验证令牌，是因为签发者公布了公钥，IAM 角色的信任策略也明确规定了哪个主体可以申请角色。换来的凭据能用一小时，整个流程会自动重复。",
    facts: [
      ["身份", "投射的 ServiceAccount 令牌 · aud 为 sts.amazonaws.com"],
      ["信任", "IAM OIDC 提供商 · 角色信任策略限制 sub"],
      ["凭据", "STS AssumeRoleWithWebIdentity · 有效期 1 小时"],
      ["下一课", "Pod 如何从 Vault 获取密钥"],
    ],
  },
}
