import { afterEach, describe, expect, it } from "vitest";
import {
  clearInFlightChat,
  getInFlightChatId,
  isInFlightChat,
  markInFlightChat,
  subscribeInFlightChat,
} from "@/lib/chat/in-flight";

describe("in-flight chat store réactif", () => {
  afterEach(() => {
    const current = getInFlightChatId();
    if (current) {
      clearInFlightChat(current);
    }
  });

  it("notifie les abonnés lors du marquage et du nettoyage sans doublons", () => {
    let notifications = 0;
    const unsubscribe = subscribeInFlightChat(() => {
      notifications += 1;
    });

    try {
      markInFlightChat("chat-1");
      expect(isInFlightChat("chat-1")).toBe(true);
      expect(getInFlightChatId()).toBe("chat-1");
      expect(notifications).toBe(1);

      // Re-marquer le même ID ne déclenche pas de notification superflue.
      markInFlightChat("chat-1");
      expect(notifications).toBe(1);

      // Effacer un autre ID ne touche pas l'état courant.
      clearInFlightChat("chat-autre");
      expect(isInFlightChat("chat-1")).toBe(true);
      expect(notifications).toBe(1);

      clearInFlightChat("chat-1");
      expect(isInFlightChat("chat-1")).toBe(false);
      expect(getInFlightChatId()).toBeNull();
      expect(notifications).toBe(2);
    } finally {
      unsubscribe();
    }
  });
});
