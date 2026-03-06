import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

export class LeadGenAgent extends BaseAgent {
  readonly type: AgentType = "leadgen";
  readonly name = "Lead Generation Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action } = task.input as Record<string, string>;

    switch (action) {
      case "daily_scan":
        return this.dailyScan(task);
      case "scrape_directory":
        return this.scrapeDirectory(task);
      case "enrich_leads":
        return this.enrichLeads(task);
      case "score_leads":
        return this.scoreLeads(task);
      case "find_emails":
        return this.findEmails(task);
      default:
        return this.smartLeadGen(task);
    }
  }

  private async smartLeadGen(task: Task): Promise<AgentResult> {
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Lead generation task: ${task.title}\n\nDetails: ${task.description}\nInput: ${JSON.stringify(task.input)}\n\nPlan the lead generation strategy as JSON:\n{\n  "sources": [{"type": "website|directory|linkedin|google", "url": "...", "selector": "..."}],\n  "targetCriteria": {"industry": "...", "role": "...", "location": "..."},\n  "enrichmentSteps": ["verify_email", "company_data", "social_profiles"],\n  "outputFields": ["name", "email", "company", "role", "phone"]\n}`,
      },
    ];

    const planResponse = await this.chat(messages, { complexity: "medium" });
    let totalCost = planResponse.cost;
    let totalTokens = planResponse.usage.inputTokens + planResponse.usage.outputTokens;

    try {
      const plan = JSON.parse(this.extractJSON(planResponse.content));
      const leads: any[] = [];

      for (const source of plan.sources || []) {
        const proxy = await this.deps.proxyManager.getProxy();
        const result = await this.deps.browserTool.browse({
          url: source.url,
          proxy,
          extractSelector: source.selector || "a, .contact, .card, .listing",
        });

        if (result.data?.extracted) {
          // Parse extracted data into lead format
          const parseMessages: LLMMessage[] = [
            {
              role: "user",
              content: `Extract lead information from this raw data:\n\n${JSON.stringify(result.data.extracted.slice(0, 50))}\n\nTarget: ${JSON.stringify(plan.targetCriteria)}\n\nReturn as JSON array of leads: [{"name": "...", "email": "...", "company": "...", "role": "...", "source": "${source.url}"}]`,
            },
          ];

          const parseResponse = await this.chat(parseMessages, { complexity: "low" });
          totalCost += parseResponse.cost;
          totalTokens += parseResponse.usage.inputTokens + parseResponse.usage.outputTokens;

          try {
            const parsed = JSON.parse(this.extractJSONArray(parseResponse.content));
            leads.push(...parsed);
          } catch {
            // Skip unparseable results
          }
        }
      }

      // Store leads in DB
      for (const lead of leads) {
        try {
          await this.deps.db.client.query(
            `INSERT INTO leads (name, email, company, role, industry, location, source, score)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT DO NOTHING`,
            [
              lead.name,
              lead.email,
              lead.company,
              lead.role,
              lead.industry || plan.targetCriteria?.industry,
              lead.location || plan.targetCriteria?.location,
              lead.source,
              0,
            ]
          );
        } catch {
          // Skip duplicates
        }
      }

      return {
        output: { leads, totalFound: leads.length, sources: plan.sources?.length },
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

  private async dailyScan(task: Task): Promise<AgentResult> {
    // Run predefined daily lead scan
    return this.smartLeadGen({
      ...task,
      input: {
        ...task.input,
        action: "smart",
        description: "Daily automated lead generation scan based on configured ICP",
      },
    });
  }

  private async scrapeDirectory(task: Task): Promise<AgentResult> {
    const { url, selector, maxPages } = task.input as Record<string, any>;
    const allLeads: any[] = [];
    let currentUrl = url;

    for (let page = 0; page < (maxPages || 5) && currentUrl; page++) {
      const proxy = await this.deps.proxyManager.getProxy();
      const result = await this.deps.browserTool.browse({
        url: currentUrl,
        proxy,
        extractSelector: selector || ".listing, .card, .result",
      });

      if (result.data?.extracted) {
        allLeads.push(...result.data.extracted);
      }

      // Simple pagination: try next page
      currentUrl = null as any; // Would need smarter pagination logic
    }

    return { output: { rawLeads: allLeads, count: allLeads.length } };
  }

  private async enrichLeads(task: Task): Promise<AgentResult> {
    const { leadIds } = task.input as Record<string, any>;

    const result = await this.deps.db.client.query(
      "SELECT * FROM leads WHERE id = ANY($1::int[])",
      [leadIds]
    );

    const enriched: any[] = [];
    for (const lead of result.rows) {
      // Use LLM to find additional info via web
      if (lead.company) {
        const proxy = await this.deps.proxyManager.getProxy();
        const browseResult = await this.deps.browserTool.browse({
          url: `https://www.google.com/search?q=${encodeURIComponent(lead.company + " " + lead.name)}`,
          proxy,
          extractSelector: ".g",
        });

        const messages: LLMMessage[] = [
          {
            role: "user",
            content: `Enrich this lead with additional data:\nName: ${lead.name}\nCompany: ${lead.company}\nRole: ${lead.role}\n\nSearch results:\n${JSON.stringify(browseResult.data?.extracted?.slice(0, 10))}\n\nReturn enriched data as JSON: {"linkedin": "...", "companySize": "...", "industry": "...", "revenue": "...", "technologies": [...]}`,
          },
        ];

        const enrichResponse = await this.chat(messages, { complexity: "low" });
        try {
          const enrichData = JSON.parse(this.extractJSON(enrichResponse.content));
          await this.deps.db.client.query(
            "UPDATE leads SET enrichment = $1, updated_at = NOW() WHERE id = $2",
            [JSON.stringify(enrichData), lead.id]
          );
          enriched.push({ ...lead, enrichment: enrichData });
        } catch {
          enriched.push(lead);
        }
      }
    }

    return { output: { enriched, count: enriched.length } };
  }

  private async scoreLeads(task: Task): Promise<AgentResult> {
    const result = await this.deps.db.client.query(
      "SELECT * FROM leads WHERE score = 0 LIMIT 100"
    );

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Score these leads from 0-100 based on their fit as potential customers.\n\nLeads:\n${JSON.stringify(result.rows.map((r: any) => ({ id: r.id, name: r.name, company: r.company, role: r.role, industry: r.industry })))}\n\nReturn as JSON array: [{"id": N, "score": N, "reason": "..."}]`,
      },
    ];

    const response = await this.chat(messages, { complexity: "medium" });

    try {
      const scores = JSON.parse(this.extractJSONArray(response.content));
      for (const s of scores) {
        await this.deps.db.client.query("UPDATE leads SET score = $1 WHERE id = $2", [s.score, s.id]);
      }
      return {
        output: { scored: scores.length },
        cost: response.cost,
        tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
      };
    } catch {
      return { output: { error: "Failed to parse scores" } };
    }
  }

  private async findEmails(task: Task): Promise<AgentResult> {
    const { names, companies } = task.input as Record<string, string[]>;
    const found: any[] = [];

    for (let i = 0; i < (names?.length || 0); i++) {
      const name = names[i];
      const company = companies?.[i];

      const messages: LLMMessage[] = [
        {
          role: "user",
          content: `Find the most likely email pattern for:\nName: ${name}\nCompany: ${company}\n\nCommon patterns: first.last@, first@, flast@, firstl@\nReturn: {"email": "most_likely@...", "confidence": "high|medium|low", "pattern": "..."}`,
        },
      ];

      const response = await this.chat(messages, { complexity: "low" });
      try {
        found.push(JSON.parse(this.extractJSON(response.content)));
      } catch {
        found.push({ name, company, email: null });
      }
    }

    return { output: { emails: found } };
  }

  private extractJSON(text: string): string {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? match[0] : "{}";
  }

  private extractJSONArray(text: string): string {
    const match = text.match(/\[[\s\S]*\]/);
    return match ? match[0] : "[]";
  }
}
