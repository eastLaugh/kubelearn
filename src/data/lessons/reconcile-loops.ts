import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const RS = "web-6f7c9d8b4"
const DEAD = "web-…-p8m4z"
const NEW = "web-…-t4c8e"

export const reconcileLoops: Lesson = {
  id: "reconcile-loops",
  lang: "zh-CN",
  title: "Controller 如何补齐 Pod",
  subtitle: "Reconcile 循环如何让副本数回到 3",
  category: "control",
  seo: {
    title: "Kubernetes Controller 的 Reconcile 循环",
    description: "为什么刚删掉一个 Pod 又会出现一个新的？看 ReplicaSet Controller 怎样收到通知、清点副本，再通过 API Server 补齐缺少的 Pod。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: { "kubelet · node-2": "kubelet", "kubelet · node-1": "kubelet" },
  overview: {
    body: "你刚用 kubectl 删除一个 Pod，几秒后又出现了一个新 Pod。谁补的？ReplicaSet Controller 看见目标是 3 个，实际只剩 2 个，就请求再建 1 个。这种反复比较期望状态和实际状态、发现差异就采取行动的过程叫 Reconciliation。沿着这次删除，看它具体怎样工作。",
    facts: [
      ["命令", `kubectl delete pod ${DEAD}`],
      ["管理者", `ReplicaSet ${RS} · 期望 3 个副本`],
      ["流程", "监听 → 比较 → 执行 → 上报"],
      ["触发方式", "根据当前状态作决定（level-triggered）"],
    ],
  },
  steps: [
    {
      title: "一次 Reconcile",
      subtitle: "Controller 怎样知道该做什么",
      body: "Controller 通过 watch 接收 API Server 推送的变更。Informer 把最新看到的对象保存在本地缓存里，事件处理函数则把对应 ReplicaSet 的 Namespace 和名称放进队列。轮到这个 ReplicaSet 时，Controller 读取 spec.replicas，再清点它管理的 Pod。少了就请求创建，多了就请求删除，最后把结果写回 status。这就是一轮 Reconcile。",
      facts: [
        ["1 · 监听", "Informer 缓存保存相关对象"],
        ["2 · 比较", "spec 中的期望与实际情况"],
        ["3 · 执行", "创建或删除，直到两者一致"],
        ["4 · 上报", "写入 status 子资源"],
      ],
      view: "cluster",
      focus: ["api", "kcm"],
      events: [
        ev({
          id: "rc1", at: 0, src: "replicaset ctrl", dst: "replicaset ctrl", layer: "control", size: " - ", title: "暂时空闲", path: ["kcm", "kcm"],
          says: "现在期望有 3 个副本，实际也是 3 个，Controller 无需操作。",
          info: `${RS}: spec.replicas=3 · running=3 · ready=3`,
          decoded: [sec("差异", [["期望数量", "3 (spec.replicas)"], ["实际状态", "3（归该 Controller 所有，且未进入终止流程）"], ["判定结果", "数量相等 → 等待", true]])],
          note: "这种做法叫 level-triggered。事件只负责提醒 Controller 再看一眼。即使重启时错过了某个事件，下一次检查仍然能看到当前的副本数。",
        }),
      ],
    },
    {
      title: "手动删除 Pod",
      subtitle: "主动制造一次差异",
      body: `你删除了 ${DEAD}。API Server 在 Pod 上写入 deletionTimestamp，node-2 的 kubelet 看到后开始停止容器。接下来几秒，你还能在 kubectl 里看到这个 Pod，状态是 Terminating。ReplicaSet Controller 清点副本时，已经不再把它算进去。`,
      facts: [
        ["被删除的 Pod", `${DEAD} · 已设置 deletionTimestamp`],
        ["kubelet", "约 2 秒内停止容器"],
        ["计数", "立即从 3 变为 2"],
      ],
      view: "cluster",
      focus: ["you", "api", "node2"],
      pods: { node2: ["other", "v1", "terminating"] },
      events: [
        ev({
          id: "rc2", at: 0, src: "kubectl", dst: API, layer: "api", size: "0.2 KB", title: "删除 Pod", path: ["you", "api"],
          says: "你删除了三个 Pod 中的一个。",
          info: `DELETE …/pods/${DEAD}（宽限期 30 秒）`,
          decoded: [sec("产生的变化", [["metadata.deletionTimestamp", "已设置，对象仍在", true], ["对象", "保留到 kubelet 确认"], ["宽限期", "30 秒（后续课程会讲 SIGTERM）"]])],
        }),
        ev({
          id: "rc3", at: 40, src: API, dst: "kubelet · node-2", layer: "control", size: "2.4 KB", title: "kubelet 停止容器", path: ["node2", "node2"],
          says: "实际停止容器的工作由 node-2 上的 kubelet 完成。",
          info: `WATCH MODIFIED Pod ${DEAD}（正在删除）`,
          decoded: [sec("关闭", [["处理步骤", "preStop → SIGTERM → 等待"], ["接下来", "StopPodSandbox，释放 IP"], ["kubelet 确认", "几秒后删除对象"]])],
        }),
      ],
    },
    {
      title: "Controller 发现差异",
      subtitle: "实际数量少了一个",
      body: `Informer 收到 Pod 更新，事件处理函数从 ownerReferences 找到它所属的 ReplicaSet，把 ${RS} 的 Namespace 和名称放进队列。轮到它时，ReplicaSet Controller 重新读取缓存，只统计归它管理、标签匹配且仍处于活动状态的 Pod。期望 3 个，实际 2 个，少了 1 个。知道这个差值，就能决定下一步。`,
      facts: [
        ["事件", "MODIFIED · 已设置 deletionTimestamp"],
        ["计数条件", "归它管理、标签匹配、仍处于活动状态"],
        ["差值", "实际 2 − 期望 3 = −1"],
      ],
      view: "cluster",
      focus: ["api", "kcm"],
      events: [
        ev({
          id: "rc4", at: 220, src: API, dst: "replicaset ctrl", layer: "control", size: "2.2 KB", title: "监听到终止状态", path: ["api", "kcm"],
          says: "Informer 收到 Pod 更新，把它所属的 ReplicaSet 交给 Controller 重新检查。",
          info: `WATCH MODIFIED Pod ${DEAD}（已设置 deletionTimestamp）`,
          decoded: [sec("Informer", [["type", "MODIFIED · 已进入终止流程"], ["事件处理函数", "把所属 ReplicaSet 的 Namespace 和名称放入队列"], ["再次检查", "从缓存读取，事件只负责通知变化"]])],
        }),
        ev({
          id: "rc5", at: 250, src: "replicaset ctrl", dst: "replicaset ctrl", layer: "control", size: " - ", title: "重新比较", path: ["kcm", "kcm"],
          says: "ReplicaSet Controller 重新清点，3 个副本只剩 2 个。",
          info: "仍存活的受管 Pod 为 kq9tw 和 x2kqp → 期望 3 个，实际 2 个",
          decoded: [sec("计数", [[`${RS}-kq9tw`, "node-1 · 仍在运行"], [`${RS}-x2kqp`, "node-2 · 仍在运行"], [DEAD, "正终止 · 不计入", true], ["差异", "创建 1 个", true]])],
        }),
      ],
    },
    {
      title: "补上副本",
      subtitle: "新 Pod 有新名字",
      body: `ReplicaSet Controller 请求创建 ${NEW}。它有新的名字和 UID，也不会继承旧 Pod 的运行状态。此时两个 Node 各有一个仍在运行的 web Pod，node-2 剩余资源更多，Scheduler 再次选中了它。这里的 kubelet 会为新 Pod 准备沙箱、分配新 IP，再用缓存的镜像启动容器。`,
      facts: [
        ["新建", `${NEW} · 新名称，新 UID`],
        ["调度结果", "node-2（分布为 1 比 1，剩余资源更多）"],
        ["镜像", "node-2 已有缓存 · 启动用时 0.7 秒"],
      ],
      view: "cluster",
      focus: ["api", "sched", "kcm", "node2"],
      pods: { node2: ["other", "v1", "terminating", "starting"] },
      events: [
        ev({
          id: "rc6", at: 300, src: "replicaset ctrl", dst: API, layer: "api", size: "2.3 KB", title: "创建一个副本", path: ["kcm", "api"],
          says: "ReplicaSet Controller 向 API Server 请求创建 1 个新 Pod。",
          info: `POST …/pods  ${NEW}`,
          decoded: [sec("请求体 · Pod", [["metadata.name", NEW, true], ["generateName", `${RS}-`], ["ownerReferences", `ReplicaSet/${RS}`], ["spec.nodeName", "\"\" · 接下来由 Scheduler 填写"]])],
        }),
        ev({
          id: "rc7", at: 340, src: "kube-scheduler", dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-2", path: ["sched", "api"],
          says: "Scheduler 为替代 Pod 选中了 node-2。",
          info: `POST …/pods/${NEW}/binding → node-2`,
          decoded: [sec("放置位置", [["过滤", "两个 Node 都满足要求"], ["分布", "打平 · 每个 Node 各有 1 个 web Pod，正在终止的不计入"], ["得分", "node-2 的空闲资源更多", true]])],
        }),
      ],
    },
    {
      title: "恢复一致并上报",
      subtitle: "数量再次相等，写回状态",
      body: `第 4.7 秒，${NEW} 已经进入 Running 状态，kubelet 上报它已就绪。ReplicaSet Controller 再次清点，确认 3 个副本全部就绪，于是写回 status.readyReplicas=3。即使 Controller 中途重启，只要重新读取 ReplicaSet 和 Pod，就能判断还差几个。`,
      facts: [
        ["新 Pod", "第 4.7 秒就绪"],
        ["状态", "readyReplicas 3"],
        ["中断后能恢复", "重新读取集群状态，无需保留上次循环的内存"],
        ["组件协作", "各自监听，各自判断"],
      ],
      view: "cluster",
      focus: ["you", "api", "kcm", "node1", "node2"],
      pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
      events: [
        ev({
          id: "rc8", at: 4700, src: "kubelet · node-2", dst: API, layer: "api", size: "0.9 KB", title: "就绪", path: ["node2", "api"],
          says: "新 Pod 通过就绪探针检查，kubelet 上报 Ready。",
          info: `PATCH …/pods/${NEW}/status  Ready=True`,
          decoded: [sec("状态补丁", [["conditions.Ready", "False → True", true], ["podIP", "10.244.2.22 · 新地址"]])],
        }),
        ev({
          id: "rc9", at: 4730, src: "replicaset ctrl", dst: API, layer: "control", size: "0.4 KB", title: "状态恢复为 3/3", path: ["kcm", "api"],
          says: "Controller 写回最终副本数，再次进入等待。",
          info: `PATCH …/replicasets/${RS}/status  readyReplicas=3`,
          decoded: [sec("副本数已达标", [["readyReplicas", "2 → 3", true], ["差异", "0 → 等待"], ["由此可知", "用 kubectl delete pod 无法让 Deployment 缩容"]])],
          note: "反过来，如果期望 3 个副本，实际却有 5 个，差值就会变为正数。Controller 用同样的算法删掉多出的两个副本。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "删除 → 停止容器", layer: "api", start: 0, duration: 220 },
    { value: "t2", label: "Controller 重新比较", layer: "control", start: 220, duration: 80 },
    { value: "t3", label: "创建并调度", layer: "api", start: 300, duration: 500 },
    { value: "t4", label: "替代 Pod 就绪", layer: "node", start: 800, duration: 3900 },
    { value: "t5", label: "写回状态", layer: "control", start: 4700, duration: 40 },
  ],
  summary: {
    title: "直到状态一致",
    body: "删掉一个 Pod，ReplicaSet 的目标仍然是 3，Controller 就会补回一个。想把副本数真正降到 2，要修改上层 Deployment 的 spec.replicas。每次 Reconcile 都依据当时看到的状态作决定，所以即使错过某个事件，下次检查时也能发现差异。",
    facts: [
      ["替换耗时", "约 4.7 秒，大部分花在启动上"],
      ["Pod 身份", "新名称、新 UID · StatefulSet 提供稳定的副本标识"],
      ["下一课", "Node 失联之后"],
    ],
  },
}
