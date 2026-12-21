import { useEffect, useRef } from "react"
import { CATEGORIES, CATEGORY_NAME } from "../data/layers"
import { CHINESE_LESSONS, LESSONS } from "../data/lessons"
import type { Category } from "../data/types"
import { LIBRARY_PATH, lessonPath, REPO_URL } from "../route"
import { useApp } from "../store"
import { HeroScene } from "./HeroScene"
import { Icon } from "./Icon"
import { Link } from "./Link"
import { Questions } from "./Questions"

const HOW: [string, string][] = [
  ["看动画", "跟着动画看集群怎样处理一次部署，或者看一个网络请求如何到达 Pod。"],
  ["逐步读讲解", "每一步都说明哪个组件发了什么、改了什么。组件名和 IP 地址都能在图上找到。"],
  ["点开事件看细节", "展开事件查看各个字段和改动。遇到网络包，还能逐层查看包头，包括 VXLAN 封装。"],
]

const CLUSTER_FACTS: [string, string][] = [
  ["你的电脑 · kubectl", "192.168.1.10"],
  ["控制平面", "10.0.0.10:6443"],
  ["node-1", "10.0.1.11 · Pods 10.244.1.0/24"],
  ["node-2", "10.0.1.12 · Pods 10.244.2.0/24"],
  ["负载均衡器", "203.0.113.50"],
  ["应用 · web", "3 个副本 · 10.96.120.15:80"],
]

export function Home() {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const { setLibraryFilter, setLibraryQuery } = useApp.getState()
  const first = CHINESE_LESSONS[0]

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  const browse = (filter: Category | "all") => () => {
    setLibraryQuery("")
    setLibraryFilter(filter)
  }

  return (
    <main className="home" aria-labelledby="home-title">
      <section className="hero">
        <div className="hero-copy">
          <p className="hero-kicker">KubeLearn 中文版 · 已翻译 {CHINESE_LESSONS.length} / {LESSONS.length} 节课</p>
          <h1 id="home-title" ref={headingRef} tabIndex={-1} className="hero-title">
            看懂 Kubernetes 集群如何运转
          </h1>
          <p className="hero-lead">
            执行 <code>kubectl apply</code>、访问 Service，或是节点突然失联时，集群里会发生什么？
            跟着动画看 API 调用、etcd 写入、watch 通知和容器启动，还能展开数据包逐个字段查看。打开浏览器就能学，无需搭建集群。
          </p>
          <div className="hero-actions">
            <Link className="btn primary lg" to={lessonPath(first.id)}>
              <Icon name="play" size={12} />
              开始第一课
            </Link>
            <Link className="btn lg" to={LIBRARY_PATH} onClick={browse("all")}>
              浏览全部 {LESSONS.length} 节课
            </Link>
          </div>
        </div>
        <HeroScene />
      </section>

      <div className="home-inner">
        <section className="home-section" aria-labelledby="translated-title">
          <h2 id="translated-title" className="home-h2">中文课程</h2>
          <ol className="translated">
            {CHINESE_LESSONS.map((lesson, i) => (
              <li key={lesson.id}>
                <Link className="lesson-row" to={lessonPath(lesson.id)}>
                  <span className="lesson-link">{i + 1}. {lesson.title}</span>
                  <span className="lesson-sub">{lesson.subtitle}</span>
                  <span className="lesson-meta">{lesson.steps.length} 步</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section className="home-section" aria-labelledby="how-title">
          <h2 id="how-title" className="home-h2">怎么学这门课</h2>
          <ol className="how">
            {HOW.map(([title, body], i) => (
              <li key={title}>
                <span className="how-n">{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="home-section" aria-labelledby="questions-title">
          <h2 id="questions-title" className="home-h2">从一个问题开始</h2>
          <Questions />
          <ul className="browse">
            {CATEGORIES.map((category) => (
              <li key={category}>
                <Link to={LIBRARY_PATH} onClick={browse(category)}>
                  {CATEGORY_NAME[category]} <span>{LESSONS.filter((l) => l.category === category).length} 节课</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="home-section cluster-facts" aria-labelledby="cluster-title">
          <div>
            <h2 id="cluster-title" className="home-h2">贯穿所有课程的示例集群</h2>
            <p className="sub">
              所有课程都用同一个小型集群演示。上一课见过的节点和 IP 地址，下一课还能对得上。
            </p>
          </div>
          <dl className="facts-grid">
            {CLUSTER_FACTS.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="home-section contribute" aria-labelledby="contribute-title">
          <div>
            <h2 id="contribute-title" className="home-h2">开源项目</h2>
            <p className="sub">
              本项目是 <a href="https://github.com/joesabbagh1/kubelearn" target="_blank" rel="noopener noreferrer">KubeLearn</a> 的社区中文版。每节课的步骤和事件都写在一个 TypeScript 文件里。发现翻译问题或想补充内容，欢迎在 GitHub 上提出。
            </p>
          </div>
          <a className="btn lg" href={REPO_URL} target="_blank" rel="noopener noreferrer">
            <Icon name="github" size={16} />
            参与中文翻译
          </a>
        </section>
      </div>
    </main>
  )
}
