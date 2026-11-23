FROM node:24.22.3-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4179
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY scripts/preview-demo.ts scripts/harbor-demo.ts ./scripts/
COPY web ./web
COPY benchmark/demo-v3 ./benchmark/demo-v3
COPY docs/m6/gallery ./docs/m6/gallery
USER node
EXPOSE 4179
CMD ["node", "scripts/preview-demo.ts"]
