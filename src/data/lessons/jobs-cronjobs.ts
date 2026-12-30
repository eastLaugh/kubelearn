import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const JC = "job ctrl"
const CC = "cronjob ctrl"
const K1 = "kubelet · node-1"
const C1 = "containerd · node-1"
const POD = "report-5xk2p"
const FPOD = "nightly-report-29921940-5xk2p"

export const jobsCronjobs: Lesson = {
  id: "jobs-cronjobs",
  lang: "zh-CN",
  title: "Job 与 CronJob",
  subtitle: "任务完成后就退出",
  category: "app",
  seo: {
    title: "Kubernetes 的 Job 与 CronJob",
    description: "看看 Kubernetes 如何运行完成后就退出的 Pod，Job 如何统计成功次数、按 backoffLimit 重试，以及 CronJob 如何定时创建 Job。",
  },
  actors: ["you", "cp", "node1", "backup-job", "nightly-job", "backup-cj"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: {
    [JC]: "controllers",
    [CC]: "controllers",
    "ttl ctrl": "controllers",
    [K1]: "node-1",
    [C1]: "node-1",
    [POD]: "Pod",
    [FPOD]: "Pod",
  },
  overview: {
    body: "有些 Pod 的任务就是运行一次，然后退出。前面的大部分例子都希望 Pod 持续运行，而 Job 把退出码 0 看作成功。报表查询写错时，Controller 会按逐次翻倍的间隔重试，直到达到 backoffLimit 规定的上限。把 Job 模板放进 CronJob，Controller 还可以按计划定时创建新的 Job。",
    facts: [
      ["Job", "report · completions 1 · parallelism 1"],
      ["重试", "backoffLimit 5 · restartPolicy Never"],
      ["计划", "0 3 * * * · UTC · concurrencyPolicy Forbid"],
      ["清理", "限制历史数量 · ttlSecondsAfterFinished 3600"],
    ],
  },
  steps: [
    {
      title: "怎样才算成功",
      subtitle: "一个本来就该退出的 Pod",
      body: "Deployment 管理的应用容器退出后通常会被重新启动，而 Job 的 Pod 以退出码 0 结束，就算完成了一次任务。看这里的规约。completions 为 1 表示成功一次就够了，parallelism 为 1 表示一次只运行一个 Pod，backoffLimit 为 5 表示首次尝试后最多再重试五次。关键是 restartPolicy 设为 Never，这样容器失败后，kubelet 不会在原 Pod 里重启它。重试由 Job Controller 负责并计数。activeDeadlineSeconds 为 600，限制了整个任务的运行时长。",
      facts: [
        ["完成次数", "1 · parallelism 1"],
        ["重试上限", "重试 5 次 · 总共尝试 6 次"],
        ["重启策略", "Never · 由 Job Controller 负责重试"],
        ["时间限制", "activeDeadlineSeconds 600 · TTL 3600"],
      ],
      view: "cluster",
      focus: ["you", "api", "backup-job"],
      events: [
        ev({
          id: "jb1", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.7 KB", title: "提交 Job", path: ["you", "api"],
          says: "kubectl 提交 Job。一次运行一个 Pod，成功一次即可，最多重试五次。",
          info: "POST /apis/batch/v1/namespaces/default/jobs",
          res: { "backup-job": { kind: "job", name: "Job report", sub: "完成 1/1 · 最多重试 5 次", state: "creating" } },
          decoded: [
            sec("HTTP/2 请求", [["请求方法", "POST"], ["路径", "/apis/batch/v1/namespaces/default/jobs"]]),
            sec("请求体 · Job", [["metadata.name", "\"report\""], ["spec.completions", "1"], ["spec.parallelism", "1"], ["spec.backoffLimit", "5"], ["…template.spec.restartPolicy", "Never", true], ["activeDeadlineSeconds", "600"], ["ttlSecondsAfterFinished", "3600"]]),
          ],
        }),
        ev({
          id: "jb2", at: 6, src: API, dst: JC, layer: "control", size: "0.8 KB", title: "收到变更", path: ["api", "backup-job"],
          says: "Job Controller 发现新任务，需要成功一次，目前还没有成功记录。",
          info: "WATCH ADDED Job default/report",
          decoded: [sec("Job Controller", [["期望数量", "成功 1 次"], ["active", "0"], ["下一步", "创建 1 个 Pod"]])],
        }),
        ev({
          id: "jb3", at: 24, src: JC, dst: API, layer: "api", size: "1.9 KB", title: "创建 Pod", path: ["backup-job", "node1"],
          says: "Controller 只创建一个 Pod，无需让它一直运行下去。",
          info: "POST /api/v1/namespaces/default/pods  report-5xk2p",
          res: { "backup-job": { kind: "job", name: "Job report", sub: "1 个 Pod 运行中 · 0 个完成" } },
          decoded: [sec("请求体 · Pod", [["metadata.name", POD], ["restartPolicy", "Never（从模板复制）"], ["status.phase", "Pending"]])],
        }),
      ],
    },
    {
      title: "运行一次",
      subtitle: "42 秒后以退出码 0 结束",
      body: "进入 node-1。Job 的 Pod 也是普通 Pod，kubelet 照常启动容器。报表程序执行 SQL，运行 42 秒后以退出码 0 结束。kubelet 检查 restartPolicy，看到 Never，于是只上报结果，不再重启。容器处于已结束状态，日志仍然可以读取。",
      facts: [
        ["Pod", "report-5xk2p · node-1"],
        ["运行时长", "42 秒"],
        ["退出码", "0"],
        ["kubelet 是否重启", "不重启 · 策略为 Never"],
      ],
      view: "node1",
      focus: ["n1.api", "n1.kubelet", "n1.containerd", "n1.podA"],
      pods: { node1: ["other", "v1", "starting"] },
      events: [
        ev({
          id: "jb4", at: 560, src: API, dst: K1, layer: "control", size: "1.9 KB", title: "kubelet 发现 Pod", path: ["n1.api", "n1.kubelet"],
          says: "node-1 上的 kubelet 看到 Pod 已分配给自己。",
          info: "WATCH ADDED Pod report-5xk2p (nodeName node-1)",
          decoded: [sec("watch 事件流", [["type", "ADDED"], ["restartPolicy", "Never · 退出后 kubelet 不会重启容器"]])],
        }),
        ev({
          id: "jb5", at: 700, src: K1, dst: C1, layer: "node", size: "1.0 KB", title: "开始生成报表", path: ["n1.kubelet", "n1.containerd"],
          says: "containerd 启动容器。接下来的 42 秒里，它和普通 Pod 一样运行。",
          info: "CreateContainer report · psql -f nightly.sql",
          decoded: [sec("gRPC · runtime.v1.RuntimeService", [["请求方法", "CreateContainer"], ["image", "registry.example.com/shop/report:2.3.1"], ["运行时长", "42 s"]])],
        }),
        ev({
          id: "jb6", at: 42700, src: C1, dst: POD, layer: "node", size: "0.1 KB", title: "退出码 0", path: ["n1.containerd", "n1.podA"],
          says: "报表生成完毕，进程以退出码 0 结束，任务成功。",
          info: "report 在 42 秒后退出，退出码为 0",
          decoded: [sec("容器状态", [["状态", "running → terminated", true], ["exitCode", "0", true], ["原因", "Completed"]])],
          pods: { node1: ["other", "v1", "v2"] },
        }),
        ev({
          id: "jb7", at: 42900, src: K1, dst: API, layer: "api", size: "0.5 KB", title: "Pod 进入 Succeeded", path: ["n1.kubelet", "n1.api"],
          says: "kubelet 上报 Pod 已成功完成，不会再重启容器。",
          info: "PATCH …/pods/report-5xk2p/status  phase=Succeeded",
          decoded: [sec("状态补丁", [["status.phase", "Running → Succeeded", true], ["重启次数", "0 · Never 策略生效"]])],
          note: "如果使用 OnFailure，失败时 kubelet 会在原 Pod 内重启容器，restartCount 增加，Pod 名称不变。这里使用 Never，每次重试都交给 Job Controller。",
        }),
      ],
    },
    {
      title: "Job 完成",
      subtitle: "记录一次成功",
      body: "Job Controller 监听 Pod 对象，看到 Succeeded 后更新 Job 状态。要求成功一次，实际成功一次，条件变为 Complete。这时距任务开始已过去 43.3 秒。Job 和已经结束的 Pod 都会保留，便于核对执行结果和读取日志。一小时后才由 TTL Controller 清理。",
      facts: [
        ["成功次数", "1 / 1"],
        ["状态条件", "Complete=True"],
        ["总耗时", "43.3 秒"],
        ["Pod 对象", "保留 · 仍可使用 kubectl logs"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "backup-job"],
      events: [
        ev({
          id: "jb8", at: 43100, src: API, dst: JC, layer: "control", size: "0.5 KB", title: "获知执行成功", path: ["api", "backup-job"],
          says: "Job Controller 收到 Pod 成功完成的消息。",
          info: "WATCH MODIFIED Pod report-5xk2p  phase=Succeeded",
          decoded: [sec("watch 事件流", [["type", "MODIFIED"], ["phase", "Succeeded"], ["计为", "完成 1 次"]])],
        }),
        ev({
          id: "jb9", at: 43300, src: JC, dst: API, layer: "api", size: "0.4 KB", title: "标为 Complete", path: ["kcm", "backup-job"],
          says: "需要成功一次，现在已经达到。Controller 把 Job 标为 Complete。",
          info: "PATCH …/jobs/report/status  Complete",
          res: { "backup-job": { kind: "job", name: "Job report", sub: "Complete · 43.3 秒 · 保留 Pod" } },
          decoded: [sec("Job 状态", [["status.succeeded", "1", true], ["conditions[]", "type Complete · status True", true], ["startTime 到 completionTime", "0.7 s → 43.3 s"]])],
          note: "保留已结束的 Pod 便于事后追查和查看日志。ttlSecondsAfterFinished 设为 3600，一小时后就会删除 Job 和 Pod。",
        }),
      ],
    },
    {
      title: "任务失败时",
      subtitle: "延长重试间隔，最终停止尝试",
      body: "三周后，凌晨 03:00 的一次任务带上了写错的 SQL，Pod 运行 3 秒就以退出码 1 失败。因为 restartPolicy 为 Never，kubelet 让这个 Pod 保持 Failed，Job Controller 等待 10 秒后另建一个全新的 Pod。每次失败后，间隔依次翻倍，分别是 10、20、40、80、160 秒。第六次失败时，失败次数超过 backoffLimit，Job 本身被标为 Failed。此时还没到 600 秒的总时限。",
      facts: [
        ["首次失败", "3 秒后以退出码 1 结束"],
        ["退避间隔", "10、20、40、80、160 秒 · 逐次翻倍"],
        ["尝试次数", "共 6 次 · 失败 6 次 > backoffLimit 5"],
        ["Job", "Failed · 原因为 BackoffLimitExceeded"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "backup-job", "nightly-job", "node1"],
      events: [
        ev({
          id: "jb10", at: 60000, src: CC, dst: API, layer: "api", size: "0.7 KB", title: "夜间任务", path: ["kcm", "nightly-job"],
          says: "系统为 03:00 的执行计划新建了一个 Job，这次查询里有错误。",
          info: "POST …/jobs  nightly-report-29921940",
          res: { "nightly-job": { kind: "job", name: "Job nightly-report", sub: "由 CronJob 创建 · SQL 有误", state: "creating" } },
          decoded: [sec("请求体 · Job", [["metadata.name", "nightly-report-29921940（后缀是计划执行时刻距 Unix 纪元的分钟数）", true], ["创建方", "CronJob nightly-report"], ["配置是否相同", "completions 1 · backoffLimit 5 · Never"]])],
        }),
        ev({
          id: "jb11", at: 63000, src: C1, dst: FPOD, layer: "node", size: "0.1 KB", title: "退出码 1", path: ["node1", "node1"],
          says: "错误的 SQL 让 Pod 在三秒后失败。",
          info: "nightly-report-29921940-5xk2p 在 3 秒后退出，退出码为 1",
          decoded: [sec("容器状态", [["exitCode", "1", true], ["原因", "Error"], ["标准错误输出", "psql: ERROR: syntax error at or near \"FORM\""]])],
        }),
        ev({
          id: "jb12", at: 63100, src: K1, dst: API, layer: "api", size: "0.5 KB", title: "失败后不在原地重启", path: ["node1", "nightly-job"],
          says: "Pod 保持 Failed。Never 策略禁止在原 Pod 内重启容器。",
          info: "PATCH …/pods/nightly-report-29921940-5xk2p/status  phase=Failed",
          res: { "nightly-job": { kind: "job", name: "Job nightly-report", sub: "第 1 次 · 退出码 1" } },
          decoded: [sec("状态补丁", [["status.phase", "Failed", true], ["restartCount", "0 · 由 Job 负责重试，kubelet 不重启容器"], ["计数器", "status.failed = 1"]])],
        }),
        ev({
          id: "jb13", at: 73000, src: JC, dst: API, layer: "api", size: "1.9 KB", title: "重试时新建 Pod", path: ["nightly-job", "node1"],
          says: "10 秒后，Job Controller 创建一个全新的 Pod，进行第二次尝试。",
          info: "POST …/pods  nightly-report-29921940-w9tnc",
          res: { "nightly-job": { kind: "job", name: "Job nightly-report", sub: "第 2 次 · 等待 10 秒后" } },
          decoded: [sec("退避等待", [["等待时间", "10 秒 · 每次失败翻倍，依次为 10、20、40、80、160 秒", true], ["失败", "1 ≤ backoffLimit 5"], ["新 Pod", "名称会变 · 计数保存在 Job 上"]])],
          pods: { node1: ["other", "v1", "starting"] },
        }),
        ev({
          id: "jb14", at: 388000, src: JC, dst: API, layer: "control", size: "7.4 KB", title: "第 3 到第 6 次尝试", path: ["nightly-job", "node1"],
          says: "第 3 至 6 次也都以退出码 1 结束，重试间隔逐次翻倍。",
          info: "又创建 4 个 Pod · 退出码均为 1 · 退避 40、80、160 秒",
          res: { "nightly-job": { kind: "job", name: "Job nightly-report", sub: "第 3–6 次 · 等待时间翻倍" } },
          decoded: [sec("各次尝试的结果", [["第 3 次尝试 · +39 秒", "退出码 1"], ["第 4 次尝试 · +82 秒", "退出码 1"], ["第 5 次尝试 · +165 秒", "退出码 1"], ["第 6 次尝试 · +328 秒", "退出码 1 · failed = 6", true]])],
          pods: { node1: ["other", "v1", "v2"] },
          note: "间隔翻倍和探针那一课类似。那里的 kubelet 在同一个 Pod 中反复重启容器，这里的 Job Controller 每次尝试都会创建新 Pod。",
        }),
        ev({
          id: "jb15", at: 389000, src: JC, dst: API, layer: "api", size: "0.4 KB", title: "Job 失败", path: ["kcm", "nightly-job"],
          says: "失败六次，超过 backoffLimit 设定的 5 次重试上限，Job 被标为 Failed。",
          info: "PATCH …/jobs/nightly-report-29921940/status  Failed",
          res: { "nightly-job": { kind: "job", name: "Job nightly-report", sub: "Failed · BackoffLimitExceeded" } },
          decoded: [sec("Job 状态", [["status.failed", "6", true], ["conditions[]", "type Failed · status True", true], ["原因", "BackoffLimitExceeded", true], ["activeDeadlineSeconds", "600 · 尚未达到，328 秒 < 600 秒"]])],
        }),
      ],
    },
    {
      title: "定时执行",
      subtitle: "CronJob 按计划创建 Job",
      body: "03:00 的 Job 从哪来？CronJob Controller 根据 schedule 中的 0 3 * * * 计算下一次执行时间，本例是每天 UTC 03:00，也可以通过 timeZone 指定时区。等时间一到，它就按模板创建一个 Job，名称带上计划执行时间距 Unix 纪元的分钟数。concurrencyPolicy 为 Forbid 时，若上一个 Job 仍在运行，就跳过这次并发执行。Replace 会删除旧任务再启动新任务，Allow 则允许两次任务同时运行。如果故障导致错过计划时间，startingDeadlineSeconds 决定最晚还能补跑到什么时候。",
      facts: [
        ["计划", "0 3 * * * · 本例用 UTC，可指定 timeZone"],
        ["Job 名称", "nightly-report-29921940 …"],
        ["并发策略", "Forbid · 上次还在运行就跳过"],
        ["其他选项", "Replace · Allow · startingDeadlineSeconds"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "backup-cj", "nightly-job"],
      events: [
        ev({
          id: "jb16", at: 390100, src: CC, dst: CC, layer: "control", size: " - ", title: "计划时间到", path: ["kcm", "backup-cj"],
          says: "到达计算出的下一次执行时间，Controller 开始处理。",
          info: "03:00 匹配 0 3 * * *",
          res: { "backup-cj": { kind: "cronjob", name: "CronJob nightly-report", sub: "0 3 * * * · Forbid", state: "creating" } },
          decoded: [sec("CronJob Controller", [["唤醒时间", "计算出下次执行时间，到点唤醒，无需轮询"], ["schedule", "0 3 * * * · 每天 03:00"], ["timeZone", "未设置 → UTC（从 1.27 起支持该字段）"], ["startingDeadlineSeconds", "未设置 · 设置后可跳过停机期间错过且已过期的任务"]])],
        }),
        ev({
          id: "jb17", at: 390200, src: CC, dst: API, layer: "api", size: "0.7 KB", title: "按计划创建一个 Job", path: ["backup-cj", "api"],
          says: "Controller 根据同一份模板为本次执行创建独立的 Job。",
          info: "POST …/jobs  nightly-report-29923380",
          res: { "backup-cj": { kind: "cronjob", name: "CronJob nightly-report", sub: "每到计划时间创建一个 Job" } },
          decoded: [sec("请求体 · Job", [["metadata.name", "nightly-report-29923380", true], ["模板", "完全相同 · completions 1 · backoffLimit 5 · Never"], ["ownerReferences", "CronJob/nightly-report"]])],
        }),
        ev({
          id: "jb18", at: 391000, src: CC, dst: CC, layer: "control", size: "0.3 KB", title: "Forbid 避免重叠", path: ["backup-cj", "backup-cj"],
          says: "下一次执行时间到了，如果上一次任务仍在运行，Forbid 会跳过这次并发执行。",
          info: "到了下一次计划时间 · 上一个 Job 仍在运行 → 跳过（JobAlreadyActive）",
          res: { "backup-cj": { kind: "cronjob", name: "CronJob nightly-report", sub: "0 3 * * * · Forbid" } },
          decoded: [sec("并发策略", [["情况", "到下一次计划时间时，上一个 Job 仍在运行"], ["Forbid", "跳过本次执行，避免重叠", true], ["Replace", "删除旧 Job，启动新 Job"], ["Allow", "两个同时运行"], ["本例中", "activeDeadlineSeconds 为 600，每次执行都会在下一个 03:00 之前很久就结束"]])],
        }),
      ],
    },
    {
      title: "清理任务",
      subtitle: "限制历史数量，设置保留时长",
      body: "每天一个 Job，一年就是 365 个对象，需要定期清理。CronJob Controller 按照 successfulJobsHistoryLimit 3 和 failedJobsHistoryLimit 1，保留最近三次成功和一次失败记录，删除更早的 Job。删除 Job 还会级联删除它的 Pod。也可以在 Job 上设置 ttlSecondsAfterFinished。第一次任务设为 3600，所以完成一小时后，TTL Controller 会把 Job 和 Pod 一起删除。还要注意，这个时长是从任务结束后算的。如果没配 activeDeadlineSeconds，一个卡住的 Job 可能一直运行下去。",
      facts: [
        ["保留历史", "3 次成功 · 1 次失败"],
        ["级联删除", "删除 Job 时一并删除它的 Pod"],
        ["TTL", "完成后保留 3600 秒"],
        ["没有运行时限", "卡住的 Job 可能永远不结束"],
      ],
      view: "cluster",
      focus: ["api", "kcm", "backup-cj", "backup-job", "nightly-job"],
      events: [
        ev({
          id: "jb19", at: 392000, src: CC, dst: API, layer: "api", size: "0.2 KB", title: "清理历史", path: ["backup-cj", "api"],
          says: "成功记录超过了 3 条，CronJob Controller 删除最早的一条。",
          info: "DELETE …/jobs/nightly-report-29916180",
          decoded: [sec("历史记录", [["successfulJobs", "4 > successfulJobsHistoryLimit 3"], ["已删除的对象", "nightly-report-29916180 及其 Pod（级联删除）", true], ["failedJobsHistoryLimit", "1"]])],
        }),
        ev({
          id: "jb20", at: 3643300, src: "ttl ctrl", dst: API, layer: "api", size: "0.2 KB", title: "TTL 到期", path: ["kcm", "backup-job"],
          says: "第一个 Job 完成已满一小时，保留期到期，它和自己的 Pod 一起被删除。",
          info: "DELETE …/jobs/report  ttlSecondsAfterFinished=3600",
          res: { "backup-job": null },
          decoded: [sec("完成后的保留时间（TTL）", [["完成时间", "43.3 s"], ["删除时间", "43.3 s + 3600 s", true], ["一同删除的对象", "Pod report-5xk2p 和它的日志"]])],
          pods: { node1: ["other", "v1"] },
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "提交 → 创建 Pod", layer: "api", start: 0, duration: 24 },
    { value: "t2", label: "生成报表 · 42 秒", layer: "node", start: 700, duration: 42000 },
    { value: "t3", label: "退出 → Complete", layer: "api", start: 42700, duration: 700 },
    { value: "t4", label: "尝试 6 次 · 间隔翻倍", layer: "control", start: 63000, duration: 326000 },
    { value: "t5", label: "定时创建 Job", layer: "control", start: 390100, duration: 900 },
    { value: "t6", label: "清理历史与到期任务", layer: "api", start: 392000, duration: 3251300 },
  ],
  summary: {
    title: "任务完成就退出",
    body: "Job 的 Pod 完成工作后就应该结束，Controller 关心的是成功了几次。失败时，本例中的 Controller 按不断翻倍的间隔创建新 Pod 重试，直到超过 backoffLimit。CronJob 在此基础上增加了定时执行的能力，每到计划时间就按模板创建一个新 Job，再用历史数量限制避免旧记录越积越多。",
    facts: [
      ["成功", "退出码 0 → 43.3 秒后标为 Complete"],
      ["失败", "6 次尝试 · 约 5.5 分钟 · BackoffLimitExceeded"],
      ["下一课", "RBAC 与 ServiceAccount"],
    ],
  },
}
