FROM node:22-alpine
WORKDIR /app
COPY package.json ./
# No runtime dependencies (Node stdlib only) — nothing to install.
COPY src ./src
COPY public ./public
COPY api ./api
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/server.js"]
