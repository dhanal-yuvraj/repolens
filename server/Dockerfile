# RepoLens API image. Build from the repository root:
#   docker build -f server/Dockerfile -t repolens-api .
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
# Install only the server workspace's production dependencies.
RUN npm ci --omit=dev --workspace server --include-workspace-root=false --ignore-scripts && npm cache clean --force

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY server/package.json ./server/package.json
COPY server/src ./server/src
USER node
WORKDIR /app/server
EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Run node directly (not via npm) so SIGTERM reaches the process for graceful shutdown.
CMD ["node", "src/server.js"]
