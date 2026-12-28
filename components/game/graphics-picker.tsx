import type { Graphics } from '@/lib/game/engine'

export function GraphicsPicker({value,onChange}:{value:Graphics;onChange:(quality:Graphics)=>void}) {
  return (
    <fieldset className="w-full rounded-lg bg-muted p-2">
      <legend className="px-2 text-xs font-semibold text-foreground">Graphics · গ্রাফিক্স</legend>
      <div className="grid grid-cols-3 gap-1">
        {(['Low','Medium','High'] as const).map(q=>(
          <button key={q} type="button" aria-pressed={value===q} onClick={()=>onChange(q)}
            className="rounded-md py-2 text-sm font-semibold text-foreground hover:bg-accent/15 aria-pressed:bg-accent aria-pressed:text-background">
            {q}
          </button>
        ))}
      </div>
    </fieldset>
  )
}
