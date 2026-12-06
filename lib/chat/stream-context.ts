import { after } from "next/server";
import { createResumableStreamContext } from "resumable-stream";
import {
  getRedisClient,
  getSharedRedisSubscriber,
} from "@/lib/cache/redis-client";

export function isModelStreamActivity(chunk: { type: string }) {
  return !["start", "start-step", "finish-step", "finish", "raw"].includes(
    chunk.type
  );
}

export async function getStreamContext() {
  try {
    const [publisher, subscriber] = await Promise.all([
      getRedisClient(),
      getSharedRedisSubscriber(),
    ]);
    if (!publisher?.isReady || !subscriber?.isReady) {
      return null;
    }
    return createResumableStreamContext({
      publisher,
      subscriber,
      waitUntil: after,
    });
  } catch {
    return null;
  }
}
