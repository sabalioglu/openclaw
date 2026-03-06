import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

export class BrowserAgent extends BaseAgent {
  readonly type: AgentType = "browser";
  readonly name = "Browser Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action } = task.input as Record<string, string>;

    switch (action) {
      case "scrape":
        return this.scrape(task);
      case "interact":
        return this.interact(task);
      case "monitor":
        return this.monitor(task);
      default:
        return this.smartBrowse(task);
    }
  }

  private async smartBrowse(task: Task): Promise<AgentResult> {
    await this.log(task.id, "info", "Starting smart browse session");

    // Ask LLM to plan browsing steps
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Task: ${task.title}\nDescription: ${task.description}\nInput: ${JSON.stringify(task.input)}\n\nPlan the browsing steps as JSON:\n{\n  "steps": [\n    { "url": "https://...", "actions": [{"type": "click|fill|wait|scroll", "selector": "...", "value": "..."}], "extract": "CSS selector to extract data" }\n  ]\n}`,
      },
    ];

    const planResponse = await this.chat(messages, { complexity: "medium" });
    let totalCost = planResponse.cost;
    let totalTokens = planResponse.usage.inputTokens + planResponse.usage.outputTokens;

    try {
      const plan = JSON.parse(this.extractJSON(planResponse.content));
      const results: any[] = [];

      for (const step of plan.steps) {
        const proxy = await this.deps.proxyManager.getProxy();

        const browseResult = await this.deps.browserTool.browse({
          url: step.url,
          proxy,
          actions: step.actions,
          extractSelector: step.extract,
          screenshot: true,
        });

        results.push(browseResult);
        await this.log(task.id, "info", `Browsed: ${step.url}`, { extracted: browseResult.data?.extracted?.length });
      }

      // Analyze results with LLM
      const analysisMessages: LLMMessage[] = [
        {
          role: "user",
          content: `Analyze these browsing results and provide a structured summary:\n\n${JSON.stringify(results, null, 2).substring(0, 10000)}\n\nOriginal task: ${task.description}`,
        },
      ];

      const analysisResponse = await this.chat(analysisMessages, { complexity: "medium" });
      totalCost += analysisResponse.cost;
      totalTokens += analysisResponse.usage.inputTokens + analysisResponse.usage.outputTokens;

      return {
        output: { results, analysis: analysisResponse.content },
        cost: totalCost,
        tokensUsed: totalTokens,
      };
    } catch (err: any) {
      return {
        output: { error: err.message },
        cost: totalCost,
        tokensUsed: totalTokens,
      };
    }
  }

  private async scrape(task: Task): Promise<AgentResult> {
    const { url, selector, pagination } = task.input as Record<string, any>;
    const allData: any[] = [];
    let currentUrl = url;
    let page = 0;
    const maxPages = pagination?.maxPages || 1;

    while (currentUrl && page < maxPages) {
      const proxy = await this.deps.proxyManager.getProxy();
      const result = await this.deps.browserTool.browse({
        url: currentUrl,
        proxy,
        extractSelector: selector,
      });

      if (result.data?.extracted) {
        allData.push(...result.data.extracted);
      }

      // Find next page link
      if (pagination?.nextSelector && result.data?.content) {
        const nextResult = await this.deps.browserTool.browse({
          url: currentUrl,
          proxy,
          extractSelector: pagination.nextSelector,
        });
        currentUrl = nextResult.data?.extracted?.[0]?.href || null;
      } else {
        currentUrl = null as any;
      }

      page++;
    }

    return { output: { data: allData, totalItems: allData.length, pagesScraped: page } };
  }

  private async interact(task: Task): Promise<AgentResult> {
    const { url, actions } = task.input as Record<string, any>;
    const proxy = await this.deps.proxyManager.getProxy();

    const result = await this.deps.browserTool.browse({
      url,
      proxy,
      actions,
      screenshot: true,
    });

    return { output: result };
  }

  private async monitor(task: Task): Promise<AgentResult> {
    const { url, selector, interval } = task.input as Record<string, any>;
    const proxy = await this.deps.proxyManager.getProxy();

    const result = await this.deps.browserTool.browse({
      url,
      proxy,
      extractSelector: selector,
    });

    return { output: { snapshot: result.data, timestamp: new Date().toISOString() } };
  }

  private extractJSON(text: string): string {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? match[0] : "{}";
  }
}
