# 1. Build the React frontend
FROM node:22-alpine AS frontend
WORKDIR /app/Frontend
COPY Frontend/package*.json ./
RUN npm ci
COPY Frontend ./
RUN npm run build

# 2. Backend runtime that also serves the built frontend
FROM node:22-alpine
ENV NODE_ENV=production PORT=5001
WORKDIR /app
COPY Backend/package*.json Backend/
RUN npm ci --omit=dev --prefix Backend
COPY package.json ./
COPY Backend Backend
COPY --from=frontend /app/Frontend/dist Frontend/dist
RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node
EXPOSE 5001
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:5001/api/v1/health || exit 1
CMD ["npm", "run", "start:prod"]
