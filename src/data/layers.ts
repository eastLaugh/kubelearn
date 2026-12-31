import type { CSSProperties } from "react"
import type { Category, ClusterEvent, Layer } from "./types"

export const LAYERS: Record<Layer, { label: string; color: string; meaning: string }> = {
  api: { label: "API", color: "var(--l-api)", meaning: "发往 API Server 的请求" },
  state: { label: "存储", color: "var(--l-state)", meaning: "读写 etcd" },
  control: { label: "控制", color: "var(--l-control)", meaning: "Controller 和 Scheduler 通过 watch 接收变更" },
  node: { label: "Node", color: "var(--l-node)", meaning: "kubelet 和容器运行时" },
  net: { label: "网络", color: "var(--l-net)", meaning: "网络中传输的数据包" },
  drop: { label: "异常", color: "var(--l-drop)", meaning: "请求被拒绝、操作失败或进程被终止" },
}

/** An event's color, as the --c its badge or dot reads. */
export const layerStyle = (e: Pick<ClusterEvent, "layer">) => ({ "--c": LAYERS[e.layer].color }) as CSSProperties

export const LEGEND: Layer[] = ["api", "state", "control", "node", "net"]

/** The order lessons are grouped in: from the wire up to the app, then what guards all of it. */
export const CATEGORIES: Category[] = ["network", "node", "control", "app", "security"]

export const CATEGORY_NAME: Record<Category, string> = {
  network: "网络",
  node: "Node",
  control: "Control Plane",
  app: "应用",
  security: "安全",
}
