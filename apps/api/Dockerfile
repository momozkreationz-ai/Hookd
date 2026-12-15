FROM node:22-alpine AS build
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
RUN pnpm install --filter @hookd/api... --frozen-lockfile
COPY tsconfig.base.json tsconfig.base.json
COPY apps/api apps/api
WORKDIR /workspace/apps/api
RUN pnpm prisma:generate && pnpm build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY --from=build /workspace/node_modules /app/node_modules
COPY --from=build /workspace/apps/api/node_modules /app/node_modules
COPY --from=build /workspace/apps/api/dist /app/dist
COPY --from=build /workspace/apps/api/prisma /app/prisma
COPY --from=build /workspace/apps/api/package.json /app/package.json
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
