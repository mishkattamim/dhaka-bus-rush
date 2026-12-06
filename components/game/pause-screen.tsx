import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CreatorCredit } from './creator-credit'
import { panelClass } from './game-hud'

interface PauseScreenProps {
  onResume: () => void
  onRestart: () => void
}

export function PauseScreen({ onResume, onRestart }: PauseScreenProps) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/50 p-3 sm:p-4">
      <div className={cn(panelClass, 'flex max-h-full w-full max-w-sm touch-pan-y flex-col items-center gap-4 overflow-y-auto p-5 sm:p-8')} role="dialog" aria-labelledby="pause-title">
        <h2 id="pause-title" className="font-display text-4xl text-foreground">
          Cha break
        </h2>
        <p className="text-center text-muted-foreground">Paused — the traffic will wait. For once.</p>
        <div className="flex w-full flex-col gap-3">
          <button
            type="button"
            onClick={onResume}
            autoFocus
            className="rounded-lg bg-primary px-6 py-3 font-display text-xl text-primary-foreground shadow-[4px_4px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="flex items-center justify-center gap-2 rounded-lg border-2 border-accent px-6 py-2.5 font-display text-lg text-foreground transition-colors hover:bg-accent/15"
          >
            <RotateCcw className="size-5" aria-hidden="true" />
            Restart journey
          </button>
        </div>
        <div className="w-full">
          <CreatorCredit />
        </div>
      </div>
    </div>
  )
}
