import { useControls } from "@/views/controls"
import "./game-time-widget.css"

import type { JSX } from "react"

import { GAME_SPEEDS, worldActions } from "@/engine/store"
import { useWorld } from "@/hooks/useWorld"

/**
 * Fixed time widget - always visible
 */
export const GameTimeWidget = (): JSX.Element => {
  const t = useControls()
  const hour = useWorld((s) => s.gameTime.hour)
  const minute = useWorld((s) => s.gameTime.minute)
  const day = useWorld((s) => s.gameTime.day)
  const isPaused = useWorld((s) => s.isPaused)
  const timeScale = useWorld((s) => s.timeScale)

  const formattedHour = hour.toString().padStart(2, "0")
  const formattedMinute = minute.toString().padStart(2, "0")

  return (
    <div className="gameTimeWidget">
      <div className="gameTimeWidget__header">
        <div className="gameTimeWidget__timeDisplay">
          <div className="gameTimeWidget__clock">
            {formattedHour}:{formattedMinute}
            {timeScale > 1 && (
              <span className="gameTimeWidget__multiplier">
                x{timeScale}
              </span>
            )}
          </div>
          <div className="gameTimeWidget__day">{t("dayNumber", { day })}</div>
        </div>

        <button
          onClick={() => worldActions.togglePause()}
          className="gameTimeWidget__pauseButton"
          title={t(isPaused ? "resume" : "pause")}
        >
          {isPaused ? "▶" : "⏸"}
        </button>
      </div>

      <div className="gameTimeWidget__speedControls">
        {GAME_SPEEDS.map((speed) => (
          <button
            key={speed}
            aria-pressed={timeScale === speed}
            onClick={() => worldActions.setTimeScale(speed)}
            className={`gameTimeWidget__speedButton ${timeScale === speed ? "gameTimeWidget__speedButton--active" : ""}`}
          >
            x{speed}
          </button>
        ))}
      </div>
    </div>
  )
}
