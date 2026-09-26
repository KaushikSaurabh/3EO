import { describe, it, expect, vi } from "vitest";
import { sendSlackNotification, sendTelegramNotification, pingHeartbeat } from "./notifications.js";

describe("notifications", () => {
  it("sends Slack POST notification with message", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    await sendSlackNotification("https://hooks.slack.com/test", "Task failed!");

    expect(fetchSpy).toHaveBeenCalledWith("https://hooks.slack.com/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Task failed!" }),
    });

    vi.unstubAllGlobals();
  });

  it("skips Slack notification when webhookUrl is unset", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await sendSlackNotification(undefined, "Task failed!");

    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("sends Telegram POST notification with message", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    await sendTelegramNotification("test-bot-token", "test-chat-id", "Task failed!");

    expect(fetchSpy).toHaveBeenCalledWith("https://api.telegram.org/bottest-bot-token/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: "test-chat-id", text: "Task failed!" }),
    });

    vi.unstubAllGlobals();
  });

  it("skips Telegram notification when botToken or chatId is unset", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await sendTelegramNotification(undefined, "test-chat-id", "Task failed!");
    await sendTelegramNotification("test-bot-token", undefined, "Task failed!");

    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("sends heartbeat GET ping", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    await pingHeartbeat("https://hc-ping.com/test-uuid");

    expect(fetchSpy).toHaveBeenCalledWith("https://hc-ping.com/test-uuid", {
      method: "GET",
    });

    vi.unstubAllGlobals();
  });

  it("skips heartbeat when heartbeatUrl is unset", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    await pingHeartbeat(undefined);

    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
