import { NextRequest } from "next/server";
import type { ChangeStream } from "mongodb";
import { getCollections, isMongoConfigured } from "@/lib/mongodb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const streams: ChangeStream[] = [];
      let pingTimer: ReturnType<typeof setInterval> | null = null;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const cleanup = async () => {
        if (closed) return;
        closed = true;
        if (pingTimer) clearInterval(pingTimer);
        await Promise.allSettled(streams.map((cs) => cs.close()));
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      req.signal.addEventListener("abort", () => {
        void cleanup();
      });

      if (!isMongoConfigured()) {
        send("ready", { liveStream: false, mode: "preview" });
        pingTimer = setInterval(() => send("ping", { ts: Date.now() }), 15000);
        return;
      }

      try {
        const cols = await getCollections();

        // Standard collections (never Time-Series) support MongoDB Change Streams on Atlas M0
        const attackStream = cols.events.watch([{ $match: { operationType: "insert" } }], {
          fullDocument: "updateLookup",
        });
        streams.push(attackStream);

        attackStream.on("change", (change) => {
          if (change.operationType === "insert" && change.fullDocument) {
            send("attack", change.fullDocument);
          }
        });
        attackStream.on("error", (err) => {
          send("stream_error", { source: "attack_events", message: err.message });
        });

        const policyStream = cols.policies.watch(
          [{ $match: { operationType: { $in: ["insert", "update", "replace"] } } }],
          { fullDocument: "updateLookup" }
        );
        streams.push(policyStream);

        policyStream.on("change", (change) => {
          if ("fullDocument" in change && change.fullDocument) {
            send("policy", change.fullDocument);
          }
        });
        policyStream.on("error", (err) => {
          send("stream_error", { source: "guardrail_policies", message: err.message });
        });

        send("ready", { liveStream: true, mode: "atlas_change_streams" });
        pingTimer = setInterval(() => send("ping", { ts: Date.now() }), 15000);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to open Change Streams";
        send("ready", { liveStream: false, mode: "fallback", error: message });
        pingTimer = setInterval(() => send("ping", { ts: Date.now() }), 15000);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
