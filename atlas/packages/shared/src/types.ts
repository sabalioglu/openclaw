export type TaskStatus = "pending" | "queued" | "running" | "waiting_approval" | "completed" | "failed" | "cancelled";
export type TaskPriority = "critical" | "high" | "medium" | "low";
export type AgentType = "coder" | "browser" | "scraper" | "marketing" | "leadgen" | "deploy" | "research" | "custom";
export type ScrapingEngine = "playwright" | "scrapling" | "auto";
export type LLMProvider = "anthropic" | "openai" | "google" | "groq" | "deepseek" | "alibaba" | "local";
export type NotificationChannel = "telegram" | "whatsapp" | "web" | "all";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "auto_approved";

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  agentType: AgentType;
  parentTaskId?: string;
  subtasks?: string[];
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
  requiresApproval: boolean;
  approvalStatus: ApprovalStatus;
  approvalMessage?: string;
  createdAt: Date;
  updatedAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  retryCount: number;
  maxRetries: number;
  metadata: Record<string, unknown>;
}

export interface Agent {
  id: string;
  type: AgentType;
  name: string;
  status: "idle" | "busy" | "error" | "stopped";
  currentTaskId?: string;
  capabilities: string[];
  config: AgentConfig;
  stats: AgentStats;
}

export interface AgentConfig {
  llmProvider: LLMProvider;
  llmModel: string;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
  tools: string[];
  autonomyLevel: number; // 0-100, percentage of auto-approval
  proxy?: ProxyConfig;
}

export interface AgentStats {
  tasksCompleted: number;
  tasksFailed: number;
  totalTokensUsed: number;
  totalCostUsd: number;
  avgTaskDuration: number;
  uptime: number;
}

export interface ProxyConfig {
  server: string;
  username: string;
  password: string;
  rotationType: "per_request" | "sticky_session" | "timed";
  stickyDurationMs?: number;
}

export interface LLMMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  result: unknown;
  error?: string;
}

export interface NotificationPayload {
  channel: NotificationChannel;
  type: "info" | "approval_request" | "task_complete" | "error" | "report";
  title: string;
  message: string;
  taskId?: string;
  actions?: NotificationAction[];
}

export interface NotificationAction {
  label: string;
  action: string;
  data?: Record<string, unknown>;
}

export interface BrowseRequest {
  url: string;
  proxy?: ProxyConfig;
  actions?: BrowseAction[];
  screenshot?: boolean;
  waitFor?: string;
  extractSelector?: string;
}

export interface BrowseAction {
  type: "click" | "fill" | "wait" | "scroll" | "press";
  selector?: string;
  value?: string;
  ms?: number;
  key?: string;
}

export interface LeadGenConfig {
  targetIndustry: string;
  targetRole: string;
  targetLocation: string;
  sources: string[];
  enrichmentAPIs: string[];
  maxLeadsPerRun: number;
  outputFormat: "csv" | "json" | "crm";
}

export interface MarketingCampaign {
  id: string;
  name: string;
  type: "email" | "social" | "content" | "ads";
  status: "draft" | "active" | "paused" | "completed";
  channels: string[];
  content: MarketingContent[];
  schedule?: CronSchedule;
  metrics: CampaignMetrics;
}

export interface MarketingContent {
  platform: string;
  type: "post" | "email" | "ad" | "landing_page" | "blog";
  title: string;
  body: string;
  media?: string[];
  cta?: string;
}

export interface CronSchedule {
  expression: string;
  timezone: string;
}

export interface CampaignMetrics {
  sent: number;
  opened: number;
  clicked: number;
  converted: number;
  revenue: number;
}

// --- Scraping types ---

export interface ScrapeRequest {
  url: string;
  engine: ScrapingEngine;
  proxy?: ProxyConfig;
  solveCloudflare?: boolean;
  humanize?: boolean;
  timeout?: number;
  extractSelector?: string;
  screenshot?: boolean;
}

export interface ScrapeResult {
  success: boolean;
  url: string;
  title?: string;
  html?: string;
  htmlLength?: number;
  content?: string;
  extracted?: unknown[];
  screenshot?: string;
  engine: ScrapingEngine;
  proxyUsername?: string;
  loadTimeMs?: number;
  bandwidthBytes?: number;
  costUsd?: number;
  error?: string;
}

export interface InstagramProfile {
  username: string;
  fullName?: string;
  bio?: string;
  followerCount?: number;
  followingCount?: number;
  postCount?: number;
  isVerified?: boolean;
  profilePicUrl?: string;
  externalUrl?: string;
  isPrivate?: boolean;
}

export interface InstagramScrapeResult {
  success: boolean;
  profile?: InstagramProfile;
  error?: string;
  engine: ScrapingEngine;
  costUsd?: number;
}

export interface BandwidthCost {
  bytes: number;
  megabytes: number;
  costUsd: number;
  costPerGb: number;
}

export interface ProxyCostTracker {
  totalBandwidthBytes: number;
  totalCostUsd: number;
  requestCount: number;
  sessionStart: Date;
}

// --- Council (Mixture of Thoughts) types ---

export interface CouncilMember {
  provider: LLMProvider;
  model: string;
  role: string; // e.g. "architect", "critic", "optimizer", "security"
}

export interface CouncilOpinion {
  member: CouncilMember;
  opinion: string;
  confidence: number; // 0-100
  keyPoints: string[];
  risks: string[];
  cost: number;
  tokensUsed: number;
  latencyMs: number;
}

export interface CouncilVerdict {
  taskDescription: string;
  opinions: CouncilOpinion[];
  synthesizedPlan: string;
  consensusScore: number; // 0-100, how much agreement
  totalCost: number;
  totalTokens: number;
  synthesizedBy: CouncilMember;
  timestamp: Date;
}
