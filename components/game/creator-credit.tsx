import { Heart } from 'lucide-react'

export function CreatorCredit() {
  return (
    <footer className="flex items-center justify-center gap-1.5 border-t border-accent/30 pt-3 text-sm text-muted-foreground">
      <span>
        made with love by <span className="font-semibold text-foreground">Mishkat_Tamim</span>
      </span>
      <Heart className="size-4 fill-primary text-primary" aria-hidden="true" />
    </footer>
  )
}
