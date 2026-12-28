# Cloudflare 대신 일반 서버(예: Fly.io)에 올릴 때 쓴다
FROM node:24-slim
ENV NODE_ENV=production NODE_NO_WARNINGS=1 PORT=8080 CLOUD_DATA=/data
WORKDIR /app
COPY cloud ./cloud
COPY lib/shared ./lib/shared
COPY public/ui.js public/social.js public/style.css public/logo.svg ./public/
CMD ["node", "cloud/node.js"]
