import { type ReactNode, type RefObject, useRef } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { ConnectorLogo } from '@/components/ui/connector-logo'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { connectorIconUrl } from '@/lib/connector-tools'
import { X } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { connectorKindWord } from './connector-kind'
import type { ConnectorCardModel, ConnectorState } from './types'

type BadgeVariant = 'default' | 'destructive' | 'muted' | 'success' | 'warn'

const STATE_BADGE = {
  available: 'muted',
  broken: 'destructive',
  connected: 'success',
  connecting: 'warn',
  expired: 'warn',
  off: 'muted',
  unknown: 'muted'
} satisfies Record<ConnectorState, BadgeVariant>

export interface ConnectorDialogProps {
  advanced?: ReactNode
  card: ConnectorCardModel
  connectElement?: ReactNode
  cost?: { tokensPerCall?: string; usesPerMonth?: string }
  menu?: ReactNode
  onAuthenticate?: () => void
  onOpenChange: (open: boolean) => void
  onServerToggle?: (next: boolean) => void
  onVerb?: () => void
  open: boolean
  tools?: ReactNode
}

const localTarget = (card: ConnectorCardModel): string | undefined => card.ways.local?.target

export function ConnectorDialog({ card, onOpenChange, open, tools, ...rest }: ConnectorDialogProps) {
  const { t } = useI18n()
  const titleRef = useRef<HTMLHeadingElement>(null)

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        bodyClassName="gap-0 overflow-hidden p-0"
        className="max-h-[85vh] max-w-lg"
        onOpenAutoFocus={event => {
          event.preventDefault()
          titleRef.current?.focus()
        }}
        showCloseButton={false}
      >
        <Header card={card} titleRef={titleRef} {...rest} />

        <div className="flex min-h-0 flex-1 flex-col">
          {card.ways.hosted ? <HostedLead card={card} connectElement={rest.connectElement} /> : null}

          {tools}

          {card.residency === 'local' ? <LocalFoot {...rest} /> : null}
        </div>

        <span className="sr-only">{t.connectorsPage.title}</span>
      </DialogContent>
    </Dialog>
  )
}

type PartProps = Omit<ConnectorDialogProps, 'onOpenChange' | 'open' | 'tools'>

function Header({ card, titleRef, ...rest }: PartProps & { titleRef: RefObject<HTMLHeadingElement | null> }) {
  const { t } = useI18n()
  const copy = t.connectorsPage.card
  const local = card.residency === 'local'

  return (
    <header className="flex shrink-0 items-center gap-2.5 border-b border-(--ui-stroke-tertiary) px-5 py-3">
      <ConnectorLogo
        className="size-9 shrink-0 rounded-[9px]"
        connector={{ iconUrl: local ? undefined : connectorIconUrl(card.slug), name: card.slug, title: card.name }}
      />

      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <DialogTitle className="truncate text-base font-semibold outline-none" ref={titleRef} tabIndex={-1}>
            {card.name}
          </DialogTitle>

          <span className="shrink-0 text-[0.6875rem] text-(--ui-text-tertiary)">{connectorKindWord(card, copy)}</span>

          <Badge className="shrink-0" size="xs" variant={STATE_BADGE[card.state]}>
            {copy.state[card.stateWord]}
          </Badge>
        </div>

        <DialogDescription className="truncate text-[0.72rem] text-(--ui-text-secondary)">
          {localTarget(card) ?? copy.state[card.stateWord]}
        </DialogDescription>
      </div>

      <HeaderActions card={card} {...rest} />
    </header>
  )
}

function HeaderActions({ card, connectElement, menu, onAuthenticate, onServerToggle, onVerb }: PartProps) {
  const { t } = useI18n()
  const copy = t.connectorsPage.card
  const localWay = card.ways.local

  // An open sign-in draws its own actions below the header.
  const run = localWay
    ? card.verb === 'authenticate'
      ? onAuthenticate
      : undefined
    : card.verb === 'stopWaiting' || connectElement !== undefined
      ? undefined
      : onVerb

  return (
    <div className="flex shrink-0 items-center gap-2">
      {card.verb && run ? (
        <Button onClick={run} size="xs">
          {copy.verb[card.verb]}
        </Button>
      ) : null}

      {localWay && card.plugin === undefined && onServerToggle ? (
        <Switch
          aria-label={localWay.serverEnabled === true ? copy.turnServerOff(card.name) : copy.turnServerOn(card.name)}
          checked={localWay.serverEnabled ?? false}
          onCheckedChange={onServerToggle}
          size="xs"
        />
      ) : null}

      {menu}

      <DialogClose asChild>
        <Button aria-label={t.common.close} size="icon-xs" variant="ghost">
          <X className="size-3" />
        </Button>
      </DialogClose>
    </div>
  )
}

/** What the gateway says about the app: the open sign-in, else why it needs attention or how much of it is off. */
function HostedLead({ card, connectElement }: Pick<PartProps, 'card' | 'connectElement'>) {
  const { t } = useI18n()
  const copy = t.connectorsPage.card
  const { fact, reason } = card
  const note = reason ? (reason.text ?? copy.reason[reason.key]) : fact ? copy.fact.toolsOff(fact.count) : undefined
  const body = connectElement ?? (note ? <p className="text-[0.72rem] text-(--ui-text-secondary)">{note}</p> : null)

  return body ? <div className="grid shrink-0 gap-3 px-3.5 py-3">{body}</div> : null
}

function LocalFoot({ advanced, cost }: Pick<PartProps, 'advanced' | 'cost'>) {
  const { t } = useI18n()
  const copy = t.connectorsPage.dialog
  const metrics = cost && (cost.tokensPerCall || cost.usesPerMonth)

  if (!metrics && !advanced) {
    return null
  }

  return (
    <div className="grid shrink-0 gap-3 border-t border-(--ui-stroke-tertiary) px-3.5 py-2.5">
      {metrics ? (
        <p className="text-[0.7rem] text-(--ui-text-tertiary)">
          {[
            cost?.usesPerMonth ? `${cost.usesPerMonth} ${copy.usesPerMonth}` : null,
            cost?.tokensPerCall ? `${cost.tokensPerCall} ${copy.tokensPerCall}` : null
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : null}

      {advanced ? (
        <details className="group grid gap-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-(--ui-text-primary)">
            <Codicon
              className={cn('shrink-0 transition-transform duration-100 group-open:rotate-90')}
              name="chevron-right"
              size="0.75rem"
            />
            <span className="shrink-0">{copy.advanced}</span>
            <span className="min-w-0 truncate font-normal text-(--ui-text-quaternary)">{copy.advancedHint}</span>
          </summary>
          <div className="pt-2">{advanced}</div>
        </details>
      ) : null}
    </div>
  )
}
