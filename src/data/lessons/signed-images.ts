import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const CI = "github actions"
const REG = "registry.example.com"
const SIGSTORE = "sigstore"
const KYV = "kyverno admission"
const DEPLOY = "deployment ctrl"
const RS = "replicaset ctrl"
const MUT = "ivpol.mutate.kyverno.svc-fail"
const VAL = "ivpol.validate.kyverno.svc-fail"
const IMAGE = "registry.example.com/shop/web"
const DIGEST = "sha256:4f1c…9a2e"
const FORGED = "sha256:9b77…c310"
const SIG_TAG = "sha256-4f1c…9a2e.sig"
const RULE = "images.containers.map(i, verifyImageSignatures(i, [attestors.release])).all(n, n > 0)"
const WORKFLOW = "https://github.com/shop/web/.github/workflows/release.yml@refs/heads/main"

export const signedImages: Lesson = {
  id: "signed-images",
  lang: "zh-CN",
  title: "只允许运行已签名的镜像",
  subtitle: "用 cosign 签名，在准入时验证",
  category: "security",
  seo: {
    title: "用 cosign 和 Kyverno 验证镜像签名",
    description: "看看 CI 如何用 cosign 为镜像签名，签名存在哪里，Kyverno 又怎样在保存 Pod 前锁定镜像摘要并验证签名。",
  },
  actors: ["you", "cp", "node1", "node2", "ci", "registry", "sigstore", "web-deploy", "web-rs", "web-rs2", "sig-ivpol"],
  opens: { api: "admission" },
  extras: ["g.kyverno", "g.engine", "g.registry"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  res: {
    "web-deploy": { kind: "deployment", name: "Deployment web", sub: "1.5.0 · 3 个副本" },
    "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "3/3 · v1.5.0" },
  },
  lanes: {
    [CI]: "CI", cosign: "CI",
    [REG]: "registry",
    [SIGSTORE]: "Sigstore",
    authentication: "API server", authorization: "API server", "mutating admission": "API server", "schema validation": "API server", "validating admission": "API server",
    [KYV]: "admission ctrl", "CEL engine": "admission ctrl", "webhook controller": "admission ctrl",
    "kubelet · node-1": "nodes", "kubelet · node-2": "nodes", "containerd · node-2": "nodes",
  },
  overview: {
    body: "默认情况下，Kubernetes 会运行 Pod 指定的镜像，不会追问是谁构建的。如果推送令牌泄露，或者有人把标签指向别处，就可能让其他代码以你的应用名义运行。镜像签名分两步解决这个问题。CI 用只有自己持有的私钥为镜像摘要签名，再由 Kyverno 策略要求 API Server 拒绝任何缺少可信签名的目标镜像。我们跟着一次正常发布从构建走到 Pod 运行，再看一次伪造的发布在哪里被拦住。",
    facts: [
      ["签名", "CI 中的 cosign · 对镜像摘要签名"],
      ["存放", "签名与镜像存入同一仓库"],
      ["验证", "准入时由 Kyverno 的 ImageValidatingPolicy 执行"],
      ["版本", "Kyverno 1.20 · policies.kyverno.io/v1"],
    ],
  },
  steps: [
    {
      title: "在 CI 中签名",
      subtitle: "签名针对的是摘要",
      body: "web 发布 1.6.0 版本，CI 构建镜像并推送到仓库。仓库返回摘要，也就是镜像清单的 SHA-256 值。标签可以随时改指另一个镜像，摘要却由内容决定，改动一个字节就会得到不同的摘要。因此 cosign 签的是摘要。它生成一份小型 JSON 文档，写明镜像和摘要，用只有 CI 持有的私钥签名，将签名记入公开日志 Rekor，再把签名推送到镜像所在的仓库。",
      facts: [
        ["标签", "1.6.0 · 指向的内容可以改变"],
        ["摘要", `${DIGEST} · 由内容决定`],
        ["签名对象", "镜像摘要 · 用 CI 私钥签名"],
        ["存放位置", `标签 ${SIG_TAG}`],
      ],
      view: "cluster",
      focus: ["ci", "registry", "sigstore", "api", "node1"],
      events: [
        ev({
          id: "si1", at: 0, src: CI, dst: REG, layer: "net", size: "48 MB", title: "推送镜像", path: ["ci", "registry"],
          says: "CI 推送 web 1.6.0，镜像仓库返回摘要。",
          info: `PUT /v2/shop/web/manifests/1.6.0 → Docker-Content-Digest: ${DIGEST}`,
          decoded: [
            sec("推送", [["镜像层", "4 个数据块，先上传"], ["镜像清单", "用摘要列出镜像层和配置"], ["镜像标签", "1.6.0 → 指向清单"]]),
            sec("响应", [["状态", "201 Created"], ["Docker-Content-Digest", DIGEST, true]]),
          ],
          note: "这个摘要是镜像清单的 SHA-256 值，而清单中又列出了每层内容各自的摘要。因此一个清单摘要就能锁定整个镜像的内容。",
        }),
        ev({
          id: "si2", at: 4000, src: "cosign", dst: "cosign", layer: "control", size: " - ", title: "为摘要签名", path: ["ci", "ci"],
          says: "cosign 把要确认的镜像和摘要写入文档，再对它签名。",
          info: `cosign sign --key env://COSIGN_KEY ${IMAGE}@${DIGEST}`,
          decoded: [
            sec("载荷 · 待签名的内容", [["critical.identity.docker-reference", IMAGE], ["critical.image.docker-manifest-digest", DIGEST, true], ["critical.type", "cosign container image signature"]]),
            sec("签名", [["算法", "对载荷的 SHA-256 摘要使用 ECDSA P-256 签名"], ["私钥", "保存在 CI 的密钥配置里，不进入集群", true], ["公钥", "提供给集群中的策略"]]),
          ],
          note: "可以像这里一样，直接指定摘要签名。如果指定 web:1.6.0，cosign 会先解析标签，实际签名的是解析那一刻标签指向的内容。",
        }),
        ev({
          id: "si3", at: 4300, src: "cosign", dst: SIGSTORE, layer: "net", size: "1.2 KB", title: "记入 Rekor", path: ["ci", "sigstore"],
          says: "cosign 把签名记录到 Rekor。这是一份公开、可核查的透明度日志。",
          info: "POST https://rekor.sigstore.dev/api/v1/log/entries",
          decoded: [
            sec("Rekor 记录", [["类型", "hashedrekord"], ["包含的内容", "载荷的哈希值、签名和公钥"], ["logIndex", "182945301"]]),
            sec("回执", [["signedEntryTimestamp", "Rekor 对记录及其时间的签名", true], ["保留的内容", "随签名保存，校验时无需访问 Rekor"]]),
          ],
          note: "你可以在日志中查找使用自己密钥登记过的签名，包括密钥泄露后可能出现的异常记录。",
        }),
        ev({
          id: "si4", at: 4600, src: "cosign", dst: REG, layer: "net", size: "1.8 KB", title: "把签名存到镜像旁边", path: ["ci", "registry"],
          says: "签名作为一个独立的小镜像推送，名称取自目标镜像的摘要。",
          info: `PUT /v2/shop/web/manifests/${SIG_TAG}`,
          decoded: [
            sec("签名清单", [["镜像标签", SIG_TAG, true], ["镜像层", "载荷，application/vnd.dev.cosign.simplesigning.v1+json"], ["注解 dev.cosignproject.cosign/signature", "MEUCIQ…"], ["注解 dev.sigstore.cosign/bundle", "Rekor 回执"]]),
            sec("如何找到签名", [["查找依据", "镜像摘要，与 1.6.0 标签无关"], ["结果", "改动标签不会把签名转移到另一个镜像上"]]),
          ],
          note: "较新的 cosign 版本也可用 OCI 1.1 的 referrer 关联镜像与签名，无需额外标签。查找方式的核心仍是从镜像摘要定位签名。",
        }),
      ],
    },
    {
      title: "配置策略",
      subtitle: "检查哪些镜像，信任哪把公钥",
      body: "上一课部署的 Kyverno 已在运行。你提交一条 ImageValidatingPolicy，指定要检查 registry.example.com/shop 下的所有镜像，并配置验证方，即与 CI 私钥对应的公钥。规则要求每个匹配的镜像至少有一个有效签名。操作设为 Deny，验证失败就阻止请求。Kyverno 检查策略后，针对 Pod 及能创建 Pod 的对象注册两个 Webhook。一个可以修改对象，另一个只负责判断是否允许。",
      facts: [
        ["类型", "ImageValidatingPolicy signed-images"],
        ["匹配范围", "registry.example.com/shop/*"],
        ["验证方", "cosign · CI 的公钥"],
        ["Webhook", "一个变更 Webhook，一个验证 Webhook"],
      ],
      view: "cluster",
      focus: ["you", "api", "etcd", "node1", "sig-ivpol"],
      events: [
        ev({
          id: "si5", at: 60000, src: "kubectl", dst: API, layer: "api", size: "1.3 KB", title: "提交策略", path: ["you", "api"],
          says: "你写明哪些镜像必须有签名，以及应当由谁签名。",
          info: "POST /apis/policies.kyverno.io/v1/imagevalidatingpolicies",
          decoded: [
            sec("请求体 · ImageValidatingPolicy", [["metadata.name", "signed-images"], ["spec.validationActions", "[Deny]", true], ["spec.matchConstraints", "CREATE, UPDATE · v1 pods"], ["spec.matchImageReferences", "glob: registry.example.com/shop/*", true], ["spec.validationConfigurations", "mutateDigest: true · verifyDigest: true · required: true"]]),
            sec("spec.attestors[0]", [["name", "release"], ["cosign.key.data", "-----BEGIN PUBLIC KEY----- MFkwEw…", true]]),
            sec("spec.validations[0]", [["expression", RULE, true], ["message", "image is not signed by the release pipeline"]]),
          ],
          note: "docker.io/library/redis 等不匹配的镜像不在这条策略的检查范围内。可以扩大匹配范围，或另加策略限制允许使用的镜像仓库。",
        }),
        ev({
          id: "si6", at: 60004, src: API, dst: KYV, layer: "control", size: "1.9 KB", title: "检查策略本身", path: ["api", "node1"],
          says: "Kyverno 先确认表达式可以编译，公钥也能正确解析。",
          info: "POST https://kyverno-svc.kyverno.svc:443/policyvalidate",
          decoded: [sec("策略 Webhook", [["CEL", "编译通过"], ["公钥", "ECDSA P-256 · 解析成功", true]])],
        }),
        ev({
          id: "si7", at: 60008, src: KYV, dst: API, layer: "control", size: "0.2 KB", title: "检查通过", path: ["node1", "api"],
          says: "验证通过，API Server 继续创建策略。",
          info: "AdmissionReview 响应 · allowed: true",
          res: { "sig-ivpol": { kind: "policy", name: "signed-images", sub: "Deny · 公钥验证", state: "creating" } },
          decoded: [sec("AdmissionReview · 响应", [["allowed", "true", true]])],
        }),
        ev({
          id: "si8", at: 60010, src: API, dst: "etcd", layer: "state", size: "1.5 KB", title: "策略已保存", path: ["api", "etcd"],
          says: "策略和其他对象一样存入 etcd。",
          info: "put /registry/policies.kyverno.io/imagevalidatingpolicies/signed-images",
          res: { "sig-ivpol": { kind: "policy", name: "signed-images", sub: "Deny · 公钥验证", state: "active" } },
          decoded: [sec("存储键", [["imagevalidatingpolicies/signed-images", "已保存"]])],
        }),
        ev({
          id: "si9", at: 60200, src: "webhook controller", dst: API, layer: "control", size: "4.6 KB", title: "注册两个 Webhook", path: ["node1", "api"],
          says: "Kyverno 请求 API Server 处理每个 Pod 时调用它两次，先修改对象，再验证结果。",
          info: "PUT mutatingwebhookconfigurations/… · PUT validatingwebhookconfigurations/…",
          decoded: [
            sec("变更阶段", [["name", MUT], ["作用", "为每个标签解析出对应的摘要", true]]),
            sec("验证阶段", [["name", VAL], ["作用", "检查每个镜像的签名", true]]),
            sec("两者共有的配置", [["rules", "pods · deployments · replicasets · statefulsets · daemonsets · jobs · cronjobs"], ["failurePolicy", "Fail"], ["namespaceSelector", "排除 kube-system 和 kyverno 两个 Namespace"]]),
          ],
        }),
      ],
    },
    {
      title: "准入时验证",
      subtitle: "先锁定摘要，再验证签名",
      body: "你按标签部署新版本。在变更准入阶段，Kyverno 向镜像仓库查询 1.6.0 当前指向的内容，把镜像引用固定到这个摘要。随后进入验证准入阶段，它根据摘要取得签名。先用公钥验证签名，再确认签名覆盖的摘要与对象中的摘要相同，并检查 Rekor 的登记凭据。三项全部通过，Kyverno 回答允许，Deployment 连同摘要一起保存。",
      facts: [
        ["你提交", "…/shop/web:1.6.0"],
        ["实际保存", `…/shop/web:1.6.0@${DIGEST}`],
        ["验证内容", "签名 · 摘要 · Rekor 登记凭据"],
        ["缓存", "保存验证结果，加快后续 Pod 检查"],
      ],
      view: "admission",
      focus: ["g.client", "g.mutate", "g.schema", "g.validate", "g.etcd", "g.kyverno", "g.engine", "g.registry"],
      events: [
        ev({
          id: "si10", at: 120000, src: "kubectl", dst: "mutating admission", layer: "api", size: "0.3 KB", title: "按标签部署", path: ["g.client", "g.mutate"],
          says: "你和往常一样，用镜像标签指定新版本。",
          info: `kubectl set image deployment/web web=${IMAGE}:1.6.0`,
          decoded: [sec("当前进度", [["身份认证", "ok"], ["鉴权", "通过 · patch deployments"], ["image", `${IMAGE}:1.6.0`, true]])],
        }),
        ev({
          id: "si11", at: 120004, src: "mutating admission", dst: KYV, layer: "control", size: "7.6 KB", title: "需要修改对象吗", path: ["g.mutate", "g.kyverno"],
          says: "API Server 把 Deployment 发给 Kyverno 的变更 Webhook，等待答复。",
          info: "POST https://kyverno-svc.kyverno.svc:443/ivpol/mutate/signed-images?timeout=10s",
          decoded: [sec("AdmissionReview · 请求", [["Webhook", MUT], ["operation", "UPDATE"], ["对象", "Deployment web 即将保存的版本"]])],
        }),
        ev({
          id: "si12", at: 120006, src: KYV, dst: REG, layer: "net", size: "0.6 KB", title: "1.6.0 现在指向什么", path: ["g.kyverno", "g.registry"],
          says: "Kyverno 向仓库查询标签当前对应的摘要。",
          info: "HEAD /v2/shop/web/manifests/1.6.0",
          decoded: [sec("响应", [["状态", "200 OK"], ["Docker-Content-Digest", DIGEST, true]])],
        }),
        ev({
          id: "si13", at: 120040, src: KYV, dst: "mutating admission", layer: "control", size: "0.4 KB", title: "锁定摘要", path: ["g.kyverno", "g.mutate"],
          says: "Kyverno 返回允许，并附上补充摘要的补丁。",
          info: "AdmissionReview 响应 · allowed: true · patchType JSONPatch",
          decoded: [
            sec("PATCH 补丁", [["op", "replace"], ["路径", "/spec/template/spec/containers/0/image"], ["值", `${IMAGE}:1.6.0@${DIGEST}`, true]]),
            sec("原因", [["之后", "对象中的摘要精确指定了镜像内容"], ["配置项", "spec.validationConfigurations.mutateDigest: true"]]),
          ],
        }),
        ev({
          id: "si14", at: 120044, src: "schema validation", dst: "validating admission", layer: "api", size: "1.2 KB", title: "检查结构，再验证", path: ["g.mutate", "g.validate"],
          says: "应用补丁后的 Deployment 通过结构校验，进入验证准入环节。",
          info: "模式校验通过",
          decoded: [sec("变更后的对象", [["image", `…/shop/web:1.6.0@${DIGEST}`, true]])],
        }),
        ev({
          id: "si15", at: 120048, src: "validating admission", dst: KYV, layer: "control", size: "7.7 KB", title: "有签名吗", path: ["g.validate", "g.kyverno"],
          says: "验证 Webhook 收到最终对象，里面已经包含摘要。",
          info: "POST https://kyverno-svc.kyverno.svc:443/ivpol/validate/signed-images?timeout=10s",
          decoded: [sec("AdmissionReview · 请求", [["Webhook", VAL], ["对象", "所有变更完成后的 Deployment web"]])],
          note: "把检查放在验证准入环节，可以避免其他变更 Webhook 在 Kyverno 验证之后再替换镜像。",
        }),
        ev({
          id: "si16", at: 120050, src: "CEL engine", dst: REG, layer: "net", size: "1.8 KB", title: "获取签名", path: ["g.engine", "g.registry"],
          says: "规则调用 verifyImageSignatures，根据摘要取回存放在仓库里的签名。",
          info: `GET /v2/shop/web/manifests/${SIG_TAG}`,
          decoded: [sec("找到的资源", [["签名", "1"], ["载荷", "1 层，0.3 KB"], ["Rekor 回执", "随签名提供"]])],
        }),
        ev({
          id: "si17", at: 120090, src: "CEL engine", dst: KYV, layer: "control", size: " - ", title: "三项检查", path: ["g.engine", "g.kyverno"],
          says: "签名与公钥匹配，覆盖的就是这个摘要，Rekor 中也有相应记录。",
          info: `${RULE.slice(0, 48)}… → true`,
          decoded: [
            sec("验证签名", [["签名", "使用策略中的公钥验证通过", true], ["载荷中的摘要", `${DIGEST} = 对象中的摘要`, true], ["Rekor 回执", "使用 Rekor 的公钥验证通过"]]),
            sec("结果", [["verifyImageSignatures", "1 个有效签名"], ["规则", "true"], ["缓存", "缓存结果，供后续使用同一镜像的 Pod 复用"]]),
          ],
          note: "Kyverno 启动时已经下载并保存了 Rekor 公钥和其他 Sigstore 信任根，因此本例核对登记凭据时无需再次访问外部服务。",
        }),
        ev({
          id: "si18", at: 120094, src: KYV, dst: "validating admission", layer: "control", size: "0.2 KB", title: "允许通过", path: ["g.kyverno", "g.validate"],
          says: "Kyverno 返回允许。",
          info: "AdmissionReview 响应 · allowed: true",
          decoded: [sec("AdmissionReview · 响应", [["allowed", "true", true]])],
        }),
        ev({
          id: "si19", at: 120098, src: "validating admission", dst: "etcd", layer: "state", size: "1.5 KB", title: "带摘要保存", path: ["g.validate", "g.etcd"],
          says: "Deployment 已保存，镜像引用锁定到签名对应的内容。",
          info: "put /registry/deployments/default/web",
          res: { "web-deploy": { kind: "deployment", name: "Deployment web", sub: "1.6.0@sha256 · 3 个副本" } },
          decoded: [sec("保存的镜像引用", [["spec.template.spec.containers[0].image", `${IMAGE}:1.6.0@${DIGEST}`, true]])],
        }),
      ],
    },
    {
      title: "按摘要拉取",
      subtitle: "Node 拿到的是已经验证过的内容",
      body: "回到集群，滚动更新照常开始。Deployment Controller 创建新的 ReplicaSet，它创建的 Pod 也要经过相同的准入流程。镜像引用已经带有摘要，Kyverno 也缓存了验证结果，因此每次检查只需约一毫秒。随后 kubelet 按摘要拉取镜像，containerd 会核对下载内容和摘要。即使有人在验证结束一秒后就改动了标签，Node 拿到的仍是签过名的镜像。",
      facts: [
        ["新 ReplicaSet", "web-…c9f6 · 镜像按摘要指定"],
        ["每个 Pod", "再次验证 · 从缓存得到结果"],
        ["拉取", `按摘要 ${DIGEST} 拉取`],
        ["标签被改动时", "运行中和新建的 Pod 都不受影响"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2", "registry", "web-deploy", "web-rs", "web-rs2"],
      events: [
        ev({
          id: "si20", at: 121000, src: DEPLOY, dst: API, layer: "api", size: "2.6 KB", title: "新 ReplicaSet", path: ["kcm", "api"],
          says: "Deployment Controller 为更新后的模板创建一个 ReplicaSet。",
          info: "POST /apis/apps/v1/namespaces/default/replicasets",
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "期望 1 个 · 1.6.0@sha256", state: "creating" } },
          decoded: [sec("请求体 · ReplicaSet", [["image", `…/shop/web:1.6.0@${DIGEST}`, true], ["准入", "已检查，从缓存返回结果"]])],
        }),
        ev({
          id: "si21", at: 121400, src: RS, dst: API, layer: "api", size: "2.4 KB", title: "新 Pod", path: ["kcm", "api"],
          says: "ReplicaSet Controller 创建第一个 Pod，准入环节也要检查它。",
          info: "POST /api/v1/namespaces/default/pods",
          res: { "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "1 个 Pod · 1.6.0@sha256" } },
          decoded: [sec("准入检查", [["变更准入", "镜像已带摘要，无需修改"], ["验证准入", "命中缓存 · 允许", true], ["耗时", "在 Kyverno 中耗时约 1 ms"]])],
        }),
        ev({
          id: "si22", at: 122500, src: "containerd · node-2", dst: REG, layer: "net", size: "48 MB", title: "按摘要拉取", path: ["node2", "registry"],
          says: "node-2 直接按摘要向仓库请求镜像。",
          info: `GET /v2/shop/web/manifests/${DIGEST}`,
          pods: { node2: ["other", "v1", "v1", "starting"] },
          decoded: [
            sec("拉取", [["镜像引用", `${IMAGE}@${DIGEST}`, true], ["镜像标签", "留给人看，拉取镜像时忽略"]]),
            sec("containerd", [["镜像清单", "将 SHA-256 计算结果与摘要对比", true], ["镜像层", "逐层与各自的摘要对比"], ["摘要不符时", "镜像拉取失败"]]),
          ],
        }),
        ev({
          id: "si23", at: 140000, src: RS, dst: API, layer: "api", size: "2.4 KB", title: "滚动更新完成", path: ["kcm", "api"],
          says: "旧 Pod 逐个退出，新 Pod 依次接替，每个都通过相同的验证和拉取流程。",
          info: "deployment \"web\" successfully rolled out",
          pods: { node1: ["other", "v2"], node2: ["other", "v2", "v2"] },
          res: {
            "web-rs2": { kind: "replicaset", name: "ReplicaSet …c9f6", sub: "3/3 · 1.6.0@sha256" },
            "web-rs": { kind: "replicaset", name: "ReplicaSet …d8b4", sub: "0 个 Pod · v1.5.0" },
          },
          decoded: [sec("web", [["ReplicaSet …c9f6", "3 个 Pod，全都按摘要拉取", true], ["ReplicaSet …d8b4", "已缩容到 0"]])],
          note: "旧 ReplicaSet 仍使用 web:1.5.0 这样的标签。如果回滚，它新建的 Pod 同样要通过准入检查，Kyverno 会在此时为它们锁定摘要。",
        }),
      ],
    },
    {
      title: "标签被改动",
      subtitle: "伪造的镜像未能启动",
      body: "有人拿到了 CI 的仓库推送令牌，但签名私钥存放在别处，没有泄露。他们把另一个镜像推送为 1.6.0，标签就指向了新内容。同事没发现异常，仍按标签重新部署。Kyverno 把标签固定到新摘要，然后查找该摘要对应的签名，却一份也找不到。规则结果为 false，请求被拒绝。使用伪造镜像的配置没有写入集群，原来运行的 Pod 仍然使用已经锁定的摘要。",
      facts: [
        ["标签 1.6.0", `${DIGEST} → ${FORGED}`],
        ["对应签名", "没有"],
        ["kubectl 收到", "请求被拒绝 · 显示策略提示"],
        ["运行中的 Pod", "不受影响 · 仍按原摘要运行"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "node2", "ci", "registry", "sig-ivpol"],
      events: [
        ev({
          id: "si24", at: 400000, src: CI, dst: REG, layer: "drop", size: "51 MB", title: "标签被覆盖", path: ["ci", "registry"],
          says: "有人用泄露的推送令牌，把另一个镜像推成了 1.6.0。",
          info: `PUT /v2/shop/web/manifests/1.6.0 → ${FORGED}`,
          decoded: [
            sec("此时的镜像仓库", [["标签 1.6.0", `${FORGED}`, true], ["旧摘要", `${DIGEST}，仍然存在，签名仍然有效`], ["新摘要的签名", "无", true]]),
          ],
          note: "大多数仓库支持不可变标签，启用后这种覆盖会被拒绝。签名仍有价值，因为它还能拦住使用新标签推送的未授权镜像。",
        }),
        ev({
          id: "si25", at: 460000, src: "kubectl", dst: API, layer: "api", size: "0.3 KB", title: "按标签重新部署", path: ["you", "api"],
          says: "同事按操作手册用标签重新部署 web。",
          info: `kubectl set image deployment/web web=${IMAGE}:1.6.0`,
          decoded: [sec("请求", [["image", `${IMAGE}:1.6.0`], ["原本指向", "他们所熟悉的那个发行版"]])],
        }),
        ev({
          id: "si26", at: 460004, src: API, dst: KYV, layer: "control", size: "7.6 KB", title: "锁定到被替换的内容", path: ["api", "node1"],
          says: "变更 Webhook 按标签当前的指向写入摘要，这次得到的是伪造镜像的摘要。",
          info: "POST https://kyverno-svc.kyverno.svc:443/ivpol/mutate/signed-images",
          decoded: [sec("变更内容", [["镜像仓库返回", `1.6.0 → ${FORGED}`], ["image", `${IMAGE}:1.6.0@${FORGED}`, true], ["到目前为止", "此时尚未作出判定"]])],
        }),
        ev({
          id: "si27", at: 460010, src: KYV, dst: REG, layer: "drop", size: "0.2 KB", title: "没有签名", path: ["node1", "registry"],
          says: "验证 Webhook 根据新摘要查找签名，没有找到。",
          info: "GET /v2/shop/web/manifests/sha256-9b77…c310.sig → 404",
          decoded: [sec("响应", [["状态", "404 Not Found", true], ["错误码", "MANIFEST_UNKNOWN"], ["有效签名", "0"]])],
        }),
        ev({
          id: "si28", at: 460014, src: KYV, dst: API, layer: "drop", size: "0.3 KB", title: "allowed: false", path: ["node1", "api"],
          says: "规则结果为 false，策略要求 Deny。",
          info: "AdmissionReview 响应 · allowed: false",
          decoded: [sec("AdmissionReview · 响应", [["allowed", "false", true], ["status.message", "Policy signed-images failed: image is not signed by the release pipeline"]])],
        }),
        ev({
          id: "si29", at: 460016, src: API, dst: "kubectl", layer: "drop", size: "0.4 KB", title: "拒绝保存", path: ["api", "you"],
          says: "kubectl 打印策略的提示信息，没有对象被保存。",
          info: `admission webhook "${VAL}" denied the request`,
          decoded: [
            sec("HTTP/2 响应", [["状态", "400 Bad Request", true], ["etcd", "没有变化", true]]),
            sec("仍在运行的实例", [["web Pod", `3 · ${DIGEST}`], ["它们会拉取的镜像", "按摘要拉取，因此不会拉到被替换的镜像"]]),
          ],
          note: "即使用新标签推送未签名的镜像，比如从个人电脑推送 1.6.1-hotfix，结果也一样。没有受信任的签名私钥，就无法生成能通过这条策略的签名。",
        }),
      ],
    },
    {
      title: "无需长期保管私钥",
      subtitle: "无密钥签名信任的是身份",
      body: "长期保存的私钥也可能泄露。采用无密钥签名时，CI 只短暂持有一次性的私钥。CI 任务先从 GitHub 获取一枚令牌，说明当前运行的是哪个工作流。Sigstore 的证书颁发机构 Fulcio 验证令牌，签发一张有效期十分钟的证书。cosign 用新生成的密钥签名，把签名登记到 Rekor，随后丢弃私钥。策略现在信任的是指定身份。只有证书中写明了你的发布工作流，而且 Rekor 在证书有效期内记录了签名，验证才能通过。",
      facts: [
        ["CI 证明身份", "使用 GitHub 的 OIDC 令牌"],
        ["Fulcio 签发", "有效期 10 分钟的证书"],
        ["策略信任", "来自 GitHub 的 main 分支上的 release.yml"],
        ["需长期保管的密钥", "无"],
      ],
      view: "cluster",
      focus: ["you", "api", "node1", "ci", "registry", "sigstore", "sig-ivpol"],
      events: [
        ev({
          id: "si30", at: 600000, src: CI, dst: CI, layer: "control", size: "0.9 KB", title: "向 GitHub 请求令牌", path: ["ci", "ci"],
          says: "发布任务向 GitHub 请求一枚标明工作流身份的令牌。",
          info: "ACTIONS_ID_TOKEN_REQUEST_URL&audience=sigstore",
          decoded: [sec("OIDC 令牌 · 声明", [["iss", "https://token.actions.githubusercontent.com"], ["sub", "repo:shop/web:ref:refs/heads/main"], ["job_workflow_ref", "shop/web/.github/workflows/release.yml@refs/heads/main", true], ["aud", "sigstore"]])],
          note: "工作流的 permissions 中需要 id-token: write 才能发起申请。这枚令牌的有效期只有几分钟。",
        }),
        ev({
          id: "si31", at: 600400, src: "cosign", dst: SIGSTORE, layer: "net", size: "2.1 KB", title: "向 Fulcio 申请证书", path: ["ci", "sigstore"],
          says: "cosign 生成一对新密钥，把公钥和令牌一起发给 Fulcio。",
          info: "POST https://fulcio.sigstore.dev/api/v2/signingCert",
          decoded: [
            sec("Fulcio 的检查", [["令牌", "由 GitHub 的身份提供商签名"], ["身份证明", "用新密钥生成的签名"]]),
            sec("证书", [["证书主体", WORKFLOW, true], ["签发者扩展字段", "https://token.actions.githubusercontent.com"], ["有效期", "10 分钟", true]]),
          ],
        }),
        ev({
          id: "si32", at: 600900, src: "cosign", dst: SIGSTORE, layer: "net", size: "2.4 KB", title: "签名并登记", path: ["ci", "sigstore"],
          says: "cosign 为摘要签名，把签名和证书记入 Rekor，随后丢弃临时私钥。",
          info: "POST https://rekor.sigstore.dev/api/v1/log/entries",
          decoded: [sec("Rekor 记录", [["包含的内容", "签名和证书"], ["integratedTime", "在证书的 10 分钟有效期内", true], ["私钥", "已删除，未写入磁盘"]])],
        }),
        ev({
          id: "si33", at: 601200, src: "cosign", dst: REG, layer: "net", size: "3.6 KB", title: "签名和证书", path: ["ci", "registry"],
          says: "签名仍和镜像放在同一仓库，这次还附带证书。",
          info: `PUT /v2/shop/web/manifests/${SIG_TAG}`,
          decoded: [sec("签名清单", [["注解 dev.sigstore.cosign/certificate", "Fulcio 签发的证书", true], ["注解 dev.sigstore.cosign/bundle", "Rekor 回执"]])],
        }),
        ev({
          id: "si34", at: 660000, src: "kubectl", dst: API, layer: "api", size: "0.6 KB", title: "信任工作流", path: ["you", "api"],
          says: "你把策略里固定的公钥换成了指定的工作流身份。",
          info: "PATCH imagevalidatingpolicies/signed-images",
          res: { "sig-ivpol": { kind: "policy", name: "signed-images", sub: "Deny · 无密钥签名", state: "active" } },
          decoded: [sec("spec.attestors[0].cosign", [["公钥（key）", "已移除"], ["keyless.identities[0].subject", WORKFLOW, true], ["keyless.identities[0].issuer", "https://token.actions.githubusercontent.com", true]])],
          note: "应写明确切的工作流和分支。若主体条件匹配仓库里的任意工作流，拉取请求触发的任务也可能获得被策略认可的签名身份。",
        }),
        ev({
          id: "si35", at: 700000, src: KYV, dst: REG, layer: "net", size: "3.6 KB", title: "按身份验证", path: ["node1", "registry"],
          says: "下次部署时，Kyverno 会验证签名者的身份，无需固定信任某把长期公钥。",
          info: `GET /v2/shop/web/manifests/${SIG_TAG}`,
          decoded: [
            sec("验证签名", [["证书", "证书链可验证到 Fulcio 根证书"], ["主体和签发者", "符合策略", true], ["Rekor 记录的时间", "在证书的 10 分钟有效期内", true], ["签名", "使用证书中的公钥验证通过"]]),
            sec("结果", [["allowed", "true"]]),
          ],
        }),
      ],
    },
  ],
  timingNote: "时间标记表示先后顺序和大致耗时。验证一次需要多久，取决于镜像仓库的响应速度和 Kyverno 的缓存。",
  timing: [
    { value: "t1", label: "推送、签名、登记", layer: "net", start: 0, duration: 4600 },
    { value: "t2", label: "保存策略，注册 Webhook", layer: "control", start: 60000, duration: 200 },
    { value: "t3", label: "锁定摘要、验证、保存", layer: "control", start: 120000, duration: 98 },
    { value: "t4", label: "按摘要滚动更新", layer: "api", start: 121000, duration: 19000 },
    { value: "t5", label: "伪造的标签被拒", layer: "drop", start: 460000, duration: 16 },
    { value: "t6", label: "无密钥签名", layer: "net", start: 600000, duration: 1200 },
  ],
  summary: {
    title: "只运行经过验证的内容",
    body: "有推送权限的人可能改变标签的指向，摘要则与镜像内容一一对应。CI 中的 cosign 为摘要签名，把签名存入镜像仓库。Kyverno 在 API Server 的准入环节做两件事，先把标签锁定到摘要，再检查这个摘要是否有可信签名，验证失败就拒绝请求。保存的对象带着摘要，因此各 Node 拉取的都是通过验证的内容。使用无密钥签名时，还可以把信任条件具体到某个分支上的某个工作流。",
    facts: [
      ["签名", "CI 为摘要签名"],
      ["锁定", "变更准入时从标签解析出摘要"],
      ["验证", "验证准入时检查签名"],
      ["下一课", "租户的配额与默认值"],
    ],
  },
}
