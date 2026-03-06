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

export class LLMHub {
  private anthropic: Anthropic | null = null;
  private openai: OpenAI | null = null;
  private google: GoogleGenerativeAI | null = null;

  constructor() {
    if (process.env.ANTHROPIC_API_KEY) {
      this.anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    }
    if (process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    if (process.env.GOOGLE_AI_API_KEY) {
      this.google = new GoogleGenerativeAI(process.env.GOOGLE_AI_API_KEY);
    }
    logger.info("LLM Hub initialized", {
      anthropic: !!this.anthropic,
      openai: !!this.openai,
      google: !!this.google,
    });
  }

  async chat(request: LLMRequest): Promise<LLMResponse> {
    const { provider } = request;

    switch (provider) {
      case "anthropic":
        return this.chatAnthropic(request);
      case "openai":
        return this.chatOpenAI(request);
      case "google":
        return this.chatGoogle(request);
      default:
        throw new Error(`Unsupported provider: ${provider}`);
    }
  }

  // Auto-select best provider based on task complexity
  async smartChat(
    messages: LLMMessage[],
    options: {
      complexity?: "high" | "medium" | "low";
      tools?: LLMToolDef[];
      maxTokens?: number;
    } = {}
  ): Promise<LLMResponse> {
    const { complexity = "medium", tools, maxTokens } = options;

    // Route to best model based on complexity
    let provider: LLMProvider;
    let model: string;

    if (complexity === "high") {
      // Use Claude Opus for complex tasks
      if (this.anthropic) {
        provider = "anthropic";
        model = LLM_MODELS.anthropic.powerful;
      } else if (this.openai) {
        provider = "openai";
        model = LLM_MODELS.openai.powerful;
      } else {
        provider = "google";
        model = LLM_MODELS.google.powerful;
      }
    } else if (complexity === "low") {
      // Use cheapest available for simple tasks
      if (this.google) {
        provider = "google";
        model = LLM_MODELS.google.fast;
      } else if (this.openai) {
        provider = "openai";
        model = LLM_MODELS.openai.fast;
      } else {
        provider = "anthropic";
        model = LLM_MODELS.anthropic.fast;
      }
    } else {
      // Balanced
      if (this.anthropic) {
        provider = "anthropic";
        model = LLM_MODELS.anthropic.balanced;
      } else if (this.openai) {
        provider = "openai";
        model = LLM_MODELS.openai.balanced;
      } else {
        provider = "google";
        model = LLM_MODELS.google.balanced;
      }
    }

    return this.chat({ provider, model, messages, tools, maxTokens });
  }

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

    const costEntry = COST_PER_1K_TOKENS[model as keyof typeof COST_PER_1K_TOKENS];
    const cost = costEntry
      ? (usage.inputTokens / 1000) * costEntry.input + (usage.outputTokens / 1000) * costEntry.output
      : 0;

    return {
      content: textContent && textContent.type === "text" ? textContent.text : "",
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage,
      cost,
      model,
      provider: "anthropic",
    };
  }

  private async chatOpenAI(request: LLMRequest): Promise<LLMResponse> {
    if (!this.openai) throw new Error("OpenAI not configured");

    const model = request.model || LLM_MODELS.openai.balanced;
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

    const response = await this.openai.chat.completions.create(params);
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

    const costEntry = COST_PER_1K_TOKENS[model as keyof typeof COST_PER_1K_TOKENS];
    const cost = costEntry
      ? (usage.inputTokens / 1000) * costEntry.input + (usage.outputTokens / 1000) * costEntry.output
      : 0;

    return {
      content: choice.message.content || "",
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      usage,
      cost,
      model,
      provider: "openai",
    };
  }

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

    const costEntry = COST_PER_1K_TOKENS[model as keyof typeof COST_PER_1K_TOKENS];
    const cost = costEntry
      ? (usage.inputTokens / 1000) * costEntry.input + (usage.outputTokens / 1000) * costEntry.output
      : 0;

    return {
      content: result.response.text(),
      usage,
      cost,
      model,
      provider: "google",
    };
  }
}
