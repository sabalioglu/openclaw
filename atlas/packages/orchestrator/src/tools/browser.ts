import type { ProxyConfig, BrowseRequest } from "@atlas/shared";
import { logger } from "../logger.js";
import type { ProxyManager } from "./proxy-manager.js";

interface BrowseOptions {
  url: string;
  proxy?: ProxyConfig;
  actions?: any[];
  screenshot?: boolean;
  waitFor?: string;
  extractSelector?: string;
}

interface BrowseResult {
  success: boolean;
  data?: {
    title: string;
    url: string;
    content?: string;
    extracted?: any[];
    screenshot?: string;
  };
  error?: string;
}

export class BrowserTool {
  private playwrightUrl: string;
  private proxyManager: ProxyManager;

  constructor(proxyManager: ProxyManager) {
    this.playwrightUrl = process.env.PLAYWRIGHT_URL || "http://playwright:3001";
    this.proxyManager = proxyManager;
  }

  async browse(options: BrowseOptions): Promise<BrowseResult> {
    const proxy = options.proxy || (await this.proxyManager.getProxy());

    const body: any = {
      url: options.url,
      screenshot: options.screenshot || false,
      waitFor: options.waitFor,
      extractSelector: options.extractSelector,
      actions: options.actions,
    };

    // Only add proxy if server is configured
    if (proxy.server) {
      body.proxy = {
        server: proxy.server,
        username: proxy.username,
        password: proxy.password,
      };
    }

    try {
      const response = await fetch(`${this.playwrightUrl}/browse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const result = (await response.json()) as BrowseResult;

      if (!result.success) {
        logger.warn({ url: options.url, error: result.error }, "Browse failed");
      }

      return result;
    } catch (err: any) {
      logger.error({ url: options.url, error: err.message }, "Browser service error");
      return { success: false, error: err.message };
    }
  }

  async screenshot(url: string): Promise<string | null> {
    const result = await this.browse({ url, screenshot: true });
    return result.data?.screenshot || null;
  }

  async extractText(url: string): Promise<string> {
    const result = await this.browse({ url });
    return result.data?.content || "";
  }

  async extractLinks(url: string): Promise<{ text: string; href: string }[]> {
    const result = await this.browse({ url, extractSelector: "a[href]" });
    return (result.data?.extracted || []).filter((e: any) => e.href);
  }
}
