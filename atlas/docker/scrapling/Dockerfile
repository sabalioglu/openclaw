FROM python:3.12-slim

WORKDIR /app

# Install system deps for Chromium and Scrapling
RUN apt-get update && apt-get install -y --no-install-recommends \
    wget gnupg ca-certificates fonts-liberation \
    libnss3 libxss1 libasound2 libatk-bridge2.0-0 libgtk-3-0 libgbm1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Install Chromium for Scrapling/Playwright
RUN playwright install chromium

COPY server.py .

EXPOSE 3002

CMD ["python", "server.py"]
