export const QUEUE_NAMES = {
  TASKS: "atlas:tasks",
  NOTIFICATIONS: "atlas:notifications",
  APPROVALS: "atlas:approvals",
  BROWSER: "atlas:browser",
  SCRAPER: "atlas:scraper",
  CRON: "atlas:cron",
} as const;

// Webshare rotating proxy cost: $3.50 per GB
export const PROXY_COST_PER_GB_USD = 3.5;
export const PROXY_ROTATING_SUFFIX_MIN = 1;
export const PROXY_ROTATING_SUFFIX_MAX = 20;

export const LLM_MODELS = {
  anthropic: {
    powerful: "claude-opus-4-6",
    balanced: "claude-sonnet-4-6",
    fast: "claude-haiku-4-5-20251001",
  },
  openai: {
    powerful: "gpt-4o",
    balanced: "gpt-4o-mini",
    fast: "gpt-4o-mini",
  },
  google: {
    powerful: "gemini-2.5-pro",
    balanced: "gemini-2.5-flash",
    fast: "gemini-2.0-flash",
  },
  groq: {
    powerful: "llama-3.3-70b-versatile",
    balanced: "llama-3.1-8b-instant",
    fast: "llama-3.1-8b-instant",
  },
  deepseek: {
    powerful: "deepseek-reasoner",
    balanced: "deepseek-chat",
    fast: "deepseek-chat",
  },
  alibaba: {
    powerful: "qwen-plus",
    balanced: "qwen-turbo",
    fast: "qwen-turbo",
  },
  nvidia: {
    powerful: "nvidia/llama-3.1-nemotron-70b-instruct",
    balanced: "meta/llama-3.3-70b-instruct",
    fast: "nvidia/mistral-nemo-minitron-8b-8k-instruct",
  },
} as const;

export const COST_PER_1K_TOKENS: Record<string, { input: number; output: number }> = {
  // Anthropic (Claude) - primary brain
  "claude-opus-4-6": { input: 0.015, output: 0.075 },
  "claude-sonnet-4-6": { input: 0.003, output: 0.015 },
  "claude-haiku-4-5-20251001": { input: 0.0008, output: 0.004 },
  // OpenAI (optional)
  "gpt-4o": { input: 0.005, output: 0.015 },
  "gpt-4o-mini": { input: 0.00015, output: 0.0006 },
  // Google Gemini
  "gemini-2.5-pro": { input: 0.00125, output: 0.005 },
  "gemini-2.5-flash": { input: 0.00015, output: 0.0006 },
  "gemini-2.0-flash": { input: 0.0001, output: 0.0004 },
  // Groq (free tier / very cheap)
  "llama-3.3-70b-versatile": { input: 0.00059, output: 0.00079 },
  "llama-3.1-8b-instant": { input: 0.00005, output: 0.00008 },
  // DeepSeek
  "deepseek-reasoner": { input: 0.00055, output: 0.00219 },
  "deepseek-chat": { input: 0.00014, output: 0.00028 },
  // Alibaba (Qwen via DashScope / Alibaba Coding Plan)
  "qwen-plus": { input: 0.0004, output: 0.0012 },
  "qwen-turbo": { input: 0.0001, output: 0.0003 },
  // NVIDIA NIM (OpenAI-compatible)
  "nvidia/llama-3.1-nemotron-70b-instruct": { input: 0.00054, output: 0.00054 },
  "meta/llama-3.3-70b-instruct": { input: 0.00054, output: 0.00054 },
  "nvidia/mistral-nemo-minitron-8b-8k-instruct": { input: 0.0001, output: 0.0001 },
};

// Provider defaults - auto-enable when env key is set (OpenClaw pattern)
export const PROVIDER_DEFAULTS: Record<string, { baseURL?: string; contextWindow: number; maxOutputTokens: number }> = {
  anthropic: { contextWindow: 200000, maxOutputTokens: 8192 },
  openai: { contextWindow: 128000, maxOutputTokens: 16384 },
  google: { contextWindow: 1000000, maxOutputTokens: 8192 },
  groq: { baseURL: "https://api.groq.com/openai/v1", contextWindow: 131072, maxOutputTokens: 8192 },
  deepseek: { baseURL: "https://api.deepseek.com", contextWindow: 128000, maxOutputTokens: 8192 },
  alibaba: { baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", contextWindow: 131072, maxOutputTokens: 8192 },
  nvidia: { baseURL: "https://integrate.api.nvidia.com/v1", contextWindow: 131072, maxOutputTokens: 4096 },
};

// Auth rotation: max failures before cooldown, cooldown duration
export const AUTH_ROTATION = {
  MAX_FAILURES: 3,
  COOLDOWN_MS: 5 * 60 * 1000, // 5 minutes
  RETRY_DELAY_MS: 1000,
} as const;

// Session compaction threshold (Pi-inspired)
export const SESSION_COMPACTION = {
  THRESHOLD_RATIO: 0.7, // compact at 70% of context window
  MAX_TOKENS_DEFAULT: 80000,
  SUMMARY_MAX_TOKENS: 2048,
} as const;

export const AUTONOMY_THRESHOLDS = {
  AUTO_APPROVE_ALL: 100,
  HIGH_AUTONOMY: 90,
  MEDIUM_AUTONOMY: 50,
  LOW_AUTONOMY: 20,
  MANUAL_ONLY: 0,
} as const;

// Actions that always require human approval regardless of autonomy level
export const ALWAYS_REQUIRE_APPROVAL = [
  "deploy_production",
  "delete_repository",
  "send_email_campaign",
  "purchase",
  "payment",
  "publish_public",
  "modify_dns",
  "modify_credentials",
] as const;

// Actions auto-approved at 90% autonomy
export const AUTO_APPROVE_AT_90 = [
  "create_file",
  "edit_file",
  "run_tests",
  "install_dependency",
  "create_branch",
  "create_pr",
  "browse_url",
  "scrape_data",
  "generate_content",
  "send_notification",
  "deploy_staging",
  "research",
] as const;

export const DEFAULT_AGENT_PROMPTS: Record<string, string> = {
  coder: `You are an expert full-stack developer agent. You complete coding tasks autonomously.
You have access to: git, file system, terminal, package managers, and testing tools.
Rules:
- Always write tests for new code
- Follow existing code style and conventions
- Commit with clear messages
- Run tests before marking task complete
- If stuck, break the problem into subtasks`,

  browser: `You are a web automation agent with access to a browser via Playwright.
You can navigate, click, fill forms, extract data, and take screenshots.
All browsing goes through rotating residential proxies.
Rules:
- Respect robots.txt when scraping
- Use realistic delays between actions
- Extract structured data in JSON format
- Take screenshots for verification`,

  marketing: `You are a marketing specialist agent.
You create content, manage campaigns, and analyze metrics.
Tools: content generation, social media APIs, email platforms, analytics.
Rules:
- Match brand voice and tone
- A/B test subject lines and CTAs
- Track all campaign metrics
- Generate reports after each campaign`,

  leadgen: `You are a lead generation specialist agent.
You find, qualify, and enrich business leads.
Tools: web scraping, data enrichment APIs, CRM integration.
Rules:
- Verify email addresses before adding to lists
- Enrich with company data (size, industry, revenue)
- Score leads based on ICP fit
- Output clean, deduplicated CSV/JSON`,

  deploy: `You are a deployment and DevOps agent.
You handle builds, deployments, and infrastructure.
Tools: Docker, git, Vercel/Railway CLI, SSH.
Rules:
- Always deploy to staging first
- Run health checks after deploy
- Keep rollback capability
- Never deploy without passing tests`,

  research: `You are a research agent.
You gather, analyze, and synthesize information from the web and documents.
Tools: web browsing, search, document analysis.
Rules:
- Cite all sources
- Cross-reference facts from multiple sources
- Summarize findings concisely
- Flag uncertain or conflicting information`,

  scraper: `You are a web scraping specialist agent with two engines:
1. Scrapling (Python) - Fast, automatic Cloudflare bypass, built-in anti-detection. Preferred for protected sites.
2. Playwright (Node.js) - Full browser control, form filling, complex multi-step flows.

You intelligently route requests to the optimal engine.
Tools: scrapling, playwright, proxy rotation, Instagram scraping, cost tracking.
Rules:
- Use Scrapling for Cloudflare-protected sites and quick scrapes
- Use Playwright for complex multi-step automation and form filling
- Always use rotating proxies for external requests
- Track bandwidth cost per scrape
- Extract structured data in JSON format
- Respect rate limits (2-5s between requests to same domain)`,
};
