import { PROXY_COST_PER_GB_USD } from "@atlas/shared";
import type { BandwidthCost, ProxyCostTracker } from "@atlas/shared";
import { logger } from "../logger.js";
import type { Database } from "../db.js";

export class CostTracker {
  private db: Database;
  private sessionTracker: ProxyCostTracker = {
    totalBandwidthBytes: 0,
    totalCostUsd: 0,
    requestCount: 0,
    sessionStart: new Date(),
  };

  constructor(db: Database) {
    this.db = db;
  }

  async initialize() {
    try {
      await this.db.client.query(`
        CREATE TABLE IF NOT EXISTS scrape_costs (
          id SERIAL PRIMARY KEY,
          timestamp TIMESTAMPTZ DEFAULT NOW(),
          url TEXT NOT NULL,
          engine TEXT NOT NULL,
          bandwidth_bytes INTEGER DEFAULT 0,
          bandwidth_cost_usd REAL DEFAULT 0,
          llm_cost_usd REAL DEFAULT 0,
          total_cost_usd REAL DEFAULT 0,
          load_time_ms INTEGER DEFAULT 0,
          proxy_username TEXT,
          success BOOLEAN DEFAULT TRUE,
          metadata JSONB DEFAULT '{}'
        )
      `);
      logger.info("Cost tracker initialized");
    } catch (err: any) {
      logger.error({ error: err.message }, "Failed to initialize cost tracker");
    }
  }

  trackBandwidth(bytes: number): BandwidthCost {
    const megabytes = bytes / (1024 * 1024);
    const gigabytes = megabytes / 1024;
    const costUsd = gigabytes * PROXY_COST_PER_GB_USD;

    this.sessionTracker.totalBandwidthBytes += bytes;
    this.sessionTracker.totalCostUsd += costUsd;
    this.sessionTracker.requestCount++;

    return {
      bytes,
      megabytes,
      costUsd,
      costPerGb: PROXY_COST_PER_GB_USD,
    };
  }

  async recordScrape(data: {
    url: string;
    engine: string;
    bandwidthBytes: number;
    loadTimeMs: number;
    proxyUsername?: string;
    success: boolean;
    llmCostUsd?: number;
  }) {
    const bandwidthCost = this.trackBandwidth(data.bandwidthBytes);
    const totalCost = bandwidthCost.costUsd + (data.llmCostUsd || 0);

    try {
      await this.db.client.query(
        `INSERT INTO scrape_costs (url, engine, bandwidth_bytes, bandwidth_cost_usd, llm_cost_usd, total_cost_usd, load_time_ms, proxy_username, success)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          data.url,
          data.engine,
          data.bandwidthBytes,
          bandwidthCost.costUsd,
          data.llmCostUsd || 0,
          totalCost,
          data.loadTimeMs,
          data.proxyUsername || null,
          data.success,
        ]
      );
    } catch (err: any) {
      // Non-critical
      logger.warn({ error: err.message }, "Failed to record scrape cost");
    }
  }

  async getStats(periodHours: number = 24) {
    try {
      const result = await this.db.client.query(
        `SELECT
           COUNT(*) as total_scrapes,
           SUM(bandwidth_bytes) as total_bytes,
           SUM(bandwidth_cost_usd) as total_bandwidth_cost,
           SUM(llm_cost_usd) as total_llm_cost,
           SUM(total_cost_usd) as total_cost,
           AVG(load_time_ms) as avg_load_time,
           COUNT(*) FILTER (WHERE success = true) as successful,
           COUNT(*) FILTER (WHERE success = false) as failed,
           COUNT(*) FILTER (WHERE engine = 'scrapling') as scrapling_count,
           COUNT(*) FILTER (WHERE engine = 'playwright') as playwright_count
         FROM scrape_costs
         WHERE timestamp > NOW() - $1 * INTERVAL '1 hour'`,
        [periodHours]
      );
      return result.rows[0];
    } catch {
      return null;
    }
  }

  getSessionStats(): ProxyCostTracker {
    return { ...this.sessionTracker };
  }
}
