import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from "@ui-sdk/react/accordion"
import { type CSSProperties, useState } from "react"
import { layerStyle } from "../data/layers"
import { lessonById } from "../data/lessons"
import { participant } from "../data/text"
import { timeline } from "../playback"
import { lessonPath } from "../route"
import { Fields, Frame } from "./Decoder"
import { Icon } from "./Icon"
import { Link } from "./Link"

/** Each question, its answer, and the lesson event that shows it. */
const QUESTIONS: { question: string; answer: string; lesson: string; event: string }[] = [
  {
    question: "两个 Node 之间传输的数据包长什么样？",
    answer: "在这个示例中，flannel 给 Pod 的原始数据包加上 50 字节的外层包头。Node 之间传的就是一个普通的 UDP 包。",
    lesson: "pod-to-pod-across-nodes", event: "ax8",
  },
  {
    question: "退出码 137 是怎么来的？",
    answer: "这里应用超出内存限制，内核用 SIGKILL 终止了它。SIGKILL 的信号编号是 9，退出码就是 128 + 9 = 137。",
    lesson: "oom-killed", event: "om5",
  },
  {
    question: "为什么 Pod 一直处于 Pending 状态？",
    answer: "这里没有 Node 能满足 Pod 的要求。Scheduler 把原因写进 Pod 状态，Pod 继续等待调度。",
    lesson: "the-scheduler", event: "sd7",
  },
  {
    question: "访问 Service 时，请求会转给哪个 Pod？",
    answer: "示例中的 iptables 规则为每条新连接随机选择一个后端。有 3 个可用 Pod 时，每个被选中的概率都是三分之一。",
    lesson: "pod-calls-service", event: "sv7",
  },
  {
    question: "为什么正在关闭的 Pod 还会收到请求？",
    answer: "这个 Pod 已经从 Service 的可用端点中移除，但有些 Node 上的转发规则还没来得及更新。",
    lesson: "graceful-shutdown", event: "gs3",
  },
  {
    question: "Node 失联后，Kubernetes 要等多久才会处理？",
    answer: "在这个例子中，连续 40 秒没收到心跳，Node 就会显示为 NotReady。再过 5 分钟，系统开始驱逐上面的 Pod。",
    lesson: "node-goes-dark", event: "dk5",
  },
  {
    question: "为什么应用读到的还是旧配置？",
    answer: "这里的配置通过环境变量传入。进程启动时就确定了变量值，之后修改 ConfigMap 不会自动更新这些变量。",
    lesson: "configmaps-secrets", event: "cf3",
  },
  {
    question: "什么情况下 Pod 读取 Secret 会被拒绝？",
    answer: "RBAC 需要显式授权。没有规则允许这个 Pod 使用的 ServiceAccount 读取 Secret，所以 API Server 返回 403。",
    lesson: "rbac-tokens", event: "rb12",
  },
]

const ANSWERS = QUESTIONS.map(({ question, answer, ...at }) => {
  const lesson = lessonById(at.lesson)!
  const event = timeline(lesson).events.find((e) => e.id === at.event)!
  return { question, answer, lesson, event }
})

export function Questions() {
  const [open, setOpen] = useState([ANSWERS[0].event.id])
  return (
    <Accordion className="questions" aria-label="常见问题" value={open} onValueChange={setOpen} collapsible={false} style={{ "--n": ANSWERS.length } as CSSProperties}>
      {ANSWERS.map(({ question, answer, lesson, event }) => (
        <AccordionItem key={event.id} value={event.id} className="question">
          <AccordionHeader className="question-head">
            <AccordionTrigger className="question-trigger">
              {question}
              <Icon name="right" size={16} />
            </AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel className="answer">
            <div className="answer-in" style={layerStyle(event)}>
              <p className="answer-says">{answer}</p>
              <p className="answer-route">
                {event.src === event.dst ? participant(event.src) : `${participant(event.src)} → ${participant(event.dst)}`}
              </p>
              <p className="answer-info">{event.info}</p>
              {event.frame ? (
                <Frame layers={event.frame} />
              ) : (
                <div className="answer-fields">
                  <Fields fields={event.decoded[0].fields} />
                </div>
              )}
              <Link className="answer-link" to={lessonPath(lesson.id, event.step + 1)}>
                查看《{lesson.title}》第 {event.step + 1} 步
                <Icon name="right" size={13} />
              </Link>
            </div>
          </AccordionPanel>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
