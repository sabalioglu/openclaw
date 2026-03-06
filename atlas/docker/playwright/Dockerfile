FROM mcr.microsoft.com/playwright:v1.49.0-noble

WORKDIR /app

RUN npm init -y && npm install playwright@1.49.0 express@4

COPY server.js .

EXPOSE 3001

CMD ["node", "server.js"]
