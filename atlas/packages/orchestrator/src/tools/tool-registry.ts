/**
 * Tool Registry - Pi-inspired adapter pattern
 *
 * Central registry for all tools available to agents.
 * Supports:
 * - Tool registration with category and metadata
 * - Policy-based filtering (allowlist/blocklist per agent type)
 * - Tool execution with unified result format
 * - Approval gating for dangerous operations
 */

import type { ToolDefinition, ToolExecutionResult, ToolCategory, AgentType } from "@atlas/shared";
import { ALWAYS_REQUIRE_APPROVAL } from "@atlas/shared";
import { logger } from "../logger.js";

type ToolHandler = (args: Record<string, unknown>) => Promise<ToolExecutionResult>;

interface RegisteredTool {
  definition: ToolDefinition;
  handler: ToolHandler;
}

export class ToolRegistry {
  private tools: Map<string, RegisteredTool> = new Map();

  register(definition: ToolDefinition, handler: ToolHandler): void {
    if (this.tools.has(definition.name)) {
      logger.warn({ tool: definition.name }, "Tool already registered, overwriting");
    }
    this.tools.set(definition.name, { definition, handler });
    logger.debug({ tool: definition.name, category: definition.category }, "Tool registered");
  }

  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Get tools available for a specific agent type.
   * Respects allowedAgentTypes and blockedAgentTypes filters.
   */
  getToolsForAgent(agentType: AgentType): ToolDefinition[] {
    const result: ToolDefinition[] = [];

    for (const { definition } of this.tools.values()) {
      // Check blocklist
      if (definition.blockedAgentTypes?.includes(agentType)) continue;

      // Check allowlist (if set, only listed types can use it)
      if (definition.allowedAgentTypes && !definition.allowedAgentTypes.includes(agentType)) continue;

      result.push(definition);
    }

    return result;
  }

  /**
   * Get tools by category.
   */
  getToolsByCategory(category: ToolCategory): ToolDefinition[] {
    return Array.from(this.tools.values())
      .filter((t) => t.definition.category === category)
      .map((t) => t.definition);
  }

  /**
   * Execute a tool with approval checking.
   */
  async execute(
    name: string,
    args: Record<string, unknown>,
    opts?: { agentType?: AgentType; skipApprovalCheck?: boolean }
  ): Promise<ToolExecutionResult> {
    const registered = this.tools.get(name);
    if (!registered) {
      return { success: false, output: null, error: `Tool not found: ${name}`, durationMs: 0 };
    }

    // Check agent type access
    if (opts?.agentType) {
      const def = registered.definition;
      if (def.blockedAgentTypes?.includes(opts.agentType)) {
        return { success: false, output: null, error: `Agent type ${opts.agentType} blocked from tool ${name}`, durationMs: 0 };
      }
      if (def.allowedAgentTypes && !def.allowedAgentTypes.includes(opts.agentType)) {
        return { success: false, output: null, error: `Agent type ${opts.agentType} not allowed for tool ${name}`, durationMs: 0 };
      }
    }

    // Check if approval is required
    if (!opts?.skipApprovalCheck && registered.definition.requiresApproval) {
      const actionName = args.action as string || name;
      if (ALWAYS_REQUIRE_APPROVAL.includes(actionName as any)) {
        return {
          success: false,
          output: null,
          error: `Action "${actionName}" requires human approval`,
          durationMs: 0,
        };
      }
    }

    const startTime = Date.now();
    try {
      const result = await registered.handler(args);
      result.durationMs = Date.now() - startTime;
      return result;
    } catch (err: any) {
      return {
        success: false,
        output: null,
        error: err.message,
        durationMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Convert tool definitions to LLM-compatible format.
   */
  toLLMTools(agentType: AgentType): Array<{ name: string; description: string; parameters: Record<string, unknown> }> {
    return this.getToolsForAgent(agentType).map((def) => ({
      name: def.name,
      description: def.description,
      parameters: def.parameters,
    }));
  }

  getAllTools(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition);
  }

  getToolCount(): number {
    return this.tools.size;
  }
}
