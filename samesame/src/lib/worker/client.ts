"use client";
import type { MatchConfig, MatchResult, PresetId, Side } from "../engine/types";
import type { LoadedFile, Request, Response } from "./protocol";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; onProgress?: (p: number, stage: string) => void };

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

/** Promise wrapper around the engine worker. One instance per page. */
export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<Response>) => {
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
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || "The matching engine stopped unexpectedly."));
      this.pending.clear();
    };
  }

  private call<T>(req: DistributiveOmit<Request, "id">, onProgress?: Pending["onProgress"], transfer: Transferable[] = []): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      this.worker.postMessage({ ...req, id } as Request, transfer);
    });
  }

  async load(side: Side, file: File, sheet?: string): Promise<LoadedFile> {
    const data = await file.arrayBuffer();
    return this.call<LoadedFile>({ type: "load", side, name: file.name, data, sheet }, undefined, [data]);
  }
  selectSheet(side: Side, sheet: string) {
    return this.call<LoadedFile>({ type: "sheet", side, sheet });
  }
  clear(side: Side) {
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
  terminate() {
    this.worker.terminate();
  }
}
