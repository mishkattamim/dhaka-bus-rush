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

export function ToastStack({
  toasts,
  mobile = false,
  offsetBelowRail = false,
}: {
  toasts: Toast[]
  mobile?: boolean
  offsetBelowRail?: boolean
}) {
  const mobileTop = offsetBelowRail ? 'top-48' : 'top-44'
  return (
    <div
      className={cn(
        'pointer-events-none absolute flex flex-col gap-1.5',
        mobile
          ? cn('left-0 max-w-[46vw] items-start pl-[max(0.625rem,env(safe-area-inset-left))] pr-2', mobileTop)
          : 'inset-x-0 top-44 items-center px-4 md:top-48 pointer-coarse:left-0 pointer-coarse:right-auto pointer-coarse:top-44 pointer-coarse:max-w-[46vw] pointer-coarse:items-start pointer-coarse:pl-[max(0.625rem,env(safe-area-inset-left))] pointer-coarse:pr-2',
      )}
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <p
          key={toast.id}
          className={cn(
            'animate-in fade-in slide-in-from-top-2 rounded-md font-semibold shadow-[3px_3px_0_var(--color-background)]',
            mobile
              ? 'px-2.5 py-1 text-left text-[11px] leading-snug'
              : 'px-4 py-1.5 text-center text-sm md:text-base pointer-coarse:px-2.5 pointer-coarse:py-1 pointer-coarse:text-left pointer-coarse:text-[11px] pointer-coarse:leading-snug',
            TONE_CLASS[toast.tone],
          )}
        >
          {toast.text}
        </p>
      ))}
    </div>
  )
}
