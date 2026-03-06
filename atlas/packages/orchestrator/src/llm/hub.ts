import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { LLM_MODELS, COST_PER_1K_TOKENS, PROVIDER_DEFAULTS, AUTH_ROTATION } from "@atlas/shared";
import type { LLMProvider, LLMMessage, ToolCall, ProviderConfig, AuthProfile } from "@atlas/shared";
import { logger } from "../logger.js";

interface LLMRequest {
  provider: LLMProvider;
  model?: string;
  messages: LLMMessage[];
  tools?: LLMToolDef[];
  maxTokens?: number;
  temperature?: number;
}

interface LLMToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface LLMResponse {
  content: string;
  toolCalls?: ToolCall[];
  usage: { inputTokens: number; outputTokens: number };
  cost: number;
  model: string;
  provider: LLMProvider;
}

export type { LLMRequest, LLMToolDef, LLMResponse };

/**
 * Multi-provider LLM Hub with:
 * - Auto-enable (provider activates when env key is set, like OpenClaw)
 * - Multi-profile auth rotation with failover
 * - NVIDIA NIM support (OpenAI-compatible)
 * - Smart routing (Claude primary brain)
 */
export class LLMHub {
  private anthropic: Anthropic | null = null;
  private openai: OpenAI | null = null;
  private google: GoogleGenerativeAI | null = null;
  private groq: OpenAI | null = null;
  private deepseek: OpenAI | null = null;
  private alibaba: OpenAI | null = null;
  private nvidia: OpenAI | null = null;

  // Multi-profile auth rotation
  private authProfiles: Map<LLMProvider, AuthProfile[]> = new Map();
  private activeProfileIndex: Map<LLMProvider, number> = new Map();

  // Provider configs
  private providerConfigs: Map<LLMProvider, ProviderConfig> = new Map();

  constructor() {
    this.initializeProviders();
    this.initializeAuthProfiles();

    const available = this.getAvailableProviders();
    logger.info(`LLM Hub initialized with ${available.length} providers: ${available.join(", ")}`);
  }

  private initializeProviders() {
    // Claude - primary brain, always first priority
    if (process.env.ANTHROPIC_API_KEY) {
      this.anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      this.registerProvider("anthropic", { apiType: "anthropic" });
    }

    // OpenAI (optional)
    if (process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      this.registerProvider("openai", { apiType: "openai-compatible" });
    }

    // Google Gemini
    if (process.env.GOOGLE_AI_API_KEY) {
      this.google = new GoogleGenerativeAI(process.env.GOOGLE_AI_API_KEY);
      this.registerProvider("google", { apiType: "google" });
    }

    // Groq - ultra fast inference (OpenAI-compatible)
    if (process.env.GROQ_API_KEY) {
      this.groq = new OpenAI({
        apiKey: process.env.GROQ_API_KEY,
        baseURL: PROVIDER_DEFAULTS.groq.baseURL,
      });
      this.registerProvider("groq", { apiType: "openai-compatible" });
    }

    // DeepSeek - reasoning specialist (OpenAI-compatible)
    if (process.env.DEEPSEEK_API_KEY) {
      this.deepseek = new OpenAI({
        apiKey: process.env.DEEPSEEK_API_KEY,
        baseURL: PROVIDER_DEFAULTS.deepseek.baseURL,
      });
      this.registerProvider("deepseek", { apiType: "openai-compatible" });
    }

    // Alibaba / DashScope - Qwen models (OpenAI-compatible)
    if (process.env.ALIBABA_API_KEY) {
      this.alibaba = new OpenAI({
        apiKey: process.env.ALIBABA_API_KEY,
        baseURL: process.env.ALIBABA_BASE_URL || PROVIDER_DEFAULTS.alibaba.baseURL,
      });
      this.registerProvider("alibaba", { apiType: "openai-compatible" });
    }

    // NVIDIA NIM - Llama/Mistral models (OpenAI-compatible)
    if (process.env.NVIDIA_API_KEY) {
      this.nvidia = new OpenAI({
        apiKey: process.env.NVIDIA_API_KEY,
        baseURL: PROVIDER_DEFAULTS.nvidia.baseURL,
      });
      this.registerProvider("nvidia", { apiType: "openai-compatible" });
    }
  }

  private registerProvider(
    provider: LLMProvider,
    opts: { apiType: ProviderConfig["apiType"] }
  ) {
    const defaults = PROVIDER_DEFAULTS[provider] || { contextWindow: 128000, maxOutputTokens: 4096 };
    const models = LLM_MODELS[provider as keyof typeof LLM_MODELS];

    this.providerConfigs.set(provider, {
      provider,
      enabled: true,
      apiType: opts.apiType,
      baseURL: defaults.baseURL,
      transport: "auto",
      contextWindow: defaults.contextWindow,
      maxOutputTokens: defaults.maxOutputTokens,
      models: models ? { ...models } : { powerful: "", balanced: "", fast: "" },
    });
  }

  /**
   * Multi-profile auth: parse comma-separated keys for failover rotation.
   * e.g. ANTHROPIC_API_KEY=key1,key2,key3
   */
  private initializeAuthProfiles() {
    const providerEnvMap: Record<string, LLMProvider> = {
      ANTHROPIC_API_KEY: "anthropic",
      OPENAI_API_KEY: "openai",
      GOOGLE_AI_API_KEY: "google",
      GROQ_API_KEY: "groq",
      DEEPSEEK_API_KEY: "deepseek",
      ALIBABA_API_KEY: "alibaba",
      NVIDIA_API_KEY: "nvidia",
    };

    for (const [envVar, provider] of Object.entries(providerEnvMap)) {
      const value = process.env[envVar];
      if (!value) continue;

      const keys = value.split(",").map((k) => k.trim()).filter(Boolean);
      const profiles: AuthProfile[] = keys.map((key, idx) => ({
        id: `${provider}-${idx}`,
        provider,
        apiKey: key,
        baseURL: PROVIDER_DEFAULTS[provider]?.baseURL,
        priority: idx,
        failCount: 0,
      }));

      this.authProfiles.set(provider, profiles);
      this.activeProfileIndex.set(provider, 0);
    }
  }

  /**
   * Rotate to next available auth profile for a provider.
   * Used on API errors (rate limit, auth failure).
   */
  rotateAuthProfile(provider: LLMProvider): boolean {
    const profiles = this.authProfiles.get(provider);
    if (!profiles || profiles.length <= 1) return false;

    const currentIdx = this.activeProfileIndex.get(provider) || 0;
    const currentProfile = profiles[currentIdx];
    currentProfile.failCount++;

    // Put current on cooldown if too many failures
    if (currentProfile.failCount >= AUTH_ROTATION.MAX_FAILURES) {
      currentProfile.cooldownUntil = new Date(Date.now() + AUTH_ROTATION.COOLDOWN_MS);
      logger.warn({ provider, profileId: currentProfile.id }, "Auth profile on cooldown");
    }

    // Find next available profile
    for (let i = 1; i < profiles.length; i++) {
      const nextIdx = (currentIdx + i) % profiles.length;
      const nextProfile = profiles[nextIdx];

      if (nextProfile.cooldownUntil && nextProfile.cooldownUntil > new Date()) {
        continue; // still in cooldown
      }

      // Reset cooldown if expired
      nextProfile.cooldownUntil = undefined;
      this.activeProfileIndex.set(provider, nextIdx);

      // Reinitialize client with new key
      this.reinitializeClient(provider, nextProfile);
      logger.info({ provider, profileId: nextProfile.id }, "Rotated to next auth profile");
      return true;
    }

    logger.error({ provider }, "All auth profiles exhausted");
    return false;
  }

  private reinitializeClient(provider: LLMProvider, profile: AuthProfile) {
    const baseURL = profile.baseURL || PROVIDER_DEFAULTS[provider]?.baseURL;

    switch (provider) {
      case "anthropic":
        this.anthropic = new Anthropic({ apiKey: profile.apiKey });
        break;
      case "openai":
        this.openai = new OpenAI({ apiKey: profile.apiKey });
        break;
      case "google":
        this.google = new GoogleGenerativeAI(profile.apiKey);
        break;
      case "groq":
        this.groq = new OpenAI({ apiKey: profile.apiKey, baseURL });
        break;
      case "deepseek":
        this.deepseek = new OpenAI({ apiKey: profile.apiKey, baseURL });
        break;
      case "alibaba":
        this.alibaba = new OpenAI({ apiKey: profile.apiKey, baseURL });
        break;
      case "nvidia":
        this.nvidia = new OpenAI({ apiKey: profile.apiKey, baseURL });
        break;
    }
  }

  getAvailableProviders(): LLMProvider[] {
    const providers: LLMProvider[] = [];
    if (this.anthropic) providers.push("anthropic");
    if (this.openai) providers.push("openai");
    if (this.google) providers.push("google");
    if (this.groq) providers.push("groq");
    if (this.deepseek) providers.push("deepseek");
    if (this.alibaba) providers.push("alibaba");
    if (this.nvidia) providers.push("nvidia");
    return providers;
  }

  isProviderAvailable(provider: LLMProvider): boolean {
    return this.getAvailableProviders().includes(provider);
  }

  getProviderConfig(provider: LLMProvider): ProviderConfig | undefined {
    return this.providerConfigs.get(provider);
  }

  getProviderConfigs(): ProviderConfig[] {
    return Array.from(this.providerConfigs.values());
  }

  /**
   * Chat with auto-retry and auth rotation on failure.
   */
  async chat(request: LLMRequest): Promise<LLMResponse> {
    try {
      return await this.chatDirect(request);
    } catch (err: any) {
      // On auth/rate-limit errors, try rotating profile
      const isRetryable = err.status === 401 || err.status === 429 || err.status === 403;
      if (isRetryable && this.rotateAuthProfile(request.provider)) {
        logger.info({ provider: request.provider }, "Retrying with rotated auth profile");
        return this.chatDirect(request);
      }
      throw err;
    }
  }

  private async chatDirect(request: LLMRequest): Promise<LLMResponse> {
    const { provider } = request;

    switch (provider) {
      case "anthropic":
        return this.chatAnthropic(request);
      case "openai":
        return this.chatOpenAICompatible(this.openai, "openai", request);
      case "google":
        return this.chatGoogle(request);
      case "groq":
        return this.chatOpenAICompatible(this.groq, "groq", request);
      case "deepseek":
        return this.chatOpenAICompatible(this.deepseek, "deepseek", request);
      case "alibaba":
        return this.chatOpenAICompatible(this.alibaba, "alibaba", request);
      case "nvidia":
        return this.chatOpenAICompatible(this.nvidia, "nvidia", request);
      default:
        throw new Error(`Unsupported provider: ${provider}`);
    }
  }

  /**
   * Smart routing: Claude is always preferred for complex tasks.
   * Gemini Flash / Groq for speed. DeepSeek for reasoning. NVIDIA for Llama.
   */
  async smartChat(
    messages: LLMMessage[],
    options: {
      complexity?: "high" | "medium" | "low";
      tools?: LLMToolDef[];
      maxTokens?: number;
    } = {}
  ): Promise<LLMResponse> {
    const { complexity = "medium", tools, maxTokens } = options;
    const { provider, model } = this.selectModel(complexity);
    return this.chat({ provider, model, messages, tools, maxTokens });
  }

  /**
   * Select the best available model for a given complexity level.
   * Priority: Claude > Gemini > DeepSeek > NVIDIA > Groq > Alibaba > OpenAI
   */
  selectModel(complexity: "high" | "medium" | "low"): { provider: LLMProvider; model: string } {
    if (complexity === "high") {
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.powerful };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.powerful };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.powerful };
      if (this.nvidia) return { provider: "nvidia", model: LLM_MODELS.nvidia.powerful };
      if (this.openai) return { provider: "openai", model: LLM_MODELS.openai.powerful };
      if (this.alibaba) return { provider: "alibaba", model: LLM_MODELS.alibaba.powerful };
      if (this.groq) return { provider: "groq", model: LLM_MODELS.groq.powerful };
    } else if (complexity === "low") {
      // Simple/fast tasks: Groq (ultra fast) > Gemini Flash > NVIDIA fast > Alibaba > Haiku
      if (this.groq) return { provider: "groq", model: LLM_MODELS.groq.fast };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.fast };
      if (this.nvidia) return { provider: "nvidia", model: LLM_MODELS.nvidia.fast };
      if (this.alibaba) return { provider: "alibaba", model: LLM_MODELS.alibaba.fast };
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.fast };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.fast };
      if (this.openai) return { provider: "openai", model: LLM_MODELS.openai.fast };
    } else {
      // Balanced: Claude Sonnet > Gemini Flash > DeepSeek Chat > NVIDIA > Groq
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.balanced };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.balanced };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.balanced };
      if (this.nvidia) return { provider: "nvidia", model: LLM_MODELS.nvidia.balanced };
      if (this.groq) return { provider: "groq", model: LLM_MODELS.groq.balanced };
      if (this.alibaba) return { provider: "alibaba", model: LLM_MODELS.alibaba.balanced };
      if (this.openai) return { provider: "openai", model: LLM_MODELS.openai.balanced };
    }

    throw new Error("No LLM provider configured");
  }

  // --- Anthropic (Claude) - first-class citizen ---

  private async chatAnthropic(request: LLMRequest): Promise<LLMResponse> {
    if (!this.anthropic) throw new Error("Anthropic not configured");

    const model = request.model || LLM_MODELS.anthropic.balanced;
    const systemMsg = request.messages.find((m) => m.role === "system");
    const messages = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: request.maxTokens || 4096,
      temperature: request.temperature ?? 0.7,
      messages,
    };

    if (systemMsg) {
      params.system = systemMsg.content;
    }

    if (request.tools?.length) {
      params.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters as Anthropic.Tool["input_schema"],
      }));
    }

    const response = await this.anthropic.messages.create(params);

    const textContent = response.content.find((c) => c.type === "text");
    const toolUseBlocks = response.content.filter((c) => c.type === "tool_use");

    const toolCalls: ToolCall[] = toolUseBlocks.map((block) => {
      if (block.type !== "tool_use") throw new Error("unexpected");
      return {
        id: block.id,
        name: block.name,
        arguments: block.input as Record<string, unknown>,
      };
    });

    const usage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };

    return {
      content: textContent && textContent.type === "text" ? textContent.text : "",
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage,
      cost: this.calculateCost(model, usage),
      model,
      provider: "anthropic",
    };
  }

  // --- OpenAI-compatible providers (OpenAI, Groq, DeepSeek, Alibaba, NVIDIA) ---

  private async chatOpenAICompatible(
    client: OpenAI | null,
    provider: LLMProvider,
    request: LLMRequest
  ): Promise<LLMResponse> {
    if (!client) throw new Error(`${provider} not configured`);

    const modelsForProvider = LLM_MODELS[provider as keyof typeof LLM_MODELS];
    const model = request.model || (modelsForProvider as any)?.balanced || "gpt-4o-mini";

    const messages = request.messages.map((m) => ({
      role: m.role as "system" | "user" | "assistant",
      content: m.content,
    }));

    const params: OpenAI.ChatCompletionCreateParams = {
      model,
      messages,
      max_tokens: request.maxTokens || 4096,
      temperature: request.temperature ?? 0.7,
    };

    if (request.tools?.length) {
      params.tools = request.tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    const response = await client.chat.completions.create(params);
    const choice = response.choices[0];

    const toolCalls: ToolCall[] =
      choice.message.tool_calls?.map((tc) => ({
        id: tc.id,
        name: tc.function.name,
        arguments: JSON.parse(tc.function.arguments),
      })) || [];

    const usage = {
      inputTokens: response.usage?.prompt_tokens || 0,
      outputTokens: response.usage?.completion_tokens || 0,
    };

    return {
      content: choice.message.content || "",
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage,
      cost: this.calculateCost(model, usage),
      model,
      provider,
    };
  }

  // --- Google Gemini ---

  private async chatGoogle(request: LLMRequest): Promise<LLMResponse> {
    if (!this.google) throw new Error("Google AI not configured");

    const model = request.model || LLM_MODELS.google.balanced;
    const genModel = this.google.getGenerativeModel({ model });

    const systemMsg = request.messages.find((m) => m.role === "system");
    const chatMessages = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.content }],
      }));

    const chat = genModel.startChat({
      history: chatMessages.slice(0, -1),
      systemInstruction: systemMsg ? { role: "user" as const, parts: [{ text: systemMsg.content }] } : undefined,
    });

    const lastMsg = chatMessages[chatMessages.length - 1];
    const result = await chat.sendMessage(lastMsg.parts[0].text);

    const usage = {
      inputTokens: result.response.usageMetadata?.promptTokenCount || 0,
      outputTokens: result.response.usageMetadata?.candidatesTokenCount || 0,
    };

    return {
      content: result.response.text(),
      usage,
      cost: this.calculateCost(model, usage),
      model,
      provider: "google",
    };
  }

  // --- Cost calculation ---

  private calculateCost(model: string, usage: { inputTokens: number; outputTokens: number }): number {
    const costEntry = COST_PER_1K_TOKENS[model];
    if (!costEntry) return 0;
    return (usage.inputTokens / 1000) * costEntry.input + (usage.outputTokens / 1000) * costEntry.output;
  }
}
