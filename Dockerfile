FROM node:24-alpine AS verify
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
    && node --check public/active-v4.js && npm test
RUN printf 'QA_FULL_TESTS_PASSED\n' > /qa-pass.txt
FROM node:24-alpine
WORKDIR /qa
COPY --from=verify /qa-pass.txt /qa/qa-pass.txt
USER node
EXPOSE 3000
ENTRYPOINT ["node","-e","const fs=require('node:fs');const http=require('node:http');const result=fs.readFileSync('/qa/qa-pass.txt','utf8');console.log(result.trim());http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/plain'});r.end(result)}).listen(Number(process.env.PORT||3000),'0.0.0.0')"]
