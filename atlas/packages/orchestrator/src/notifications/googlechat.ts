/**
 * Google Chat Notification Channel
 *
 * Sends notifications to Google Chat spaces via webhook or service account.
 * Supports:
 * - Direct messages (DM)
 * - Group space messages with threading
 * - Approval request cards with interactive buttons
 * - Webhook-based inbound message handling
 *
 * Based on OpenClaw's Google Chat integration patterns.
 */

import type { NotificationPayload, GoogleChatConfig, GoogleChatMessage } from "@atlas/shared";
import { logger } from "../logger.js";

interface GoogleChatCard {
  header?: { title: string; subtitle?: string; imageUrl?: string };
  sections: Array<{
    header?: string;
    widgets: Array<{
      textParagraph?: { text: string };
      buttons?: Array<{ textButton: { text: string; onClick: { action: { actionMethodName: string; parameters?: Array<{ key: string; value: string }> } } } }>;
    }>;
  }>;
}

export class GoogleChatNotifier {
  private config: GoogleChatConfig | null = null;
  private webhookUrl: string | null = null;
  private approvalCallbacks: Array<(taskId: string, approved: boolean, message?: string) => void> = [];

  constructor() {
    this.webhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL || null;

    if (process.env.GOOGLE_CHAT_SERVICE_ACCOUNT_KEY) {
      this.config = {
        serviceAccountKey: process.env.GOOGLE_CHAT_SERVICE_ACCOUNT_KEY,
        projectNumber: process.env.GOOGLE_CHAT_PROJECT_NUMBER || "",
        audienceType: (process.env.GOOGLE_CHAT_AUDIENCE_TYPE as "url" | "project_number") || "project_number",
        webhookPath: process.env.GOOGLE_CHAT_WEBHOOK_PATH || "/googlechat",
        typingIndicator: "none",
        mentionRequired: true,
      };
    }
  }

  isConfigured(): boolean {
    return this.webhookUrl !== null || this.config !== null;
  }

  async send(payload: NotificationPayload): Promise<void> {
    if (!this.isConfigured()) return;

    try {
      if (payload.type === "approval_request") {
        await this.sendApprovalCard(payload);
      } else {
        await this.sendMessage(payload);
      }
    } catch (err: any) {
      logger.error({ error: err.message, payload: payload.title }, "Google Chat notification failed");
    }
  }

  private async sendMessage(payload: NotificationPayload): Promise<void> {
    const emoji = this.getEmoji(payload.type);
    const text = `${emoji} *${payload.title}*\n${payload.message}`;

    await this.postToWebhook({ text });
  }

  private async sendApprovalCard(payload: NotificationPayload): Promise<void> {
    const card: GoogleChatCard = {
      header: {
        title: "ATLAS - Approval Required",
        subtitle: payload.title,
      },
      sections: [
        {
          widgets: [
            { textParagraph: { text: payload.message } },
          ],
        },
        {
          header: "Actions",
          widgets: [
            {
              buttons: [
                {
                  textButton: {
                    text: "APPROVE",
                    onClick: {
                      action: {
                        actionMethodName: "approve",
                        parameters: [{ key: "taskId", value: payload.taskId || "" }],
                      },
                    },
                  },
                },
                {
                  textButton: {
                    text: "REJECT",
                    onClick: {
                      action: {
                        actionMethodName: "reject",
                        parameters: [{ key: "taskId", value: payload.taskId || "" }],
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    await this.postToWebhook({ cards: [card] });
  }

  /**
   * Handle inbound webhook from Google Chat (card button clicks, messages).
   */
  handleWebhook(body: any): GoogleChatMessage | null {
    if (!body) return null;

    // Handle card action (approval buttons)
    if (body.type === "CARD_CLICKED" && body.action) {
      const params = body.action.parameters || [];
      const taskId = params.find((p: any) => p.key === "taskId")?.value;
      const approved = body.action.actionMethodName === "approve";

      if (taskId) {
        for (const cb of this.approvalCallbacks) {
          cb(taskId, approved, `Via Google Chat by ${body.user?.displayName || "unknown"}`);
        }
      }
      return null;
    }

    // Handle regular message
    if (body.type === "MESSAGE" && body.message?.text) {
      const space = body.space || {};
      const sender = body.message.sender || {};

      return {
        spaceId: space.name || "",
        userId: sender.name,
        text: body.message.text.replace(/@\S+\s*/, "").trim(), // remove @mention
        threadId: body.message.thread?.name,
        isDM: space.type === "DM",
      };
    }

    return null;
  }

  onApproval(callback: (taskId: string, approved: boolean, message?: string) => void): void {
    this.approvalCallbacks.push(callback);
  }

  private async postToWebhook(body: Record<string, unknown>): Promise<void> {
    if (!this.webhookUrl) {
      logger.debug("Google Chat webhook URL not configured, skipping");
      return;
    }

    const response = await fetch(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`Google Chat webhook failed: ${response.status} ${response.statusText}`);
    }
  }

  private getEmoji(type: NotificationPayload["type"]): string {
    switch (type) {
      case "info": return "ℹ️";
      case "approval_request": return "⚠️";
      case "task_complete": return "✅";
      case "error": return "❌";
      case "report": return "📊";
      default: return "📌";
    }
  }
}
