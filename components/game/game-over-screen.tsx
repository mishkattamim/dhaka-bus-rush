import type { BusModelId } from '@/lib/game/bus-catalog'
import type { GameSnapshot } from '@/lib/game/engine'
import { cn } from '@/lib/utils'
import { BusPicker } from './bus-picker'
import { CreatorCredit } from './creator-credit'
import { panelClass } from './game-hud'

function rankFor(taka: number) {
  if (taka < 200) return { bn: 'শিক্ষানবিশ', en: 'Trainee driver' }
  if (taka < 600) return { bn: 'লোকাল ওস্তাদ', en: 'Local bus ustad' }
  if (taka < 1200) return { bn: 'রাস্তার রাজা', en: 'King of the road' }
  return { bn: 'ঢাকার কিংবদন্তি', en: 'Dhaka road legend' }
}

interface GameOverScreenProps {
  graphics?: React.ReactNode
  snapshot: GameSnapshot
  onRestart: () => void
  onSelectBus: (id: BusModelId) => void
}

export function GameOverScreen({ graphics, snapshot, onRestart, onSelectBus }: GameOverScreenProps) {
  const arrested = snapshot.endReason === 'arrested'
  const train = snapshot.endReason === 'train'
  const rank = rankFor(snapshot.taka)
  const stats = [
    { label: 'Passengers', value: snapshot.passengers },
    { label: 'Stops served', value: snapshot.stopsServed },
    { label: 'Close shaves', value: snapshot.nearMisses },
    { label: 'Crashes', value: snapshot.crashes },
    { label: 'Police escapes', value: snapshot.policeEscapes },
    { label: 'Distance', value: `${snapshot.distanceKm.toFixed(1)} km` },
    { label: 'Bus health', value: `${snapshot.health}%` },
  ]

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-background/50 p-3 sm:p-4">
      <div className={cn(panelClass, 'flex max-h-full w-full max-w-md touch-pan-y flex-col gap-3.5 overflow-y-auto p-4 sm:gap-5 sm:p-6 md:p-8')} role="dialog" aria-labelledby="game-over-title">
        <div className="flex flex-col gap-1 text-center">
          <h2 id="game-over-title" className="font-display text-4xl leading-none text-foreground [text-shadow:3px_3px_0_var(--color-primary)]">
            {arrested ? 'Arrested!' : train ? 'Hit by a train!' : 'Bus wrecked!'}
          </h2>
          <p className="text-muted-foreground">
            {arrested
              ? 'ধরা খাইছেন! Spending the night at Ramna Thana.'
              : train
                ? 'ট্রেনের সাথে পাঙ্গা! The railgate was down for a reason.'
                : 'বাস শেষ! Straight to the garage in Gabtoli.'}
          </p>
        </div>

        <div className="flex flex-col items-center rounded-lg bg-muted py-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Total fare</span>
          <span className="font-display text-5xl text-accent">
            <span className="mr-1 font-sans font-bold">{'৳'}</span>
            {snapshot.taka.toLocaleString('en-US')}
          </span>
          <span className="mt-1 text-lg font-semibold text-foreground">
            {rank.bn} · {rank.en}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col rounded-md border border-accent/40 px-3 py-1.5">
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd className="font-display text-lg text-foreground">{s.value}</dd>
            </div>
          ))}
        </dl>

        {graphics}
        <BusPicker value={snapshot.busModel} onChange={onSelectBus} />

        <button
          type="button"
          onClick={onRestart}
          autoFocus
          className="rounded-lg bg-primary px-6 py-3 font-display text-xl text-primary-foreground shadow-[4px_4px_0_var(--color-accent)] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
        >
          Drive again
        </button>

        <CreatorCredit />
      </div>
    </div>
  )
}
