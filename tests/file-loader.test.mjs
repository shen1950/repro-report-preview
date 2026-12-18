import test from "node:test";
import assert from "node:assert/strict";
import { collectFileText } from "../src/file-loader.ts";

const encoder = new TextEncoder();

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function makeChunkedReader(contentBytes, options = {}) {
  const calls = [];
  const revision = options.revision ?? "rev-1";
  const maxChunk = options.maxChunk ?? 1024;
  return {
    calls,
    read: async (input) => {
      calls.push({ ...input });
      const length = Math.min(input.length, maxChunk);
      const slice = contentBytes.subarray(input.offset, input.offset + length);
      const nextOffset = input.offset + slice.length;
      const eof = nextOffset >= contentBytes.length;
      return {
        ok: true,
        data: {
          content: bytesToBase64(slice),
          encoding: "base64",
          offset: input.offset,
          bytesRead: slice.length,
          nextOffset,
          eof,
          revision: input.expectedRevision ?? revision,
        },
      };
    },
  };
}

test("分块 base64 读取：拼接多字节字符、带 expectedRevision、游标推进", async () => {
  const text = "中文报告：高严重度问题 3 条，含 emoji 🧪 与换行\n第二行";
  const bytes = encoder.encode(text);
  const reader = makeChunkedReader(bytes, { maxChunk: 5 });
  const result = await collectFileText(reader.read, { chunkSize: 7, maxBytes: 1024, maxChunks: 50 });
  assert.equal(result.ok, true);
  assert.equal(result.text, text);
  assert.equal(result.bytes, bytes.length);
  assert.equal(result.truncated, false);
  assert.equal(result.notice, "");
  assert.ok(reader.calls.length > 1);
  assert.equal(reader.calls[0].encoding, "base64");
  assert.equal(reader.calls[0].offset, 0);
  assert.equal(reader.calls[0].expectedRevision, undefined);
  for (const call of reader.calls.slice(1)) {
    assert.equal(call.expectedRevision, "rev-1");
  }
  for (const call of reader.calls) {
    assert.ok(call.length <= 7);
  }
});

test("旧版单块 base64（无游标）直接解码整份文件", async () => {
  const text = "只有一次返回的报告";
  const result = await collectFileText(async () => ({
    ok: true,
    data: { content: bytesToBase64(encoder.encode(text)), encoding: "base64" },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.text, text);
  assert.equal(result.chunks, 1);
  assert.equal(result.truncated, false);
});

test("旧版单块 utf8（无游标）同样可用", async () => {
  const text = "{\"schema\":\"experiment-repro-audit/leakage-scan/v1\"}";
  const result = await collectFileText(async () => ({
    ok: true,
    data: { content: text, encoding: "utf8", truncated: true },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.text, text);
  assert.equal(result.truncated, true);
  assert.match(result.notice, /读取上限/);
});

test("读取失败：透传 reason/message/retryable 与已累积片段", async () => {
  const text = "第一段内容";
  const first = encoder.encode(text);
  let call = 0;
  const result = await collectFileText(
    async (input) => {
      call += 1;
      if (call === 1) {
        return {
          ok: true,
          data: {
            content: bytesToBase64(first),
            encoding: "base64",
            offset: 0,
            bytesRead: first.length,
            nextOffset: first.length,
            eof: false,
          },
        };
      }
      return { ok: false, reason: "permission-denied", message: "files.read is not granted", retryable: false };
    },
    { chunkSize: 64, maxBytes: 1024 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "permission-denied");
  assert.equal(result.message, "files.read is not granted");
  assert.equal(result.retryable, false);
  assert.equal(result.partialText, text);
  assert.equal(result.bytes, first.length);
  assert.equal(call, 2);
});

test("读取抛出异常：归为 read-error", async () => {
  const result = await collectFileText(async () => {
    throw new Error("Widget files are not ready");
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "read-error");
  assert.match(result.message, /not ready/);
});

test("超过 maxBytes：截断并给出上限提示", async () => {
  const bytes = encoder.encode("0123456789");
  const reader = makeChunkedReader(bytes, { maxChunk: 4 });
  const result = await collectFileText(reader.read, { chunkSize: 4, maxBytes: 6, maxChunks: 50 });
  assert.equal(result.ok, true);
  assert.equal(bytes.length > 6, true);
  assert.equal(result.bytes, 6);
  assert.equal(result.truncated, true);
  assert.match(result.notice, /超过读取上限（最多 6 字节）/);
  assert.match(result.notice, /仅解析了前 6 字节/);
});

test("maxChunks 上限触发截断", async () => {
  const bytes = encoder.encode("abcdefghij");
  const reader = makeChunkedReader(bytes, { maxChunk: 1 });
  const result = await collectFileText(reader.read, { chunkSize: 1, maxBytes: 100, maxChunks: 3 });
  assert.equal(result.ok, true);
  assert.equal(result.bytes, 3);
  assert.equal(result.truncated, true);
  assert.equal(reader.calls.length, 3);
});

test("游标不推进：停止并报 no-progress，避免死循环", async () => {
  let calls = 0;
  const result = await collectFileText(
    async () => {
      calls += 1;
      return {
        ok: true,
        data: {
          content: bytesToBase64(encoder.encode("ab")),
          encoding: "base64",
          offset: 0,
          bytesRead: 2,
          nextOffset: 0,
          eof: false,
        },
      };
    },
    { chunkSize: 8, maxBytes: 100 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "no-progress");
  assert.equal(calls, 1);
});

test("bytesRead 为 0 且 eof=false：按截断处理而不是死循环", async () => {
  const result = await collectFileText(async () => ({
    ok: true,
    data: { content: "", encoding: "base64", offset: 0, bytesRead: 0, eof: false },
  }));
  assert.equal(result.ok, true);
  assert.equal(result.text, "");
  assert.equal(result.truncated, true);
});

test("bytesRead 短于请求长度且未给 eof：视为读完", async () => {
  const content = encoder.encode("done");
  const result = await collectFileText(
    async () => ({
      ok: true,
      data: {
        content: bytesToBase64(content),
        encoding: "base64",
        offset: 0,
        bytesRead: content.length,
      },
    }),
    { chunkSize: 64, maxBytes: 1024 },
  );
  assert.equal(result.ok, true);
  assert.equal(result.text, "done");
  assert.equal(result.chunks, 1);
  assert.equal(result.truncated, false);
});

test("中止信号：开始前与中途取消", async () => {
  const pre = new AbortController();
  pre.abort();
  const preResult = await collectFileText(
    async () => ({ ok: true, data: { content: "", encoding: "utf8" } }),
    { signal: pre.signal },
  );
  assert.equal(preResult.ok, false);
  assert.equal(preResult.reason, "aborted");

  const controller = new AbortController();
  const bytes = encoder.encode("一二三四五六");
  const reader = makeChunkedReader(bytes, { maxChunk: 3 });
  let calls = 0;
  const result = await collectFileText(
    async (input) => {
      calls += 1;
      const outcome = await reader.read(input);
      if (calls === 2) controller.abort();
      return outcome;
    },
    { chunkSize: 3, maxBytes: 1024, signal: controller.signal },
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "aborted");
  assert.equal(result.bytes, 3);
  assert.equal(calls, 2);
});

test("非法 base64：报 invalid-content", async () => {
  const result = await collectFileText(async () => ({
    ok: true,
    data: { content: "!!!not-base64!!!", encoding: "base64" },
  }));
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid-content");
});

test("进度回调：按块累计字节数", async () => {
  const bytes = encoder.encode("abcdefgh");
  const reader = makeChunkedReader(bytes, { maxChunk: 3 });
  const progress = [];
  const result = await collectFileText(reader.read, {
    chunkSize: 3,
    maxBytes: 1024,
    onProgress: (total, chunks) => progress.push([total, chunks]),
  });
  assert.equal(result.ok, true);
  assert.equal(result.text, "abcdefgh");
  assert.deepEqual(progress.at(-1), [8, 3]);
});
