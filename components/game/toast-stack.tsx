import type { ToastTone } from '@/lib/game/engine'
import { cn } from '@/lib/utils'

export interface Toast {
  id: number
  text: string
  tone: ToastTone
}

const TONE_CLASS: Record<ToastTone, string> = {
  good: 'bg-secondary text-secondary-foreground',
  bad: 'bg-primary text-primary-foreground',
  info: 'bg-accent text-accent-foreground',
}

export function ToastStack({ toasts }: { toasts: Toast[] }) {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-20 flex flex-col items-center gap-2 px-4 sm:top-28 md:top-36"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <p
          key={toast.id}
          className={cn(
            'animate-in fade-in slide-in-from-top-2 rounded-md px-4 py-1.5 text-center text-sm font-semibold shadow-[3px_3px_0_var(--color-background)] md:text-base',
            TONE_CLASS[toast.tone],
          )}
        >
          {toast.text}
        </p>
      ))}
    </div>
  )
}
