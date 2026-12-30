FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS build
COPY package.json package-lock.json prisma.config.js ./
COPY prisma/ ./prisma/
RUN npm ci
COPY index.html ./
COPY docs/design/assets/ama-pilates-studio.png ./docs/design/assets/
COPY docs/design/assets/member-editorial-reformer-group.png ./docs/design/assets/
COPY src/ ./src/
RUN npm run build && npm prune --omit=dev

FROM base AS production
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/package.json /app/prisma.config.js ./
COPY --from=build --chown=node:node /app/node_modules/ ./node_modules/
COPY --from=build --chown=node:node /app/prisma/ ./prisma/
COPY --from=build --chown=node:node /app/dist/ ./dist/
COPY --chown=node:node server/ ./server/
COPY --chown=node:node scripts/create-account.js ./scripts/create-account.js
USER node
EXPOSE 3000
CMD ["npm", "start"]
