"""Scrapling HTTP service - exposes Scrapling as a REST API for the orchestrator."""

import json
import logging
import random
import re
import time
from flask import Flask, request, jsonify

logging.basicConfig(level=logging.INFO, format="[%(asctime)s] %(levelname)s: %(message)s")
log = logging.getLogger("scrapling-service")

app = Flask(__name__)


def _build_proxy_url(proxy_config: dict) -> str | None:
    """Build proxy URL from config, applying username rotation suffix."""
    server = proxy_config.get("server", "")
    username = proxy_config.get("username", "")
    password = proxy_config.get("password", "")

    if not server or not username:
        return None

    # Apply rotating suffix (-1 to -20) for Webshare
    suffix = random.randint(1, 20)
    rotated_username = f"{username}-{suffix}"

    # Strip protocol from server for proxy URL
    host = server.replace("http://", "").replace("https://", "")
    return f"http://{rotated_username}:{password}@{host}"


@app.route("/scrape", methods=["POST"])
def scrape():
    """Scrape a URL using Scrapling's StealthyFetcher with automatic Cloudflare bypass."""
    body = request.json or {}
    url = body.get("url")
    if not url:
        return jsonify({"success": False, "error": "url is required"}), 400

    proxy_config = body.get("proxy", {})
    solve_cloudflare = body.get("solveCloudflare", True)
    humanize = body.get("humanize", True)
    timeout = body.get("timeout", 120000)
    extract_selector = body.get("extractSelector")

    proxy_url = _build_proxy_url(proxy_config) if proxy_config else None
    start_time = time.time()

    try:
        from scrapling import StealthyFetcher

        fetcher_kwargs = {
            "headless": True,
            "network_idle": True,
            "disable_resources": False,
        }

        if proxy_url:
            fetcher_kwargs["proxy"] = {"server": proxy_url}
        if solve_cloudflare:
            fetcher_kwargs["google_search"] = True
        if humanize:
            fetcher_kwargs["humanize"] = True

        page = StealthyFetcher.fetch(url, **fetcher_kwargs)
        load_time_ms = int((time.time() - start_time) * 1000)

        # Extract content
        title = ""
        html_content = ""
        text_content = ""
        extracted = []

        if page:
            title = page.title if hasattr(page, "title") else ""
            # Try multiple attributes for HTML content
            for attr in ["html", "text", "body", "content"]:
                val = getattr(page, attr, None)
                if val and callable(val):
                    val = val()
                if val and isinstance(val, str) and len(val) > 50:
                    html_content = val
                    break

            if not html_content:
                html_content = str(page) if page else ""

            # Text extraction
            if hasattr(page, "get_text"):
                text_content = page.get_text()[:50000]
            elif hasattr(page, "text"):
                t = page.text
                text_content = (t() if callable(t) else t)[:50000] if t else ""

            # CSS selector extraction
            if extract_selector and hasattr(page, "css"):
                elements = page.css(extract_selector)
                if elements:
                    for el in elements[:100]:
                        item = {}
                        if hasattr(el, "text"):
                            t = el.text
                            item["text"] = (t() if callable(t) else str(t)).strip()
                        if hasattr(el, "attrib"):
                            item["href"] = el.attrib.get("href")
                            item["src"] = el.attrib.get("src")
                        extracted.append(item)

        bandwidth = len(html_content.encode("utf-8", errors="ignore"))

        result = {
            "success": True,
            "url": url,
            "title": title,
            "html": html_content[:200000],
            "htmlLength": len(html_content),
            "content": text_content[:50000],
            "extracted": extracted,
            "engine": "scrapling",
            "proxyUsername": proxy_url.split("://")[1].split(":")[0] if proxy_url else None,
            "loadTimeMs": load_time_ms,
            "bandwidthBytes": bandwidth,
        }

        log.info(f"Scraped {url} - {len(html_content)} bytes in {load_time_ms}ms")
        return jsonify(result)

    except Exception as e:
        load_time_ms = int((time.time() - start_time) * 1000)
        log.error(f"Scrape failed for {url}: {e}")
        return jsonify({
            "success": False,
            "url": url,
            "error": str(e),
            "engine": "scrapling",
            "loadTimeMs": load_time_ms,
        }), 500


@app.route("/scrape-fast", methods=["POST"])
def scrape_fast():
    """Fast HTTP scrape without browser (no Cloudflare bypass)."""
    body = request.json or {}
    url = body.get("url")
    if not url:
        return jsonify({"success": False, "error": "url is required"}), 400

    proxy_config = body.get("proxy", {})
    proxy_url = _build_proxy_url(proxy_config) if proxy_config else None
    start_time = time.time()

    try:
        from scrapling import Fetcher

        kwargs = {}
        if proxy_url:
            kwargs["proxy"] = proxy_url

        response = Fetcher.fetch(url, **kwargs)
        load_time_ms = int((time.time() - start_time) * 1000)

        html_content = ""
        title = ""
        if response:
            if hasattr(response, "html"):
                h = response.html
                html_content = h() if callable(h) else str(h)
            elif hasattr(response, "text"):
                t = response.text
                html_content = t() if callable(t) else str(t)
            else:
                html_content = str(response)

            if hasattr(response, "title"):
                t = response.title
                title = t() if callable(t) else str(t)

        bandwidth = len(html_content.encode("utf-8", errors="ignore"))

        return jsonify({
            "success": True,
            "url": url,
            "title": title,
            "html": html_content[:200000],
            "htmlLength": len(html_content),
            "engine": "scrapling",
            "method": "fast",
            "loadTimeMs": load_time_ms,
            "bandwidthBytes": bandwidth,
        })

    except Exception as e:
        load_time_ms = int((time.time() - start_time) * 1000)
        return jsonify({
            "success": False,
            "url": url,
            "error": str(e),
            "engine": "scrapling",
            "method": "fast",
            "loadTimeMs": load_time_ms,
        }), 500


@app.route("/instagram", methods=["POST"])
def scrape_instagram():
    """Scrape Instagram profile using stealth browser."""
    body = request.json or {}
    username = body.get("username", "")
    proxy_config = body.get("proxy", {})

    # Normalize username
    username = username.strip().lstrip("@")
    if username.startswith("http"):
        match = re.search(r"instagram\.com/([^/?]+)", username)
        username = match.group(1) if match else username

    if not username:
        return jsonify({"success": False, "error": "username is required"}), 400

    url = f"https://www.instagram.com/{username}/"
    proxy_url = _build_proxy_url(proxy_config) if proxy_config else None
    start_time = time.time()

    try:
        from scrapling import StealthyFetcher

        kwargs = {
            "headless": True,
            "network_idle": True,
            "google_search": True,
            "humanize": True,
        }
        if proxy_url:
            kwargs["proxy"] = {"server": proxy_url}

        page = StealthyFetcher.fetch(url, **kwargs)
        load_time_ms = int((time.time() - start_time) * 1000)

        profile = {"username": username}

        if page:
            # Try to extract from meta tags
            html_str = str(page) if page else ""

            # og:title usually has "Name (@username)"
            og_title = _extract_meta(page, "og:title")
            if og_title:
                name_match = re.match(r"(.+?)\s*\(@", og_title)
                if name_match:
                    profile["fullName"] = name_match.group(1).strip()

            # og:description has follower/following/post counts
            og_desc = _extract_meta(page, "og:description")
            if og_desc:
                nums = re.findall(r"([\d,.]+[KMB]?)\s+(Followers|Following|Posts)", og_desc, re.IGNORECASE)
                for val, label in nums:
                    num = _parse_count(val)
                    if "follower" in label.lower():
                        profile["followerCount"] = num
                    elif "following" in label.lower():
                        profile["followingCount"] = num
                    elif "post" in label.lower():
                        profile["postCount"] = num

                # Bio is often the rest of the description
                bio_match = re.search(r"Posts\s*[-–]\s*(.*)", og_desc)
                if bio_match:
                    profile["bio"] = bio_match.group(1).strip()

            og_image = _extract_meta(page, "og:image")
            if og_image:
                profile["profilePicUrl"] = og_image

            # Check verified badge
            if "verified" in html_str.lower():
                profile["isVerified"] = True

        return jsonify({
            "success": True,
            "profile": profile,
            "engine": "scrapling",
            "loadTimeMs": load_time_ms,
        })

    except Exception as e:
        load_time_ms = int((time.time() - start_time) * 1000)
        return jsonify({
            "success": False,
            "error": str(e),
            "engine": "scrapling",
            "loadTimeMs": load_time_ms,
        }), 500


def _extract_meta(page, property_name: str) -> str | None:
    """Extract meta tag content from a Scrapling page."""
    try:
        if hasattr(page, "css"):
            els = page.css(f'meta[property="{property_name}"]')
            if els and len(els) > 0:
                return els[0].attrib.get("content", "")
    except Exception:
        pass
    return None


def _parse_count(val: str) -> int:
    """Parse human-readable count like '1.2M' or '12,345'."""
    val = val.strip().replace(",", "")
    multiplier = 1
    if val.upper().endswith("K"):
        multiplier = 1000
        val = val[:-1]
    elif val.upper().endswith("M"):
        multiplier = 1000000
        val = val[:-1]
    elif val.upper().endswith("B"):
        multiplier = 1000000000
        val = val[:-1]
    try:
        return int(float(val) * multiplier)
    except ValueError:
        return 0


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "engine": "scrapling"})


if __name__ == "__main__":
    log.info("Scrapling service starting on :3002")
    app.run(host="0.0.0.0", port=3002)
