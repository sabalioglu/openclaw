import pg from "pg";
import { logger } from "./logger.js";

const { Pool } = pg;

export class Database {
  private pool: pg.Pool | null = null;

  async initialize() {
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL || "postgresql://atlas:atlas@localhost:5432/atlas",
      max: 20,
    });

    // Create tables
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        priority TEXT NOT NULL DEFAULT 'medium',
        agent_type TEXT NOT NULL,
        parent_task_id TEXT REFERENCES tasks(id),
        input JSONB DEFAULT '{}',
        output JSONB,
        error TEXT,
        requires_approval BOOLEAN DEFAULT false,
        approval_status TEXT DEFAULT 'auto_approved',
        approval_message TEXT,
        retry_count INTEGER DEFAULT 0,
        max_retries INTEGER DEFAULT 3,
        metadata JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        current_task_id TEXT,
        config JSONB DEFAULT '{}',
        stats JSONB DEFAULT '{"tasksCompleted":0,"tasksFailed":0,"totalTokensUsed":0,"totalCostUsd":0,"avgTaskDuration":0,"uptime":0}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS task_logs (
        id SERIAL PRIMARY KEY,
        task_id TEXT REFERENCES tasks(id),
        agent_id TEXT,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        data JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS leads (
        id SERIAL PRIMARY KEY,
        name TEXT,
        email TEXT,
        company TEXT,
        role TEXT,
        industry TEXT,
        location TEXT,
        source TEXT,
        score INTEGER DEFAULT 0,
        enrichment JSONB DEFAULT '{}',
        status TEXT DEFAULT 'new',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS campaigns (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT DEFAULT 'draft',
        config JSONB DEFAULT '{}',
        metrics JSONB DEFAULT '{"sent":0,"opened":0,"clicked":0,"converted":0,"revenue":0}',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
      CREATE INDEX IF NOT EXISTS idx_tasks_agent_type ON tasks(agent_type);
      CREATE INDEX IF NOT EXISTS idx_task_logs_task_id ON task_logs(task_id);
      CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
    `);

    logger.info("Database initialized");
  }

  get client(): pg.Pool {
    if (!this.pool) throw new Error("Database not initialized");
    return this.pool;
  }

  async close() {
    await this.pool?.end();
  }
}
