FROM node:22-bookworm-slim

# Install FFmpeg and CA certificates needed for audio mastering and HTTPS TTS calls
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install production and build dependencies strictly from package-lock.json
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source and build the frontend bundle
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npm", "start"]
