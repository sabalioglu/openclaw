import type { ProxyConfig, ScrapeResult } from "@atlas/shared";
import { PROXY_COST_PER_GB_USD } from "@atlas/shared";
import { logger } from "../logger.js";
import type { ProxyManager } from "./proxy-manager.js";
import type { CostTracker } from "./cost-tracker.js";

interface ScraplingOptions {
  url: string;
  proxy?: ProxyConfig;
  solveCloudflare?: boolean;
  humanize?: boolean;
  timeout?: number;
  extractSelector?: string;
  method?: "stealth" | "fast";
}

export class ScraplingTool {
  private scraplingUrl: string;
  private proxyManager: ProxyManager;
  private costTracker: CostTracker;

  constructor(proxyManager: ProxyManager, costTracker: CostTracker) {
    this.scraplingUrl = process.env.SCRAPLING_URL || "http://scrapling:3002";
    this.proxyManager = proxyManager;
    this.costTracker = costTracker;
  }

  async scrape(options: ScraplingOptions): Promise<ScrapeResult> {
    const proxy = options.proxy || (await this.proxyManager.getRotatingProxy());
    const endpoint = options.method === "fast" ? "/scrape-fast" : "/scrape";

    const body: Record<string, unknown> = {
      url: options.url,
      solveCloudflare: options.solveCloudflare ?? true,
      humanize: options.humanize ?? true,
      timeout: options.timeout ?? 120000,
      extractSelector: options.extractSelector,
    };

    if (proxy.server) {
      body.proxy = {
        server: proxy.server,
        username: proxy.username,
        password: proxy.password,
      };
    }

    try {
      const response = await fetch(`${this.scraplingUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const result = (await response.json()) as ScrapeResult;

      // Track bandwidth cost
      if (result.bandwidthBytes) {
        const cost = this.costTracker.trackBandwidth(result.bandwidthBytes);
        result.costUsd = cost.costUsd;
      }

      if (!result.success) {
        logger.warn({ url: options.url, error: result.error }, "Scrapling scrape failed");
      } else {
        logger.info(
          { url: options.url, htmlLength: result.htmlLength, loadTimeMs: result.loadTimeMs },
          "Scrapling scrape success"
        );
      }

      return result;
    } catch (err: any) {
      logger.error({ url: options.url, error: err.message }, "Scrapling service error");
      return {
        success: false,
        url: options.url,
        error: err.message,
        engine: "scrapling",
      };
    }
  }

  async scrapeInstagram(username: string, proxy?: ProxyConfig): Promise<any> {
    const proxyConfig = proxy || (await this.proxyManager.getRotatingProxy());

    const body: Record<string, unknown> = { username };
    if (proxyConfig.server) {
      body.proxy = {
        server: proxyConfig.server,
        username: proxyConfig.username,
        password: proxyConfig.password,
      };
    }

    try {
      const response = await fetch(`${this.scraplingUrl}/instagram`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      return await response.json();
    } catch (err: any) {
      logger.error({ username, error: err.message }, "Instagram scrape error");
      return { success: false, error: err.message, engine: "scrapling" };
    }
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetch(`${this.scraplingUrl}/health`);
      const data = (await response.json()) as { status: string };
      return data.status === "ok";
    } catch {
      return false;
    }
  }
}
