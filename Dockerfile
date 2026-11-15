FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY scripts/ ./scripts/
COPY public/ ./public/
# The dashboard is built using this Dockerfile, not Nixpacks. The standalone
# chart library MUST exist inside the final container. Never use a remote CDN.
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund \
    && node scripts/install-charts.mjs \
    && test -s public/vendor/lightweight-charts.js
COPY src/ ./src/
# Required by the NIGHT TradingView research contract tests. The Pine source
# is reference-only; Docker never executes Pine or places broker orders.
COPY tradingview/ ./tradingview/
# Fail the production build if terminal, trade-history, quote-freshness or
# liquidity regressions do not pass. No data volumes or broker credentials are
# mounted during this read-only validation stage.
COPY test/ ./test/
RUN node --check public/coin-ledger.js \
    && node --check public/trading-chart.js \
    && node --check src/server.js \
    && npm test
RUN apk add --no-cache su-exec \
    && mkdir -p /data \
    && chown -R node:node /app
EXPOSE 3000
# Railway mounts the volume after the image is built, so build-time chown of
# /data cannot grant access. Fix only the mount ownership at startup, then
# drop root privileges before the application begins serving requests.
ENTRYPOINT ["sh", "-c", "chown node:node /data && exec su-exec node node src/server.js"]
