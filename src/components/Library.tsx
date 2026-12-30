import { Button } from "@ui-sdk/react/button"
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import { type CSSProperties, useEffect, useMemo, useRef } from "react"
import { CATEGORIES, CATEGORY_NAME } from "../data/layers"
import { LESSONS } from "../data/lessons"
import { sentence } from "../data/text"
import type { Lesson } from "../data/types"
import { type LibraryFilter, useApp } from "../store"
import { lessonPath } from "../route"
import { Icon } from "./Icon"
import { LayerArt } from "./LayerArt"
import { Link } from "./Link"

interface Match {
  lesson: Lesson
  /** steps whose title or subtitle matches the search, as [index, title] */
  steps: [number, string][]
}

// Keep the former Chinese terms searchable alongside the names used in Kubernetes.
const aliases: Record<string, string> = {
  "api server": "api 服务器 kube-apiserver",
  "control plane": "控制平面",
  "controller manager": "控制器管理器 kube-controller-manager",
  controller: "控制器",
  scheduler: "调度器 kube-scheduler",
  node: "节点",
  namespace: "命名空间",
  finalizer: "终结器",
  reconcile: "调谐 reconciliation",
  serviceaccount: "服务账号",
  networkpolicy: "网络策略",
  pvc: "持久卷申领 persistentvolumeclaim",
  "headless service": "无头服务",
  "init container": "初始化容器",
  sidecar: "边车容器",
  "list 和 watch": "列出与监听资源",
}

function searchable(text: string) {
  const lower = text.toLowerCase()
  const extra = Object.keys(aliases).filter((name) => lower.includes(name)).map((name) => aliases[name])
  return [lower, ...extra].join(" ")
}

const terms = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)
const hasAll = (text: string, words: string[]) => words.every((w) => text.includes(w))

function search(query: string): Match[] {
  const words = terms(query)
  return LESSONS.flatMap((lesson) => {
    const titles = lesson.steps.map((step) => sentence(step.title))
    const stepText = titles.map((title, i) => searchable(`${title} ${lesson.steps[i].subtitle}`))
    const text = searchable([lesson.title, lesson.subtitle, lesson.id, lesson.lang === "zh-CN" ? "中文" : "英文", lesson.category, CATEGORY_NAME[lesson.category]].join(" "))
    if (!hasAll([text, ...stepText].join(" "), words)) return []
    const steps = words.length
      ? titles.flatMap((title, i): [number, string][] => (hasAll(stepText[i], words) ? [[i, title]] : []))
      : []
    return [{ lesson, steps }]
  })
}

export function Library() {
  const query = useApp((s) => s.libraryQuery)
  const filter = useApp((s) => s.libraryFilter)
  const { setLibraryQuery, setLibraryFilter } = useApp.getState()
  const searchRef = useRef<HTMLInputElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const matches = useMemo(() => search(query), [query])
  const shown = filter === "all" ? matches : matches.filter((m) => m.lesson.category === filter)
  const count = (category: LibraryFilter) =>
    category === "all" ? matches.length : matches.filter((m) => m.lesson.category === category).length

  // Moving to a new page leaves focus on the link that was pressed, so put it on the heading.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  const clear = () => {
    setLibraryQuery("")
    setLibraryFilter("all")
    searchRef.current?.focus()
  }

  return (
    <main className="library" aria-labelledby="library-title">
      <div className="library-inner">
        <header className="library-head">
          <h1 id="library-title" ref={headingRef} tabIndex={-1} className="library-title">Kubernetes 课程</h1>
          <p className="library-lead">共 {LESSONS.length} 节中文交互课程。按主题选课，或搜索课程名和步骤。</p>
        </header>

        <div className="library-filters">
          <InputGroup className="library-search">
            <Icon name="search" />
            <Input
              ref={searchRef}
              type="search"
              aria-label="搜索课程和步骤"
              placeholder="搜索课程和步骤"
              value={query}
              onValueChange={(value) => setLibraryQuery(value)}
            />
            <InputClear className="ibtn ghost sm" aria-label="清空搜索">
              <Icon name="close" />
            </InputClear>
          </InputGroup>
          <SegmentedControl
            className="seg"
            aria-label="课程分类"
            value={filter}
            onValueChange={(value) => setLibraryFilter((value as LibraryFilter | null) ?? "all")}
          >
            <SegmentedControlIndicator className="seg-indicator" />
            {(["all", ...CATEGORIES] as const).map((category) => (
              <SegmentedControlItem key={category} value={category}>
                {category === "all" ? "全部" : CATEGORY_NAME[category]}
                <span className="seg-count">{count(category)}</span>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>

        <p className="sr-only" role="status">找到 {shown.length} 节课</p>

        {shown.length === 0 ? (
          <div className="library-empty">
            <p>{filter !== "all" && <>「{CATEGORY_NAME[filter]}」分类中</>}没有{query && <>与「{query}」相关的</>}课程。</p>
            <Button className="btn" onClick={clear}>清除筛选</Button>
          </div>
        ) : (
          CATEGORIES.map((category) => {
            const group = shown.filter((m) => m.lesson.category === category)
            if (!group.length) return null
            const rows = Math.ceil(group.length / 2)
            return (
              <section key={category} className="library-group" aria-labelledby={`group-${category}`}>
                <header className="library-group-head">
                  <h2 id={`group-${category}`} className="library-group-title">{CATEGORY_NAME[category]}</h2>
                  <p className="library-group-count">{group.length} 节课</p>
                  {!query && <LayerArt category={category} />}
                </header>
                <ul className="lesson-list" style={{ "--rows": rows } as CSSProperties}>
                  {group.map(({ lesson, steps }, i) => (
                    <li key={lesson.id} className="lesson-item" data-column-end={i === rows - 1 || undefined}>
                      <div className="lesson-row">
                        <Link lang={lesson.lang ?? "en"} className="lesson-link" to={lessonPath(lesson.id)}>{lesson.title}</Link>
                        <p lang={lesson.lang ?? "en"} className="lesson-sub">{lesson.subtitle}</p>
                        <span className="lesson-meta">{lesson.steps.length} 步</span>
                      </div>
                      {steps.length > 0 && (
                        <ul className="lesson-steps" aria-label={`《${lesson.title}》中匹配的步骤`}>
                          {steps.slice(0, 3).map(([i, title]) => (
                            <li key={i}>
                              <Link to={lessonPath(lesson.id, i + 1)}>
                                <span className="mono">{i + 1}</span>
                                {title}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })
        )}
      </div>
    </main>
  )
}
