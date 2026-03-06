import { WebSocketServer, type WebSocket } from "ws";
import type { NotificationPayload } from "@atlas/shared";
import { logger } from "../logger.js";

export class WebSocketNotifier {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();

  attach(wss: WebSocketServer) {
    this.wss = wss;

    wss.on("connection", (ws) => {
      this.clients.add(ws);
      logger.info(`WebSocket client connected (total: ${this.clients.size})`);

      ws.on("close", () => {
        this.clients.delete(ws);
        logger.info(`WebSocket client disconnected (total: ${this.clients.size})`);
      });

      ws.on("message", (data) => {
        try {
          const msg = JSON.parse(data.toString());
          // Handle client messages (approvals, commands)
          if (msg.type === "approval") {
            this.emit("approval", msg);
          }
        } catch {
          // Ignore invalid messages
        }
      });

      // Send welcome
      ws.send(JSON.stringify({ type: "connected", timestamp: new Date().toISOString() }));
    });
  }

  async send(payload: NotificationPayload) {
    const message = JSON.stringify({
      type: "notification",
      ...payload,
      timestamp: new Date().toISOString(),
    });

    for (const client of this.clients) {
      if (client.readyState === 1) {
        // WebSocket.OPEN
        client.send(message);
      }
    }
  }

  broadcast(data: any) {
    const message = JSON.stringify(data);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        client.send(message);
      }
    }
  }

  private listeners: Map<string, Function[]> = new Map();

  private emit(event: string, data: any) {
    const handlers = this.listeners.get(event) || [];
    handlers.forEach((h) => h(data));
  }

  on(event: string, handler: Function) {
    const handlers = this.listeners.get(event) || [];
    handlers.push(handler);
    this.listeners.set(event, handlers);
  }
}
