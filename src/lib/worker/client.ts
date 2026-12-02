import type { MatchConfig, MatchResult, PresetId, Side } from "../engine/types";
import type { LoadedFile, Request, Response } from "./protocol";

/** The parts of a Web Worker the client uses (a fake one in tests). */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((e: { data: Response }) => void) | null;
  onerror: ((e: { message?: string; preventDefault?: () => void }) => void) | null;
}

/** The run was cancelled by the user. */
export class CancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "CancelledError";
  }
}

/** The worker stopped (usually out of memory). It has been restarted with the same files. */
export class EngineCrashError extends Error {
  constructor(detail?: string) {
    super(
      "The matching engine stopped" +
        (detail ? ` (${detail})` : "") +
        ". It has been restarted with your files. If this happens again, the files may be too large for this device: try fewer rows or columns.",
    );
    this.name = "EngineCrashError";
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; onProgress?: (p: number, stage: string) => void };
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

function browserWorker(): WorkerLike {
  return new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

/**
 * Promise wrapper around the engine worker, one per page. It remembers the loaded files so it
 * can replace the worker after a crash or a cancel and carry on as if nothing happened.
 */
export class EngineClient {
  private worker!: WorkerLike;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private files: Partial<Record<Side, { file: File; sheet?: string }>> = {};
  private ready: Promise<void> = Promise.resolve();

  constructor(private readonly factory: () => WorkerLike = browserWorker) {
    this.start();
  }

  private start() {
    const w = this.factory();
    this.worker = w;
    w.onmessage = (e) => {
      if (w !== this.worker) return;
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      if ("progress" in msg) {
        p.onProgress?.(msg.progress, msg.stage);
        return;
      }
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(new Error(msg.error));
    };
    w.onerror = (e) => {
      if (w !== this.worker) return;
      e.preventDefault?.();
      this.replace(new EngineCrashError(e.message || undefined));
    };
  }

  /** Throw away the current worker, fail what was in flight, start a new one and reload the files. */
  private replace(reason: Error) {
    const inFlight = [...this.pending.values()];
    this.pending.clear();
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
    this.start();
    const reload = (["a", "b"] as Side[]).filter((s) => this.files[s]);
    this.ready = (async () => {
      for (const side of reload) {
        const f = this.files[side]!;
        try {
          await this.send<LoadedFile>({ type: "load", side, name: f.file.name, data: await f.file.arrayBuffer(), sheet: f.sheet }, undefined, true);
        } catch {
          delete this.files[side]; // the page shows the error from the next call
        }
      }
    })();
    for (const p of inFlight) p.reject(reason);
  }

  private send<T>(req: DistributiveOmit<Request, "id">, onProgress?: Pending["onProgress"], transferData = false): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      const transfer = transferData && "data" in req ? [req.data] : [];
      this.worker.postMessage({ ...req, id } as Request, transfer);
    });
  }

  private async call<T>(req: DistributiveOmit<Request, "id">, onProgress?: Pending["onProgress"], transferData = false): Promise<T> {
    await this.ready;
    return this.send<T>(req, onProgress, transferData);
  }

  async load(side: Side, file: File, sheet?: string): Promise<LoadedFile> {
    const data = await file.arrayBuffer();
    const loaded = await this.call<LoadedFile>({ type: "load", side, name: file.name, data, sheet }, undefined, true);
    this.files[side] = { file, sheet: loaded.sheet };
    return loaded;
  }
  async selectSheet(side: Side, sheet: string) {
    const loaded = await this.call<LoadedFile>({ type: "sheet", side, sheet });
    if (this.files[side]) this.files[side]!.sheet = sheet;
    return loaded;
  }
  async clear(side: Side) {
    delete this.files[side];
    return this.call<null>({ type: "clear", side });
  }
  suggest(preset: PresetId) {
    return this.call<MatchConfig>({ type: "suggest", preset });
  }
  run(config: MatchConfig, onProgress?: (p: number, stage: string) => void) {
    return this.call<MatchResult>({ type: "run", config }, onProgress);
  }
  fingerprint(config: MatchConfig) {
    return this.call<string>({ type: "fingerprint", config });
  }
  /** Stop a long run. The pending call rejects with CancelledError; the files stay loaded. */
  cancel() {
    this.replace(new CancelledError());
  }
  terminate() {
    this.worker.terminate();
  }
}
