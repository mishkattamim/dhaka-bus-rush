'use client'

import type { ReactNode } from 'react'
import type { InputKey } from '@/lib/game/engine'
import { cn } from '@/lib/utils'

interface HoldButtonProps {
  label: string
  inputKey: InputKey
  onInput: (key: InputKey, pressed: boolean) => void
  className?: string
  children: ReactNode
}

function HoldButton({ label, inputKey, onInput, className, children }: HoldButtonProps) {
  const release = () => onInput(inputKey, false)
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'flex touch-none select-none flex-col items-center justify-center border-2 transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-none',
        className,
      )}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        onInput(inputKey, true)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  )
}

function SteerIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={cn('size-8 sm:size-9', direction === 'right' && '-scale-x-100')}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M19 9L7 20L19 31V24H31C32.6569 24 34 22.6569 34 21V19C34 17.3431 32.6569 16 31 16H19V9Z"
        fill="currentColor"
        stroke="var(--accent)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M24 20H30" stroke="var(--background)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function GasPedalIcon() {
  return (
    <svg viewBox="0 0 40 48" className="h-10 w-8 sm:h-12 sm:w-10" fill="none" aria-hidden="true">
      <rect x="7" y="5" width="26" height="38" rx="5" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="2.4" />
      <path d="M13 18L20 11L27 18" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 26L20 19L27 26" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="12" y1="32" x2="28" y2="32" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="12" y1="37" x2="28" y2="37" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function BrakePedalIcon() {
  return (
    <svg viewBox="0 0 40 44" className="h-9 w-8 sm:h-10 sm:w-9" fill="none" aria-hidden="true">
      <rect x="6" y="6" width="28" height="32" rx="5" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="2.4" />
      <line x1="11" y1="13" x2="29" y2="13" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <line x1="11" y1="19" x2="29" y2="19" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M14 25L20 31L26 25" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function HandbrakeIcon() {
  return (
    <svg viewBox="0 0 36 36" className="size-7 sm:size-8" fill="none" aria-hidden="true">
      <polygon
        points="11,3 25,3 33,11 33,25 25,33 11,33 3,25 3,11"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="18" r="6" stroke="var(--accent)" strokeWidth="2.4" />
      <line x1="13.5" y1="22.5" x2="22.5" y2="13.5" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

function BusHornIcon() {
  return (
    <svg viewBox="0 0 40 40" className="size-7 sm:size-8" fill="none" aria-hidden="true">
      <path
        d="M7 22C7 19.7909 8.79086 18 11 18H16L27 11V29L16 22H11C8.79086 22 7 20.2091 7 22Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M13 22V28H16.5L18.5 23.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M31 15C33 17.5 33 22.5 31 25" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M34.5 12C37.5 16 37.5 24 34.5 28" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

export function TouchControls({
  onInput,
  onHornDown,
  onHornUp,
  visible = false,
}: {
  onInput: (key: InputKey, pressed: boolean) => void
  onHornDown: () => void
  onHornUp: () => void
  visible?: boolean
}) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-0 items-end justify-between px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 sm:pb-4',
        visible ? 'flex' : 'hidden pointer-coarse:flex',
      )}
    >
      <div className="pointer-events-auto flex items-end gap-2.5 sm:gap-3">
        <HoldButton
          label="Steer left"
          inputKey="left"
          onInput={onInput}
          className="size-16 rounded-2xl border-accent bg-background/85 text-foreground shadow-[3px_3px_0_var(--color-primary)] backdrop-blur-sm active:bg-accent active:text-accent-foreground sm:size-20"
        >
          <SteerIcon direction="left" />
          <span className="font-display text-[9px] tracking-wider text-accent">LEFT</span>
        </HoldButton>
        <HoldButton
          label="Steer right"
          inputKey="right"
          onInput={onInput}
          className="size-16 rounded-2xl border-accent bg-background/85 text-foreground shadow-[3px_3px_0_var(--color-primary)] backdrop-blur-sm active:bg-accent active:text-accent-foreground sm:size-20"
        >
          <SteerIcon direction="right" />
          <span className="font-display text-[9px] tracking-wider text-accent">RIGHT</span>
        </HoldButton>
      </div>

      <div className="pointer-events-auto flex items-end gap-2 sm:gap-3">
        <div className="flex flex-col items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            aria-label="Horn, hold to shout"
            onPointerDown={(e) => {
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
              onHornDown()
            }}
            onPointerUp={onHornUp}
            onPointerCancel={onHornUp}
            onLostPointerCapture={onHornUp}
            onContextMenu={(e) => e.preventDefault()}
            className="flex size-14 touch-none select-none flex-col items-center justify-center rounded-full border-2 border-foreground bg-accent text-accent-foreground shadow-[3px_3px_0_var(--color-primary)] transition-transform active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:size-16"
          >
            <BusHornIcon />
            <span className="font-display text-[8px] leading-none">HORN</span>
          </button>
          <HoldButton
            label="Hard brake"
            inputKey="brake"
            onInput={onInput}
            className="size-14 rounded-2xl border-primary bg-background/85 text-primary shadow-[3px_3px_0_var(--color-accent)] backdrop-blur-sm active:bg-primary active:text-primary-foreground sm:size-16"
          >
            <HandbrakeIcon />
            <span className="font-display text-[8px] leading-none text-foreground">STOP</span>
          </HoldButton>
        </div>

        <HoldButton
          label="Brake or reverse"
          inputKey="down"
          onInput={onInput}
          className="h-20 w-14 rounded-2xl border-primary bg-background/85 text-primary shadow-[3px_3px_0_var(--color-accent)] backdrop-blur-sm active:bg-primary active:text-primary-foreground sm:h-24 sm:w-16"
        >
          <BrakePedalIcon />
          <span className="font-display text-[9px] tracking-wider text-foreground">REV</span>
        </HoldButton>

        <HoldButton
          label="Accelerate"
          inputKey="up"
          onInput={onInput}
          className="h-24 w-16 rounded-2xl border-secondary bg-background/85 text-secondary shadow-[3px_3px_0_var(--color-accent)] backdrop-blur-sm active:bg-secondary active:text-secondary-foreground sm:h-28 sm:w-20"
        >
          <GasPedalIcon />
          <span className="font-display text-[10px] tracking-wider text-accent">GAS</span>
        </HoldButton>
      </div>
    </div>
  )
}
