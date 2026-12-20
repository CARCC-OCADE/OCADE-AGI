import { cn } from '@/lib/utils'

// Plain text wordmark: the product ships no logo imagery in its UI.
export function BrandMark({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold tracking-[0.18em] text-foreground',
        className,
        'size-auto text-sm'
      )}
      {...props}
    >
      OCADE
    </span>
  )
}
