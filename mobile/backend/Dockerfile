FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
COPY vendor ./vendor

RUN npm ci --omit=dev

COPY . .

EXPOSE 5000

ENV NODE_ENV=production
ENV PORT=5000

CMD ["node", "src/server.js"]
