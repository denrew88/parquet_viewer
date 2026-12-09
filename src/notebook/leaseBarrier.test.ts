import { expect, it, vi } from "vitest";
import { NotebookLeaseBarrier } from "./leaseBarrier";

it("defers a result release that arrives during capture until the backend lease acknowledgment", async () => {
  const barrier = new NotebookLeaseBarrier();
  const release = vi.fn();
  barrier.hold();
  const pending = barrier.wait().then(release);
  await Promise.resolve();
  expect(release).not.toHaveBeenCalled();
  barrier.unlock();
  await pending;
  expect(release).toHaveBeenCalledOnce();
  await barrier.wait();
});
