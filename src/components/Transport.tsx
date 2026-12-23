import { Button } from "@ui-sdk/react/button"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip"
import type { ReactElement } from "react"
import { timeline } from "../playback"
import { SPEEDS, useApp, useLesson, type PauseAfter } from "../store"
import { Icon, type IconName } from "./Icon"

const PAUSES: { value: PauseAfter; label: string; hint: string }[] = [
  { value: "none", label: "不暂停", hint: "连续播放到本课小结" },
  { value: "step", label: "每步", hint: "每个步骤结束后暂停" },
  { value: "event", label: "每个事件", hint: "每个事件结束后暂停，点击「下一个事件」继续" },
]

function Settings() {
  const speed = useApp((s) => s.speed)
  const pauseAfter = useApp((s) => s.pauseAfter)
  const s = useApp.getState

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger render={<ToolbarButton /> as ReactElement} />} className="ibtn ghost" aria-label="播放设置" data-fast={speed > 1 || undefined}>
          <Icon name="sliders" />
          {speed > 1 && <span className="speed-tag">{speed}×</span>}
        </TooltipTrigger>
        <TooltipContent className="tip">播放设置</TooltipContent>
      </Tooltip>
      <PopoverContent className="popover settings" side="top" sideOffset={10}>
        <PopoverTitle className="sr-only">暂停与倍速</PopoverTitle>
        <div className="setting">
          <span>何时暂停</span>
          <SegmentedControl aria-label="何时暂停" className="seg" value={pauseAfter} onValueChange={(v) => v && s().setPauseAfter(v as PauseAfter)}>
            <SegmentedControlIndicator className="seg-indicator" />
            {PAUSES.map((p) => (
              <SegmentedControlItem key={p.value} value={p.value} title={p.hint}>{p.label}</SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        <div className="setting">
          <span>倍速 <kbd>]</kbd></span>
          <SegmentedControl aria-label="倍速" className="seg" value={String(speed)} onValueChange={(v) => v && s().setSpeed(Number(v))}>
            <SegmentedControlIndicator className="seg-indicator" />
            {SPEEDS.map((x) => (
              <SegmentedControlItem key={x} value={String(x)}>{x}×</SegmentedControlItem>
            ))}
          </SegmentedControl>
        </div>
        <Button className="btn sm restart" onClick={() => s().restart()}>
          <Icon name="replay" size={12} />
          从头开始 <kbd>R</kbd>
        </Button>
      </PopoverContent>
    </Popover>
  )
}

/** Play, step back and settings, centered under the diagram like a video player. */
export function Transport() {
  const lesson = useLesson()
  const mode = useApp((s) => s.mode)
  const step = useApp((s) => s.step)
  const revealed = useApp((s) => s.revealed)
  const finished = useApp((s) => s.finished)
  const pauseAfter = useApp((s) => s.pauseAfter)
  const s = useApp.getState
  const t = timeline(lesson)
  const playing = mode === "play"
  const stepDone = step >= 0 && revealed >= (t.end[step] ?? 0)
  const midStep = step >= 0 && revealed > t.start[step] && !stepDone
  const last = step >= lesson.steps.length - 1

  const [icon, label]: [IconName, string] = playing
    ? ["pause", "暂停"]
    : finished
      ? ["replay", "重新播放"]
      : stepDone && !last
        ? ["next", "下一步"]
        : stepDone && last
          ? ["right", "小结"]
          : midStep && pauseAfter === "event"
            ? ["right", "下一个事件"]
            : ["play", step < 0 ? "播放" : "继续"]

  return (
    <Toolbar aria-label="播放控制" className="transport">
      <Tooltip>
        <TooltipTrigger render={<ToolbarButton onClick={() => s().prevStep()} disabled={step < 0} /> as ReactElement} className="ibtn ghost" aria-label="上一步">
          <Icon name="prev" />
        </TooltipTrigger>
        <TooltipContent className="tip">上一步 <kbd>←</kbd></TooltipContent>
      </Tooltip>
      <ToolbarButton render={<Button />} className="btn primary play" data-attention={(stepDone || midStep) && !playing && !finished ? "" : undefined} onClick={() => s().togglePlay()}>
        <Icon name={icon} size={12} />
        {label}
      </ToolbarButton>
      <Settings />
    </Toolbar>
  )
}
