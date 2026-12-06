import type { BusModelId } from '@/lib/game/bus-catalog'
import { cn } from '@/lib/utils'
import { BusPicker } from './bus-picker'
import { CreatorCredit } from './creator-credit'
import { panelClass } from './game-hud'

const CONTROLS = [
  { keys: 'W / ↑', action: 'Gas' },
  { keys: 'S / ↓', action: 'Brake / reverse' },
  { keys: 'A D / ← →', action: 'Steer' },
  { keys: 'Space', action: 'Hard brake' },
  { keys: 'H', action: 'Horn (hold to shout)' },
  { keys: 'C', action: 'Camera' },
  { keys: 'P', action: 'Pause' },
  { keys: 'M', action: 'Mute' },
]

interface StartScreenProps {
  busModel: BusModelId
  onSelectBus: (id: BusModelId) => void
  onStart: () => void
}

export function StartScreen({ busModel, onSelectBus, onStart }: StartScreenProps) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/40 p-2 sm:p-3 md:p-4">
      <div className={cn(panelClass, 'flex w-full max-w-6xl flex-col gap-2 p-3 sm:gap-3 sm:p-4 md:gap-4 md:p-5')}>
        <div className="flex flex-col gap-0.5 text-center">
          <p className="text-xs font-semibold text-accent sm:text-sm">ঢাকা বাস রাশ</p>
          <h2 className="text-balance font-display text-xl leading-tight text-foreground [text-shadow:2px_2px_0_var(--color-primary)] sm:text-2xl md:text-3xl">
            Dhaka Bus Rush
          </h2>
          <p className="text-pretty text-[10px] leading-tight text-muted-foreground sm:text-xs md:text-sm">
            Your local bus, Mirpur to Motijheel. Dodge rickshaws, CNGs, cars and bikes, honk like a
            pro and pack in passengers. Kill three people and the police come after you.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:gap-3 md:flex-row md:gap-4">
          <div className="flex-1">
            <BusPicker value={busModel} onChange={onSelectBus} />
          </div>

          <ul className="flex-1 grid grid-cols-2 gap-1 pointer-coarse:hidden sm:gap-1.5 md:gap-2">
            {CONTROLS.map((c) => (
              <li key={c.action} className="flex items-center justify-between gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[9px] sm:gap-1.5 sm:px-2 sm:py-1 sm:text-[10px] md:px-2.5 md:py-1 md:text-xs">
                <kbd className="font-display text-[8px] text-accent sm:text-[9px] md:text-[10px]">{c.keys}</kbd>
                <span className="text-right text-foreground">{c.action}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={onStart}
            autoFocus
            className="rounded-lg bg-primary px-4 py-2 font-display text-base text-primary-foreground shadow-[3px_3px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:px-5 sm:py-2.5 sm:text-lg md:px-6 md:py-3 md:text-xl"
          >
            Start driving
          </button>
          <p className="text-center text-[9px] text-muted-foreground pointer-coarse:hidden sm:text-[10px]">or press Enter</p>
        </div>

        <CreatorCredit />
      </div>
    </div>
  )
}
