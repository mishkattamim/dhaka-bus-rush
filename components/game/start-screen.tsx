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
    <div className="absolute inset-0 flex items-center justify-center bg-background/40 p-2 sm:p-3">
      <div className={cn(panelClass, 'flex w-full max-w-6xl flex-col gap-3 p-3 sm:gap-4 sm:p-4 md:p-6')}>
        <div className="flex flex-col gap-1 text-center">
          <p className="text-sm font-semibold text-accent sm:text-base">ঢাকা বাস রাশ</p>
          <h2 className="text-balance font-display text-2xl leading-none text-foreground [text-shadow:2px_2px_0_var(--color-primary)] sm:text-3xl md:text-4xl">
            Dhaka Bus Rush
          </h2>
          <p className="text-pretty text-xs leading-relaxed text-muted-foreground sm:text-sm md:text-base">
            Your local bus, Mirpur to Motijheel. Dodge rickshaws, CNGs, cars and bikes, honk like a
            pro and pack in passengers. Kill three people and the police come after you.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:gap-4 md:flex-row md:items-start md:gap-6">
          <div className="flex-1">
            <BusPicker value={busModel} onChange={onSelectBus} />
          </div>

          <ul className="flex-1 grid grid-cols-2 gap-1.5 pointer-coarse:hidden sm:gap-2 md:gap-2">
            {CONTROLS.map((c) => (
              <li key={c.action} className="flex items-center justify-between gap-1.5 rounded-md bg-muted px-2 py-1 text-[10px] sm:gap-2 sm:px-3 sm:py-1.5 sm:text-xs md:text-sm">
                <kbd className="font-display text-[9px] text-accent sm:text-xs">{c.keys}</kbd>
                <span className="text-right text-foreground">{c.action}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onStart}
            autoFocus
            className="rounded-lg bg-primary px-5 py-2 font-display text-lg text-primary-foreground shadow-[3px_3px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:px-6 sm:py-3 sm:text-xl md:px-8 md:py-4 md:text-2xl"
          >
            Start driving
          </button>
          <p className="text-center text-[10px] text-muted-foreground pointer-coarse:hidden sm:text-xs">or press Enter</p>
        </div>

        <CreatorCredit />
      </div>
    </div>
  )
}
