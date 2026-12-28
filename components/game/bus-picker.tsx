import { BUS_MODELS, type BusModelId, getBusModel } from '@/lib/game/bus-catalog'
import { cn } from '@/lib/utils'

const MAX = { speed: 28, accel: 9.8, armor: 1 / 0.65 }

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 text-xs text-muted-foreground">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-background">
        <div className="h-full bg-accent" style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
    </div>
  )
}

export function BusPicker({ value, onChange }: { value: BusModelId; onChange: (id: BusModelId) => void }) {
  const selected = getBusModel(value)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold text-foreground">
        Choose your bus <span className="text-muted-foreground">· বাস বাছাই করুন</span>
      </legend>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label="Bus model">
        {BUS_MODELS.map((bus) => {
          const active = bus.id === value
          return (
            <button
              key={bus.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(bus.id)}
              className={cn(
                'flex flex-col gap-1 rounded-md border-2 bg-muted p-1.5 text-left transition-colors',
                active ? 'border-accent' : 'border-transparent hover:border-accent/40',
              )}
            >
              <div className="flex h-5 [@media(max-height:450px)]:h-3 overflow-hidden rounded-sm" aria-hidden="true">
                {bus.swatch.map((color, i) => (
                  <span key={color} className={i === 0 ? 'flex-[3]' : 'flex-1'} style={{ backgroundColor: color }} />
                ))}
              </div>
              <span className="text-xs font-semibold leading-tight sm:text-sm text-foreground">{bus.name}</span>
              <span className="text-xs leading-tight text-muted-foreground">{bus.bn}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2" aria-live="polite">
        <p className="text-pretty [@media(max-height:380px)]:hidden text-xs leading-snug text-foreground">{selected.blurb}</p>
        <Stat label="Top speed" value={selected.maxSpeed / MAX.speed} />
        <Stat label="Pickup" value={selected.accel / MAX.accel} />
        <Stat label="Toughness" value={1 / selected.armor / MAX.armor} />
      </div>
    </fieldset>
  )
}
