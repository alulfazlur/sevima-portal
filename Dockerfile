FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# node_modules lengkap dipertahankan: migrasi dan seed memakai tsx + drizzle.
COPY --from=build /app ./
EXPOSE 3000
# Migrasi dan seed idempoten; aman dijalankan di setiap start.
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && npm run start"]
