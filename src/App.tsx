import { Details } from "./components/Details"
import { ErrorBoundary } from "./components/ErrorBoundary"
import { EventFlow } from "./components/EventFlow"
import { Header } from "./components/Header"
import { Home } from "./components/Home"
import { Library } from "./components/Library"
import { NotFound } from "./components/NotFound"
import { Stage } from "./components/Stage"
import { useRoute, useKeyboard, usePlayback } from "./hooks"
import { useApp } from "./store"

export default function App() {
  usePlayback()
  useKeyboard()
  useRoute()
  const diagramOnly = useApp((s) => s.diagramOnly)
  const flowOpen = useApp((s) => s.flowOpen)
  const page = useApp((s) => s.page)

  return (
    <div className="shell">
      {page === "lesson" && <a className="skip-link" href="#stage">跳到示意图</a>}
      <Header />
      {page === "home" ? (
        <Home />
      ) : page === "library" ? (
        <Library />
      ) : page === "notFound" ? (
        <NotFound />
      ) : (
        <main className="workspace" data-diagram-only={diagramOnly || undefined} data-flow-open={flowOpen || undefined}>
          <ErrorBoundary label="示意图">
            <Stage />
          </ErrorBoundary>
          <ErrorBoundary label="课程讲解">
            <Details />
          </ErrorBoundary>
          <ErrorBoundary label="事件面板">
            <EventFlow />
          </ErrorBoundary>
        </main>
      )}
    </div>
  )
}
