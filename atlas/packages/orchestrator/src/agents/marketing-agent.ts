import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

export class MarketingAgent extends BaseAgent {
  readonly type: AgentType = "marketing";
  readonly name = "Marketing Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action } = task.input as Record<string, string>;

    switch (action) {
      case "generate_content":
        return this.generateContent(task);
      case "create_campaign":
        return this.createCampaign(task);
      case "generate_daily_post":
        return this.generateDailyPost(task);
      case "create_landing_page":
        return this.createLandingPage(task);
      case "email_sequence":
        return this.createEmailSequence(task);
      case "analyze_competitors":
        return this.analyzeCompetitors(task);
      default:
        return this.smartMarketing(task);
    }
  }

  private async smartMarketing(task: Task): Promise<AgentResult> {
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Marketing Task: ${task.title}\n\nDetails: ${task.description}\n\nInput: ${JSON.stringify(task.input)}\n\nCreate a comprehensive marketing deliverable. Include:\n1. Strategy overview\n2. Content/copy\n3. Channel recommendations\n4. KPIs to track\n5. Timeline\n\nFormat as structured JSON.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    return {
      output: { deliverable: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async generateContent(task: Task): Promise<AgentResult> {
    const { platform, type, topic, tone, brandVoice, targetAudience } = task.input as Record<string, string>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Generate ${type} content for ${platform}.\n\nTopic: ${topic}\nTone: ${tone || "professional"}\nBrand Voice: ${brandVoice || "modern and approachable"}\nTarget Audience: ${targetAudience || "general"}\n\nProvide:\n1. Main content/copy\n2. Headline variations (3)\n3. CTA options (3)\n4. Hashtags (if social media)\n5. Best posting time recommendation\n\nFormat as JSON.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "medium" });
    return {
      output: { content: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async createCampaign(task: Task): Promise<AgentResult> {
    const { name, type, goal, budget, duration, channels } = task.input as Record<string, any>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Design a complete ${type} marketing campaign.\n\nCampaign: ${name}\nGoal: ${goal}\nBudget: ${budget}\nDuration: ${duration}\nChannels: ${JSON.stringify(channels)}\n\nProvide complete campaign plan as JSON:\n{\n  "overview": "...",\n  "phases": [{"name": "...", "duration": "...", "activities": [...]}],\n  "content_calendar": [...],\n  "budget_allocation": {...},\n  "kpis": [...],\n  "creatives": [{"type": "...", "copy": "...", "cta": "..."}]\n}`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });

    // Store campaign in DB
    try {
      const campaignData = JSON.parse(this.extractJSON(response.content));
      await this.deps.db.client.query(
        "INSERT INTO campaigns (id, name, type, status, config) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO UPDATE SET config = $5, updated_at = NOW()",
        [task.id, name, type, "draft", JSON.stringify(campaignData)]
      );
    } catch {
      // Non-critical
    }

    return {
      output: { campaign: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async generateDailyPost(task: Task): Promise<AgentResult> {
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Generate today's social media content. Date: ${new Date().toISOString().split("T")[0]}\n\nCreate posts for:\n1. Twitter/X (max 280 chars)\n2. LinkedIn (professional tone)\n3. Instagram caption\n\nMake them relevant to current trends in tech/AI. Format as JSON with platform keys.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "low" });
    return {
      output: { posts: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async createLandingPage(task: Task): Promise<AgentResult> {
    const { product, usp, targetAudience, style } = task.input as Record<string, string>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Create a complete landing page in HTML/Tailwind CSS.\n\nProduct: ${product}\nUSP: ${usp}\nTarget: ${targetAudience}\nStyle: ${style || "modern, clean"}\n\nInclude: hero, features, testimonials, pricing, FAQ, CTA sections.\nMake it responsive and conversion-optimized.\nReturn complete HTML.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    return {
      output: { html: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async createEmailSequence(task: Task): Promise<AgentResult> {
    const { product, goal, sequenceLength, targetAudience } = task.input as Record<string, any>;

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Create a ${sequenceLength || 5}-email sequence.\n\nProduct: ${product}\nGoal: ${goal}\nAudience: ${targetAudience}\n\nFor each email provide:\n- Subject line (+ 2 A/B variants)\n- Preview text\n- Body (HTML)\n- CTA\n- Send delay from previous\n\nFormat as JSON array.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    return {
      output: { sequence: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async analyzeCompetitors(task: Task): Promise<AgentResult> {
    const { competitors, aspects } = task.input as Record<string, any>;

    // Browse competitor websites
    const browseResults: any[] = [];
    for (const url of competitors || []) {
      try {
        const proxy = await this.deps.proxyManager.getProxy();
        const result = await this.deps.browserTool.browse({ url, proxy });
        browseResults.push({ url, content: result.data?.content?.substring(0, 3000) });
      } catch {
        browseResults.push({ url, error: "Failed to browse" });
      }
    }

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Analyze these competitors:\n\n${JSON.stringify(browseResults, null, 2)}\n\nAspects: ${JSON.stringify(aspects || ["pricing", "features", "positioning", "messaging"])}\n\nProvide:\n1. Competitor matrix\n2. Strengths/weaknesses per competitor\n3. Market gaps/opportunities\n4. Recommended differentiation strategy\n\nFormat as structured JSON.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "high" });
    return {
      output: { analysis: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private extractJSON(text: string): string {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? match[0] : "{}";
  }
}
