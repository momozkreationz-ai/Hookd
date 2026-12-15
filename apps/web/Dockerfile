FROM node:22-alpine AS base
WORKDIR /workspace
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --filter @hookd/web... --frozen-lockfile

FROM base AS builder
COPY --from=deps /workspace/node_modules /workspace/node_modules
COPY --from=deps /workspace/apps/web/node_modules /workspace/apps/web/node_modules
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web apps/web
ARG HOOKD_API_ORIGIN
ENV HOOKD_API_ORIGIN=$HOOKD_API_ORIGIN
WORKDIR /workspace/apps/web
RUN pnpm build

FROM node:22-alpine AS runner
ENV NODE_ENV=production
ENV PORT=3001
ENV HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=builder /workspace/apps/web/.next/standalone ./
COPY --from=builder /workspace/apps/web/.next/static ./apps/web/.next/static
RUN mkdir -p /app/apps/web/.next/cache && chown -R node:node /app
USER node
EXPOSE 3001
CMD ["node", "apps/web/server.js"]
