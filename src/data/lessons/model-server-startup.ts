import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const SCHED = "kube-scheduler"
const KCM = "kube-controller-manager"
const KUBELET = "kubelet · node-2"
const CONTAINERD = "containerd · node-2"
const VLLM = "vllm"
const REGISTRY = "docker.io"
const HF = "huggingface.co"
const CACHE = "model-cache"
const GPU = "NVIDIA L4"
const POD = "llm-…-7xq2n"
const POD2 = "llm-…-b4kfp"
const MODEL = "meta-llama/Llama-3.1-8B-Instruct"

export const modelServerStartup: Lesson = {
  id: "model-server-startup",
  lang: "zh-CN",
  title: "启动模型服务",
  subtitle: "大镜像、慢加载与启动探针",
  category: "app",
  seo: {
    title: "为什么 Kubernetes 里的模型服务启动很慢",
    description: "一个 vLLM Pod 要先拉取 9 GB 镜像，再下载 16 GB 权重并加载到显存。看看存活探针为何让它反复重启，启动探针怎样给它留够时间。",
  },
  actors: ["you", "cp", "node1", "node2"],
  extras: ["gp.registry", "gp.hf", "gp.cache"],
  opens: { node2: "gpu" },
  pods: { node1: ["other", "v1", "v1"], node2: ["other", "v1", "other"] },
  lanes: {
    kubectl: "you",
    [API]: "control plane", [SCHED]: "control plane", [KCM]: "control plane",
    [KUBELET]: "kubelet", [CONTAINERD]: "containerd",
    [REGISTRY]: "registry",
    [VLLM]: "vLLM Pod",
    [HF]: "Hugging Face",
    [CACHE]: "model-cache",
    [GPU]: "GPU",
  },
  overview: {
    body: "模型服务也是普通的 Deployment，只是处理的数据量格外大。这里 vLLM 在 node-2 的 L4 显卡上运行 Llama 3.1 8B。镜像约 9 GB，模型权重另有 16 GB。两者都到齐后，才能把权重加载到 GPU 显存。整个过程需要几分钟。从 web 应用照搬过来的 livenessProbe（存活探针），会在服务还来不及响应时就触发重启。我们从首次启动开始，看看它为何反复失败，以及 startupProbe（启动探针）怎样解决问题。",
    facts: [
      ["服务", "vLLM · 在 :8000 提供兼容 OpenAI 的 API"],
      ["模型", "Llama 3.1 8B Instruct · BF16 · 16 GB"],
      ["GPU", "NVIDIA L4 · 24 GB · 位于 node-2"],
      ["首次启动", "拉镜像、下载和加载权重约需 7 分钟"],
    ],
  },
  steps: [
    {
      title: "部署配置",
      subtitle: "一张 GPU、一个缓存卷和一个探针",
      body: "你提交一个叫 llm 的 Deployment，用 vllm serve 运行 Llama 3.1 8B。和“Pod 如何申请 GPU”那一课一样，它申请 nvidia.com/gpu: 1，并容忍 node-2 的 GPU 污点。访问模型所需的 Hugging Face 令牌保存在 Secret 中。用于缓存权重的持久卷通过 PVC 挂到 /root/.cache/huggingface。更新策略选 Recreate，因为只有一张 GPU，旧 Pod 释放它后新 Pod 才能启动。此外还有一个从 web 应用复制来的存活探针，延迟 30 秒开始检查 /health，连续失败三次就重启。",
      facts: [
        ["镜像", "vllm/vllm-openai:latest"],
        ["参数", `--model ${MODEL} --max-model-len 16384`],
        ["更新策略", "Recreate · 只有一张 GPU"],
        ["存活探针", "GET /health :8000 · 延迟 30 秒 · 每 10 秒一次，连续 3 次失败"],
      ],
      view: "cluster",
      focus: ["you", "api", "sched", "node2"],
      events: [
        ev({
          id: "ms1", at: 0, src: "kubectl", dst: API, layer: "api", size: "2.6 KB", title: "提交 Deployment", path: ["you", "api"],
          says: "你创建 llm 这个 Deployment，配置 vLLM、一张 GPU、一个权重缓存卷和一个存活探针。",
          info: "POST /apis/apps/v1/namespaces/default/deployments  llm",
          decoded: [
            sec("容器", [["image", "vllm/vllm-openai:latest"], ["args", `--model ${MODEL} --max-model-len 16384`], ["ports", "8000 · 兼容 OpenAI 的 API"], ["环境变量 HF_TOKEN", "来自 Secret hf-token · 访问模型需要授权"]]),
            sec("资源与存储卷", [["资源限制", "nvidia.com/gpu: 1 · 内存 24Gi", true], ["/root/.cache/huggingface", "PVC model-cache · 50Gi"], ["/dev/shm", "emptyDir · medium 为 Memory"]]),
            sec("探针", [["livenessProbe", "GET /health :8000 · initialDelaySeconds 30 · periodSeconds 10 · failureThreshold 3", true], ["startupProbe", "无"]]),
          ],
        }),
        ev({
          id: "ms2", at: 400, src: SCHED, dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-2", path: ["sched", "api"],
          says: "只有 node-2 有 GPU，Scheduler 把 Pod 绑定到那里。",
          info: `POST …/pods/${POD}/binding · 目标 node-2`,
          pods: { node2: ["other", "v1", "other", "starting"] },
          decoded: [sec("过滤", [["node-1", "Insufficient nvidia.com/gpu"], ["node-2", "1 块 GPU 空闲 · 已容忍污点 ✓", true]])],
        }),
      ],
    },
    {
      title: "拉取大镜像",
      subtitle: "程序运行前先下载 9 GB",
      body: "在 node-2 上，kubelet 分配好 GPU，请 containerd 拉取镜像。node-2 从未运行过 vLLM，containerd 得下载所有镜像层，包括 CUDA 库、PyTorch 和 vLLM 本身，压缩后约 9 GB。按 60 MB/s 算，下载要两分半钟，解包再花一分钟。此时探针还没开始工作，因为容器尚未创建。如果 Node 已经有镜像缓存，这一步只需几秒，和“拉取镜像”那一课一样。",
      facts: [
        ["镜像", "压缩后约 9 GB · CUDA、PyTorch、vLLM"],
        ["下载", "60 MB/s 下约 150 秒"],
        ["解包", "约 60 秒"],
        ["下次启动", "node-2 已有镜像 · 只需几秒"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.containerd", "gp.registry"],
      events: [
        ev({
          id: "ms3", at: 600, src: KUBELET, dst: CONTAINERD, layer: "node", size: "0.4 KB", title: "拉取镜像", path: ["gp.kubelet", "gp.containerd"],
          says: "GPU 已分配。kubelet 请求 containerd 拉取 vLLM 镜像。",
          info: "ImageService/PullImage  vllm/vllm-openai:latest",
          decoded: [sec("拉取镜像 · PullImage", [["image", "docker.io/vllm/vllm-openai:latest"], ["在 node-2 上", "本地还没有任何镜像层", true]])],
        }),
        ev({
          id: "ms4", at: 1000, src: CONTAINERD, dst: REGISTRY, layer: "net", size: "9.3 GB", title: "下载各层", path: ["gp.containerd", "gp.registry"],
          says: "containerd 下载各个镜像层，总共约 9 GB。",
          info: "GET /v2/vllm/vllm-openai/blobs/sha256:… × 31",
          decoded: [sec("各层", [["数量", "31"], ["最大的一项", "CUDA 和 PyTorch 库 · 各有几 GB", true], ["合计", "压缩后约 9.3 GB"], ["速率", "≈ 60 MB/s"]])],
        }),
        ev({
          id: "ms5", at: 211000, src: CONTAINERD, dst: KUBELET, layer: "node", size: " - ", title: "拉取完成", path: ["gp.containerd", "gp.kubelet"],
          says: "3 分 30 秒后，镜像下载和解包完成。",
          info: "Successfully pulled image \"vllm/vllm-openai:latest\" in 3m30s",
          decoded: [sec("拉取", [["下载", "约 2 分 35 秒"], ["解包", "约 55 秒"], ["磁盘", "解包后约 20 GB", true]])],
          note: "GPU 镜像体积大，适合在 GPU Node 上预先拉取。可以用 DaemonSet 在各 Node 运行该镜像，也可以制作预装了它的 Node 系统镜像。",
        }),
      ],
    },
    {
      title: "还在加载就被终止",
      subtitle: "照搬 web 应用的存活探针",
      body: "vLLM 启动，开始从 Hugging Face 下载 16 GB 的权重。这个版本的 vLLM 要等模型加载完成后才启动 HTTP 服务。30 秒时，kubelet 的存活探针遇到连接被拒绝。接下来每隔 10 秒再试一次，又失败两次。连续三次失败，kubelet 终止容器并重启。新容器又开始漫长的加载，在相同的时刻再次被终止。几轮之后，Pod 显示 CrashLoopBackOff，重启之间的等待也越来越长。",
      facts: [
        ["探针", "GET /health → 连接被拒绝"],
        ["终止时间", "约第 50 秒 · 延迟 30 秒后首次失败，再失败 2 次"],
        ["实际需要", "约 4 分钟后才能响应 /health"],
        ["状态", "CrashLoopBackOff · 依次等待 10、20、40 秒……"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.llm", "gp.hf", "gp.cache"],
      events: [
        ev({
          id: "ms6", at: 212000, src: VLLM, dst: HF, layer: "net", size: "16 GB", title: "下载权重", path: ["gp.llm", "gp.hf"],
          says: "vLLM 启动，开始把模型权重下载到缓存目录。",
          info: `GET https://huggingface.co/${MODEL}/resolve/main/model-00001-of-00004.safetensors`,
          decoded: [sec("模型权重", [["文件", "model-00001…00004-of-00004.safetensors"], ["合计", "约 16 GB · 80 亿个参数 × 每个 2 字节", true], ["目标", "/root/.cache/huggingface · 挂载的 PVC"], ["HTTP 服务器", "尚未启动"]])],
        }),
        ev({
          id: "ms7", at: 242000, src: KUBELET, dst: VLLM, layer: "drop", size: " - ", title: "存活检查失败", path: ["gp.kubelet", "gp.llm"],
          says: "启动后 30 秒，存活探针发现还没有进程监听 8000 端口。",
          info: "GET http://10.244.2.31:8000/health → connect: connection refused",
          decoded: [sec("存活探测", [["时间", "30 s · initialDelaySeconds"], ["结果", "connection refused", true], ["失败次数", "连续失败 1 次，上限 3 次"], ["目前已下载的权重", "16 GB 中已下载约 3 GB"]])],
        }),
        ev({
          id: "ms8", at: 262000, src: KUBELET, dst: VLLM, layer: "drop", size: " - ", title: "被终止", path: ["gp.kubelet", "gp.llm"],
          says: "连续第三次检查失败，kubelet 停掉 vLLM 并重新启动容器。",
          info: "Liveness probe failed · Container vllm failed liveness probe, will be restarted",
          decoded: [sec("重启", [["失败次数", "连续失败 3 次，达到重启阈值", true], ["信号", "先发 SIGTERM，宽限期结束后再发 SIGKILL"], ["restartCount", "1"], ["权重", "下载了约 5 GB · 剩下的下次继续"]])],
        }),
        ev({
          id: "ms9", at: 560000, src: KUBELET, dst: API, layer: "drop", size: "1.1 KB", title: "反复重启", path: ["gp.kubelet", "gp.api"],
          says: "每次都在同一个地方失败。kubelet 每次重启前都会多等一会儿。",
          info: `Pod ${POD}  Waiting: CrashLoopBackOff · restartCount 4`,
          decoded: [sec("状态", [["原因", "CrashLoopBackOff", true], ["restartCount", "4"], ["退避等待", "10 秒 → 20 秒 → 40 秒 → 80 秒 · 最长 5 分钟"], ["Ready", "从未就绪"]])],
          note: "由于已经下载的部分文件保存在 PVC 对应的卷上，每次还能接着下载。如果没有这个卷，每次都得从头下载 16 GB，Pod 就永远到不了后面的阶段。",
        }),
      ],
    },
    {
      title: "启动探针",
      subtitle: "先给应用时间启动，再做其他检查",
      body: "解决办法是配置启动探针。只要启动探针还没有成功，kubelet 就不会执行这个容器的存活探针和就绪探针。这里每 10 秒检查一次 /health，失败阈值设为 60，给 vLLM 留出约 10 分钟的启动时间。一旦启动检查通过，存活探针就能按原来的严格标准接手。你更新 Deployment，Recreate 策略先删除反复崩溃的 Pod，释放 GPU。随后新 Pod 在已经缓存镜像的 node-2 上启动。",
      facts: [
        ["启动探针", "GET /health · 每 10 秒一次 · failureThreshold 60"],
        ["启动时间", "60 × 10 秒 = 10 分钟"],
        ["期间", "暂不执行存活和就绪探针"],
        ["成功之后", "存活探针照旧 · 每 5 秒检查一次就绪状态"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node2"],
      events: [
        ev({
          id: "ms10", at: 600000, src: "kubectl", dst: API, layer: "api", size: "0.5 KB", title: "添加启动探针", path: ["you", "api"],
          says: "你给 Deployment 加上启动探针和就绪探针。",
          info: "kubectl apply -f llm.yaml（新增 startupProbe 和 readinessProbe）",
          decoded: [sec("探针", [["startupProbe", "GET /health :8000 · periodSeconds 10 · failureThreshold 60", true], ["readinessProbe", "GET /health :8000 · periodSeconds 5"], ["livenessProbe", "配置不变 · 只在启动探测成功后运行"]])],
        }),
        ev({
          id: "ms11", at: 600300, src: KCM, dst: API, layer: "control", size: "0.4 KB", title: "重新创建", path: ["kcm", "api"],
          says: "Recreate 先把旧 ReplicaSet 缩到零，释放 GPU，再创建新 Pod。",
          info: `DELETE …/pods/${POD} · POST …/pods ${POD2}`,
          pods: { node2: ["other", "v1", "other", "starting"] },
          decoded: [sec("为什么用 Recreate", [["RollingUpdate", "会先启动新 Pod · 卡在 Pending，提示 Insufficient nvidia.com/gpu"], ["Recreate", "先移除旧 Pod，再创建新 Pod", true], ["代价", "重启期间没有 Pod 能提供服务"]])],
        }),
      ],
    },
    {
      title: "获取权重",
      subtitle: "从互联网下载，或从缓存读取",
      body: "node-2 已有镜像，新容器几秒内就启动了。vLLM 在 PVC 对应的卷中发现上次下载了一部分的权重，继续从 Hugging Face 下载剩下的内容。其间，启动探针每 10 秒失败一次，但不至于触发重启。缓存对下载阶段的影响最大。此后完整权重都保存在卷上，再启动时可以从磁盘读取这 16 GB，无需从互联网重新下载。",
      facts: [
        ["镜像", "node-2 已有缓存 · 2 秒内启动"],
        ["这次启动", "还要从 Hugging Face 下载约 9 GB"],
        ["以后启动", "从 PVC 对应的卷读取 16 GB"],
        ["启动探针", "暂时失败 · 允许尝试 60 次"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.llm", "gp.hf", "gp.cache"],
      events: [
        ev({
          id: "ms12", at: 603000, src: VLLM, dst: HF, layer: "net", size: "9 GB", title: "继续下载", path: ["gp.llm", "gp.hf"],
          says: "vLLM 从上次中断的位置继续下载。",
          info: "GET …/model-00002-of-00004.safetensors  Range: bytes=…",
          decoded: [sec("下载", [["PVC 上已有的内容", "之前几次尝试已下载约 7 GB"], ["剩余", "约 9 GB · 按 100 MB/s 约需 90 秒", true]])],
        }),
        ev({
          id: "ms13", at: 633000, src: KUBELET, dst: VLLM, layer: "control", size: " - ", title: "启动探针暂未通过", path: ["gp.kubelet", "gp.llm"],
          says: "启动检查如预期失败了。这次允许连续尝试 60 次。",
          info: "GET /health → connection refused · 启动探测失败 3 次，上限 60 次",
          decoded: [sec("启动探针", [["结果", "connection refused"], ["失败次数", "已失败 3 次，上限 60 次", true], ["存活探测与就绪探测", "尚未开始运行"]])],
        }),
        ev({
          id: "ms14", at: 693000, src: VLLM, dst: CACHE, layer: "state", size: "16 GB", title: "缓存完整", path: ["gp.llm", "gp.cache"],
          says: "四个文件都已保存在持久卷上，后续启动可以跳过联网下载。",
          info: "/root/.cache/huggingface/hub/models--meta-llama--Llama-3.1-8B-Instruct/",
          decoded: [sec("缓存", [["文件", "4 个 safetensors 文件、配置和分词器"], ["大小", "≈ 16 GB", true], ["后续启动", "从磁盘读取 · 按 500 MB/s 约需 30 秒"]])],
        }),
      ],
    },
    {
      title: "加载到显存",
      subtitle: "权重、KV 缓存和 CUDA 图",
      body: "vLLM 把 16 GB 的权重加载到 L4 的显存中。随后它测量剩余空间，将大部分预留给 KV 缓存，用来保存各个进行中请求的注意力计算所需的键和值。--gpu-memory-utilization 参数指定 vLLM 总共可以使用多少比例的显存。接着它为常见批大小捕获 CUDA 图，让后续计算启动得更快。直到这些工作结束，HTTP 服务才启动。下一次启动探针收到 200，随后就绪检查通过，Pod 加入 Service 的可用端点。",
      facts: [
        ["权重", "16 GB 进入显存 · 约 25 秒"],
        ["KV 缓存", "占剩余空间的大部分 · 约 5 GB"],
        ["CUDA 图", "启动时捕获 · --enforce-eager 可跳过"],
        ["就绪时间", "本次 Pod 启动后约 3 分钟"],
      ],
      view: "gpu",
      focus: ["gp.kubelet", "gp.llm", "gp.gpu", "gp.api"],
      events: [
        ev({
          id: "ms15", at: 718000, src: VLLM, dst: GPU, layer: "node", size: "16 GB", title: "加载权重", path: ["gp.llm", "gp.gpu"],
          says: "vLLM 从持久卷读取权重，复制到 GPU 显存中。",
          info: "加载权重耗时 24.8 秒 · 模型权重 15.0 GiB",
          decoded: [sec("显存", [["显卡", "24 GB"], ["权重", "15.0 GiB", true], ["剩余", "约 7 GiB · 用于 KV 缓存、激活值和计算图"]])],
        }),
        ev({
          id: "ms16", at: 735000, src: VLLM, dst: GPU, layer: "node", size: " - ", title: "KV 缓存和 CUDA 图", path: ["gp.llm", "gp.gpu"],
          says: "它用剩余显存预留 KV 缓存，再捕获 CUDA 图。",
          info: "KV 缓存约可容纳 40,000 个 token · 正在捕获 CUDA 图",
          decoded: [
            sec("键值缓存（KV cache）", [["每个 token", "128 KiB · 32 层 × 8 个 KV 头 × 128 × 2（K 和 V）× 2 字节"], ["缓存容量", "约 40,000 个 token", true], ["--max-model-len 16384", "≤ 40,000 · 可以容纳"]]),
            sec("未指定 --max-model-len 时", [["default", "131,072 · Llama 3.1 的完整上下文长度"], ["vLLM", "拒绝启动 · 最大序列长度超过 KV 缓存能容纳的上限"]]),
          ],
          note: "--gpu-memory-utilization 限制的是 vLLM 可以使用的总显存比例，权重也算在内。降低它能给 GPU 上其他工作留出空间，代价是 KV 缓存更小。",
        }),
        ev({
          id: "ms17", at: 783000, src: KUBELET, dst: VLLM, layer: "control", size: "0.1 KB", title: "200 OK", path: ["gp.kubelet", "gp.llm"],
          says: "HTTP 服务已经启动，启动探针收到 200，就绪探针开始工作。",
          info: "GET /health → 200 · 启动探测成功",
          decoded: [sec("探针", [["启动探测", "第 18 次探测成功，最多允许失败 60 次", true], ["就绪探测", "开始运行 · 每 5 秒一次"], ["存活探测", "开始运行 · 延迟 30 秒，间隔 10 秒，失败阈值 3 次"]])],
        }),
        ev({
          id: "ms18", at: 788000, src: KUBELET, dst: API, layer: "api", size: "1.3 KB", title: "就绪", path: ["gp.kubelet", "gp.api"],
          says: "就绪检查通过。Pod 进入 Ready 状态，Service 开始给它分配请求。",
          info: `PATCH …/pods/${POD2}/status  Ready=True`,
          pods: { node2: ["other", "v1", "other", "v2"] },
          decoded: [sec("状态", [["Ready", "True", true], ["EndpointSlice", "已将 10.244.2.33:8000 加入 llm 的端点"], ["这个 Pod", "从容器启动算起约 3 分钟 · 部分权重已缓存"]])],
        }),
      ],
    },
    {
      title: "时间花在哪里",
      subtitle: "每种优化能省下什么",
      body: "算一算全新 GPU Node 上的冷启动时间。如果还得靠 Cluster Autoscaler 新建 Node，像“Node 如何加入集群”那一课一样，先要一分钟以上。接着拉镜像三分半钟，下载权重接近三分钟，加载和准备又要约一分钟。不同阶段有不同的优化办法。可以在 GPU Node 预拉镜像，把权重保存在卷里或集群附近的对象存储里，也可以保持一个副本随时可用。像 KEDA 那一课那样把模型服务缩到零，空闲期后的第一个请求就得等完剩下的冷启动过程。",
      facts: [
        ["新 Node", "需要新建时约 1 至 2 分钟"],
        ["镜像", "3 分 30 秒 · 预拉后只需几秒"],
        ["权重", "联网下载约 3 分钟 · 从持久卷读取约 30 秒"],
        ["加载", "约 1 分钟 · 权重、KV 缓存、CUDA 图"],
      ],
      view: "gpu",
      focus: ["gp.containerd", "gp.registry", "gp.llm", "gp.hf", "gp.cache", "gp.gpu"],
      events: [
        ev({
          id: "ms19", at: 4000000, src: VLLM, dst: CACHE, layer: "state", size: "16 GB", title: "有缓存的重启", path: ["gp.llm", "gp.cache"],
          says: "一小时后 Pod 重启。node-2 已有镜像，也能读到缓存的权重，约一分半钟就绪。",
          info: "本地已有镜像 · 权重从 /root/.cache/huggingface 读取",
          decoded: [
            sec("首次冷启动", [["拉取镜像", "3 分 30 秒"], ["下载权重", "约 3 分钟"], ["加载与准备", "约 1 分钟"], ["合计", "约 7 分 30 秒", true]]),
            sec("这次热启动", [["拉取镜像", "0 · node-2 上已有镜像"], ["读取权重", "从 PVC 读取约 30 秒"], ["加载与准备", "约 1 分钟"], ["合计", "约 1 分 30 秒", true]]),
          ],
          note: "启动探针的 10 分钟是按这个 Node 上最慢的情况选的。留得太少，可能再次陷入崩溃循环。留得太多，真正卡死的服务要等更久才会被发现。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "调度", layer: "control", start: 0, duration: 400 },
    { value: "t2", label: "拉取镜像", layer: "net", start: 600, duration: 210400 },
    { value: "t3", label: "反复被存活探针终止", layer: "drop", start: 212000, duration: 388000 },
    { value: "t4", label: "下载权重", layer: "net", start: 603000, duration: 90000 },
    { value: "t5", label: "加载、准备 KV 缓存和 CUDA 图", layer: "node", start: 693000, duration: 90000 },
    { value: "t6", label: "就绪", layer: "api", start: 783000, duration: 5000 },
  ],
  timingNote: "时间来自一次示例运行。镜像和权重的下载时间取决于带宽，加载时间则与模型、GPU 和 vLLM 版本有关。",
  summary: {
    title: "启动慢也可能在正常工作",
    body: "模型服务先要拉取大镜像，再下载体积更大的权重，把权重加载到 GPU 显存中，之后才能提供 HTTP 服务。只看存活探针无法分辨应用是还在加载还是已经卡死，因此可能把正在正常推进的服务终止。启动探针给启动过程单独留出时间，在成功前暂停其他探针。还可以通过预拉镜像、缓存权重和保留一个常驻副本，分别缩短各个阶段的等待。",
    facts: [
      ["常见问题", "启动需要 4 分钟，存活探针提前介入 → CrashLoopBackOff"],
      ["解决办法", "startupProbe · failureThreshold × periodSeconds"],
      ["加快启动", "预拉镜像 · 缓存权重 · 常驻一个副本"],
      ["下一课", "ConfigMap 与 Secret"],
    ],
  },
}
