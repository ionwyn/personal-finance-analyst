# One image for the gateway, the sink and the one-off setup. Built from the root of
# the repository, because the event contract is shared with the app.
FROM node:26-alpine AS build
WORKDIR /repo/services/telemetry
COPY services/telemetry/package.json services/telemetry/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY src/lib/telemetry/contract /repo/src/lib/telemetry/contract
COPY services/telemetry/tsconfig.json services/telemetry/build.mjs ./
COPY services/telemetry/src ./src
RUN npm run build && npm prune --omit=dev --no-fund --no-audit

FROM node:26-alpine
ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=build /repo/services/telemetry/node_modules ./node_modules
COPY --from=build /repo/services/telemetry/dist ./dist
COPY services/telemetry/clickhouse/schema.sql ./clickhouse/schema.sql
USER node
CMD ["node", "dist/gateway.mjs"]
