/** Bound each realtime subscriber's outstanding authorization/delivery work.
 * Closing a slow stream is safe: clients reconnect and refetch durable data.
 */
export function createBoundedEventQueue<T>(
  deliver: (value: T) => Promise<void>,
  onFailure: (reason: "overflow" | "delivery_error") => void,
  limit = 32,
) {
  let stopped = false
  let pending = 0
  let chain = Promise.resolve()
  function fail(reason: "overflow" | "delivery_error") {
    if (stopped) return
    stopped = true
    onFailure(reason)
  }
  return {
    push(value: T) {
      if (stopped) return
      if (pending >= limit) { fail("overflow"); return }
      pending++
      chain = chain.then(async () => {
        if (!stopped) await deliver(value)
      }).catch(() => fail("delivery_error")).finally(() => { pending-- })
    },
    stop() { stopped = true },
    pending: () => pending,
  }
}
