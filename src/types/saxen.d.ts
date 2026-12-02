/** Minimal types for saxen (https://github.com/nikku/saxen), a small SAX XML parser. */
declare module "saxen" {
  export type DecodeEntities = (s: string) => string;
  export class Parser {
    constructor(options?: { proxy?: boolean });
    on(event: "openTag", fn: (name: string, attrs: () => Record<string, string>, decode: DecodeEntities, selfClosing: boolean) => void): this;
    on(event: "closeTag", fn: (name: string, decode: DecodeEntities, selfClosing: boolean) => void): this;
    on(event: "text", fn: (value: string, decode: DecodeEntities) => void): this;
    on(event: "cdata", fn: (value: string) => void): this;
    on(event: "error", fn: (err: Error) => void): this;
    on(event: "warn", fn: (warning: Error) => void): this;
    ns(map?: Record<string, string>): this;
    parse(xml: string): this;
    stop(): void;
  }
}
