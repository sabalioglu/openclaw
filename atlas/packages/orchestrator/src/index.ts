import "dotenv/config";
import { createServer } from "./server.js";
import { TaskQueue } from "./queue/task-queue.js";
import { AgentPool } from "./agents/agent-pool.js";
import { LLMHub } from "./llm/hub.js";
import { Council } from "./llm/council.js";
import { ProxyManager } from "./tools/proxy-manager.js";
import { BrowserTool } from "./tools/browser.js";
import { ScraplingTool } from "./tools/scrapling.js";
import { CostTracker } from "./tools/cost-tracker.js";
import { ToolRegistry } from "./tools/tool-registry.js";
import { SessionManager } from "./sessions/session-manager.js";
import { TelegramNotifier } from "./notifications/telegram.js";
import { WhatsAppNotifier } from "./notifications/whatsapp.js";
import { GoogleChatNotifier } from "./notifications/googlechat.js";
import { WebSocketNotifier } from "./notifications/websocket.js";
import { NotificationRouter } from "./notifications/router.js";
import { CronScheduler } from "./queue/cron-scheduler.js";
import { Database } from "./db.js";
import { logger } from "./logger.js";

async function main() {
  logger.info("Starting ATLAS Orchestrator...");

  // Initialize core services
  const db = new Database();
  await db.initialize();

  const taskQueue = new TaskQueue();
  await taskQueue.initialize();

  const llmHub = new LLMHub();
  const council = new Council(llmHub);
  logger.info(`Council initialized with ${llmHub.getAvailableProviders().length} providers`);

  // Tool registry (Pi-inspired adapter pattern)
  const toolRegistry = new ToolRegistry();

  // Session manager (Pi-inspired JSONL persistence + auto-compaction)
  const sessionManager = new SessionManager(llmHub);
  await sessionManager.initialize();

  const proxyManager = new ProxyManager();
  await proxyManager.initialize();

  const browserTool = new BrowserTool(proxyManager);

  // Initialize scraping tools
  const costTracker = new CostTracker(db);
  await costTracker.initialize();

  const scraplingTool = new ScraplingTool(proxyManager, costTracker);
  const scraplingHealthy = await scraplingTool.healthCheck();
  logger.info(`Scrapling service: ${scraplingHealthy ? "OK" : "not available (will retry on demand)"}`);

  // Register tools in registry
  toolRegistry.register(
    { name: "browser", description: "Web browser automation via Playwright", category: "browser", parameters: { url: { type: "string" } } },
    async (args) => {
      const result = await browserTool.browse({ url: args.url as string, proxy: undefined });
      return { success: true, output: result, durationMs: 0 };
    }
  );
  toolRegistry.register(
    { name: "scrapling", description: "Web scraping with Cloudflare bypass", category: "scraping", parameters: { url: { type: "string" } }, allowedAgentTypes: ["scraper", "browser", "research"] },
    async (args) => {
      const result = await scraplingTool.scrape(args.url as string);
      return { success: true, output: result, durationMs: 0 };
    }
  );
  logger.info(`Tool registry: ${toolRegistry.getToolCount()} tools registered`);

  // Initialize notification channels
  const telegramNotifier = new TelegramNotifier();
  const whatsappNotifier = new WhatsAppNotifier();
  const googleChatNotifier = new GoogleChatNotifier();
  const wsNotifier = new WebSocketNotifier();

  const notificationRouter = new NotificationRouter({
    telegram: telegramNotifier,
    whatsapp: whatsappNotifier,
    web: wsNotifier,
  });

  if (googleChatNotifier.isConfigured()) {
    logger.info("Google Chat notification channel configured");
  }

  // Initialize agent pool
  const agentPool = new AgentPool({
    llmHub,
    taskQueue,
    browserTool,
    proxyManager,
    notificationRouter,
    db,
    scraplingTool,
    costTracker,
  });

  // Initialize cron scheduler
  const cronScheduler = new CronScheduler(taskQueue);

  // Start HTTP + WebSocket server
  const { app, server, wss } = createServer({
    taskQueue,
    agentPool,
    notificationRouter,
    db,
    wsNotifier,
    costTracker,
    council,
    llmHub,
    toolRegistry,
    sessionManager,
    googleChatNotifier,
  });

  // Connect WebSocket notifier to server
  wsNotifier.attach(wss);

  // Start processing
  await agentPool.start();
  cronScheduler.start();

  // Setup approval listener from Telegram & WhatsApp
  telegramNotifier.onApproval((taskId, approved, message) => {
    taskQueue.handleApproval(taskId, approved, message);
  });

  whatsappNotifier.onApproval((taskId, approved, message) => {
    taskQueue.handleApproval(taskId, approved, message);
  });

  googleChatNotifier.onApproval((taskId, approved, message) => {
    taskQueue.handleApproval(taskId, approved, message);
  });

  const port = Number(process.env.ORCHESTRATOR_PORT) || 4000;
  server.listen(port, () => {
    logger.info(`ATLAS Orchestrator running on port ${port}`);
    logger.info(`Autonomy level: ${process.env.AUTONOMY_LEVEL || 90}%`);
    logger.info(`Max concurrent agents: ${process.env.MAX_CONCURRENT_AGENTS || 5}`);

    notificationRouter.broadcast({
      channel: "all",
      type: "info",
      title: "ATLAS Online",
      message: `Orchestrator started. Autonomy: ${process.env.AUTONOMY_LEVEL || 90}%`,
    });
  });

  // Graceful shutdown
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, async () => {
      logger.info(`Received ${signal}, shutting down...`);
      await agentPool.stop();
      cronScheduler.stop();
      await taskQueue.close();
      await db.close();
      server.close();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  logger.error(err, "Fatal error starting ATLAS");
  process.exit(1);
});
