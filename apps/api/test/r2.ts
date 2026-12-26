type Stored = { bytes: Uint8Array<ArrayBuffer>; etag: string; httpMetadata: R2HTTPMetadata };

// The part of an R2 bucket the media module uses, with real bytes. The Bun demo binds it too, so its files last one run.
export class MemoryR2 {
  readonly objects = new Map<string, Stored>();
  readonly calls: string[] = [];
  readonly deletions: string[][] = [];

  get binding() { return this as unknown as R2Bucket; }

  private view(key: string, { bytes, etag, httpMetadata }: Stored) {
    return { key, size: bytes.byteLength, etag, httpMetadata };
  }

  async head(key: string) {
    this.calls.push("head");
    const stored = this.objects.get(key);
    return stored ? this.view(key, stored) : null;
  }

  async put(key: string, body: ReadableStream | Uint8Array<ArrayBuffer>, { onlyIf, httpMetadata = {} }: {
    onlyIf?: { etagDoesNotMatch?: string }; httpMetadata?: R2HTTPMetadata;
  }) {
    this.calls.push("put");
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    if (onlyIf?.etagDoesNotMatch === "*" && this.objects.has(key)) return null;
    const stored = { bytes, etag: new Bun.CryptoHasher("md5").update(bytes).digest("hex"), httpMetadata };
    this.objects.set(key, stored);
    return this.view(key, stored);
  }

  async get(key: string, { range }: { range?: { offset: number; length: number } } = {}) {
    this.calls.push("get");
    const stored = this.objects.get(key);
    if (!stored) return null;
    const bytes = range ? stored.bytes.subarray(range.offset, range.offset + range.length) : stored.bytes;
    return { ...this.view(key, stored), range, body: new Response(bytes).body };
  }

  async delete(keys: string[]) {
    this.calls.push("delete");
    this.deletions.push(keys);
    for (const key of keys) this.objects.delete(key);
  }
}
