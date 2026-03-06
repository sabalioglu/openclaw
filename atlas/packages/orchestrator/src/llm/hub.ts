import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { LLM_MODELS, COST_PER_1K_TOKENS } from "@atlas/shared";
import type { LLMProvider, LLMMessage, ToolCall } from "@atlas/shared";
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

export class LLMHub {
  private anthropic: Anthropic | null = null;
  private openai: OpenAI | null = null;
  private google: GoogleGenerativeAI | null = null;
  private groq: OpenAI | null = null;
  private deepseek: OpenAI | null = null;
  private alibaba: OpenAI | null = null;

  constructor() {
    // Claude - primary brain, always first priority
    if (process.env.ANTHROPIC_API_KEY) {
      this.anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }

    // OpenAI (optional)
    if (process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }

    // Google Gemini
    if (process.env.GOOGLE_AI_API_KEY) {
      this.google = new GoogleGenerativeAI(process.env.GOOGLE_AI_API_KEY);
    }

    // Groq - ultra fast inference (OpenAI-compatible)
    if (process.env.GROQ_API_KEY) {
      this.groq = new OpenAI({
        apiKey: process.env.GROQ_API_KEY,
        baseURL: "https://api.groq.com/openai/v1",
      });
    }

    // DeepSeek - reasoning specialist (OpenAI-compatible)
    if (process.env.DEEPSEEK_API_KEY) {
      this.deepseek = new OpenAI({
        apiKey: process.env.DEEPSEEK_API_KEY,
        baseURL: "https://api.deepseek.com",
      });
    }

    // Alibaba / DashScope - Qwen models (OpenAI-compatible)
    if (process.env.ALIBABA_API_KEY) {
      this.alibaba = new OpenAI({
        apiKey: process.env.ALIBABA_API_KEY,
        baseURL: process.env.ALIBABA_BASE_URL || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      });
    }

    const available = this.getAvailableProviders();
    logger.info(`LLM Hub initialized with ${available.length} providers: ${available.join(", ")}`);
  }

  getAvailableProviders(): LLMProvider[] {
    const providers: LLMProvider[] = [];
    if (this.anthropic) providers.push("anthropic");
    if (this.openai) providers.push("openai");
    if (this.google) providers.push("google");
    if (this.groq) providers.push("groq");
    if (this.deepseek) providers.push("deepseek");
    if (this.alibaba) providers.push("alibaba");
    return providers;
  }

  isProviderAvailable(provider: LLMProvider): boolean {
    return this.getAvailableProviders().includes(provider);
  }

  async chat(request: LLMRequest): Promise<LLMResponse> {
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
      default:
        throw new Error(`Unsupported provider: ${provider}`);
    }
  }

  /**
   * Smart routing: Claude is always preferred for complex tasks.
   * Gemini Flash / Groq for speed. DeepSeek for reasoning. Alibaba as fallback.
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
   * Priority: Claude > Gemini > DeepSeek > Groq > Alibaba > OpenAI
   */
  selectModel(complexity: "high" | "medium" | "low"): { provider: LLMProvider; model: string } {
    if (complexity === "high") {
      // Complex tasks: Claude Opus > Gemini Pro > DeepSeek Reasoner
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.powerful };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.powerful };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.powerful };
      if (this.openai) return { provider: "openai", model: LLM_MODELS.openai.powerful };
      if (this.alibaba) return { provider: "alibaba", model: LLM_MODELS.alibaba.powerful };
      if (this.groq) return { provider: "groq", model: LLM_MODELS.groq.powerful };
    } else if (complexity === "low") {
      // Simple/fast tasks: Groq (ultra fast) > Gemini Flash > Alibaba > Haiku
      if (this.groq) return { provider: "groq", model: LLM_MODELS.groq.fast };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.fast };
      if (this.alibaba) return { provider: "alibaba", model: LLM_MODELS.alibaba.fast };
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.fast };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.fast };
      if (this.openai) return { provider: "openai", model: LLM_MODELS.openai.fast };
    } else {
      // Balanced: Claude Sonnet > Gemini Flash > DeepSeek Chat > Groq
      if (this.anthropic) return { provider: "anthropic", model: LLM_MODELS.anthropic.balanced };
      if (this.google) return { provider: "google", model: LLM_MODELS.google.balanced };
      if (this.deepseek) return { provider: "deepseek", model: LLM_MODELS.deepseek.balanced };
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

  // --- OpenAI-compatible providers (OpenAI, Groq, DeepSeek, Alibaba) ---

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
