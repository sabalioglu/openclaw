import { CronJob } from "cron";
import type { TaskQueue } from "./task-queue.js";
import { logger } from "../logger.js";

interface ScheduledTask {
  id: string;
  name: string;
  cron: string;
  agentType: string;
  input: Record<string, unknown>;
  enabled: boolean;
}

export class CronScheduler {
  private jobs: Map<string, CronJob> = new Map();
  private taskQueue: TaskQueue;

  constructor(taskQueue: TaskQueue) {
    this.taskQueue = taskQueue;
  }

  start() {
    // Default scheduled tasks
    const defaultTasks: ScheduledTask[] = [
      {
        id: "daily-lead-scan",
        name: "Daily Lead Generation Scan",
        cron: "0 9 * * 1-5", // 9 AM weekdays
        agentType: "leadgen",
        input: { action: "daily_scan" },
        enabled: false, // Enable when configured
      },
      {
        id: "social-media-post",
        name: "Daily Social Media Content",
        cron: "0 10 * * *", // 10 AM daily
        agentType: "marketing",
        input: { action: "generate_daily_post" },
        enabled: false,
      },
      {
        id: "health-check",
        name: "System Health Check",
        cron: "*/30 * * * *", // Every 30 min
        agentType: "research",
        input: { action: "health_check" },
        enabled: true,
      },
    ];

    for (const task of defaultTasks) {
      if (task.enabled) {
        this.schedule(task);
      }
    }

    logger.info(`Cron scheduler started with ${this.jobs.size} active jobs`);
  }

  schedule(task: ScheduledTask) {
    const job = new CronJob(task.cron, async () => {
      logger.info({ taskId: task.id, name: task.name }, "Cron triggered");
      await this.taskQueue.addTask({
        title: task.name,
        description: `Scheduled: ${task.name}`,
        agentType: task.agentType as any,
        input: task.input,
        priority: "medium",
        metadata: { scheduled: true, cronId: task.id },
      });
    });

    job.start();
    this.jobs.set(task.id, job);
    logger.info({ taskId: task.id, cron: task.cron }, "Cron job scheduled");
  }

  unschedule(taskId: string) {
    const job = this.jobs.get(taskId);
    if (job) {
      job.stop();
      this.jobs.delete(taskId);
    }
  }

  stop() {
    for (const [id, job] of this.jobs) {
      job.stop();
    }
    this.jobs.clear();
    logger.info("Cron scheduler stopped");
  }
}
