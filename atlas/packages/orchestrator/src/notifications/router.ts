import type { NotificationPayload, NotificationChannel } from "@atlas/shared";
import type { TelegramNotifier } from "./telegram.js";
import type { WhatsAppNotifier } from "./whatsapp.js";
import type { WebSocketNotifier } from "./websocket.js";
import { logger } from "../logger.js";

interface Notifiers {
  telegram: TelegramNotifier;
  whatsapp: WhatsAppNotifier;
  web: WebSocketNotifier;
}

export class NotificationRouter {
  private notifiers: Notifiers;

  constructor(notifiers: Notifiers) {
    this.notifiers = notifiers;
  }

  async send(payload: NotificationPayload) {
    const { channel } = payload;

    try {
      switch (channel) {
        case "telegram":
          await this.notifiers.telegram.send(payload);
          break;
        case "whatsapp":
          await this.notifiers.whatsapp.send(payload);
          break;
        case "web":
          await this.notifiers.web.send(payload);
          break;
        case "all":
          await this.broadcast(payload);
          break;
      }
    } catch (err: any) {
      logger.error({ channel, error: err.message }, "Notification send failed");
    }
  }

  async broadcast(payload: NotificationPayload) {
    await Promise.allSettled([
      this.notifiers.telegram.send(payload),
      this.notifiers.whatsapp.send(payload),
      this.notifiers.web.send(payload),
    ]);
  }
}
