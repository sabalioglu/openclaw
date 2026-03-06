FROM node:22-slim

WORKDIR /app

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/orchestrator/package.json ./packages/orchestrator/

RUN npm install --workspaces

COPY packages/shared/ ./packages/shared/
COPY packages/orchestrator/ ./packages/orchestrator/

WORKDIR /app/packages/orchestrator

CMD ["npx", "tsx", "src/index.ts"]
