# Stage 1: Build Frontend Production Bundle
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY complaint-management-frontend/package*.json ./
RUN npm install --no-audit --no-fund
COPY complaint-management-frontend/ ./
RUN npm run build

# Stage 2: Compile Strict TypeScript Backend (allowJs: false)
FROM node:22-alpine AS backend-builder
WORKDIR /app/backend
COPY complaint-management-frontend/backend/package*.json ./
RUN npm install --no-audit --no-fund
COPY complaint-management-frontend/backend/ ./
RUN npm run build

# Stage 3: Production Runtime Image
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV LOG_LEVEL=info
ENV SHUTDOWN_TIMEOUT_MS=10000

COPY complaint-management-frontend/backend/package*.json ./backend/
RUN cd backend && npm install --omit=dev --no-audit --no-fund

COPY --from=backend-builder /app/backend/dist ./backend/dist
COPY --from=frontend-builder /app/frontend/dist ./client
COPY monitoring ./monitoring
ENV CLIENT_DIST_DIR=/app/client

EXPOSE 5000
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/dist/server.js"]
