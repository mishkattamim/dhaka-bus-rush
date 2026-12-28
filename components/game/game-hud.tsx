import { Camera, MapPin, Pause, Siren, TrainFront, Users, Volume2, VolumeX } from 'lucide-react'
import type { GameSnapshot } from '@/lib/game/engine'
import { cn } from '@/lib/utils'

export const panelClass =
  'rounded-lg border-2 border-accent bg-background/85 shadow-[4px_4px_0_var(--color-primary)] backdrop-blur-sm'

interface GameHudProps {
  snapshot: GameSnapshot
  mobile?: boolean
  onPause: () => void
  onMute: () => void
  onCamera: () => void
}

function PolicePanel({ snapshot }: { snapshot: GameSnapshot }) {
  const { chaseTimeLeft, catchProgress, policeDistance, heat } = snapshot

  if (chaseTimeLeft !== null) {
    const danger = catchProgress > 0
    return (
      <div
        className={cn(panelClass, 'flex min-w-40 flex-col items-center gap-1 px-4 py-2 border-police-blue animate-[police-flash_0.6s_steps(2)_infinite]')}
        role="timer"
        aria-label={`Police escape, ${Math.ceil(chaseTimeLeft)} seconds out of view remaining`}
      >
        <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-primary">
          <Siren className="size-4" aria-hidden="true" />
          পুলিশ ধাওয়া
        </span>
        <span className="font-display text-2xl leading-tight text-foreground md:text-3xl">
          {Math.ceil(chaseTimeLeft)}s
        </span>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="meter" aria-label="Getting caught" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(catchProgress * 100)}>
          <div className="h-full bg-primary transition-[width]" style={{ width: `${catchProgress * 100}%` }} />
        </div>
        <span className={cn('text-xs', danger ? 'font-semibold text-primary' : 'text-muted-foreground')}>
          {danger ? 'Reverse or steer away!' : snapshot.roadblock ? 'Roadblock ahead!' :
            snapshot.policeVisible ? 'In view · Timer paused' :
            policeDistance !== null ? `Escaping · ${policeDistance} m` : ''}
        </span>
      </div>
    )
  }

  const pips = snapshot.killsForChase
  const lit = snapshot.kills
  return (
    <div className={cn(panelClass, 'flex flex-col items-center gap-1 px-4 py-2')}>
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Wanted</span>
      <div
        className="flex gap-1"
        role="meter"
        aria-label={`Wanted: ${lit} of ${pips} kills before the police come`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(heat * 100)}
      >
        {Array.from({ length: pips }, (_, i) => (
          <Siren
            key={i}
            className={cn('size-5', i < lit ? 'text-primary' : 'text-muted')}
            aria-hidden="true"
          />
        ))}
      </div>
    </div>
  )
}

export function GameHud({ snapshot, mobile = false, onPause, onMute, onCamera }: GameHudProps) {
  const { taka, passengers, health, speedKmh, nextStop, muted } = snapshot
  const segments = 10
  const filled = Math.ceil((health / 100) * segments)
  const arrived = Math.abs(nextStop.distance) < 7

  const railBanner = snapshot.railCrossing && (
    <div
      className={cn(
        panelClass,
        'flex items-center gap-1.5',
        mobile
          ? 'px-2.5 py-1 text-[11px] leading-snug'
          : 'gap-2 px-4 py-1.5 text-sm pointer-coarse:px-2.5 pointer-coarse:py-1 pointer-coarse:text-[11px]',
        snapshot.railCrossing.closed && 'border-primary animate-[police-flash_0.6s_steps(2)_infinite]',
      )}
      role="status"
    >
      <TrainFront className={cn('shrink-0 text-accent', mobile ? 'size-3.5' : 'size-4 pointer-coarse:size-3.5')} aria-hidden="true" />
      <span className="font-semibold text-foreground">রেলগেট</span>
      <span className={cn('font-semibold', snapshot.railCrossing.closed ? 'text-primary' : 'text-secondary')}>
        {snapshot.railCrossing.closed ? (mobile ? 'Stop' : 'Closed — train coming!') : 'Open'}
      </span>
      <span className="font-display text-accent">{snapshot.railCrossing.distance} m</span>
    </div>
  )

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-2.5 pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] pt-[max(0.625rem,env(safe-area-inset-top))] sm:p-3 md:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className={cn(panelClass, 'flex flex-col px-2.5 py-1.5 sm:px-3 sm:py-2')}>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">ভাড়া · Fare</span>
          <span className="font-display text-xl leading-tight text-accent sm:text-2xl md:text-3xl">
            <span className="mr-0.5 font-sans font-bold">{'৳'}</span>
            {taka.toLocaleString('en-US')}
          </span>
          <span className="flex items-center gap-1 text-xs text-foreground sm:text-sm">
            <Users className="size-3.5 sm:size-4" aria-hidden="true" />
            {passengers} passengers
          </span>
        </div>

        <div className="flex flex-col items-center gap-2">
          {mobile && snapshot.chaseTimeLeft !== null ? (
            <span className={cn(panelClass,'flex items-center gap-1 px-2 py-1 text-xs font-bold text-accent')} role="timer">
              <Siren size={15}/>{snapshot.catchProgress>0 ? 'Escape!' : Math.ceil(snapshot.chaseTimeLeft)+'s'}
            </span>
          ) : (!mobile || snapshot.kills>0) && <PolicePanel snapshot={snapshot} />}
          {(!mobile || snapshot.chaseTimeLeft === null) && snapshot.crowdTime > 0 && (
            <span className={cn(panelClass,'px-2 py-1 text-xs font-bold text-accent')} role="timer">
              Crowd · {snapshot.crowdVisible ? 'In view' : Math.ceil(snapshot.crowdTime) + 's'}
            </span>
          )}
          {(!mobile || (snapshot.chaseTimeLeft === null && !snapshot.crowdTime)) && snapshot.bikeTimeLeft > 0 && (
            <span className={cn(panelClass, 'px-2 py-1 text-xs font-bold text-accent')} role="timer">
              Bikers · {snapshot.bikersVisible ? 'In view' : Math.ceil(snapshot.bikeTimeLeft) + 's'}
            </span>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5 sm:gap-2">
          <div className={cn(panelClass, 'flex flex-col gap-1 px-2.5 py-1.5 sm:px-3 sm:py-2', filled <= 3 && 'animate-pulse border-primary')}>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">Bus health</span>
            <div className="flex gap-0.5" role="meter" aria-valuenow={health} aria-valuemin={0} aria-valuemax={100} aria-label="Bus health">
              {Array.from({ length: segments }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    'h-2.5 w-2 rounded-sm sm:h-3 sm:w-2.5 md:w-3.5',
                    i < filled ? (filled <= 3 ? 'bg-primary' : filled <= 6 ? 'bg-accent' : 'bg-secondary') : 'bg-muted',
                  )}
                />
              ))}
            </div>
            <span className="text-right font-display text-base leading-tight text-foreground sm:text-lg">
              {speedKmh}
              <span className="ml-1 font-sans text-xs text-muted-foreground">km/h</span>
            </span>
          </div>
          <div className="pointer-events-auto flex gap-2">
            <button
              type="button"
              onClick={onCamera}
              className={cn(panelClass, 'flex size-10 items-center justify-center text-foreground')}
              aria-label="Switch camera"
            >
              <Camera className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onMute}
              className={cn(panelClass, 'flex size-10 items-center justify-center text-foreground')}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            >
              {muted ? <VolumeX className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onPause}
              className={cn(panelClass, 'flex size-10 items-center justify-center text-foreground')}
              aria-label="Pause game"
            >
              <Pause className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {mobile && railBanner && (
        <div className="absolute left-0 top-32 pl-[max(0.625rem,env(safe-area-inset-left))]">
          {railBanner}
        </div>
      )}

      <div className="flex flex-col items-center gap-2 pb-28 landscape:pb-2 pointer-fine:pb-0">
        {!mobile && railBanner}
        {snapshot.junction && (
          <div role="status" className={cn(panelClass,'flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-foreground md:px-4 md:py-2 md:text-sm')}>
            <span className="flex flex-col gap-0.5 rounded-sm bg-foreground/90 p-1" aria-hidden="true">
              {(['red', 'amber', 'green'] as const).map((bulb) => {
                const light = snapshot.junction!.light
                const on = bulb === 'red' ? light === 'red' || light === 'ready' : bulb === 'amber' ? light === 'amber' || light === 'ready' : light === 'green'
                const color = bulb === 'red' ? 'bg-[#ff2b1c]' : bulb === 'amber' ? 'bg-[#ffb21a]' : 'bg-[#2bff6a]'
                return <span key={bulb} className={cn('size-2.5 rounded-full', on ? color : 'bg-background/20')} />
              })}
            </span>
            <span>
              {mobile ? (snapshot.junction.light === 'green' ? 'Go' : 'Stop') : snapshot.junction.light === 'green'
                ? 'GREEN · Go left, right or straight'
                : snapshot.junction.light === 'amber'
                  ? 'AMBER · Stop at the line'
                  : snapshot.junction.light === 'ready'
                    ? 'RED · Get ready'
                    : 'RED · Wait for green'}
              {' · '}{snapshot.junction.distance} m
            </span>
          </div>
        )}
        <div
          className={cn(
            panelClass,
            'flex items-center',
            mobile
              ? 'gap-1.5 px-2.5 py-1 text-[11px] leading-snug'
              : 'gap-2 px-4 py-2 text-sm md:text-base pointer-coarse:gap-1.5 pointer-coarse:px-2.5 pointer-coarse:py-1 pointer-coarse:text-[11px]',
            arrived && 'border-secondary bg-secondary/90',
          )}
        >
          <MapPin className={cn('shrink-0 text-accent', mobile ? 'size-3.5' : 'size-4 pointer-coarse:size-3.5')} aria-hidden="true" />
          {!mobile && <span className="text-muted-foreground">Next stop</span>}
          <span className="font-semibold text-foreground">{nextStop.bn}</span>
          {!mobile && <span className="hidden text-foreground sm:inline">{nextStop.en}</span>}
          <span className="font-display text-accent">
            {arrived ? 'HERE!' : nextStop.distance > 0 ? `${nextStop.distance} m` : `↩ ${-nextStop.distance} m`}
          </span>
        </div>
      </div>
    </div>
  )
}
