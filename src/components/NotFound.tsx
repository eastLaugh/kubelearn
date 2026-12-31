import { useEffect, useRef } from "react"
import { HOME_PATH, LIBRARY_PATH } from "../route"
import { Link } from "./Link"

export function NotFound() {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <main className="library" aria-labelledby="not-found-title">
      <div className="library-inner">
        <div className="library-empty">
          <h1 id="not-found-title" ref={headingRef} tabIndex={-1} className="library-title">找不到页面</h1>
          <p>这个地址没有对应的课程或步骤。</p>
          <div className="hero-actions">
            <Link className="btn primary lg" to={LIBRARY_PATH}>浏览课程</Link>
            <Link className="btn lg" to={HOME_PATH}>返回首页</Link>
          </div>
        </div>
      </div>
    </main>
  )
}
