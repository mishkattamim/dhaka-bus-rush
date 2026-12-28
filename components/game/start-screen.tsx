import type { BusModelId } from '@/lib/game/bus-catalog'
import { cn } from '@/lib/utils'
import { BusPicker } from './bus-picker'
import { CreatorCredit } from './creator-credit'
import { panelClass } from './game-hud'

interface StartScreenProps {
  graphics: React.ReactNode
  busModel: BusModelId
  onSelectBus: (id: BusModelId) => void
  onStart: () => void
}

export function StartScreen({ graphics, busModel, onSelectBus, onStart }: StartScreenProps) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/40 p-2 sm:p-4">
    <div
    className={cn(
      panelClass,
      'flex max-h-full touch-pan-y overflow-y-auto w-full max-w-lg flex-col gap-3 p-4 sm:gap-4 sm:p-5 landscape:max-w-4xl landscape:flex-row landscape:items-start landscape:gap-5 landscape:p-3.5 md:max-w-4xl md:flex-row md:items-start md:gap-6 md:p-6 [@media(max-height:450px)]:p-2'
    )}
    >
    {/* Left Column: Title, Description, Start Button & Credit */}
    <div className="flex flex-1 min-w-0 flex-col self-stretch justify-between gap-2.5 text-center landscape:gap-2">
    <div className="flex flex-col gap-0.5">
    <p className="text-[11px] font-semibold text-accent sm:text-xs">ঢাকা বাস রাশ</p>
    <h2 className="text-balance font-display text-2xl leading-none text-foreground [text-shadow:2px_2px_0_var(--color-primary)] sm:text-3xl">
    Dhaka Bus Rush
    </h2>
    <p className="mt-1 [@media(max-height:380px)]:hidden text-pretty text-[11px] leading-snug text-muted-foreground sm:text-xs">
    Pull into the yellow bay for passengers. Missed it? Turn back within 300 m.
    </p>
    </div>

    {graphics}
    <div className="flex flex-col items-center gap-1">
    <button
    type="button"
    onClick={onStart}
    autoFocus
    className="w-full rounded-lg bg-primary px-5 py-2.5 font-display text-base text-primary-foreground shadow-[3px_3px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:text-lg"
    >
    Start driving
    </button>
    <p className="text-center [@media(max-height:450px)]:hidden text-[10px] text-muted-foreground pointer-coarse:hidden">
    or press Enter
    </p>
    </div>

    <CreatorCredit />
    </div>

    {/* Right Column: Bus Picker + Stats */}
    <div className="min-w-0 flex-[1.25] landscape:text-xs">
    <BusPicker value={busModel} onChange={onSelectBus} />
    </div>
    </div>
    </div>
  )
}
