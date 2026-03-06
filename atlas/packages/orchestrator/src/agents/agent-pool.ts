import { nanoid } from "nanoid";
import { DEFAULT_AGENT_PROMPTS } from "@atlas/shared";
import type { Agent, AgentType, Task } from "@atlas/shared";
import type { LLMHub } from "../llm/hub.js";
import type { TaskQueue } from "../queue/task-queue.js";
import type { BrowserTool } from "../tools/browser.js";
import type { ProxyManager } from "../tools/proxy-manager.js";
import type { NotificationRouter } from "../notifications/router.js";
import type { Database } from "../db.js";
import { BaseAgent } from "./base-agent.js";
import { CoderAgent } from "./coder-agent.js";
import { BrowserAgent } from "./browser-agent.js";
import { MarketingAgent } from "./marketing-agent.js";
import { LeadGenAgent } from "./leadgen-agent.js";
import { DeployAgent } from "./deploy-agent.js";
import { ResearchAgent } from "./research-agent.js";
import { ScraperAgent } from "./scraper-agent.js";
import type { ScraplingTool } from "../tools/scrapling.js";
import type { CostTracker } from "../tools/cost-tracker.js";
import { logger } from "../logger.js";

interface AgentPoolDeps {
  llmHub: LLMHub;
  taskQueue: TaskQueue;
  browserTool: BrowserTool;
  proxyManager: ProxyManager;
  notificationRouter: NotificationRouter;
  db: Database;
  scraplingTool: ScraplingTool;
  costTracker: CostTracker;
}

export class AgentPool {
  private agents: Map<string, BaseAgent> = new Map();
  private deps: AgentPoolDeps;
  private maxConcurrent: number;

  constructor(deps: AgentPoolDeps) {
    this.deps = deps;
    this.maxConcurrent = Number(process.env.MAX_CONCURRENT_AGENTS) || 5;
  }

  async start() {
    // Register task handler
    this.deps.taskQueue.onTask(async (task: Task) => {
      await this.executeTask(task);
    });

    logger.info(`Agent pool started (max concurrent: ${this.maxConcurrent})`);
  }

  private async executeTask(task: Task) {
    const agent = this.getOrCreateAgent(task.agentType);
    agent.setStatus("busy");
    agent.setCurrentTask(task.id);

    const startTime = Date.now();

    try {
      logger.info({ taskId: task.id, agentId: agent.id, agentType: task.agentType }, "Agent executing task");

      await this.deps.notificationRouter.broadcast({
        channel: "web",
        type: "info",
        title: "Task Started",
        message: `[${task.agentType}] ${task.title}`,
        taskId: task.id,
      });

      const result = await agent.execute(task);

      const duration = Date.now() - startTime;
      agent.updateStats({ completed: true, duration, cost: result.cost || 0, tokens: result.tokensUsed || 0 });

      await this.deps.taskQueue.updateTaskStatus(task.id, "completed", result.output);

      await this.deps.notificationRouter.broadcast({
        channel: "all",
        type: "task_complete",
        title: "Task Completed",
        message: `✓ [${task.agentType}] ${task.title}\nDuration: ${(duration / 1000).toFixed(1)}s | Cost: $${(result.cost || 0).toFixed(4)}`,
        taskId: task.id,
      });
    } catch (error: any) {
      const duration = Date.now() - startTime;
      agent.updateStats({ completed: false, duration, cost: 0, tokens: 0 });

      logger.error({ taskId: task.id, error: error.message }, "Agent task failed");

      await this.deps.taskQueue.updateTaskStatus(task.id, "failed", { error: error.message });

      await this.deps.notificationRouter.broadcast({
        channel: "all",
        type: "error",
        title: "Task Failed",
        message: `✗ [${task.agentType}] ${task.title}\nError: ${error.message}`,
        taskId: task.id,
      });
    } finally {
      agent.setStatus("idle");
      agent.setCurrentTask(undefined);
    }
  }

  private getOrCreateAgent(type: AgentType): BaseAgent {
    // Find idle agent of matching type
    for (const agent of this.agents.values()) {
      if (agent.type === type && agent.getStatus() === "idle") {
        return agent;
      }
    }

    // Create new agent
    const agent = this.createAgent(type);
    this.agents.set(agent.id, agent);
    return agent;
  }

  private createAgent(type: AgentType): BaseAgent {
    const baseDeps = {
      llmHub: this.deps.llmHub,
      browserTool: this.deps.browserTool,
      proxyManager: this.deps.proxyManager,
      notificationRouter: this.deps.notificationRouter,
      db: this.deps.db,
    };

    switch (type) {
      case "coder":
        return new CoderAgent(baseDeps);
      case "browser":
        return new BrowserAgent(baseDeps);
      case "scraper":
        return new ScraperAgent({
          ...baseDeps,
          scraplingTool: this.deps.scraplingTool,
          costTracker: this.deps.costTracker,
        });
      case "marketing":
        return new MarketingAgent(baseDeps);
      case "leadgen":
        return new LeadGenAgent(baseDeps);
      case "deploy":
        return new DeployAgent(baseDeps);
      case "research":
        return new ResearchAgent(baseDeps);
      default:
        return new ResearchAgent(baseDeps); // fallback
    }
  }

  getAgents(): Agent[] {
    return Array.from(this.agents.values()).map((a) => a.toJSON());
  }

  async stop() {
    for (const agent of this.agents.values()) {
      agent.setStatus("stopped");
    }
    this.agents.clear();
    logger.info("Agent pool stopped");
  }
}
