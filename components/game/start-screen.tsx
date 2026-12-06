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
    <div className="absolute inset-0 flex items-center justify-center bg-background/40 p-3 sm:p-4">
      <div className={cn(panelClass, 'flex max-h-full w-full max-w-4xl touch-pan-y flex-col gap-3.5 overflow-y-auto p-4 sm:gap-5 sm:p-6 md:p-8')}>
        <div className="flex flex-col gap-1 text-center">
          <p className="text-base font-semibold text-accent sm:text-lg">ঢাকা বাস রাশ</p>
          <h2 className="text-balance font-display text-3xl leading-none text-foreground [text-shadow:3px_3px_0_var(--color-primary)] sm:text-4xl md:text-5xl">
            Dhaka Bus Rush
          </h2>
          <p className="text-pretty leading-relaxed text-muted-foreground">
            Your local bus, Mirpur to Motijheel. Dodge rickshaws, CNGs, cars and bikes, honk like a
            pro and pack in passengers. Kill three people and the police come after you.
          </p>
        </div>

        <div className="flex flex-col items-center gap-5 md:flex-row md:items-start md:gap-6">
          <BusPicker value={busModel} onChange={onSelectBus} />

          <ul className="grid grid-cols-2 gap-2 pointer-coarse:hidden md:gap-3">
            {CONTROLS.map((c) => (
              <li key={c.action} className="flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-1.5 text-sm">
                <kbd className="font-display text-xs text-accent">{c.keys}</kbd>
                <span className="text-right text-foreground">{c.action}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onStart}
            autoFocus
            className="rounded-lg bg-primary px-6 py-3 font-display text-xl text-primary-foreground shadow-[4px_4px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
          >
            Start driving
          </button>
          <p className="text-center text-xs text-muted-foreground pointer-coarse:hidden">or press Enter</p>
        </div>

        <CreatorCredit />
      </div>
    </div>
  )
}
