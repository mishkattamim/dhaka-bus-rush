'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DhakaBusGame as Engine, GameSnapshot, InputKey, ToastTone } from '@/lib/game/engine'
import { GraphicsPicker } from './graphics-picker'
import { GameHud } from './game-hud'
import { GameOverScreen } from './game-over-screen'
import { MobileRotateScreen } from './mobile-rotate-screen'
import { PauseScreen } from './pause-screen'
import { StartScreen } from './start-screen'
import { type Toast, ToastStack } from './toast-stack'
import { TouchControls } from './touch-controls'

async function loadFonts(stack: string) {
  if (!('fonts' in document)) return
  const wait = Promise.all([
    document.fonts.load(`700 48px ${stack}`, 'ঢাকা বাস'),
    document.fonts.load(`600 20px ${stack}`, 'DHAKA'),
  ]).catch(() => undefined)
  await Promise.race([wait, new Promise((resolve) => setTimeout(resolve, 2500))])
}

export function DhakaBusGame() {
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<Engine | null>(null)
  const toastId = useRef(0)
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [isLandscape, setIsLandscape] = useState(true)
  const [rotateDismissed, setRotateDismissed] = useState(false)

  useEffect(() => {
    const coarse = window.matchMedia('(pointer: coarse)')
    const syncDevice = () => {
      const mobile =
        coarse.matches || (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 900)
      setIsMobile(mobile)
      setIsLandscape(window.innerWidth >= window.innerHeight)
    }
    syncDevice()
    window.addEventListener('resize', syncDevice)
    window.addEventListener('orientationchange', syncDevice)
    coarse.addEventListener('change', syncDevice)
    return () => {
      window.removeEventListener('resize', syncDevice)
      window.removeEventListener('orientationchange', syncDevice)
      coarse.removeEventListener('change', syncDevice)
    }
  }, [])

  const pushToast = useCallback((text: string, tone: ToastTone) => {
    const id = ++toastId.current
    setToasts([{ id, text, tone }])
    window.setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id))
    }, 2200)
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let cancelled = false
    let engine: Engine | null = null

    const boot = async () => {
      const stack = getComputedStyle(document.body).fontFamily
      await loadFonts(stack)
      const { DhakaBusGame: GameEngine } = await import('@/lib/game/engine')
      if (cancelled) return
      try {
        engine = new GameEngine(container, { onSnapshot: setSnapshot, onToast: pushToast }, stack)
        engineRef.current = engine
        ;(window as unknown as { __v0game: Engine }).__v0game = engine
      } catch (err) {
        console.error('[v0] Failed to start game engine', err)
        setError('WebGL is not available in this browser.')
      }
    }
    void boot()

    return () => {
      cancelled = true
      engine?.dispose()
      engineRef.current = null
    }
  }, [pushToast])

  const setInput = useCallback((key: InputKey, pressed: boolean) => {
    engineRef.current?.setInput(key, pressed)
  }, [])

  const status = snapshot?.status ?? 'loading'
  const graphics = snapshot && <GraphicsPicker value={snapshot.graphics} onChange={q=>engineRef.current?.setGraphics(q)} />

  return (
    <main className="relative h-dvh w-full touch-none select-none overflow-hidden bg-background">
      <h1 className="sr-only">Dhaka Bus Rush — a 3D low poly bus driving game</h1>
      <div ref={containerRef} className="absolute inset-0" />

      {status === 'loading' && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-background">
          <p className="animate-pulse font-display text-2xl text-accent">Loading Dhaka…</p>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-background p-6 text-center">
          <p className="text-lg text-foreground">{error}</p>
        </div>
      )}

      {snapshot && (status === 'playing' || status === 'paused') && (
        <GameHud
          snapshot={snapshot}
          mobile={isMobile}
          onPause={() => engineRef.current?.togglePause()}
          onMute={() => engineRef.current?.toggleMute()}
          onCamera={() => engineRef.current?.cycleCamera()}
        />
      )}
      {status === 'playing' && (
        <>
          <ToastStack toasts={toasts} mobile={isMobile} offsetBelowRail={Boolean(snapshot?.railCrossing)} />
          <TouchControls
            onInput={setInput}
            onHornDown={() => engineRef.current?.hornDown()}
            onHornUp={() => engineRef.current?.hornUp()}
            visible={isMobile}
          />
        </>
      )}
      {snapshot && status === 'ready' && isMobile && !isLandscape && !rotateDismissed && (
        <MobileRotateScreen onContinue={() => setRotateDismissed(true)} />
      )}
      {snapshot && status === 'ready' && (!isMobile || isLandscape || rotateDismissed) && (
        <StartScreen
          graphics={graphics}
          busModel={snapshot.busModel}
          onSelectBus={(id) => engineRef.current?.selectBus(id)}
          onStart={() => engineRef.current?.start()}
        />
      )}
      {status === 'paused' && (
        <PauseScreen
          graphics={graphics}
          onResume={() => engineRef.current?.togglePause()}
          onRestart={() => engineRef.current?.start()}
        />
      )}
      {snapshot && status === 'over' && (
        <GameOverScreen
          graphics={graphics}
          snapshot={snapshot}
          onRestart={() => engineRef.current?.start()}
          onSelectBus={(id) => engineRef.current?.selectBus(id)}
        />
      )}
    </main>
  )
}
