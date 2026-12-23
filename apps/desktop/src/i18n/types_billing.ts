// The out-of-credits notice in the composer, thread and toast.
export interface BillingTranslations {
  billingBlock: {
    titleProvider: (provider: string) => string
    fallbackMessage: string
    addCredits: string
    dismiss: string
  }
}
