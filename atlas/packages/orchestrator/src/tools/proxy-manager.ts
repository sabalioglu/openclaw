import type { ProxyConfig } from "@atlas/shared";
import { PROXY_ROTATING_SUFFIX_MIN, PROXY_ROTATING_SUFFIX_MAX } from "@atlas/shared";
import { logger } from "../logger.js";

interface WebshareProxy {
  proxy_address: string;
  port: number;
  username: string;
  password: string;
  country_code: string;
}

export class ProxyManager {
  private proxies: WebshareProxy[] = [];
  private currentIndex = 0;
  private apiKey: string;
  private defaultUsername: string;
  private defaultPassword: string;

  constructor() {
    this.apiKey = process.env.WEBSHARE_API_KEY || "";
    this.defaultUsername = process.env.WEBSHARE_PROXY_USERNAME || "";
    this.defaultPassword = process.env.WEBSHARE_PROXY_PASSWORD || "";
  }

  async initialize() {
    if (!this.apiKey) {
      logger.warn("Webshare API key not set, using direct proxy config");
      return;
    }

    try {
      await this.refreshProxyList();
      logger.info(`Proxy manager initialized with ${this.proxies.length} proxies`);

      // Refresh proxy list every 10 minutes
      setInterval(() => this.refreshProxyList(), 10 * 60 * 1000);
    } catch (err: any) {
      logger.error({ error: err.message }, "Failed to initialize proxy manager");
    }
  }

  private async refreshProxyList() {
    try {
      const response = await fetch("https://proxy.webshare.io/api/v2/proxy/list/?mode=direct&page=1&page_size=100", {
        headers: { Authorization: `Token ${this.apiKey}` },
      });

      if (!response.ok) {
        throw new Error(`Webshare API error: ${response.status}`);
      }

      const data = (await response.json()) as { results: WebshareProxy[] };
      this.proxies = data.results || [];
      logger.info(`Refreshed proxy list: ${this.proxies.length} proxies`);
    } catch (err: any) {
      logger.error({ error: err.message }, "Failed to refresh proxy list");
    }
  }

  async getProxy(): Promise<ProxyConfig> {
    // If we have proxies from the API, rotate through them
    if (this.proxies.length > 0) {
      const proxy = this.proxies[this.currentIndex % this.proxies.length];
      this.currentIndex++;

      return {
        server: `http://${proxy.proxy_address}:${proxy.port}`,
        username: proxy.username || this.defaultUsername,
        password: proxy.password || this.defaultPassword,
        rotationType: "per_request",
      };
    }

    // Fallback: use Webshare rotating endpoint with username rotation
    if (this.defaultUsername && this.defaultPassword) {
      return {
        server: "http://p.webshare.io:80",
        username: this.getRotatingUsername(),
        password: this.defaultPassword,
        rotationType: "per_request",
      };
    }

    // No proxy configured - direct connection
    return {
      server: "",
      username: "",
      password: "",
      rotationType: "per_request",
    };
  }

  async getStickyProxy(durationMs: number = 600000): Promise<ProxyConfig> {
    const proxy = await this.getProxy();
    return {
      ...proxy,
      rotationType: "sticky_session",
      stickyDurationMs: durationMs,
    };
  }

  async getProxyForCountry(countryCode: string): Promise<ProxyConfig> {
    const proxy = this.proxies.find((p) => p.country_code === countryCode.toUpperCase());
    if (proxy) {
      return {
        server: `http://${proxy.proxy_address}:${proxy.port}`,
        username: proxy.username || this.defaultUsername,
        password: proxy.password || this.defaultPassword,
        rotationType: "per_request",
      };
    }
    return this.getProxy();
  }

  /**
   * Get a proxy with rotating username suffix (-1 to -20).
   * Webshare rotating proxies require this suffix for IP rotation.
   */
  async getRotatingProxy(): Promise<ProxyConfig> {
    const proxy = await this.getProxy();
    // Ensure rotating username suffix is applied
    if (proxy.server && !proxy.username.match(/-\d+$/)) {
      proxy.username = this.getRotatingUsername();
    }
    return proxy;
  }

  /**
   * Generate username with random rotation suffix.
   * Each suffix (-1 to -20) routes through a different IP pool.
   */
  private getRotatingUsername(): string {
    const suffix =
      Math.floor(Math.random() * (PROXY_ROTATING_SUFFIX_MAX - PROXY_ROTATING_SUFFIX_MIN + 1)) +
      PROXY_ROTATING_SUFFIX_MIN;
    return `${this.defaultUsername}-${suffix}`;
  }

  getStats() {
    return {
      totalProxies: this.proxies.length,
      currentIndex: this.currentIndex,
      countries: [...new Set(this.proxies.map((p) => p.country_code))],
    };
  }
}
