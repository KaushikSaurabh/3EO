import type { Logger } from "@3eo/tasks";

export async function sendSlackNotification(
  webhookUrl: string | undefined,
  message: string,
  logger?: Logger
): Promise<void> {
  if (!webhookUrl) {
    logger?.warn("SLACK_WEBHOOK_URL not configured; skipping Slack notification", { message });
    return;
  }

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
    });
    if (!res.ok) {
      logger?.error("Slack webhook notification failed", {
        status: res.status,
        statusText: res.statusText,
      });
    }
  } catch (err: unknown) {
    logger?.error("Error sending Slack notification", { error: String(err) });
  }
}

export async function pingHeartbeat(
  heartbeatUrl: string | undefined,
  logger?: Logger
): Promise<void> {
  if (!heartbeatUrl) {
    logger?.warn("HEARTBEAT_URL not configured; skipping heartbeat ping");
    return;
  }

  try {
    const res = await fetch(heartbeatUrl, { method: "GET" });
    if (!res.ok) {
      logger?.error("Heartbeat ping failed", {
        status: res.status,
        statusText: res.statusText,
      });
    } else {
      logger?.info("Heartbeat ping sent successfully");
    }
  } catch (err: unknown) {
    logger?.error("Error pinging heartbeat URL", { error: String(err) });
  }
}
