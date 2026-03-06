import { simpleGit, type SimpleGit } from "simple-git";
import { execSync } from "child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "fs";
import { join } from "path";
import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

const WORKSPACE_DIR = process.env.WORKSPACE_DIR || "/workspaces";

export class CoderAgent extends BaseAgent {
  readonly type: AgentType = "coder";
  readonly name = "Coder Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action, repoUrl, branch, filePath, code, command, description } = task.input as Record<string, string>;

    switch (action) {
      case "clone_and_develop":
        return this.cloneAndDevelop(task);
      case "edit_file":
        return this.editFile(task);
      case "run_command":
        return this.runCommand(task);
      case "complete_project":
        return this.completeProject(task);
      case "create_pr":
        return this.createPR(task);
      default:
        return this.smartDevelop(task);
    }
  }

  private async smartDevelop(task: Task): Promise<AgentResult> {
    await this.log(task.id, "info", "Starting smart development cycle");

    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Task: ${task.title}\n\nDescription: ${task.description}\n\nInput: ${JSON.stringify(task.input)}\n\nAnalyze this task and provide a step-by-step development plan as JSON:\n{\n  "steps": [\n    { "action": "clone" | "edit" | "create" | "run" | "test" | "commit", "target": "file or command", "description": "what to do" }\n  ]\n}`,
      },
    ];

    const planResponse = await this.chat(messages, { complexity: "high" });
    await this.log(task.id, "info", "Development plan created", { plan: planResponse.content });

    let totalCost = planResponse.cost;
    let totalTokens = planResponse.usage.inputTokens + planResponse.usage.outputTokens;

    // Parse and execute plan
    try {
      const plan = JSON.parse(this.extractJSON(planResponse.content));
      const workDir = join(WORKSPACE_DIR, task.id);
      mkdirSync(workDir, { recursive: true });

      for (const step of plan.steps) {
        await this.log(task.id, "info", `Executing: ${step.description}`);

        switch (step.action) {
          case "clone": {
            const git = simpleGit(workDir);
            await git.clone(step.target, workDir);
            break;
          }
          case "edit":
          case "create": {
            const editMessages: LLMMessage[] = [
              {
                role: "user",
                content: `Generate the complete file content for: ${step.target}\n\nContext: ${step.description}\n\nTask: ${task.description}\n\nRespond with ONLY the file content, no markdown fences.`,
              },
            ];
            const editResponse = await this.chat(editMessages, { complexity: "high" });
            totalCost += editResponse.cost;
            totalTokens += editResponse.usage.inputTokens + editResponse.usage.outputTokens;

            const filePath = join(workDir, step.target);
            mkdirSync(join(filePath, ".."), { recursive: true });
            writeFileSync(filePath, editResponse.content);
            break;
          }
          case "run":
          case "test": {
            try {
              const output = execSync(step.target, { cwd: workDir, timeout: 120000 }).toString();
              await this.log(task.id, "info", `Command output: ${output.substring(0, 1000)}`);
            } catch (err: any) {
              await this.log(task.id, "warn", `Command failed: ${err.message}`);
            }
            break;
          }
          case "commit": {
            const git = simpleGit(workDir);
            await git.add(".");
            await git.commit(step.description || task.title);
            break;
          }
        }
      }

      return {
        output: { workDir, plan: plan.steps, status: "completed" },
        cost: totalCost,
        tokensUsed: totalTokens,
      };
    } catch (err: any) {
      return {
        output: { error: err.message, plan: planResponse.content },
        cost: totalCost,
        tokensUsed: totalTokens,
      };
    }
  }

  private async cloneAndDevelop(task: Task): Promise<AgentResult> {
    const { repoUrl, branch } = task.input as Record<string, string>;
    const workDir = join(WORKSPACE_DIR, task.id);
    mkdirSync(workDir, { recursive: true });

    const git = simpleGit(workDir);
    await git.clone(repoUrl, workDir);
    if (branch) await git.checkout(branch);

    return this.smartDevelop({ ...task, input: { ...task.input, workDir } });
  }

  private async editFile(task: Task): Promise<AgentResult> {
    const { filePath, instruction } = task.input as Record<string, string>;

    if (!existsSync(filePath)) {
      return { output: { error: `File not found: ${filePath}` } };
    }

    const currentContent = readFileSync(filePath, "utf-8");
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Current file (${filePath}):\n\`\`\`\n${currentContent}\n\`\`\`\n\nInstruction: ${instruction}\n\nProvide the complete updated file content. No markdown fences.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "medium" });
    writeFileSync(filePath, response.content);

    return {
      output: { filePath, status: "edited" },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async runCommand(task: Task): Promise<AgentResult> {
    const { command, cwd } = task.input as Record<string, string>;
    try {
      const output = execSync(command, { cwd: cwd || WORKSPACE_DIR, timeout: 120000 }).toString();
      return { output: { stdout: output, exitCode: 0 } };
    } catch (err: any) {
      return { output: { stderr: err.message, exitCode: err.status || 1 } };
    }
  }

  private async completeProject(task: Task): Promise<AgentResult> {
    // Multi-step iterative project completion
    await this.log(task.id, "info", "Starting full project completion cycle");
    return this.smartDevelop(task);
  }

  private async createPR(task: Task): Promise<AgentResult> {
    const { workDir, branch, title, body } = task.input as Record<string, string>;
    const git = simpleGit(workDir);
    await git.push("origin", branch);

    try {
      const output = execSync(
        `gh pr create --title "${title}" --body "${body}" --head "${branch}"`,
        { cwd: workDir, timeout: 30000 }
      ).toString();
      return { output: { prUrl: output.trim() } };
    } catch (err: any) {
      return { output: { error: err.message } };
    }
  }

  private extractJSON(text: string): string {
    const match = text.match(/\{[\s\S]*\}/);
    return match ? match[0] : "{}";
  }
}
