import type { Lesson } from "../types"
import { ev, sec } from "./helpers"

const API = "kube-apiserver"
const RS = "web-6f7c9d8b4"
const DEAD = "web-…-p8m4z"
const NEW = "web-…-t4c8e"

export const reconcileLoops: Lesson = {
  id: "reconcile-loops",
  lang: "zh-CN",
  title: "控制器的调谐循环",
  subtitle: "期望状态与实际状态",
  category: "control",
  seo: {
    title: "Kubernetes 的调谐循环如何工作",
    description: "手动删除一个 Pod，观察 ReplicaSet 控制器怎样比较期望状态和实际状态、补齐副本，理解什么是按当前状态触发的调谐循环。",
  },
  actors: ["you", "cp", "node1", "node2"],
  pods: { node1: ["other", "v1"], node2: ["other", "v1", "v1"] },
  lanes: { "kubelet · node-2": "kubelet", "kubelet · node-1": "kubelet" },
  overview: {
    body: "手动删除一个 Pod，ReplicaSet 控制器就会再补一个。这个现象背后，是整个控制平面都在使用的工作方式。先观察当前状态，比较期望与实际的差异，再采取行动并上报结果。决定下一步时，控制器看的是当前状态，这叫作电平触发（level-triggered）。所以即使中途崩溃重启，或者变化来自手动操作、程序故障、节点失联，它依然知道接下来该做什么。",
    facts: [
      ["命令", `kubectl delete pod ${DEAD}`],
      ["管理者", `ReplicaSet ${RS} · 期望 3 个副本`],
      ["流程", "监听 → 比较 → 执行 → 上报"],
      ["触发方式", "电平触发 · 根据当前状态作出决定"],
    ],
  },
  steps: [
    {
      title: "共同的流程",
      subtitle: "各类控制器都这样工作",
      body: "无论是 ReplicaSet、Deployment、EndpointSlice 还是节点生命周期控制器，都能看到相似的四个环节。先监听，Informer 缓存保存相关对象的最新信息。再比较，从 spec 读取期望状态，从 status 和现有 Pod 了解实际状态。然后执行 POST、PATCH 或 DELETE，让实际状态逐步接近期望。最后把结果写回 status，供人和其他控制器查看。完成后就等待下一次变化。",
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
          says: "现在期望有 3 个副本，实际也是 3 个，控制器无需操作。",
          info: `${RS}: spec.replicas=3 · running=3 · ready=3`,
          decoded: [sec("差异", [["期望数量", "3 (spec.replicas)"], ["实际状态", "3（归该控制器所有，且未进入终止流程）"], ["判定结果", "数量相等 → 等待", true]])],
          note: "电平触发的关键在于控制器会检查当前是什么状态。即使崩溃、重启或网络短暂中断导致它错过事件，下次比较时仍能发现差异并继续处理。",
        }),
      ],
    },
    {
      title: "手动删除 Pod",
      subtitle: "主动制造一次差异",
      body: `为了调试或清理环境，你删除了 ${DEAD}。API 服务器给 Pod 设置 deletionTimestamp，node-2 的 kubelet 看到标记后开始优雅停止容器。接下来的几秒钟，Pod 对象还在，显示为 Terminating。ReplicaSet 控制器统计副本时只看未进入终止流程的 Pod，因此从标记删除那一刻起，这个 Pod 就不再计入副本数。`,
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
      title: "控制器发现差异",
      subtitle: "实际数量少了一个",
      body: `ReplicaSet 控制器的 Informer 收到更新，发现 deletionTimestamp 已经设置。要决定下一步，它会重新数一遍 Pod。只统计归这个 ReplicaSet 管理（ownerReferences 指向 ${RS}）、标签匹配且未在终止的 Pod。实际有 2 个，期望为 3 个，实际减期望等于 −1，因此创建一个。控制器无需知道谁删了它、为什么删除。只要可计入的副本少了一个，处理方法都一样。`,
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
          says: "和其他组件一样，控制器通过 watch 得知 Pod 正在删除。",
          info: `WATCH MODIFIED Pod ${DEAD}（已设置 deletionTimestamp）`,
          decoded: [sec("Informer", [["type", "MODIFIED · 已进入终止流程"], ["事件处理函数", "把属主 ReplicaSet 加入队列"], ["再次检查", "从缓存读取，事件只负责通知变化"]])],
        }),
        ev({
          id: "rc5", at: 250, src: "replicaset ctrl", dst: "replicaset ctrl", layer: "control", size: " - ", title: "重新比较", path: ["kcm", "kcm"],
          says: "控制器清点自己管理的 Pod，发现少了一个。",
          info: "仍存活的受管 Pod 为 kq9tw 和 x2kqp → 期望 3 个，实际 2 个",
          decoded: [sec("计数", [[`${RS}-kq9tw`, "node-1 · 仍在运行"], [`${RS}-x2kqp`, "node-2 · 仍在运行"], [DEAD, "正终止 · 不计入", true], ["差异", "创建 1 个", true]])],
        }),
      ],
    },
    {
      title: "补上副本",
      subtitle: "新 Pod 有新名字",
      body: `控制器创建了 ${NEW}。这是一个全新的 Pod，名称带有新的随机后缀，UID 也变了，它不继承原 Pod 的运行状态。Deployment 不保证 Pod 的身份固定。调度器把它放到 node-2。现在两个节点各有一个 web Pod，分布上打平，而 node-2 剩余资源更多。虽然选中的还是原节点，kubelet 仍按新 Pod 的流程准备沙箱、分配新 IP、使用缓存的镜像并启动容器。`,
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
          says: "差一个就创建一个，刚好补齐。",
          info: `POST …/pods  ${NEW}`,
          decoded: [sec("请求体 · Pod", [["metadata.name", NEW, true], ["generateName", `${RS}-`], ["ownerReferences", `ReplicaSet/${RS}`], ["spec.nodeName", "\"\" · 接下来由调度器填写"]])],
        }),
        ev({
          id: "rc7", at: 340, src: "kube-scheduler", dst: API, layer: "api", size: "0.3 KB", title: "绑定到 node-2", path: ["sched", "api"],
          says: "调度器为替代 Pod 选中了 node-2。",
          info: `POST …/pods/${NEW}/binding → node-2`,
          decoded: [sec("放置位置", [["过滤", "两个节点都满足要求"], ["分布", "打平 · 每个节点各有 1 个 web Pod，正在终止的不计入"], ["得分", "node-2 的空闲资源更多", true]])],
        }),
      ],
    },
    {
      title: "恢复一致并上报",
      subtitle: "数量再次相等，写回状态",
      body: `两秒后，${NEW} 已经进入 Running 并且就绪。控制器下一轮清点时，实际和期望都是 3，于是写入 status.readyReplicas=3，继续等待。这里有两点值得记住。即使控制器在循环中途崩溃，下一轮也会重新比较实际状态，不会丢掉尚未完成的工作。整个过程也没人直接命令 kubelet 做事，每个组件都通过 API 自己发现下一步该做什么。多个循环这样配合，集群就能自行恢复。`,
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
          says: "替代 Pod 通过探针检查，上报 Ready。",
          info: `PATCH …/pods/${NEW}/status  Ready=True`,
          decoded: [sec("状态补丁", [["conditions.Ready", "False → True", true], ["podIP", "10.244.2.22 · 新地址"]])],
        }),
        ev({
          id: "rc9", at: 4730, src: "replicaset ctrl", dst: API, layer: "control", size: "0.4 KB", title: "状态恢复为 3/3", path: ["kcm", "api"],
          says: "控制器写回最终副本数，再次进入等待。",
          info: `PATCH …/replicasets/${RS}/status  readyReplicas=3`,
          decoded: [sec("调谐完成", [["readyReplicas", "2 → 3", true], ["差异", "0 → 等待"], ["由此可知", "用 kubectl delete pod 无法让 Deployment 缩容"]])],
          note: "反过来，如果期望 3 个副本，实际却有 5 个，差值就会变为正数。控制器用同样的算法删掉多出的两个副本。",
        }),
      ],
    },
  ],
  timing: [
    { value: "t1", label: "删除 → 停止容器", layer: "api", start: 0, duration: 220 },
    { value: "t2", label: "控制器重新比较", layer: "control", start: 220, duration: 80 },
    { value: "t3", label: "创建并调度", layer: "api", start: 300, duration: 500 },
    { value: "t4", label: "替代 Pod 就绪", layer: "node", start: 800, duration: 3900 },
    { value: "t5", label: "写回状态", layer: "control", start: 4700, duration: 40 },
  ],
  summary: {
    title: "直到状态一致",
    body: "比较实际状态与期望状态，通过创建或删除对象让差值回到零。循环无需先弄清楚差异是怎么造成的。无论是手动删除，还是节点失联后副本数减少，控制器都可以使用同一套判断方式。控制平面中各类控制器管理的资源不同，背后都能看到这样的调谐循环。",
    facts: [
      ["替换耗时", "约 4.7 秒，大部分花在启动上"],
      ["Pod 身份", "新名称、新 UID · StatefulSet 提供稳定的副本标识"],
      ["下一课", "节点失联之后"],
    ],
  },
}
