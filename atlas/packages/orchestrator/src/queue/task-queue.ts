import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { nanoid } from "nanoid";
import { QUEUE_NAMES, ALWAYS_REQUIRE_APPROVAL, AUTO_APPROVE_AT_90 } from "@atlas/shared";
import type { Task, TaskStatus, ApprovalStatus, CreateTaskInput } from "@atlas/shared";
import { logger } from "../logger.js";

type TaskHandler = (task: Task) => Promise<void>;
type ApprovalCallback = (taskId: string, approved: boolean, message?: string) => void;

export class TaskQueue {
  private connection!: IORedis;
  private taskQueue!: Queue;
  private approvalQueue!: Queue;
  private worker: Worker | null = null;
  private taskHandler: TaskHandler | null = null;
  private approvalCallbacks: ApprovalCallback[] = [];
  private autonomyLevel: number;

  constructor() {
    this.autonomyLevel = Number(process.env.AUTONOMY_LEVEL) || 90;
  }

  async initialize() {
    this.connection = new IORedis(process.env.REDIS_URL || "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });

    this.taskQueue = new Queue(QUEUE_NAMES.TASKS, { connection: this.connection });
    this.approvalQueue = new Queue(QUEUE_NAMES.APPROVALS, { connection: this.connection });

    logger.info("Task queue initialized");
  }

  async addTask(input: CreateTaskInput): Promise<Task> {
    const task: Task = {
      id: nanoid(),
      title: input.title,
      description: input.description,
      status: "pending",
      priority: input.priority || "medium",
      agentType: input.agentType,
      parentTaskId: input.parentTaskId,
      input: input.input || {},
      requiresApproval: this.shouldRequireApproval(input),
      approvalStatus: this.shouldRequireApproval(input) ? "pending" : "auto_approved",
      createdAt: new Date(),
      updatedAt: new Date(),
      retryCount: 0,
      maxRetries: 3,
      metadata: input.metadata || {},
    };

    const priorityMap = { critical: 1, high: 2, medium: 3, low: 4 };
    await this.taskQueue.add(task.id, task, {
      priority: priorityMap[task.priority],
      attempts: task.maxRetries,
      backoff: { type: "exponential", delay: 5000 },
    });

    logger.info({ taskId: task.id, title: task.title, agentType: task.agentType }, "Task added to queue");
    return task;
  }

  private shouldRequireApproval(input: CreateTaskInput): boolean {
    // Always require approval for dangerous actions
    const actionType = (input.metadata?.actionType as string) || "";
    if (ALWAYS_REQUIRE_APPROVAL.some((a) => actionType.includes(a))) {
      return true;
    }

    // At 90% autonomy, auto-approve safe actions
    if (this.autonomyLevel >= 90) {
      if (AUTO_APPROVE_AT_90.some((a) => actionType.includes(a))) {
        return false;
      }
    }

    return input.requiresApproval ?? false;
  }

  onTask(handler: TaskHandler) {
    this.taskHandler = handler;

    this.worker = new Worker(
      QUEUE_NAMES.TASKS,
      async (job: Job<Task>) => {
        const task = job.data;

        // Wait for approval if needed
        if (task.requiresApproval && task.approvalStatus === "pending") {
          logger.info({ taskId: task.id }, "Task waiting for approval");
          await this.waitForApproval(task.id, 300_000); // 5 min timeout
        }

        if (this.taskHandler) {
          await this.taskHandler(task);
        }
      },
      {
        connection: this.connection,
        concurrency: Number(process.env.MAX_CONCURRENT_AGENTS) || 5,
      }
    );

    this.worker.on("completed", (job) => {
      logger.info({ taskId: job.data.id }, "Task completed");
    });

    this.worker.on("failed", (job, err) => {
      logger.error({ taskId: job?.data.id, error: err.message }, "Task failed");
    });
  }

  async handleApproval(taskId: string, approved: boolean, message?: string) {
    await this.approvalQueue.add("approval", { taskId, approved, message });
    this.approvalCallbacks.forEach((cb) => cb(taskId, approved, message));
    logger.info({ taskId, approved }, "Approval received");
  }

  private waitForApproval(taskId: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`Approval timeout for task ${taskId}`));
      }, timeoutMs);

      const callback: ApprovalCallback = (id, approved) => {
        if (id !== taskId) return;
        cleanup();
        if (approved) resolve();
        else reject(new Error(`Task ${taskId} rejected`));
      };

      const cleanup = () => {
        clearTimeout(timeout);
        const idx = this.approvalCallbacks.indexOf(callback);
        if (idx !== -1) this.approvalCallbacks.splice(idx, 1);
      };

      this.approvalCallbacks.push(callback);
    });
  }

  async updateTaskStatus(taskId: string, status: TaskStatus, output?: Record<string, unknown>) {
    // In production, update DB and notify via Redis pub/sub
    logger.info({ taskId, status }, "Task status updated");
  }

  async getQueueStats() {
    const waiting = await this.taskQueue.getWaitingCount();
    const active = await this.taskQueue.getActiveCount();
    const completed = await this.taskQueue.getCompletedCount();
    const failed = await this.taskQueue.getFailedCount();
    return { waiting, active, completed, failed };
  }

  async close() {
    await this.worker?.close();
    await this.taskQueue.close();
    await this.approvalQueue.close();
    await this.connection.quit();
  }
}
