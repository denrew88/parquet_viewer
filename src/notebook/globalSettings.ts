import type { AppSettings } from "../settings/model";

/** Window-global preferences, independent of retained notebook analysis state. */
export class WindowSettingsStore {
  private value: AppSettings | null = null;
  private revision = 0;
  private readers = new Set<(settings: AppSettings) => void>();
  private pendingRead: Promise<AppSettings> | null = null;
  private writes: Promise<void> = Promise.resolve();

  readonly subscribe = (reader: (settings: AppSettings) => void): (() => void) => {
    this.readers.add(reader);
    if (this.value) reader(this.value);
    return () => {
      this.readers.delete(reader);
    };
  };
  private publish(value: AppSettings) {
    this.value = value;
    this.revision++;
    this.readers.forEach((reader) => reader(value));
  }
  async load(read: () => Promise<AppSettings>): Promise<AppSettings> {
    await this.writes;
    if (!this.pendingRead) {
      const revision = this.revision;
      const pending = read()
        .then(async (value) => {
          await this.writes;
          if (revision === this.revision) this.publish(value);
          return this.value ?? value;
        })
        .finally(() => {
          if (this.pendingRead === pending) this.pendingRead = null;
        });
      this.pendingRead = pending;
    }
    return this.pendingRead;
  }
  update(write: () => Promise<AppSettings>): Promise<AppSettings> {
    // Invalidate older metadata reads immediately. Serialize writes so delayed
    // responses cannot publish an earlier preference revision after a later one.
    this.revision++;
    const pending = this.writes.then(async () => {
      const value = await write();
      this.publish(value);
      return value;
    });
    this.writes = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }
}
