import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

export class ResearchAgent extends BaseAgent {
  readonly type: AgentType = "research";
  readonly name = "Research Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action } = task.input as Record<string, string>;

    switch (action) {
      case "web_research":
        return this.webResearch(task);
      case "market_analysis":
        return this.marketAnalysis(task);
      case "tech_research":
        return this.techResearch(task);
      case "health_check":
        return this.systemHealthCheck(task);
      default:
        return this.webResearch(task);
    }
  }

  private async webResearch(task: Task): Promise<AgentResult> {
    const { query, depth } = task.input as Record<string, any>;
    const searchQuery = query || task.description;
    const maxSources = depth === "deep" ? 10 : 5;

    // Search via browsing Google
    const proxy = await this.deps.proxyManager.getProxy();
    const searchResult = await this.deps.browserTool.browse({
      url: `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`,
      proxy,
      extractSelector: ".g a",
    });

    let totalCost = 0;
    let totalTokens = 0;
    const sources: any[] = [];

    // Visit top results
    const links = (searchResult.data?.extracted || [])
      .filter((e: any) => e.href?.startsWith("http"))
      .slice(0, maxSources);

    for (const link of links) {
      try {
        const pageProxy = await this.deps.proxyManager.getProxy();
        const pageResult = await this.deps.browserTool.browse({
          url: link.href,
          proxy: pageProxy,
        });
        sources.push({
          url: link.href,
          title: pageResult.data?.title,
          content: pageResult.data?.content?.substring(0, 3000),
        });
      } catch {
        // Skip failed pages
      }
    }

    // Synthesize findings
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Research query: ${searchQuery}\n\nSources gathered:\n${JSON.stringify(sources, null, 2).substring(0, 15000)}\n\nProvide a comprehensive research report:\n1. Executive summary\n2. Key findings\n3. Detailed analysis\n4. Sources cited\n5. Recommendations\n\nBe thorough and cite specific sources.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    totalCost += response.cost;
    totalTokens += response.usage.inputTokens + response.usage.outputTokens;

    return {
      output: { report: response.content, sourcesCount: sources.length, sources: sources.map((s) => s.url) },
      cost: totalCost,
      tokensUsed: totalTokens,
    };
  }

  private async marketAnalysis(task: Task): Promise<AgentResult> {
    const { market, competitors, aspects } = task.input as Record<string, any>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Conduct a market analysis:\n\nMarket: ${market}\nCompetitors: ${JSON.stringify(competitors)}\nFocus areas: ${JSON.stringify(aspects)}\n\nProvide:\n1. Market size & growth\n2. Key players & market share\n3. Trends & opportunities\n4. Threats & challenges\n5. SWOT analysis\n6. Strategic recommendations`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    return {
      output: { analysis: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async techResearch(task: Task): Promise<AgentResult> {
    const { topic, compareWith } = task.input as Record<string, any>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Technical research on: ${topic}\n${compareWith ? `Compare with: ${JSON.stringify(compareWith)}` : ""}\n\nProvide:\n1. Overview & current state\n2. Key features/capabilities\n3. Pros & cons\n4. Best use cases\n5. ${compareWith ? "Comparison matrix" : "Alternatives"}\n6. Implementation recommendations`,
      },
    ];

    const response = await this.chat(messages, { complexity: "medium" });
    return {
      output: { research: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async systemHealthCheck(_task: Task): Promise<AgentResult> {
    // Internal system health check
    const checks: any = {
      timestamp: new Date().toISOString(),
      orchestrator: "running",
      database: "unknown",
      redis: "unknown",
      browser: "unknown",
    };

    try {
      await this.deps.db.client.query("SELECT 1");
      checks.database = "healthy";
    } catch {
      checks.database = "unhealthy";
    }

    try {
      const result = await this.deps.browserTool.browse({ url: "http://playwright:3001/health" });
      checks.browser = result.success ? "healthy" : "unhealthy";
    } catch {
      checks.browser = "unhealthy";
    }

    const allHealthy = Object.values(checks).every((v) => v !== "unhealthy");

    if (!allHealthy) {
      await this.deps.notificationRouter.broadcast({
        channel: "telegram",
        type: "error",
        title: "Health Check Failed",
        message: `Some services unhealthy:\n${JSON.stringify(checks, null, 2)}`,
      });
    }

    return { output: { checks, healthy: allHealthy } };
  }
}
