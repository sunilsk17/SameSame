import { describe, expect, it } from "vitest";
import type { MatchConfig } from "../../engine/types";
import { CancelledError, EngineClient, EngineCrashError, type WorkerLike } from "../client";
import type { Response } from "../protocol";

/** A worker that records messages; tests answer them by hand. */
class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  sent: { id: number; type: string; side?: string; sheet?: string }[] = [];
  terminated = false;
  postMessage(m: unknown) {
    this.sent.push(m as FakeWorker["sent"][number]);
  }
  terminate() {
    this.terminated = true;
  }
  reply(r: Response) {
    this.onmessage?.({ data: r });
  }
  last() {
    return this.sent[this.sent.length - 1];
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const config = { preset: "missing-rows", pairs: [], groups: null, rules: [] } as MatchConfig;
const loaded = (side: string, sheet = "Sheet 1") => ({ side, fileName: `${side}.csv`, format: "CSV", sheets: [sheet], hiddenSheets: [], sheet, headerRow: 0, table: { name: side, columns: [], rows: [] }, profile: [] });

async function setup() {
  const workers: FakeWorker[] = [];
  const client = new EngineClient(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  for (const side of ["a", "b"] as const) {
    const p = client.load(side, new File(["x,y\n1,2\n"], `${side}.csv`));
    await tick();
    workers[0].reply({ id: workers[0].last().id, ok: true, value: loaded(side) });
    await p;
  }
  return { client, workers };
}

describe("EngineClient", () => {
  it("passes progress and results through", async () => {
    const { client, workers } = await setup();
    const seen: number[] = [];
    const run = client.run(config, (p) => seen.push(p));
    await tick();
    const id = workers[0].last().id;
    workers[0].reply({ id, progress: 0.5, stage: "Finding candidates" });
    workers[0].reply({ id, ok: true, value: { rows: [] } });
    expect(await run).toEqual({ rows: [] });
    expect(seen).toEqual([0.5]);
  });

  it("restarts after a crash, reloads both files and reports a clear error", async () => {
    const { client, workers } = await setup();
    const run = client.run(config);
    await tick();
    workers[0].onerror?.({ message: "out of memory" });
    await expect(run).rejects.toBeInstanceOf(EngineCrashError);
    await expect(run).rejects.toThrow(/restarted with your files/);
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
    // The next call waits until the files are back in the new worker.
    const next = client.run(config);
    for (const side of ["a", "b"]) {
      await tick();
      await tick();
      const msg = workers[1].last();
      expect(msg).toMatchObject({ type: "load", side });
      workers[1].reply({ id: msg.id, ok: true, value: loaded(side) });
    }
    await tick();
    await tick();
    expect(workers[1].last().type).toBe("run");
    workers[1].reply({ id: workers[1].last().id, ok: true, value: { rows: [1] } });
    expect(await next).toEqual({ rows: [1] });
  });

  it("cancels a run, keeps the files and ignores the old worker's late answers", async () => {
    const { client, workers } = await setup();
    const run = client.run(config);
    await tick();
    const oldId = workers[0].last().id;
    client.cancel();
    await expect(run).rejects.toBeInstanceOf(CancelledError);
    workers[0].reply({ id: oldId, ok: true, value: { rows: ["late"] } }); // ignored
    await tick();
    await tick();
    expect(workers[1].sent.map((m) => `${m.type}:${m.side}`)).toEqual(["load:a"]);
  });

  it("remembers the chosen sheet when reloading", async () => {
    const { client, workers } = await setup();
    const sel = client.selectSheet("a", "Invoices");
    await tick();
    workers[0].reply({ id: workers[0].last().id, ok: true, value: loaded("a", "Invoices") });
    await sel;
    client.cancel();
    await tick();
    await tick();
    expect(workers[1].last()).toMatchObject({ type: "load", side: "a", sheet: "Invoices" });
  });
});
