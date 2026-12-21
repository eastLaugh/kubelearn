import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog"
import { Button } from "@ui-sdk/react/button"
import { toggleFullscreen } from "../hooks"
import { Icon } from "./Icon"

const SHORTCUTS: [string, string][] = [
  ["空格", "播放、暂停或进入下一步"],
  ["← / →", "上一步或下一步"],
  ["N", "跳过等待或继续播放"],
  ["]", "切换倍速（1×、2×、4×）"],
  ["E", "展开或收起事件面板"],
  ["S", "切换集群图和时序图"],
  ["+ / −", "缩放示意图（需先聚焦）"],
  ["R", "从头开始本课"],
  ["D", "切换纯图模式"],
  ["F", "切换全屏"],
  ["?", "查看快捷键"],
]

export function ShortcutsDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button />} shortcut="shift+?" className="ibtn ghost" aria-label="键盘快捷键">
        <Icon name="keys" />
      </DialogTrigger>
      <DialogBackdrop className="backdrop" />
      <DialogContent className="dialog shortcuts">
        <div className="dialog-head">
          <DialogTitle className="dialog-title">键盘快捷键</DialogTitle>
          <DialogClose className="ibtn ghost" aria-label="关闭">
            <Icon name="close" />
          </DialogClose>
        </div>
        <dl className="shortcut-list">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt><kbd>{keys}</kbd></dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <div className="dialog-foot">
          <Button className="btn sm" onClick={toggleFullscreen}>
            <Icon name="full" size={13} />
            切换全屏
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
