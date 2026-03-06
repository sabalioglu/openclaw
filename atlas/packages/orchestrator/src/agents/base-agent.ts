import { nanoid } from "nanoid";
import { DEFAULT_AGENT_PROMPTS } from "@atlas/shared";
import type { Agent, AgentType, AgentStats, Task, LLMMessage } from "@atlas/shared";
import type { LLMHub } from "../llm/hub.js";
import type { BrowserTool } from "../tools/browser.js";
import type { ProxyManager } from "../tools/proxy-manager.js";
import type { NotificationRouter } from "../notifications/router.js";
import type { Database } from "../db.js";
import { logger } from "../logger.js";

export interface AgentDeps {
  llmHub: LLMHub;
  browserTool: BrowserTool;
  proxyManager: ProxyManager;
  notificationRouter: NotificationRouter;
  db: Database;
}

export interface AgentResult {
  output: Record<string, unknown>;
  cost?: number;
  tokensUsed?: number;
}

export abstract class BaseAgent {
  readonly id: string;
  abstract readonly type: AgentType;
  abstract readonly name: string;

  protected deps: AgentDeps;
  private status: Agent["status"] = "idle";
  private currentTaskId?: string;
  private stats: AgentStats = {
    tasksCompleted: 0,
    tasksFailed: 0,
    totalTokensUsed: 0,
    totalCostUsd: 0,
    avgTaskDuration: 0,
    uptime: 0,
  };

  constructor(deps: AgentDeps) {
    this.id = `agent-${nanoid(8)}`;
    this.deps = deps;
  }

  abstract execute(task: Task): Promise<AgentResult>;

  protected getSystemPrompt(): string {
    return DEFAULT_AGENT_PROMPTS[this.type] || "You are a helpful assistant.";
  }

  protected async chat(
    messages: LLMMessage[],
    options: { complexity?: "high" | "medium" | "low"; tools?: any[] } = {}
  ) {
    const systemMessage: LLMMessage = {
      role: "system",
      content: this.getSystemPrompt(),
    };

    return this.deps.llmHub.smartChat([systemMessage, ...messages], options);
  }

  protected async log(taskId: string, level: string, message: string, data?: Record<string, unknown>) {
    logger.info({ agentId: this.id, taskId, level, ...data }, message);

    try {
      await this.deps.db.client.query(
        "INSERT INTO task_logs (task_id, agent_id, level, message, data) VALUES ($1, $2, $3, $4, $5)",
        [taskId, this.id, level, message, data ? JSON.stringify(data) : null]
      );
    } catch {
      // Non-critical, log and continue
    }
  }

  getStatus(): Agent["status"] {
    return this.status;
  }

  setStatus(status: Agent["status"]) {
    this.status = status;
  }

  setCurrentTask(taskId: string | undefined) {
    this.currentTaskId = taskId;
  }

  updateStats(result: { completed: boolean; duration: number; cost: number; tokens: number }) {
    if (result.completed) {
      this.stats.tasksCompleted++;
    } else {
      this.stats.tasksFailed++;
    }
    this.stats.totalTokensUsed += result.tokens;
    this.stats.totalCostUsd += result.cost;
    const totalTasks = this.stats.tasksCompleted + this.stats.tasksFailed;
    this.stats.avgTaskDuration =
      (this.stats.avgTaskDuration * (totalTasks - 1) + result.duration) / totalTasks;
  }

  toJSON(): Agent {
    return {
      id: this.id,
      type: this.type,
      name: this.name,
      status: this.status,
      currentTaskId: this.currentTaskId,
      capabilities: [],
      config: {
        llmProvider: "anthropic",
        llmModel: "claude-sonnet-4-6",
        maxTokens: 4096,
        temperature: 0.7,
        systemPrompt: this.getSystemPrompt(),
        tools: [],
        autonomyLevel: Number(process.env.AUTONOMY_LEVEL) || 90,
      },
      stats: this.stats,
    };
  }
}
