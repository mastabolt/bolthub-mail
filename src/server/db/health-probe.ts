/**
 * A readiness check must not queue a new statement while its previous query
 * is still queued or executing. Timing out an HTTP request does not cancel
 * postgres-js's pending query. Keep the service unhealthy until it settles,
 * then allow a fresh probe. Concurrent callers share the same deadline.
 */
export function createDatabaseProbe(check: () => PromiseLike<unknown>, timeoutMs: number, report: (reason: "timeout" | "query_error") => void = () => {}) {
  let active: Promise<boolean> | undefined
  let deadline: Promise<boolean> | undefined
  return function probe(): Promise<boolean> {
    if (active && deadline) return deadline
    let timer: ReturnType<typeof setTimeout>
    const attempt = Promise.resolve().then(check).then(
      () => true,
      () => { report("query_error"); return false },
    )
    active = attempt
    deadline = Promise.race([
      attempt,
      new Promise<boolean>(resolve => {
        timer = setTimeout(() => { report("timeout"); resolve(false) }, timeoutMs)
      }),
    ]).finally(() => clearTimeout(timer))
    void attempt.then(() => {
      if (active === attempt) {
        active = undefined
        deadline = undefined
      }
    })
    return deadline
  }
}
