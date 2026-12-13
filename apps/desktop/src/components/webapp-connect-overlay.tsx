import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { useI18n } from '@/i18n'
import { INSTALL_DOCS_URL } from '@/lib/docs'
import { RefreshCw } from '@/lib/icons'
import { triggerInPlaceBootRetry } from '@/store/boot'

import { BootFailureModal } from './boot-failure-modal'

const START_COMMAND = 'ocade webapp'

/** A Webapp tab whose origin has no OCADE behind it. Nothing here is broken, so it offers no
 * recovery steps: one ordered way to connect OCADE, and one button that checks again. */
export function WebappConnectOverlay() {
  const copy = useI18n().t.boot.failure

  // Retrying clears the boot error, so the startup screen replaces this view while it checks.
  const retry = () => {
    if (!triggerInPlaceBootRetry()) {
      window.location.reload()
    }
  }

  const steps = [copy.offlineStepInstall, copy.offlineStepRun, copy.offlineStepOpen]

  return (
    <BootFailureModal onDismiss={() => undefined}>
      <section
        className="w-full max-w-[34rem] rounded-2xl border border-(--stroke-nous) bg-(--ui-chat-bubble-background) p-7 shadow-nous"
        data-testid="webapp-connect"
      >
        <DialogPrimitive.Title asChild>
          <h2 className="text-xl font-semibold tracking-tight text-(--ui-text-primary)">{copy.offlineTitle}</h2>
        </DialogPrimitive.Title>
        <p className="mt-2 text-sm leading-6 text-(--ui-text-secondary)">{copy.offlineDescription}</p>

        <ol aria-label={copy.offlineStepsLabel} className="mt-6 grid gap-3 rounded-xl bg-(--ui-bg-quaternary) p-4">
          {steps.map((step, index) => (
            <li className="flex gap-3 text-sm leading-6 text-(--ui-text-primary)" key={step}>
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-full bg-(--ui-chat-bubble-background) text-xs font-semibold"
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                {step}
                {index === 0 ? (
                  <>
                    {' '}
                    <a
                      className="underline underline-offset-2"
                      href={INSTALL_DOCS_URL}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {copy.offlineInstallGuide}
                    </a>
                  </>
                ) : null}
                {index === 1 ? (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-(--ui-chat-bubble-background) py-1 pr-1 pl-3">
                    <code className="font-mono text-[0.8125rem]">{START_COMMAND}</code>
                    <CopyButton label={copy.offlineCopyCommand} showLabel text={START_COMMAND} />
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6">
          <Button className="min-h-11 w-full" onClick={retry} size="lg">
            <RefreshCw />
            {copy.offlineRetry}
          </Button>
        </div>
      </section>
    </BootFailureModal>
  )
}
