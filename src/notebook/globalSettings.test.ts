import { describe, expect, it, vi } from "vitest";
import { WindowSettingsStore } from "./globalSettings";
import { defaultAppSettings, type AppSettings } from "../settings/model";
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  return {
    promise: new Promise<T>((done) => {
      resolve = done;
    }),
    resolve,
  };
};
describe("window-global preference publication", () => {
  it("returns the committed update when an older metadata read finishes later", async () => {
    const store = new WindowSettingsStore(),
      read = deferred<AppSettings>();
    const a = vi.fn(),
      b = vi.fn();
    store.subscribe(a);
    store.subscribe(b);
    const loading = store.load(() => read.promise);
    await Promise.resolve();
    const next = { ...defaultAppSettings(), copyPreset: "csv" as const };
    await store.update(async () => next);
    read.resolve(defaultAppSettings());
    expect(await loading).toBe(next);
    expect(a).toHaveBeenLastCalledWith(next);
    expect(b).toHaveBeenLastCalledWith(next);
    expect(a).toHaveBeenCalledOnce();
    expect(b).toHaveBeenCalledOnce();
  });
  it("serializes concurrent preference saves and keeps working after a failed save", async () => {
    const store = new WindowSettingsStore(),
      first = deferred<AppSettings>();
    const second = vi.fn(async () => ({ ...defaultAppSettings(), copyPreset: "csv" as const }));
    const savingA = store.update(() => first.promise),
      savingB = store.update(second);
    await Promise.resolve();
    expect(second).not.toHaveBeenCalled();
    first.resolve(defaultAppSettings());
    await savingA;
    await savingB;
    await expect(
      store.update(async () => {
        throw new Error("write failed");
      }),
    ).rejects.toThrow("write failed");
    const recovered = { ...defaultAppSettings(), copyPreset: "tsv" as const };
    expect(await store.update(async () => recovered)).toBe(recovered);
  });
});
