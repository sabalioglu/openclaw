import makeWASocket, { DisconnectReason, useMultiFileAuthState } from "@whiskeysockets/baileys";
import { join } from "path";
import type { NotificationPayload } from "@atlas/shared";
import { logger } from "../logger.js";

type ApprovalHandler = (taskId: string, approved: boolean, message?: string) => void;

export class WhatsAppNotifier {
  private sock: ReturnType<typeof makeWASocket> | null = null;
  private adminNumber: string;
  private approvalHandlers: ApprovalHandler[] = [];
  private connected = false;
  private pendingApprovals: Map<string, string> = new Map(); // messageId -> taskId

  constructor() {
    this.adminNumber = process.env.WHATSAPP_ADMIN_NUMBER || "";

    if (process.env.WHATSAPP_ENABLED === "true" && this.adminNumber) {
      this.connect().catch((err) => {
        logger.error({ error: err.message }, "WhatsApp connection failed");
      });
    }
  }

  private async connect() {
    const authDir = join(process.env.DATA_DIR || "/data", "whatsapp-auth");
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    this.sock = makeWASocket({
      auth: state,
      printQRInTerminal: true,
    });

    this.sock.ev.on("creds.update", saveCreds);

    this.sock.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        logger.info("WhatsApp QR code generated - scan to connect");
        // In production, send QR to Telegram for scanning
      }

      if (connection === "close") {
        const reason = (lastDisconnect?.error as any)?.output?.statusCode;
        if (reason !== DisconnectReason.loggedOut) {
          logger.info("WhatsApp reconnecting...");
          setTimeout(() => this.connect(), 5000);
        } else {
          logger.warn("WhatsApp logged out");
        }
        this.connected = false;
      } else if (connection === "open") {
        this.connected = true;
        logger.info("WhatsApp connected");
      }
    });

    this.sock.ev.on("messages.upsert", ({ messages }) => {
      for (const msg of messages) {
        if (!msg.message || msg.key.fromMe) continue;

        const text =
          msg.message.conversation ||
          msg.message.extendedTextMessage?.text ||
          "";
        const from = msg.key.remoteJid || "";

        // Only process messages from admin
        if (!from.includes(this.adminNumber)) continue;

        this.handleIncomingMessage(text, from, msg.key.id || "");
      }
    });
  }

  private handleIncomingMessage(text: string, from: string, messageId: string) {
    const lower = text.toLowerCase().trim();

    // Handle approval responses
    if (lower.startsWith("approve ") || lower.startsWith("onay ")) {
      const taskId = lower.split(" ")[1];
      this.approvalHandlers.forEach((h) => h(taskId, true, "Approved via WhatsApp"));
      this.sendText(from, `✅ Task ${taskId} approved`);
      return;
    }

    if (lower.startsWith("reject ") || lower.startsWith("reddet ")) {
      const taskId = lower.split(" ")[1];
      this.approvalHandlers.forEach((h) => h(taskId, false, "Rejected via WhatsApp"));
      this.sendText(from, `❌ Task ${taskId} rejected`);
      return;
    }

    if (lower === "yes" || lower === "evet") {
      // Approve last pending task
      const lastTaskId = Array.from(this.pendingApprovals.values()).pop();
      if (lastTaskId) {
        this.approvalHandlers.forEach((h) => h(lastTaskId, true, "Quick approved via WhatsApp"));
        this.sendText(from, `✅ Task ${lastTaskId} approved`);
      }
      return;
    }

    if (lower === "no" || lower === "hayır") {
      const lastTaskId = Array.from(this.pendingApprovals.values()).pop();
      if (lastTaskId) {
        this.approvalHandlers.forEach((h) => h(lastTaskId, false, "Quick rejected via WhatsApp"));
        this.sendText(from, `❌ Task ${lastTaskId} rejected`);
      }
      return;
    }
  }

  private async sendText(jid: string, text: string) {
    if (!this.sock || !this.connected) return;
    try {
      await this.sock.sendMessage(jid, { text });
    } catch (err: any) {
      logger.error({ error: err.message }, "WhatsApp send failed");
    }
  }

  async send(payload: NotificationPayload) {
    if (!this.sock || !this.connected || !this.adminNumber) return;

    const jid = `${this.adminNumber}@s.whatsapp.net`;
    const icons: Record<string, string> = {
      info: "ℹ️",
      approval_request: "⚠️",
      task_complete: "✅",
      error: "❌",
      report: "📊",
    };

    const icon = icons[payload.type] || "📌";
    let text = `${icon} *${payload.title}*\n\n${payload.message}`;

    if (payload.type === "approval_request" && payload.taskId) {
      text += `\n\n_Reply "approve ${payload.taskId}" or "reject ${payload.taskId}"_`;
      text += `\n_Or simply "yes"/"no" for quick response_`;
      this.pendingApprovals.set(payload.taskId, payload.taskId);
    }

    await this.sendText(jid, text);
  }

  onApproval(handler: ApprovalHandler) {
    this.approvalHandlers.push(handler);
  }
}
