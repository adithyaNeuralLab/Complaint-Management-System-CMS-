# Stage 1: Build Frontend Production Bundle
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY complaint-management-frontend/package*.json ./
RUN npm ci
COPY complaint-management-frontend/ ./
RUN npm run build

# Stage 2: Production Backend + Built Client
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000

COPY complaint-management-frontend/backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev

COPY complaint-management-frontend/backend ./backend
COPY --from=frontend-builder /app/frontend/dist ./client
ENV CLIENT_DIST_DIR=/app/client

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/info').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "backend/server.js"]
