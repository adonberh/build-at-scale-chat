FROM node:20-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY chat-service/package.json chat-service/package.json
RUN npm ci

FROM dependencies AS build
COPY chat-service/tsconfig.json chat-service/tsconfig.json
COPY chat-service/src chat-service/src
RUN npm run build -w chat-service

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY chat-service/package.json chat-service/package.json
RUN npm ci --omit=dev
COPY --from=build /app/chat-service/dist chat-service/dist
COPY chat-service/migrations chat-service/migrations
USER node
EXPOSE 3001
CMD ["sh", "-c", "node chat-service/dist/migrate.js && node chat-service/dist/server.js"]
