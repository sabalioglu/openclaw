import TelegramBot from "node-telegram-bot-api";
import type { NotificationPayload } from "@atlas/shared";
import { logger } from "../logger.js";

type ApprovalHandler = (taskId: string, approved: boolean, message?: string) => void;

export class TelegramNotifier {
  private bot: TelegramBot | null = null;
  private adminChatId: string;
  private approvalHandlers: ApprovalHandler[] = [];

  constructor() {
    this.adminChatId = process.env.TELEGRAM_ADMIN_CHAT_ID || "";

    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (token) {
      this.bot = new TelegramBot(token, { polling: true });
      this.setupHandlers();
      logger.info("Telegram bot initialized");
    } else {
      logger.warn("Telegram bot token not configured");
    }
  }

  private setupHandlers() {
    if (!this.bot) return;

    // Handle /start command
    this.bot.onText(/\/start/, (msg) => {
      this.bot!.sendMessage(
        msg.chat.id,
        `🤖 *ATLAS Mission Control*\n\nYour chat ID: \`${msg.chat.id}\`\n\nCommands:\n/status - System status\n/tasks - Active tasks\n/agents - Agent pool status\n/stats - Cost & usage stats\n/task <description> - Create new task\n/approve <taskId> - Approve pending task\n/reject <taskId> - Reject pending task`,
        { parse_mode: "Markdown" }
      );
    });

    // Handle /task command - create new task
    this.bot.onText(/\/task (.+)/, (msg, match) => {
      if (!match) return;
      const description = match[1];
      this.bot!.sendMessage(msg.chat.id, `📝 Task received: ${description}\nProcessing...`);
      // Task creation will be handled by orchestrator via API
    });

    // Handle callback queries (inline button responses)
    this.bot.on("callback_query", (query) => {
      if (!query.data) return;

      const [action, taskId] = query.data.split(":");
      if (action === "approve" || action === "reject") {
        const approved = action === "approve";
        this.approvalHandlers.forEach((h) => h(taskId, approved, query.from.first_name));

        this.bot!.answerCallbackQuery(query.id, {
          text: approved ? "✅ Approved" : "❌ Rejected",
        });

        this.bot!.editMessageReplyMarkup(
          { inline_keyboard: [] },
          {
            chat_id: query.message?.chat.id,
            message_id: query.message?.message_id,
          }
        );
      }
    });

    // Handle direct messages for ad-hoc tasks
    this.bot.on("message", (msg) => {
      if (msg.text?.startsWith("/")) return; // Skip commands
      // Forward as task to orchestrator
    });
  }

  async send(payload: NotificationPayload) {
    if (!this.bot || !this.adminChatId) return;

    const icons: Record<string, string> = {
      info: "ℹ️",
      approval_request: "⚠️",
      task_complete: "✅",
      error: "❌",
      report: "📊",
    };

    const icon = icons[payload.type] || "📌";
    let text = `${icon} *${payload.title}*\n\n${payload.message}`;

    if (payload.taskId) {
      text += `\n\n🔗 Task: \`${payload.taskId}\``;
    }

    const options: TelegramBot.SendMessageOptions = {
      parse_mode: "Markdown",
    };

    // Add approval buttons for approval requests
    if (payload.type === "approval_request" && payload.taskId) {
      options.reply_markup = {
        inline_keyboard: [
          [
            { text: "✅ Approve", callback_data: `approve:${payload.taskId}` },
            { text: "❌ Reject", callback_data: `reject:${payload.taskId}` },
          ],
        ],
      };
    }

    try {
      await this.bot.sendMessage(this.adminChatId, text, options);
    } catch (err: any) {
      logger.error({ error: err.message }, "Failed to send Telegram message");
    }
  }

  onApproval(handler: ApprovalHandler) {
    this.approvalHandlers.push(handler);
  }
}
