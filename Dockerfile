FROM node:24-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package.json package-lock.json ./
RUN npm ci && npx playwright install --with-deps chromium
COPY --chown=node:node dist ./dist
COPY --chown=node:node server ./server
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node .openai ./.openai
RUN npm run build && mkdir -p /app/var && chown node:node /app/var
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node","server/index.js"]
