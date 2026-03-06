import express from "express";
import cors from "cors";
import { createServer as createHttpServer } from "http";
import { WebSocketServer } from "ws";
import { CreateTaskSchema, ApprovalSchema } from "@atlas/shared";
import type { TaskQueue } from "./queue/task-queue.js";
import type { AgentPool } from "./agents/agent-pool.js";
import type { NotificationRouter } from "./notifications/router.js";
import type { WebSocketNotifier } from "./notifications/websocket.js";
import type { CostTracker } from "./tools/cost-tracker.js";
import type { Council } from "./llm/council.js";
import type { LLMHub } from "./llm/hub.js";
import type { ToolRegistry } from "./tools/tool-registry.js";
import type { SessionManager } from "./sessions/session-manager.js";
import type { GoogleChatNotifier } from "./notifications/googlechat.js";
import type { Database } from "./db.js";
import { logger } from "./logger.js";

interface ServerDeps {
  taskQueue: TaskQueue;
  agentPool: AgentPool;
  notificationRouter: NotificationRouter;
  db: Database;
  wsNotifier: WebSocketNotifier;
  costTracker?: CostTracker;
  council?: Council;
  llmHub?: LLMHub;
  toolRegistry?: ToolRegistry;
  sessionManager?: SessionManager;
  googleChatNotifier?: GoogleChatNotifier;
}

export function createServer(deps: ServerDeps) {
  const app = express();
  const server = createHttpServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  app.use(cors());
  app.use(express.json({ limit: "10mb" }));

  // Auth middleware
  app.use("/api", (req, res, next) => {
    const secret = process.env.DASHBOARD_SECRET;
    if (!secret) return next(); // No auth in dev

    const token = req.headers.authorization?.replace("Bearer ", "");
    if (token !== secret) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    next();
  });

  // ---- Task API ----
  app.post("/api/tasks", async (req, res) => {
    try {
      const input = CreateTaskSchema.parse(req.body);
      const task = await deps.taskQueue.addTask(input);
      res.json({ success: true, task });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get("/api/tasks", async (req, res) => {
    try {
      const { status, agentType, limit } = req.query;
      let query = "SELECT * FROM tasks";
      const conditions: string[] = [];
      const params: any[] = [];

      if (status) {
        conditions.push(`status = $${params.length + 1}`);
        params.push(status);
      }
      if (agentType) {
        conditions.push(`agent_type = $${params.length + 1}`);
        params.push(agentType);
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += " ORDER BY created_at DESC";
      query += ` LIMIT $${params.length + 1}`;
      params.push(Number(limit) || 50);

      const result = await deps.db.client.query(query, params);
      res.json({ tasks: result.rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/tasks/:id", async (req, res) => {
    try {
      const result = await deps.db.client.query("SELECT * FROM tasks WHERE id = $1", [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: "Task not found" });
      res.json({ task: result.rows[0] });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/tasks/:id/logs", async (req, res) => {
    try {
      const result = await deps.db.client.query(
        "SELECT * FROM task_logs WHERE task_id = $1 ORDER BY created_at ASC",
        [req.params.id]
      );
      res.json({ logs: result.rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Approval API ----
  app.post("/api/approvals", async (req, res) => {
    try {
      const input = ApprovalSchema.parse(req.body);
      await deps.taskQueue.handleApproval(input.taskId, input.approved, input.message);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ---- Agent API ----
  app.get("/api/agents", (_req, res) => {
    res.json({ agents: deps.agentPool.getAgents() });
  });

  // ---- Stats API ----
  app.get("/api/stats", async (_req, res) => {
    try {
      const queueStats = await deps.taskQueue.getQueueStats();
      const taskStats = await deps.db.client.query(`
        SELECT
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE status = 'completed') as completed,
          COUNT(*) FILTER (WHERE status = 'failed') as failed,
          COUNT(*) FILTER (WHERE status = 'running') as running,
          COUNT(*) FILTER (WHERE status = 'pending') as pending
        FROM tasks
      `);
      const leadStats = await deps.db.client.query(`
        SELECT COUNT(*) as total, AVG(score) as avg_score FROM leads
      `);

      res.json({
        queue: queueStats,
        tasks: taskStats.rows[0],
        leads: leadStats.rows[0],
        agents: deps.agentPool.getAgents().length,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Leads API ----
  app.get("/api/leads", async (req, res) => {
    try {
      const { status, minScore, limit } = req.query;
      let query = "SELECT * FROM leads";
      const conditions: string[] = [];
      const params: any[] = [];

      if (status) {
        conditions.push(`status = $${params.length + 1}`);
        params.push(status);
      }
      if (minScore) {
        conditions.push(`score >= $${params.length + 1}`);
        params.push(Number(minScore));
      }

      if (conditions.length > 0) {
        query += " WHERE " + conditions.join(" AND ");
      }
      query += " ORDER BY score DESC, created_at DESC";
      query += ` LIMIT $${params.length + 1}`;
      params.push(Number(limit) || 100);

      const result = await deps.db.client.query(query, params);
      res.json({ leads: result.rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Campaigns API ----
  app.get("/api/campaigns", async (_req, res) => {
    try {
      const result = await deps.db.client.query("SELECT * FROM campaigns ORDER BY created_at DESC");
      res.json({ campaigns: result.rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Scrape Cost API ----
  app.get("/api/scrape-costs", async (req, res) => {
    try {
      const { hours } = req.query;
      const stats = deps.costTracker
        ? await deps.costTracker.getStats(Number(hours) || 24)
        : null;
      const session = deps.costTracker?.getSessionStats();
      res.json({ stats, session });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Council API (Mixture of Thoughts) ----
  app.post("/api/council/deliberate", async (req, res) => {
    if (!deps.council) return res.status(503).json({ error: "Council not available" });
    try {
      const { task, context, mode } = req.body;
      if (!task) return res.status(400).json({ error: "task is required" });

      let verdict;
      if (mode === "quick") {
        verdict = await deps.council.quickDeliberate(task, context);
      } else if (mode === "deep") {
        verdict = await deps.council.deepDeliberate(task, context);
      } else {
        verdict = await deps.council.deliberate(task, context);
      }

      res.json({ success: true, verdict });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- LLM Providers API ----
  app.get("/api/llm/providers", (_req, res) => {
    const providers = deps.llmHub?.getAvailableProviders() || [];
    const configs = deps.llmHub?.getProviderConfigs() || [];
    res.json({ providers, configs, count: providers.length });
  });

  // ---- Tool Registry API ----
  app.get("/api/tools", (req, res) => {
    if (!deps.toolRegistry) return res.json({ tools: [], count: 0 });
    const { agentType, category } = req.query;
    let tools;
    if (agentType) {
      tools = deps.toolRegistry.getToolsForAgent(agentType as any);
    } else if (category) {
      tools = deps.toolRegistry.getToolsByCategory(category as any);
    } else {
      tools = deps.toolRegistry.getAllTools();
    }
    res.json({ tools, count: tools.length });
  });

  // ---- Session API ----
  app.get("/api/sessions/:sessionId", async (req, res) => {
    if (!deps.sessionManager) return res.status(503).json({ error: "Session manager not available" });
    try {
      const session = await deps.sessionManager.getOrCreate(req.params.sessionId);
      res.json({
        session: {
          id: session.id,
          agentId: session.agentId,
          taskId: session.taskId,
          entryCount: session.entries.length,
          totalTokens: session.totalTokens,
          compactionCount: session.compactionCount,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/sessions/:sessionId/compact", async (req, res) => {
    if (!deps.sessionManager) return res.status(503).json({ error: "Session manager not available" });
    try {
      const result = await deps.sessionManager.compact(req.params.sessionId);
      res.json({ success: true, result });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Google Chat Webhook ----
  app.post("/googlechat", (req, res) => {
    if (!deps.googleChatNotifier) return res.status(503).json({ error: "Google Chat not configured" });
    try {
      const message = deps.googleChatNotifier.handleWebhook(req.body);
      if (message) {
        logger.info({ spaceId: message.spaceId, isDM: message.isDM }, "Google Chat message received");
        // Future: route to agent or command handler
      }
      res.json({ text: "" }); // Google Chat expects a response
    } catch (err: any) {
      logger.error({ error: err.message }, "Google Chat webhook error");
      res.status(500).json({ error: err.message });
    }
  });

  // ---- Health ----
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() });
  });

  // ---- Notification test ----
  app.post("/api/notify", async (req, res) => {
    try {
      await deps.notificationRouter.broadcast(req.body);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return { app, server, wss };
}
