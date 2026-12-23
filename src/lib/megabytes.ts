/** An amount of megabytes as shown, in gigabytes from a thousand up. */
export const megabytes = (amount: number) =>
  amount >= 1000
    ? `${(amount / 1000).toFixed(1)} GB`
    : `${Math.max(1, Math.round(amount))} MB`
