import { after } from "next/server";
import {
  getRedisClient,
  getSharedRedisSubscriber,
} from "@/lib/cache/redis-client";
import { isCloudflareRuntime } from "@/lib/runtime/platform";

export function isModelStreamActivity(chunk: { type: string }) {
  return !["start", "start-step", "finish-step", "finish", "raw"].includes(
    chunk.type
  );
}

export async function getStreamContext() {
  if (isCloudflareRuntime()) {
    return null;
  }
  try {
    const [publisher, subscriber] = await Promise.all([
      getRedisClient(),
      getSharedRedisSubscriber(),
    ]);
    if (!publisher?.isReady || !subscriber?.isReady) {
      return null;
    }
    const { createResumableStreamContext } = await import("resumable-stream");
    return createResumableStreamContext({
      publisher,
      subscriber,
      waitUntil: after,
    });
  } catch {
    return null;
  }
}
