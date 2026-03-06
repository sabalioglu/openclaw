import { execSync } from "child_process";
import type { AgentType, Task, LLMMessage } from "@atlas/shared";
import { BaseAgent, type AgentDeps, type AgentResult } from "./base-agent.js";

export class DeployAgent extends BaseAgent {
  readonly type: AgentType = "deploy";
  readonly name = "Deploy Agent";

  constructor(deps: AgentDeps) {
    super(deps);
  }

  async execute(task: Task): Promise<AgentResult> {
    const { action } = task.input as Record<string, string>;

    switch (action) {
      case "deploy_vercel":
        return this.deployVercel(task);
      case "deploy_railway":
        return this.deployRailway(task);
      case "deploy_vps":
        return this.deployVPS(task);
      case "health_check":
        return this.healthCheck(task);
      default:
        return this.smartDeploy(task);
    }
  }

  private async smartDeploy(task: Task): Promise<AgentResult> {
    const messages: LLMMessage[] = [
      {
        role: "user",
        content: `Deployment task: ${task.title}\n\nDetails: ${task.description}\nInput: ${JSON.stringify(task.input)}\n\nCreate a deployment plan:\n1. Pre-deploy checks\n2. Build steps\n3. Deploy commands\n4. Post-deploy verification\n\nReturn as JSON with commands to execute.`,
      },
    ];

    const response = await this.chat(messages, { complexity: "medium" });
    return {
      output: { plan: response.content },
      cost: response.cost,
      tokensUsed: response.usage.inputTokens + response.usage.outputTokens,
    };
  }

  private async deployVercel(task: Task): Promise<AgentResult> {
    const { projectDir, production } = task.input as Record<string, any>;
    const flag = production ? "--prod" : "";

    try {
      const output = execSync(`npx vercel ${flag} --yes --token ${process.env.VERCEL_TOKEN}`, {
        cwd: projectDir,
        timeout: 120000,
      }).toString();

      return { output: { deployUrl: output.trim(), status: "deployed" } };
    } catch (err: any) {
      return { output: { error: err.message, status: "failed" } };
    }
  }

  private async deployRailway(task: Task): Promise<AgentResult> {
    const { projectDir } = task.input as Record<string, string>;

    try {
      const output = execSync("railway up --detach", {
        cwd: projectDir,
        timeout: 120000,
        env: { ...process.env, RAILWAY_TOKEN: process.env.RAILWAY_TOKEN },
      }).toString();

      return { output: { result: output.trim(), status: "deployed" } };
    } catch (err: any) {
      return { output: { error: err.message, status: "failed" } };
    }
  }

  private async deployVPS(task: Task): Promise<AgentResult> {
    const { host, commands } = task.input as Record<string, any>;

    const results: any[] = [];
    for (const cmd of commands || []) {
      try {
        const output = execSync(`ssh ${host} "${cmd}"`, { timeout: 60000 }).toString();
        results.push({ command: cmd, output: output.trim(), success: true });
      } catch (err: any) {
        results.push({ command: cmd, error: err.message, success: false });
      }
    }

    return { output: { results, allSuccess: results.every((r) => r.success) } };
  }

  private async healthCheck(task: Task): Promise<AgentResult> {
    const urls = (task.input as Record<string, any>).urls || [];
    const results: any[] = [];

    for (const url of urls) {
      try {
        const proxy = await this.deps.proxyManager.getProxy();
        const result = await this.deps.browserTool.browse({ url, proxy });
        results.push({ url, status: "up", title: result.data?.title });
      } catch {
        results.push({ url, status: "down" });
      }
    }

    return { output: { results, healthy: results.filter((r) => r.status === "up").length, total: results.length } };
  }
}
