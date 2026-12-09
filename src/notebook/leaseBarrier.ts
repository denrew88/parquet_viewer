/** Delays destructive UI-owner releases until the backend acknowledges capture leases.
 * Already running SQL may complete while the capture command is crossing IPC; its old
 * result must remain alive even though the controls are temporarily read-only.
 */
export class NotebookLeaseBarrier {
  private pending: Promise<void> = Promise.resolve();
  private release: (() => void) | null = null;
  hold() {
    if (this.release) return;
    this.pending = new Promise<void>((resolve) => {
      this.release = resolve;
    });
  }
  unlock() {
    const release = this.release;
    this.release = null;
    release?.();
  }
  async wait() {
    await this.pending;
  }
}
