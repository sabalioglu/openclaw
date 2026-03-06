FROM node:22-slim

WORKDIR /app

COPY packages/dashboard/package.json ./
RUN npm install

COPY packages/dashboard/ ./

RUN npm run build

CMD ["npm", "start"]
