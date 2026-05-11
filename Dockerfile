FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts/docker-hourly-loop.sh ./scripts/docker-hourly-loop.sh

RUN chmod +x ./scripts/docker-hourly-loop.sh

CMD ["./scripts/docker-hourly-loop.sh"]
