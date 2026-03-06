/**
 * Session Manager - Pi-inspired JSONL persistence + auto-compaction
 *
 * Stores conversation history per agent/task as JSONL entries.
 * When context window fills up (70% threshold), automatically
 * compacts old entries into a summary using Claude.
 *
 * Features:
 * - JSONL persistence to disk
 * - Parent-child entry linking (conversation tree)
 * - Auto-compaction with LLM summarization
 * - In-memory cache for active sessions
 * - Token counting and budget tracking
 */

import { writeFile, readFile, appendFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { nanoid } from "nanoid";
import { SESSION_COMPACTION } from "@atlas/shared";
import type { SessionState, SessionEntry, CompactionResult, LLMMessage } from "@atlas/shared";
import type { LLMHub } from "../llm/hub.js";
import { logger } from "../logger.js";

export class SessionManager {
  private sessions: Map<string, SessionState> = new Map();
  private sessionsDir: string;
  private hub: LLMHub;

  constructor(hub: LLMHub, sessionsDir?: string) {
    this.hub = hub;
    this.sessionsDir = sessionsDir || join(process.cwd(), "data", "sessions");
  }

  async initialize(): Promise<void> {
    if (!existsSync(this.sessionsDir)) {
      await mkdir(this.sessionsDir, { recursive: true });
    }
    logger.info({ dir: this.sessionsDir }, "Session manager initialized");
  }

  /**
   * Create or retrieve a session.
   */
  async getOrCreate(agentId: string, taskId?: string): Promise<SessionState> {
    const sessionId = taskId ? `${agentId}:${taskId}` : agentId;

    // Check cache
    const cached = this.sessions.get(sessionId);
    if (cached) return cached;

    // Try loading from disk
    const filePath = this.getFilePath(sessionId);
    if (existsSync(filePath)) {
      const session = await this.loadFromDisk(sessionId);
      this.sessions.set(sessionId, session);
      return session;
    }

    // Create new
    const session: SessionState = {
      id: sessionId,
      agentId,
      taskId,
      entries: [],
      totalTokens: 0,
      compactionCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    this.sessions.set(sessionId, session);
    return session;
  }

  /**
   * Add an entry to a session. Auto-compacts if needed.
   */
  async addEntry(
    sessionId: string,
    entry: Omit<SessionEntry, "id" | "timestamp">
  ): Promise<SessionEntry> {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error(`Session not found: ${sessionId}`);

    const fullEntry: SessionEntry = {
      ...entry,
      id: nanoid(12),
      timestamp: new Date(),
    };

    session.entries.push(fullEntry);
    session.totalTokens += fullEntry.tokenCount || this.estimateTokens(fullEntry.content);
    session.updatedAt = new Date();

    // Persist to JSONL
    await this.appendToDisk(sessionId, fullEntry);

    // Auto-compact if over threshold
    const config = this.hub.getProviderConfig("anthropic");
    const contextWindow = config?.contextWindow || 200000;
    const threshold = contextWindow * SESSION_COMPACTION.THRESHOLD_RATIO;

    if (session.totalTokens > threshold) {
      logger.info({ sessionId, tokens: session.totalTokens, threshold }, "Auto-compacting session");
      await this.compact(sessionId);
    }

    return fullEntry;
  }

  /**
   * Get conversation history as LLM messages.
   */
  getMessages(sessionId: string): LLMMessage[] {
    const session = this.sessions.get(sessionId);
    if (!session) return [];

    return session.entries
      .filter((e) => e.role !== "tool") // tool results handled separately
      .map((e) => ({
        role: e.role,
        content: e.content,
        toolCalls: e.toolCalls,
      }));
  }

  /**
   * Compact session: summarize old entries, keep recent ones.
   */
  async compact(sessionId: string): Promise<CompactionResult> {
    const session = this.sessions.get(sessionId);
    if (!session || session.entries.length < 4) {
      return { originalTokens: 0, compactedTokens: 0, summaryLength: 0, entriesRemoved: 0 };
    }

    const originalTokens = session.totalTokens;

    // Keep the last 25% of entries, summarize the rest
    const keepCount = Math.max(2, Math.floor(session.entries.length * 0.25));
    const toSummarize = session.entries.slice(0, -keepCount);
    const toKeep = session.entries.slice(-keepCount);

    // Build summary text from old entries
    const summaryInput = toSummarize
      .map((e) => `[${e.role}]: ${e.content.slice(0, 500)}`)
      .join("\n");

    // Ask Claude to summarize
    const summaryMessages: LLMMessage[] = [
      {
        role: "system",
        content: "You are a conversation summarizer. Create a concise summary of the conversation below, preserving key decisions, results, and context needed for continuation. Be brief but complete.",
      },
      { role: "user", content: `Summarize this conversation:\n\n${summaryInput}` },
    ];

    let summaryText: string;
    try {
      const response = await this.hub.smartChat(summaryMessages, {
        complexity: "low",
        maxTokens: SESSION_COMPACTION.SUMMARY_MAX_TOKENS,
      });
      summaryText = response.content;
    } catch {
      // Fallback: simple truncation
      summaryText = `[Compacted ${toSummarize.length} entries] ` +
        toSummarize.slice(-3).map((e) => `${e.role}: ${e.content.slice(0, 200)}`).join(" | ");
    }

    // Create summary entry
    const summaryEntry: SessionEntry = {
      id: nanoid(12),
      role: "system",
      content: `[Session Summary - compaction #${session.compactionCount + 1}]\n${summaryText}`,
      timestamp: new Date(),
      tokenCount: this.estimateTokens(summaryText),
    };

    // Replace entries
    session.entries = [summaryEntry, ...toKeep];
    session.totalTokens = session.entries.reduce(
      (sum, e) => sum + (e.tokenCount || this.estimateTokens(e.content)),
      0
    );
    session.compactedAt = new Date();
    session.compactionCount++;
    session.updatedAt = new Date();

    // Rewrite JSONL file
    await this.rewriteToDisk(sessionId, session);

    const result: CompactionResult = {
      originalTokens,
      compactedTokens: session.totalTokens,
      summaryLength: summaryText.length,
      entriesRemoved: toSummarize.length,
    };

    logger.info(
      { sessionId, ...result },
      "Session compacted"
    );

    return result;
  }

  /**
   * Delete a session (cleanup after task completion).
   */
  async delete(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
    // Keep JSONL on disk for audit trail
  }

  // --- Disk persistence ---

  private getFilePath(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9_:-]/g, "_");
    return join(this.sessionsDir, `${safe}.jsonl`);
  }

  private async appendToDisk(sessionId: string, entry: SessionEntry): Promise<void> {
    const filePath = this.getFilePath(sessionId);
    const line = JSON.stringify(entry) + "\n";
    await appendFile(filePath, line, "utf-8");
  }

  private async rewriteToDisk(sessionId: string, session: SessionState): Promise<void> {
    const filePath = this.getFilePath(sessionId);
    const lines = session.entries.map((e) => JSON.stringify(e)).join("\n") + "\n";
    await writeFile(filePath, lines, "utf-8");
  }

  private async loadFromDisk(sessionId: string): Promise<SessionState> {
    const filePath = this.getFilePath(sessionId);
    const content = await readFile(filePath, "utf-8");
    const lines = content.trim().split("\n").filter(Boolean);

    const entries: SessionEntry[] = lines.map((line) => {
      const parsed = JSON.parse(line);
      parsed.timestamp = new Date(parsed.timestamp);
      return parsed;
    });

    const totalTokens = entries.reduce(
      (sum, e) => sum + (e.tokenCount || this.estimateTokens(e.content)),
      0
    );

    return {
      id: sessionId,
      agentId: sessionId.split(":")[0],
      taskId: sessionId.includes(":") ? sessionId.split(":").slice(1).join(":") : undefined,
      entries,
      totalTokens,
      compactionCount: entries.filter((e) => e.content.startsWith("[Session Summary")).length,
      createdAt: entries[0]?.timestamp || new Date(),
      updatedAt: entries[entries.length - 1]?.timestamp || new Date(),
    };
  }

  // Rough token estimate: ~4 chars per token
  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }
}
