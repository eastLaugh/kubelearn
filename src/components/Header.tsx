import { Button } from "@ui-sdk/react/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import { logo } from "../iso/iso"
import { HOME_PATH, LIBRARY_PATH, REPO_URL } from "../route"
import { SITE } from "../meta"
import { useApp, useLesson } from "../store"
import { Icon } from "./Icon"
import { IsoArt } from "./IsoArt"
import { Link } from "./Link"
import { ShortcutsDialog } from "./ShortcutsDialog"

const LOGO = logo(2)

export function Header() {
  const theme = useApp((s) => s.theme)
  const setTheme = useApp((s) => s.setTheme)
  const page = useApp((s) => s.page)
  const lesson = useLesson()
  const other = theme === "dark" ? "light" : "dark"

  return (
    <header className="topbar">
      <Link className="brand" to={HOME_PATH} aria-label={`${SITE}首页`} aria-current={page === "home" ? "page" : undefined}>
        <IsoArt markup={LOGO} pad={2} className="brand-mark" />
        <span className="wordmark"><span className="k">Kube</span>Learn</span>
      </Link>
      <span className="topbar-sep" aria-hidden="true">/</span>
      <nav className="crumbs" aria-label="面包屑导航">
        <Link className="crumb" to={LIBRARY_PATH} aria-current={page === "library" ? "page" : undefined}>
          <Icon name="grid" />
          课程
        </Link>
        {page === "lesson" && (
          <>
            <span className="topbar-sep" aria-hidden="true">/</span>
            <span className="crumb-here" aria-current="page">{lesson.title}</span>
          </>
        )}
      </nav>

      <div className="tools">
        <Tooltip>
          <TooltipTrigger render={<a href={REPO_URL} target="_blank" rel="noopener noreferrer" />} className="ibtn ghost" aria-label="在 GitHub 上查看源码">
            <Icon name="github" />
          </TooltipTrigger>
          <TooltipContent className="tip">在 GitHub 上查看源码</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button onClick={() => setTheme(other)} />} className="ibtn ghost" aria-label={`切换到${other === "light" ? "浅色" : "深色"}模式`}>
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </TooltipTrigger>
          <TooltipContent className="tip">{other === "light" ? "浅色" : "深色"}模式</TooltipContent>
        </Tooltip>
        <ShortcutsDialog />
      </div>
    </header>
  )
}
