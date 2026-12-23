FROM node:22-alpine AS deps

WORKDIR /app

COPY package*.json ./
COPY vendor ./vendor

RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

RUN apk upgrade --no-cache \
  && rm -rf /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
     /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
     /root/.npm /root/.cache

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package*.json ./
COPY --chown=node:node vendor ./vendor
COPY --chown=node:node src ./src

USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
