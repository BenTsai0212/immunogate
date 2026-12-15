import { NextRequest } from "next/server";
import type { ChangeStream, MongoClient } from "mongodb";
import { getMongoClient, isCloudflareWorkersRuntime, isMongoConfigured } from "@/lib/mongodb";
import type { EvaluationResult, GuardrailPolicy } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const streams: ChangeStream[] = [];
      let dedicatedClient: MongoClient | null = null;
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
        if (dedicatedClient) {
          await dedicatedClient.close().catch(() => {});
          dedicatedClient = null;
        }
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
        const client = await getMongoClient();
        if (isCloudflareWorkersRuntime()) {
          dedicatedClient = client;
        }
        const db = client.db(process.env.MONGODB_DB || "vibeshield");
        const eventsCol = db.collection<EvaluationResult>("attack_events");
        const policiesCol = db.collection<GuardrailPolicy>("guardrail_policies");

        const attackStream = eventsCol.watch([{ $match: { operationType: "insert" } }], {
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

        const policyStream = policiesCol.watch(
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
