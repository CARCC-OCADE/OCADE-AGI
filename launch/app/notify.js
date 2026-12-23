// Push notifications: "done", "needs you" and "failed", also while OCADE is closed. On iPhone and iPad they work only
// after OCADE was added to the Home Screen, which is Apple's rule, so the page says that instead of failing.
import { isInstalled, platform } from './install.js'

const raw = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0))
const pushSupported = () => 'PushManager' in globalThis && 'serviceWorker' in navigator
export const pushState = async () => {
  if (platform() === 'ios' && !isInstalled()) return 'install first'
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  // Firefox fails the question itself when its push service is switched off or out of reach.
  return (await (await navigator.serviceWorker.ready).pushManager.getSubscription().catch(() => null)) ? 'on' : 'off'
}
/** Turns push on or off for this device. Resolves the new state; throws a sentence the person can act on. */
export async function setPush(ctx, on) {
  if (platform() === 'ios' && !isInstalled()) throw new Error('On iPhone, add OCADE to your Home Screen first. Then notifications work.')
  if (!pushSupported()) throw new Error('This browser cannot show notifications while OCADE is closed.')
  const manager = (await navigator.serviceWorker.ready).pushManager
  const old = await manager.getSubscription()
  if (!on) {
    if (old) {
      await ctx.api('push-subscribe', { remove: true, subscription: { endpoint: old.endpoint } }).catch(() => {})
      await old.unsubscribe()
    }
    return 'off'
  }
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for ocade.in in your browser settings.')
  const { key } = await ctx.api('push-key', {})
  if (!key) throw new Error('Notifications while OCADE is closed are not switched on at OCADE yet. You still see them while it is open.')
  const subscription = old || await manager.subscribe({ userVisibleOnly: true, applicationServerKey: raw(key) })
  await ctx.api('push-subscribe', { subscription: subscription.toJSON() })
  return 'on'
}
