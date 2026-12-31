import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { beforeEach, expect, test, vi } from "vitest"
import App from "./App"
import { LESSONS } from "./data/lessons"
import { useApp } from "./store"

const agent = createAgent()

vi.spyOn(window, "scrollTo").mockImplementation(() => {}) // jsdom has none

beforeEach(() => {
  window.history.replaceState(null, "", "/deploy-an-app")
  useApp.setState({ libraryQuery: "", libraryFilter: "all" })
  useApp.setState({ pauseAfter: "step", speed: 1 })
  useApp.setState({ stageView: "cluster", flowTab: "events", flowOpen: false, diagramOnly: false })
  useApp.getState().openLesson("deploy-an-app")
})

const details = () => screen.getByRole("complementary", { name: "课程讲解" })

test("choosing a step shows its details, its events and a shareable link", async () => {
  const user = userEvent.setup()
  render(<App />)
  const steps = screen.getByRole("listbox", { name: "步骤" })
  await user.click(within(steps).getByRole("option", { name: "调度 Pod" }))

  expect(within(details()).getByRole("heading", { name: "调度 Pod" })).toBeTruthy()
  expect(within(details()).getByText("第 5 步，共 7 步")).toBeTruthy()
  expect(window.location.pathname).toBe("/deploy-an-app/5")
  expect(document.title).toBe("部署应用 · 第 5 步，共 7 步 · KubeLearn 中文版")

  await user.click(screen.getByRole("button", { name: /^事件/ }))
  const flow = screen.getByRole("region", { name: "事件流" })
  expect(within(flow).getAllByRole("option")).toHaveLength(13)
})

test("the events drawer starts closed and E opens it", async () => {
  const user = userEvent.setup()
  render(<App />)
  const toggle = screen.getByRole("button", { name: /^事件/ })
  expect(toggle.getAttribute("aria-expanded")).toBe("false")
  await user.keyboard("e")
  expect(toggle.getAttribute("aria-expanded")).toBe("true")
})

test("the replay button follows the numbered caption, including a selection from an earlier step", async () => {
  const user = userEvent.setup()
  render(<App />)
  const replay = screen.getByRole("button", { name: "重播事件" })
  await user.click(replay)
  expect(useApp.getState()).toMatchObject({ mode: null, step: -1 })
  act(() => useApp.getState().goToStep(4))
  expect(replay.textContent).toBe("重播事件 13")
  await user.click(screen.getByRole("button", { name: /^事件/ }))
  const events = screen.getByRole("listbox", { name: "事件" })
  await user.click(within(events).getAllByRole("option")[1])
  expect(replay.textContent).toBe("重播事件 2")
  await user.click(replay)
  expect(useApp.getState()).toMatchObject({ mode: "event", flight: { id: "e2" }, revealed: 1 })
  expect(window.location.pathname).toBe("/deploy-an-app/1")
  await user.click(screen.getByRole("button", { name: "暂停" }))
  expect(replay.textContent).toBe("重播事件 2")
})

test("a link to a step opens that step", () => {
  window.history.replaceState(null, "", "/request-finds-pod/6")
  render(<App />)
  expect(within(details()).getByRole("heading", { name: "进入 Pod" })).toBeTruthy()
  expect(screen.getByRole("navigation", { name: "当前层级" }).textContent).toContain("node-2")
})

test("the zoom breadcrumb shows only inside a node, and Follow lesson zooms back", async () => {
  const user = userEvent.setup()
  render(<App />)
  expect(screen.queryByRole("navigation", { name: "当前层级" })).toBeNull()
  await user.click(screen.getByRole("button", { name: "查看 node-1 内部" }))
  const crumbs = screen.getByRole("navigation", { name: "当前层级" })
  expect(crumbs.textContent).toContain("node-1")
  await user.click(within(crumbs).getByRole("button", { name: /跟随课程/ }))
  expect(screen.queryByRole("navigation", { name: "当前层级" })).toBeNull()
})

test("the sequence view draws one lane per component", async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole("radio", { name: "时序图" }))
  expect(await screen.findByText("Scheduler")).toBeTruthy()
  expect(screen.getByText("Controller")).toBeTruthy()
})

test("the summary appears after the last step", () => {
  render(<App />)
  act(() => useApp.getState().showSummary())
  expect(screen.getByRole("heading", { name: "Pod 已运行并就绪" })).toBeTruthy()
  expect(window.location.pathname).toBe("/deploy-an-app/summary")
})

test("the Lessons link opens a page that searches and filters every lesson", async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole("link", { name: /^课程/ }))
  expect(window.location.pathname).toBe("/lessons")
  const page = screen.getByRole("main", { name: "Kubernetes 课程" })
  const lessonLinks = () => within(page).queryAllByRole("link").filter((a) => /^\/[^/]+$/.test(a.getAttribute("href")!))
  expect(lessonLinks()).toHaveLength(50)

  await user.click(within(page).getByRole("radio", { name: /^Control Plane/ }))
  expect(lessonLinks()).toHaveLength(13)

  await user.click(within(page).getByRole("radio", { name: /^全部/ }))
  await user.type(within(page).getByRole("searchbox", { name: "搜索课程和步骤" }), "dns")
  expect(lessonLinks().map((a) => a.textContent)).toContain("集群内的 DNS")
  expect(lessonLinks().length).toBeLessThan(50)

  await user.click(within(page).getByRole("link", { name: "集群内的 DNS" }))
  expect(within(details()).getByRole("heading", { name: "集群内的 DNS" })).toBeTruthy()
  expect(within(details()).getByRole("button", { name: /播放全部 6 步/ })).toBeTruthy()
})

test("a component can be found by its English label, Chinese name or process name", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  const input = screen.getByRole("searchbox")
  for (const [query, step] of [
    ["控制器管理器", 4], ["Controller Manager", 4], ["kube-controller-manager", 4],
    ["调度器", 5], ["Scheduler", 5], ["kube-scheduler", 5],
  ] as const) {
    await user.clear(input)
    await user.type(input, query)
    const steps = screen.getByRole("list", { name: "《部署应用》中匹配的步骤" })
    expect(within(steps).getAllByRole("link").map((link) => link.getAttribute("href"))).toContain(`/deploy-an-app/${step}`)
  }
})

test("a search that matches nothing offers to clear the filters", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  const page = screen.getByRole("main", { name: "Kubernetes 课程" })
  await user.type(within(page).getByRole("searchbox"), "zzzz")
  expect(within(page).getByText(/没有与/)).toBeTruthy()
  await user.click(within(page).getByRole("button", { name: "清除筛选" }))
  expect(within(page).getByRole("link", { name: "部署应用" })).toBeTruthy()
})

test("a search shows the matching steps, and a step link opens that step", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  const page = screen.getByRole("main", { name: "Kubernetes 课程" })
  await user.type(within(page).getByRole("searchbox"), "调度")
  const steps = within(page).getByRole("list", { name: "《部署应用》中匹配的步骤" })
  await user.click(within(steps).getByRole("link", { name: /调度 Pod/ }))
  expect(within(details()).getByRole("heading", { name: "调度 Pod" })).toBeTruthy()
})

test("lesson keys stay off on the lessons page", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  await user.keyboard("e")
  expect(useApp.getState().flowOpen).toBe(false)
})

test("an agent can find every control and drive the lesson", async () => {
  render(<App />)
  const named = () => agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of named()) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()

  const labels = named().map((entry) => entry.label)
  for (const label of ["步骤", "示意图视图", "播放控制", "播放设置"]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label)
  }

  const settings = named().find((entry) => entry.component === "popover" && entry.label === "播放设置")!
  const first = await agent.act({
    steps: [
      { ref: "示意图视图", action: "setValue", args: ["sequence"] },
      { ref: settings.ref, action: "setOpen", args: [true] },
    ],
  })
  expect(first.ok, first.error?.message).toBe(true)

  const second = await agent.act({
    steps: [
      { ref: "何时暂停", action: "setValue", args: ["event"] },
      { ref: "倍速", action: "setValue", args: ["2"] },
    ],
  })
  expect(second.ok, second.error?.message).toBe(true)
  expect(useApp.getState()).toMatchObject({ stageView: "sequence", speed: 2, pauseAfter: "event" })
})

test("an agent can search and filter the lessons page", async () => {
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  const named = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
  for (const entry of named) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const result = await agent.act({
    steps: [
      { ref: "课程分类", action: "setValue", args: ["network"] },
      { ref: "搜索课程和步骤", action: "setValue", args: ["vxlan"] },
    ],
  })
  expect(result.ok, result.error?.message).toBe(true)
  expect(useApp.getState()).toMatchObject({ libraryFilter: "network", libraryQuery: "vxlan" })
})

test("with no lesson in the address the homepage opens, and its links lead into the lessons", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/")
  useApp.setState({ page: "home" })
  render(<App />)
  const home = screen.getByRole("main", { name: /看懂 Kubernetes 集群如何运转/ })
  await user.click(within(home).getByRole("link", { name: /开始第一课/ }))
  expect(within(details()).getByRole("heading", { name: "部署应用" })).toBeTruthy()
})

test("the homepage introduces six lessons and the 中文 search finds the full course", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/")
  render(<App />)
  const section = screen.getByRole("region", { name: "从这六节课开始" })
  const links = within(section).getAllByRole("link").map((a) => a.getAttribute("href"))
  expect(links).toEqual(LESSONS.slice(0, 6).map((lesson) => `/${lesson.id}`))
  await user.click(screen.getByRole("link", { name: /浏览全部/ }))
  await user.type(screen.getByRole("searchbox"), "中文")
  const library = screen.getByRole("main", { name: "Kubernetes 课程" })
  const matches = within(library).getAllByRole("link").map((a) => a.getAttribute("href"))
  expect(matches.sort()).toEqual(LESSONS.map((lesson) => `/${lesson.id}`).sort())
})

test("the Helm summary continues into the Chinese networking course", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/helm-install/summary")
  render(<App />)
  await user.click(within(details()).getByRole("button", { name: "下一课" }))
  expect(within(details()).getByRole("heading", { name: "同一 Node 上的 Pod 如何通信" })).toBeTruthy()
})

test("the logo goes home from a lesson", async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole("link", { name: "KubeLearn 中文版首页" }))
  expect(await screen.findByRole("main", { name: /看懂 Kubernetes 集群如何运转/ })).toBeTruthy()
  expect(useApp.getState().page).toBe("home")
  expect(window.location.pathname).toBe("/")
})

test("the homepage scene draws the cluster's plates and no other level's", () => {
  window.history.replaceState(null, "", "/")
  const { container } = render(<App />)
  const names = [...container.querySelectorAll(".hero-art .floor-name")].map((n) => n.textContent)
  expect(names).toEqual(["集群", "Control Plane"])
})

test("a question on the homepage opens the event that answers it, linked to its step", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/")
  render(<App />)
  const section = screen.getByRole("region", { name: "从一个问题开始" })
  await user.click(within(section).getByRole("button", { name: "退出码 137 是怎么来的？" }))
  expect(within(section).getByText("137 (128 + SIGKILL 9)")).toBeTruthy()
  await user.click(within(section).getByRole("link", { name: "查看《内存超限与 OOMKilled》第 4 步" }))
  expect(window.location.pathname).toBe("/oom-killed/4")
})

test("a category on the homepage opens the lessons page filtered to it", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/")
  render(<App />)
  await user.click(screen.getByRole("link", { name: "网络 10 节课" }))
  const page = await screen.findByRole("main", { name: "Kubernetes 课程" })
  expect(within(page).getByRole("radio", { name: /^网络/ }).getAttribute("aria-checked")).toBe("true")
  expect(within(page).queryByRole("heading", { name: /^Node/ })).toBeNull()
})

test("an old #/ link still opens its step, and the address becomes a plain path", () => {
  window.history.replaceState(null, "", "/#/request-finds-pod/6")
  render(<App />)
  expect(within(details()).getByRole("heading", { name: "进入 Pod" })).toBeTruthy()
  expect(window.location.pathname).toBe("/request-finds-pod/6")
  expect(window.location.hash).toBe("")
})

test("Back returns to the page before, without reloading", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/lessons")
  render(<App />)
  await user.click(screen.getByRole("link", { name: "集群内的 DNS" }))
  expect(window.location.pathname).toBe("/dns-in-cluster")
  act(() => window.history.back())
  expect(await screen.findByRole("main", { name: "Kubernetes 课程" })).toBeTruthy()
})

test("an address with no page says so, and its links lead back", async () => {
  const user = userEvent.setup()
  window.history.replaceState(null, "", "/deploy-an-app/99")
  render(<App />)
  const page = screen.getByRole("main", { name: "找不到页面" })
  expect(window.location.pathname).toBe("/deploy-an-app/99")
  await user.click(within(page).getByRole("link", { name: "浏览课程" }))
  expect(window.location.pathname).toBe("/lessons")
})

test("the overview holds the whole lesson as text, with a link to the next one", async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(within(details()).getByText("阅读本课全文"))
  expect(within(details()).getByRole("heading", { name: "5. 调度 Pod" })).toBeTruthy()
  await user.click(within(details()).getByRole("link", { name: "请求如何到达 Pod" }))
  expect(window.location.pathname).toBe("/request-finds-pod")
})

test("Space on the lesson text's toggle doesn't start playback", async () => {
  const user = userEvent.setup()
  render(<App />)
  within(details()).getByText("阅读本课全文").focus()
  await user.keyboard(" ")
  expect(useApp.getState().mode).toBeNull()
})

test("a link to another page starts at its top", async () => {
  const user = userEvent.setup()
  render(<App />)
  details().scrollTop = 100
  vi.mocked(window.scrollTo).mockClear()
  await user.click(within(details()).getByText("阅读本课全文"))
  await user.click(within(details()).getByRole("link", { name: "请求如何到达 Pod" }))
  expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  expect(details().scrollTop).toBe(0)
})
