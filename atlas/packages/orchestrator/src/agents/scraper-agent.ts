import type { AgentType, Task, LLMMessage, ScrapeResult, ScrapingEngine } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";
import type { ScraplingTool } from "../tools/scrapling.js";
import type { CostTracker } from "../tools/cost-tracker.js";

// Known Cloudflare-protected domains where Scrapling is preferred
const CLOUDFLARE_DOMAINS = [
  "instantly.ai",
  "linkedin.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "tiktok.com",
  "zillow.com",
  "indeed.com",
];

export interface ScraperAgentDeps extends AgentDeps {
  scraplingTool: ScraplingTool;
  costTracker: CostTracker;
}

export class ScraperAgent extends BaseAgent {
  readonly type: AgentType = "scraper";
  readonly name = "Scraper Agent";

  private scraplingTool: ScraplingTool;
  private costTracker: CostTracker;

  constructor(deps: ScraperAgentDeps) {
    super(deps);
    this.scraplingTool = deps.scraplingTool;
    this.costTracker = deps.costTracker;
  }

  async execute(task: Task): Promise<AgentResult> {
    const input = task.input as Record<string, any>;
    const action = input.action || "scrape";

    switch (action) {
      case "scrape":
        return this.scrape(task);
      case "scrape-instagram":
        return this.scrapeInstagram(task);
      case "scrape-batch":
        return this.scrapeBatch(task);
      case "monitor":
        return this.monitor(task);
      default:
        return this.smartScrape(task);
    }
  }

  /**
   * Decide which engine to use based on URL and requirements.
   * - Scrapling: Cloudflare-protected sites, quick scrapes
   * - Playwright: Complex multi-step automation, form filling
   */
  private selectEngine(url: string, requestedEngine?: ScrapingEngine): ScrapingEngine {
    if (requestedEngine && requestedEngine !== "auto") {
      return requestedEngine;
    }

    try {
      const hostname = new URL(url).hostname.replace("www.", "");
      if (CLOUDFLARE_DOMAINS.some((d) => hostname.includes(d))) {
        return "scrapling";
      }
    } catch {
      // Invalid URL, fall through
    }

    // Default: scrapling for general scraping (faster, built-in anti-detection)
    return "scrapling";
  }

  private async scrape(task: Task): Promise<AgentResult> {
    const { url, engine: requestedEngine, selector, solveCloudflare, humanize } = task.input as Record<string, any>;
    const engine = this.selectEngine(url, requestedEngine);

    await this.log(task.id, "info", `Scraping ${url} with ${engine} engine`);

    let result: ScrapeResult;

    if (engine === "scrapling") {
      result = await this.scraplingTool.scrape({
        url,
        solveCloudflare: solveCloudflare ?? true,
        humanize: humanize ?? true,
        extractSelector: selector,
      });
    } else {
      // Use Playwright via browser tool
      const proxy = await this.deps.proxyManager.getRotatingProxy();
      const browseResult = await this.deps.browserTool.browse({
        url,
        proxy,
        extractSelector: selector,
        screenshot: false,
      });

      result = {
        success: browseResult.success,
        url,
        title: browseResult.data?.title,
        content: browseResult.data?.content,
        extracted: browseResult.data?.extracted,
        engine: "playwright",
        error: browseResult.error,
      };
    }

    // Record cost
    if (result.bandwidthBytes) {
      await this.costTracker.recordScrape({
        url,
        engine,
        bandwidthBytes: result.bandwidthBytes,
        loadTimeMs: result.loadTimeMs || 0,
        proxyUsername: result.proxyUsername,
        success: result.success,
      });
    }

    await this.log(task.id, "info", `Scrape ${result.success ? "completed" : "failed"}`, {
      engine,
      htmlLength: result.htmlLength,
      loadTimeMs: result.loadTimeMs,
    });

    return {
      output: result as unknown as Record<string, unknown>,
      cost: result.costUsd || 0,
    };
  }

  private async scrapeInstagram(task: Task): Promise<AgentResult> {
    const { username } = task.input as Record<string, any>;

    await this.log(task.id, "info", `Scraping Instagram profile: ${username}`);

    const result = await this.scraplingTool.scrapeInstagram(username);

    await this.log(task.id, "info", `Instagram scrape ${result.success ? "completed" : "failed"}`, {
      profile: result.profile,
    });

    return {
      output: result,
      cost: result.costUsd || 0,
    };
  }

  private async scrapeBatch(task: Task): Promise<AgentResult> {
    const { urls, engine: requestedEngine, selector } = task.input as Record<string, any>;
    const results: ScrapeResult[] = [];

    for (const url of urls as string[]) {
      const engine = this.selectEngine(url, requestedEngine);

      await this.log(task.id, "info", `Batch scraping ${url} with ${engine}`);

      let result: ScrapeResult;
      if (engine === "scrapling") {
        result = await this.scraplingTool.scrape({
          url,
          extractSelector: selector,
        });
      } else {
        const proxy = await this.deps.proxyManager.getRotatingProxy();
        const browseResult = await this.deps.browserTool.browse({
          url,
          proxy,
          extractSelector: selector,
        });
        result = {
          success: browseResult.success,
          url,
          title: browseResult.data?.title,
          content: browseResult.data?.content,
          engine: "playwright",
          error: browseResult.error,
        };
      }

      results.push(result);

      // Rate limit: 2-5s between requests
      const delay = 2000 + Math.random() * 3000;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    const successful = results.filter((r) => r.success).length;
    const totalCost = results.reduce((sum, r) => sum + (r.costUsd || 0), 0);

    return {
      output: {
        results,
        totalUrls: (urls as string[]).length,
        successful,
        failed: (urls as string[]).length - successful,
      },
      cost: totalCost,
    };
  }

  private async monitor(task: Task): Promise<AgentResult> {
    const { url, selector, engine: requestedEngine } = task.input as Record<string, any>;
    const engine = this.selectEngine(url, requestedEngine);

    let result: ScrapeResult;
    if (engine === "scrapling") {
      result = await this.scraplingTool.scrape({
        url,
        extractSelector: selector,
      });
    } else {
      const proxy = await this.deps.proxyManager.getRotatingProxy();
      const browseResult = await this.deps.browserTool.browse({
        url,
        proxy,
        extractSelector: selector,
      });
      result = {
        success: browseResult.success,
        url,
        title: browseResult.data?.title,
        content: browseResult.data?.content,
        extracted: browseResult.data?.extracted,
        engine: "playwright",
      };
    }

    return {
      output: {
        snapshot: result,
        timestamp: new Date().toISOString(),
        engine,
      },
    };
  }

  private async smartScrape(task: Task): Promise<AgentResult> {
    await this.log(task.id, "info", "Starting smart scrape - LLM will plan steps");

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Task: ${task.title}
Description: ${task.description}
Input: ${JSON.stringify(task.input)}

You have two scraping engines:
1. "scrapling" - Python, auto Cloudflare bypass, fast, anti-detection built-in
2. "playwright" - Full browser, form filling, complex multi-step flows

Plan the scraping steps as JSON:
{
  "steps": [
    { "url": "https://...", "engine": "scrapling|playwright", "selector": "optional CSS", "action": "scrape|scrape-instagram" }
  ]
}`,
      },
    ];

    const planResponse = await this.chat(messages, { complexity: "medium" });
    let totalCost = planResponse.cost;

    try {
      const plan = JSON.parse(this.extractJSON(planResponse.content));
      const results: any[] = [];

      for (const step of plan.steps) {
        const engine = step.engine || this.selectEngine(step.url);

        if (step.action === "scrape-instagram") {
          const result = await this.scraplingTool.scrapeInstagram(step.url);
          results.push(result);
        } else if (engine === "scrapling") {
          const result = await this.scraplingTool.scrape({
            url: step.url,
            extractSelector: step.selector,
          });
          results.push(result);
          totalCost += result.costUsd || 0;
        } else {
          const proxy = await this.deps.proxyManager.getRotatingProxy();
          const result = await this.deps.browserTool.browse({
            url: step.url,
            proxy,
            extractSelector: step.selector,
          });
          results.push(result);
        }
      }

      // Analyze with LLM
      const analysisMessages: LLMMessage[] = [
        {
          role: "user",
          content: `Analyze these scraping results and provide a structured summary:\n\n${JSON.stringify(results, null, 2).substring(0, 10000)}\n\nOriginal task: ${task.description}`,
        },
      ];

      const analysisResponse = await this.chat(analysisMessages, { complexity: "medium" });
      totalCost += analysisResponse.cost;

      return {
        output: { results, analysis: analysisResponse.content },
        cost: totalCost,
        tokensUsed:
          planResponse.usage.inputTokens +
          planResponse.usage.outputTokens +
          analysisResponse.usage.inputTokens +
          analysisResponse.usage.outputTokens,
      };
    } catch (err: any) {
      return {
        output: { error: err.message },
        cost: totalCost,
      };
    }
  }

  private extractJSON(text: string): string {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? match[0] : "{}";
  }
}
