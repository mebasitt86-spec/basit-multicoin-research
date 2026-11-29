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
    && node --check public/active-v4.js \
    && node --check src/server.js \
    && npm test
EXPOSE 3000
CMD ["node","-e","require('node:http').createServer((q,s)=>{s.writeHead(200);s.end('ISOLATED_QA_BUILD_PASSED')}).listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('ISOLATED_QA_BUILD_PASSED: no trading engine started'))"]
