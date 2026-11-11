FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY src/ ./src/
COPY public/ ./public/
RUN apk add --no-cache su-exec \
    && mkdir -p /data \
    && chown -R node:node /app
EXPOSE 3000
# Railway mounts the volume after the image is built, so build-time chown of
# /data cannot grant access. Fix only the mount ownership at startup, then
# drop root privileges before the application begins serving requests.
ENTRYPOINT ["sh", "-c", "chown node:node /data && exec su-exec node node src/server.js"]
