'use client'

import { RotateCw, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { CreatorCredit } from './creator-credit'
import { panelClass } from './game-hud'

interface MobileRotateScreenProps {
  onContinue: () => void
}

export function MobileRotateScreen({ onContinue }: MobileRotateScreenProps) {
  const [manualHint, setManualHint] = useState(false)
  const [busy, setBusy] = useState(false)

  const handleRotate = async () => {
    setBusy(true)
    try {
      const root = document.documentElement
      if (!document.fullscreenElement && root.requestFullscreen) {
        await root.requestFullscreen().catch(() => undefined)
      }
      const orientation = screen.orientation as (ScreenOrientation & { lock?: (mode: string) => Promise<void> }) | undefined
      if (orientation?.lock) {
        await orientation.lock('landscape')
        if (window.innerWidth > window.innerHeight) {
          onContinue()
          return
        }
      }
      setManualHint(true)
    } catch {
      setManualHint(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/85 p-4 backdrop-blur-sm">
      <div
        className={cn(panelClass, 'flex w-full max-w-sm flex-col items-center gap-4 p-6 text-center')}
        role="dialog"
        aria-labelledby="rotate-title"
      >
        <div className="relative flex size-20 items-center justify-center rounded-2xl border-2 border-accent bg-muted shadow-[3px_3px_0_var(--color-primary)]">
          <Smartphone className="size-10 animate-[spin_2.8s_ease-in-out_infinite] text-accent" aria-hidden="true" />
          <RotateCw className="absolute -right-2 -top-2 size-6 rounded-full border border-accent bg-primary p-1 text-primary-foreground" aria-hidden="true" />
        </div>

        <div className="flex flex-col gap-1">
          <p className="text-base font-semibold text-accent">ফোন ঘুরিয়ে নিন</p>
          <h2
            id="rotate-title"
            className="font-display text-3xl leading-none text-foreground [text-shadow:2px_2px_0_var(--color-primary)]"
          >
            Rotate Screen
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Flip your phone to landscape for the best Dhaka street view and driving controls.
          </p>
        </div>

        {manualHint && (
          <p className="rounded-md border border-accent/50 bg-muted px-3 py-2 text-xs text-accent">
            Turn your phone sideways manually (enable Auto-Rotate if locked), or continue in portrait below.
          </p>
        )}

        <div className="flex w-full flex-col gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleRotate}
            className="flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-display text-lg text-primary-foreground shadow-[4px_4px_0_var(--color-accent)] transition-transform active:translate-y-0.5 disabled:opacity-70"
          >
            <RotateCw className="size-5" aria-hidden="true" />
            Rotate to Landscape
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-lg border-2 border-accent/70 bg-muted/70 px-5 py-2.5 font-display text-sm text-foreground transition-colors active:bg-accent active:text-accent-foreground"
          >
            Continue to Main Menu
          </button>
        </div>

        <div className="w-full">
          <CreatorCredit />
        </div>
      </div>
    </div>
  )
}
