/**
 * Council System - Mixture of Thoughts
 *
 * For complex decisions, multiple LLMs deliberate in parallel.
 * Each gives their opinion, then Claude (as synthesizer) merges
 * all perspectives into a final consensus plan.
 *
 * Inspired by Genspark AI's multi-agent approach.
 *
 * Flow:
 * 1. Task is presented to all available council members in parallel
 * 2. Each member responds with their opinion, key points, and risks
 * 3. Claude (synthesizer) reads all opinions and creates a unified plan
 * 4. Consensus score is calculated based on agreement
 */

import type { LLMProvider, LLMMessage, CouncilMember, CouncilOpinion, CouncilVerdict } from "@atlas/shared";
import { LLM_MODELS } from "@atlas/shared";
import type { LLMHub, LLMResponse } from "./hub.js";
import { logger } from "../logger.js";

// Default council composition - diverse perspectives
const DEFAULT_COUNCIL: CouncilMember[] = [
  { provider: "anthropic", model: LLM_MODELS.anthropic.balanced, role: "architect" },
  { provider: "google", model: LLM_MODELS.google.balanced, role: "analyst" },
  { provider: "deepseek", model: LLM_MODELS.deepseek.balanced, role: "reasoner" },
  { provider: "groq", model: LLM_MODELS.groq.powerful, role: "critic" },
  { provider: "nvidia", model: LLM_MODELS.nvidia.balanced, role: "optimizer" },
];

const COUNCIL_MEMBER_PROMPT = `You are a council member with the role of "{role}".
You are deliberating on a task with other AI models. Give your honest, independent assessment.

Your role responsibilities:
- architect: Focus on system design, architecture decisions, scalability, and clean structure
- analyst: Focus on data analysis, requirements, edge cases, and completeness
- reasoner: Focus on logical reasoning, step-by-step thinking, and finding flaws in logic
- critic: Focus on identifying risks, potential failures, security issues, and what could go wrong
- optimizer: Focus on performance, cost efficiency, and simpler alternatives
- security: Focus on security vulnerabilities, data privacy, and attack vectors

Respond in this exact JSON format:
{
  "opinion": "Your detailed opinion on the task (2-4 paragraphs)",
  "confidence": <0-100 how confident you are>,
  "keyPoints": ["point 1", "point 2", "point 3"],
  "risks": ["risk 1", "risk 2"]
}`;

const SYNTHESIZER_PROMPT = `You are the Council Synthesizer (Claude). Multiple AI models have deliberated on a task.
Your job is to:
1. Read ALL opinions from council members
2. Find common ground and points of agreement
3. Resolve contradictions using the strongest arguments
4. Create a UNIFIED, ACTIONABLE plan that incorporates the best ideas
5. Be decisive - don't hedge, give a clear plan

Rate the consensus (0-100):
- 90-100: Strong agreement across all members
- 70-89: General agreement with minor differences
- 50-69: Mixed opinions, significant disagreements
- 0-49: Major disagreements, low confidence

Respond in this exact JSON format:
{
  "synthesizedPlan": "The final unified plan (detailed, actionable, step-by-step)",
  "consensusScore": <0-100>,
  "reasoning": "Why you chose this synthesis approach"
}`;

export class Council {
  private hub: LLMHub;

  constructor(hub: LLMHub) {
    this.hub = hub;
  }

  /**
   * Convene the council to deliberate on a task.
   * All available members are consulted in parallel, then Claude synthesizes.
   */
  async deliberate(
    taskDescription: string,
    context?: string,
    customMembers?: CouncilMember[]
  ): Promise<CouncilVerdict> {
    const members = this.getAvailableMembers(customMembers || DEFAULT_COUNCIL);

    if (members.length === 0) {
      throw new Error("No council members available. Configure at least one LLM provider.");
    }

    // If only one provider available, skip council and return direct response
    if (members.length === 1) {
      return this.singleMemberDecision(members[0], taskDescription, context);
    }

    logger.info(
      { memberCount: members.length, roles: members.map((m) => `${m.role}(${m.provider})`) },
      "Council convening"
    );

    // Phase 1: Gather opinions in parallel
    const opinionPromises = members.map((member) =>
      this.getOpinion(member, taskDescription, context)
    );

    const opinions = await Promise.allSettled(opinionPromises);
    const successfulOpinions: CouncilOpinion[] = [];

    for (const result of opinions) {
      if (result.status === "fulfilled") {
        successfulOpinions.push(result.value);
      } else {
        logger.warn({ error: result.reason?.message }, "Council member failed to respond");
      }
    }

    if (successfulOpinions.length === 0) {
      throw new Error("All council members failed to respond");
    }

    // Phase 2: Claude synthesizes all opinions into a unified plan
    const verdict = await this.synthesize(taskDescription, successfulOpinions);

    logger.info(
      {
        consensusScore: verdict.consensusScore,
        totalCost: verdict.totalCost.toFixed(4),
        memberResponses: successfulOpinions.length,
      },
      "Council deliberation complete"
    );

    return verdict;
  }

  /**
   * Quick council - only 2-3 fast models for time-sensitive decisions.
   */
  async quickDeliberate(taskDescription: string, context?: string): Promise<CouncilVerdict> {
    const quickMembers: CouncilMember[] = [
      { provider: "groq", model: LLM_MODELS.groq.fast, role: "critic" },
      { provider: "google", model: LLM_MODELS.google.fast, role: "analyst" },
      { provider: "anthropic", model: LLM_MODELS.anthropic.fast, role: "architect" },
    ];
    return this.deliberate(taskDescription, context, quickMembers);
  }

  /**
   * Deep council - all powerful models for critical decisions.
   */
  async deepDeliberate(taskDescription: string, context?: string): Promise<CouncilVerdict> {
    const deepMembers: CouncilMember[] = [
      { provider: "anthropic", model: LLM_MODELS.anthropic.powerful, role: "architect" },
      { provider: "google", model: LLM_MODELS.google.powerful, role: "analyst" },
      { provider: "deepseek", model: LLM_MODELS.deepseek.powerful, role: "reasoner" },
      { provider: "nvidia", model: LLM_MODELS.nvidia.powerful, role: "optimizer" },
      { provider: "groq", model: LLM_MODELS.groq.powerful, role: "critic" },
      { provider: "alibaba", model: LLM_MODELS.alibaba.powerful, role: "security" },
    ];
    return this.deliberate(taskDescription, context, deepMembers);
  }

  private getAvailableMembers(requested: CouncilMember[]): CouncilMember[] {
    return requested.filter((m) => this.hub.isProviderAvailable(m.provider));
  }

  private async getOpinion(
    member: CouncilMember,
    taskDescription: string,
    context?: string
  ): Promise<CouncilOpinion> {
    const startTime = Date.now();

    const systemPrompt = COUNCIL_MEMBER_PROMPT.replace("{role}", member.role);
    const userContent = context
      ? `Task: ${taskDescription}\n\nAdditional Context:\n${context}`
      : `Task: ${taskDescription}`;

    const messages: LLMMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ];

    let response: LLMResponse;
    try {
      response = await this.hub.chat({
        provider: member.provider,
        model: member.model,
        messages,
        maxTokens: 2048,
        temperature: 0.7,
      });
    } catch (err: any) {
      logger.warn({ provider: member.provider, role: member.role, error: err.message }, "Council member error");
      throw err;
    }

    const latencyMs = Date.now() - startTime;

    // Parse JSON response
    let parsed: any;
    try {
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    } catch {
      // If JSON parse fails, use raw content
      parsed = {
        opinion: response.content,
        confidence: 50,
        keyPoints: [],
        risks: [],
      };
    }

    return {
      member,
      opinion: parsed.opinion || response.content,
      confidence: Math.min(100, Math.max(0, parsed.confidence || 50)),
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
      latencyMs,
    };
  }

  private async synthesize(
    taskDescription: string,
    opinions: CouncilOpinion[]
  ): Promise<CouncilVerdict> {
    // Format opinions for the synthesizer
    const opinionsText = opinions
      .map(
        (o) =>
          `=== ${o.member.role.toUpperCase()} (${o.member.provider}/${o.member.model}) [confidence: ${o.confidence}%] ===
Opinion: ${o.opinion}
Key Points: ${o.keyPoints.join("; ")}
Risks: ${o.risks.join("; ")}`
      )
      .join("\n\n");

    // Claude synthesizes (always use Anthropic if available, otherwise best available)
    const synthesizerMember: CouncilMember = this.hub.isProviderAvailable("anthropic")
      ? { provider: "anthropic", model: LLM_MODELS.anthropic.balanced, role: "synthesizer" }
      : { provider: this.hub.getAvailableProviders()[0], model: "", role: "synthesizer" };

    if (!synthesizerMember.model) {
      const sel = this.hub.selectModel("high");
      synthesizerMember.provider = sel.provider;
      synthesizerMember.model = sel.model;
    }

    const messages: LLMMessage[] = [
      { role: "system", content: SYNTHESIZER_PROMPT },
      {
        role: "user",
        content: `Task: ${taskDescription}\n\n--- COUNCIL OPINIONS ---\n\n${opinionsText}\n\n--- END OPINIONS ---\n\nSynthesize these opinions into a unified plan.`,
      },
    ];

    const synthResponse = await this.hub.chat({
      provider: synthesizerMember.provider,
      model: synthesizerMember.model,
      messages,
      maxTokens: 4096,
      temperature: 0.3, // Low temperature for decisive synthesis
    });

    // Parse synthesis
    let parsed: any;
    try {
      const jsonMatch = synthResponse.content.match(/\{[\s\S]*\}/);
      parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    } catch {
      parsed = {
        synthesizedPlan: synthResponse.content,
        consensusScore: 50,
      };
    }

    const totalCost = opinions.reduce((sum, o) => sum + o.cost, 0) + synthResponse.cost;
    const totalTokens =
      opinions.reduce((sum, o) => sum + o.tokensUsed, 0) +
      synthResponse.usage.inputTokens +
      synthResponse.usage.outputTokens;

    return {
      taskDescription,
      opinions,
      synthesizedPlan: parsed.synthesizedPlan || synthResponse.content,
      consensusScore: Math.min(100, Math.max(0, parsed.consensusScore || 50)),
      totalCost,
      totalTokens,
      synthesizedBy: synthesizerMember,
      timestamp: new Date(),
    };
  }

  private async singleMemberDecision(
    member: CouncilMember,
    taskDescription: string,
    context?: string
  ): Promise<CouncilVerdict> {
    const opinion = await this.getOpinion(member, taskDescription, context);

    return {
      taskDescription,
      opinions: [opinion],
      synthesizedPlan: opinion.opinion,
      consensusScore: opinion.confidence,
      totalCost: opinion.cost,
      totalTokens: opinion.tokensUsed,
      synthesizedBy: member,
      timestamp: new Date(),
    };
  }
}
