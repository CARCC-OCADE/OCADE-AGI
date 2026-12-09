import { PROVIDER_KEY_SLOTS, type ProviderKeySlot } from './online-models.ts'

/** Per-request key selection. A failed BYOK lookup never spends a company key. */
export class ProviderCredentials {
  private keys: Record<ProviderKeySlot, string>

  constructor(company: Readonly<Record<ProviderKeySlot, string>>) {
    this.keys = { ...company }
  }

  selectCustomer(key: string | null): void {
    if (key !== null) {this.keys = { primary: key, secondary: '', tertiary: '' }}
  }

  unavailable(): void {
    this.keys = { primary: '', secondary: '', tertiary: '' }
  }

  get slots(): ProviderKeySlot[] {
    return PROVIDER_KEY_SLOTS.filter(slot => this.keys[slot].length > 0)
  }

  get ready(): boolean { return this.slots.length > 0 }

  forSlot(slot: ProviderKeySlot): string { return this.keys[slot] }
}
