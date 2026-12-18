export interface FileReadChunkInput {
  offset: number;
  length: number;
  encoding: "base64";
  expectedRevision?: string;
}

export interface FileReadChunkData {
  content: string;
  encoding: "utf8" | "base64";
  offset?: number;
  bytesRead?: number;
  nextOffset?: number;
  eof?: boolean;
  truncated?: boolean;
  revision?: string;
}

export type FileReadChunkOutcome =
  | { ok: true; data: FileReadChunkData }
  | { ok: false; reason?: string; message?: string; retryable?: boolean };

export type ReadChunk = (input: FileReadChunkInput) => Promise<FileReadChunkOutcome>;

export interface CollectOptions {
  chunkSize?: number;
  maxBytes?: number;
  maxChunks?: number;
  signal?: AbortSignal;
  onProgress?: (bytes: number, chunks: number) => void;
}

export interface CollectSuccess {
  ok: true;
  text: string;
  bytes: number;
  chunks: number;
  truncated: boolean;
  notice: string;
}

export interface CollectFailure {
  ok: false;
  reason: string;
  message: string;
  retryable: boolean;
  partialText: string;
  bytes: number;
}

export type CollectResult = CollectSuccess | CollectFailure;

const DEFAULT_CHUNK_SIZE = 64 * 1024;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_CHUNKS = 512;

function decodeBase64ToBytes(content: string): Uint8Array | null {
  try {
    const binary = globalThis.atob(content);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeUtf8(content: string): Uint8Array {
  return new TextEncoder().encode(content);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function decodeBytes(chunks: Uint8Array[]): string {
  if (chunks.length === 0) return "";
  return new TextDecoder("utf-8", { fatal: false }).decode(concatBytes(chunks));
}

export async function collectFileText(read: ReadChunk, options: CollectOptions = {}): Promise<CollectResult> {
  const chunkSize = Math.max(1, Math.trunc(options.chunkSize ?? DEFAULT_CHUNK_SIZE));
  const maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? DEFAULT_MAX_BYTES));
  const maxChunks = Math.max(1, Math.trunc(options.maxChunks ?? DEFAULT_MAX_CHUNKS));
  const signal = options.signal;

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let offset = 0;
  let chunkCount = 0;
  let expectedRevision: string | undefined;
  let truncated = false;
  let sawEof = false;

  const fail = (reason: string, message: string, retryable = false): CollectFailure => ({
    ok: false,
    reason,
    message,
    retryable,
    partialText: decodeBytes(chunks),
    bytes: totalBytes,
  });

  if (signal?.aborted) return fail("aborted", "读取已取消");

  while (!sawEof) {
    if (signal?.aborted) return fail("aborted", "读取已取消");
    if (chunkCount >= maxChunks) {
      truncated = true;
      break;
    }
    const remaining = maxBytes - totalBytes;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const length = Math.min(chunkSize, remaining);
    const input: FileReadChunkInput = { offset, length, encoding: "base64" };
    if (expectedRevision !== undefined) input.expectedRevision = expectedRevision;

    let outcome: FileReadChunkOutcome;
    try {
      outcome = await read(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return fail("read-error", message, false);
    }
    if (signal?.aborted) return fail("aborted", "读取已取消");
    if (!outcome.ok) {
      return fail(outcome.reason ?? "read-failed", outcome.message ?? "读取文件失败", Boolean(outcome.retryable));
    }
    const data = outcome.data;
    let bytes: Uint8Array | null;
    if (data.encoding === "base64") {
      bytes = decodeBase64ToBytes(data.content);
      if (bytes === null) return fail("invalid-content", "Host 返回的 base64 内容无法解码");
    } else if (data.encoding === "utf8") {
      bytes = encodeUtf8(data.content);
    } else {
      return fail("invalid-content", "Host 返回了不支持的编码");
    }
    if (bytes.length > length) {
      bytes = bytes.subarray(0, length);
    }
    chunks.push(bytes.slice());
    totalBytes += Math.min(bytes.length, length);
    chunkCount += 1;
    options.onProgress?.(totalBytes, chunkCount);
    if (data.revision && expectedRevision === undefined) expectedRevision = data.revision;

    if (data.eof === true) {
      sawEof = true;
      break;
    }
    if (typeof data.nextOffset === "number" && Number.isFinite(data.nextOffset)) {
      if (data.nextOffset <= offset) {
        const ended = data.nextOffset === offset && chunkCount > 0 && data.eof !== false;
        if (ended) break;
        return fail("no-progress", "文件读取游标没有推进，已停止以避免死循环");
      }
      if (data.truncated === true && data.nextOffset === offset + bytes.length && data.eof !== false) {
        // 明确告知还有剩余内容但给出新游标时继续读取。
      }
      offset = data.nextOffset;
      if (totalBytes >= maxBytes) {
        truncated = true;
        break;
      }
      continue;
    }
    if (typeof data.bytesRead === "number" && Number.isFinite(data.bytesRead)) {
      if (data.bytesRead <= 0) {
        if (data.eof === false) truncated = true;
        break;
      }
      offset += data.bytesRead;
      if (totalBytes >= maxBytes) {
        if (data.eof === false || data.bytesRead >= length) truncated = true;
        break;
      }
      if (data.bytesRead < length && data.eof === undefined && data.truncated !== true) {
        // Host 未给 eof，但本块短于请求长度，按已到文件末尾处理。
        break;
      }
      continue;
    }
    if (data.truncated === true) truncated = true;
    // 旧版 Host 只返回 { content, encoding }：内容即整份文件。
    break;
  }

  const text = decodeBytes(chunks);
  let notice = "";
  if (truncated) {
    notice = `文件超过读取上限（最多 ${maxBytes} 字节），仅解析了前 ${totalBytes} 字节，结果可能不完整。`;
  }
  return { ok: true, text, bytes: totalBytes, chunks: chunkCount, truncated, notice };
}
