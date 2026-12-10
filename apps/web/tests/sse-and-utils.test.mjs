import assert from "node:assert/strict";
import test from "node:test";
import { SseStreamParser, consumeSseResponse } from "../src/lib/sse.ts";
import { formatBytes, slugifyTeamName } from "../src/lib/utils.ts";

test("SseStreamParser parses split chunks, CRLF, and multi-event Q&A streams", () => {
  const parser = new SseStreamParser();

  const chunk1 =
    'event: status\r\ndata: {"stage":"authorizing","message":"Checking OpenFGA"}\r\n\r\nevent: tok';
  const chunk2 =
    'en\ndata: {"text":"Hello [1]"}\n\nevent: locked_documents\ndata: {"locked_documents":[{"doc_id":"d1","title":"Secret","owner_id":"u1","owner_name":"Alice","request_status":"NONE"}]}\n\n';

  const events1 = parser.feed(chunk1);
  assert.equal(events1.length, 1);
  assert.equal(events1[0].event, "status");
  assert.deepEqual(JSON.parse(events1[0].data), {
    stage: "authorizing",
    message: "Checking OpenFGA",
  });

  const events2 = parser.feed(chunk2);
  assert.equal(events2.length, 2);
  assert.equal(events2[0].event, "token");
  assert.deepEqual(JSON.parse(events2[0].data), { text: "Hello [1]" });
  assert.equal(events2[1].event, "locked_documents");
  assert.equal(
    JSON.parse(events2[1].data).locked_documents[0].request_status,
    "NONE",
  );
});

test("consumeSseResponse reads ReadableStream to completion and flushes trailing frame", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode('event: connected\ndata: {"user_id":"u-1"}\n\n'),
      );
      controller.enqueue(
        encoder.encode(
          'event: access_request_decided\ndata: {"request_id":"r-1","doc_id":"d-1","doc_title":"Matrix","status":"APPROVED","expires_at":null,"decided_at":"2026-12-11T00:00:00Z"}',
        ),
      );
      controller.close();
    },
  });

  const response = new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });

  const received = [];
  await consumeSseResponse(response, (evt) => received.push(evt));

  assert.equal(received.length, 2);
  assert.equal(received[0].event, "connected");
  assert.equal(received[1].event, "access_request_decided");
  assert.equal(JSON.parse(received[1].data).status, "APPROVED");
});

test("slugifyTeamName and formatBytes normalize display values", () => {
  assert.equal(
    slugifyTeamName("CS-301 Distributed Systems!"),
    "cs-301-distributed-systems",
  );
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(undefined), "—");
});
