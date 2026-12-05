/**
 * Pure request-version & AbortController guard for OrdersModule server pagination (P2).
 * Guarantees:
 * - Out-of-order / slow responses from earlier pages or filters NEVER overwrite newer results.
 * - Exiting server pagination mode immediately aborts in-flight requests and rejects late completions/errors.
 * - Errors only attach when they belong to the latest active request in server mode.
 */
export interface ServerOrdersRequestTicket {
  version: number;
  signal: AbortSignal;
}

export class OrdersRequestGuard {
  private version = 0;
  private activeMode = false;
  private activeController: AbortController | null = null;

  public setMode(enabled: boolean): void {
    this.activeMode = enabled;
    if (!enabled) {
      this.invalidateAll();
    }
  }

  public isModeActive(): boolean {
    return this.activeMode;
  }

  public getCurrentVersion(): number {
    return this.version;
  }

  public beginRequest(): ServerOrdersRequestTicket {
    if (this.activeController) {
      try {
        this.activeController.abort();
      } catch {}
    }
    this.version += 1;
    const controller = new AbortController();
    this.activeController = controller;
    return {
      version: this.version,
      signal: controller.signal,
    };
  }

  public isLatestActive(ticket: ServerOrdersRequestTicket): boolean {
    return this.activeMode && ticket.version === this.version && !ticket.signal.aborted;
  }

  public invalidateAll(): void {
    this.version += 1;
    if (this.activeController) {
      try {
        this.activeController.abort();
      } catch {}
      this.activeController = null;
    }
  }
}
