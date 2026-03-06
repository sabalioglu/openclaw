const express = require("express");
const { chromium } = require("playwright");

const app = express();
app.use(express.json({ limit: "10mb" }));

let browser = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }
  return browser;
}

// Browse a URL with optional proxy
app.post("/browse", async (req, res) => {
  const { url, proxy, actions, screenshot, waitFor, extractSelector } = req.body;

  let context = null;
  try {
    const b = await getBrowser();
    const contextOptions = {};

    if (proxy) {
      contextOptions.proxy = {
        server: proxy.server,
        username: proxy.username,
        password: proxy.password,
      };
    }

    context = await b.newContext({
      ...contextOptions,
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
      viewport: { width: 1920, height: 1080 },
    });

    const page = await context.newPage();

    // Anti-detection: remove webdriver flag, randomize fingerprints
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
      // Canvas fingerprint noise
      const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function (type) {
        if (type === "image/png") {
          const ctx = this.getContext("2d");
          if (ctx) ctx.globalAlpha = 1 - Math.random() * 0.01;
        }
        return origToDataURL.apply(this, arguments);
      };
      // WebGL vendor masking
      const origGetParam = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = function (param) {
        if (param === 37445) return "Intel Inc.";
        if (param === 37446) return "Intel Iris OpenGL Engine";
        return origGetParam.apply(this, arguments);
      };
    });

    // Extended timeout for Cloudflare-protected sites (default 10 min)
    const pageTimeout = req.body.timeout || 600000;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: pageTimeout });

    if (waitFor) {
      await page.waitForSelector(waitFor, { timeout: 10000 }).catch(() => {});
    }

    // Execute actions sequence
    if (actions && Array.isArray(actions)) {
      for (const action of actions) {
        switch (action.type) {
          case "click":
            await page.click(action.selector);
            break;
          case "fill":
            await page.fill(action.selector, action.value);
            break;
          case "wait":
            await page.waitForTimeout(action.ms || 1000);
            break;
          case "scroll":
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
            break;
          case "press":
            await page.keyboard.press(action.key);
            break;
        }
      }
    }

    const result = {
      title: await page.title(),
      url: page.url(),
    };

    if (extractSelector) {
      result.extracted = await page.$$eval(extractSelector, (els) =>
        els.map((el) => ({
          text: el.textContent?.trim(),
          href: el.href || null,
          src: el.src || null,
        }))
      );
    } else {
      result.content = await page.evaluate(() => document.body.innerText?.substring(0, 50000));
    }

    if (screenshot) {
      const buf = await page.screenshot({ fullPage: false });
      result.screenshot = buf.toString("base64");
    }

    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  } finally {
    if (context) await context.close();
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", browser: browser?.isConnected() ?? false });
});

app.listen(3001, () => {
  console.log("Playwright browser service running on :3001");
});
