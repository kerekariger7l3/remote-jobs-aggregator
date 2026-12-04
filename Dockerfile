# Apify's Node.js base image with Crawlee/Apify SDK support.
FROM apify/actor-node:22

# Copy package files first for better Docker layer caching.
COPY --chown=myuser:myuser package*.json ./

RUN npm --quiet set progress=false \
    && npm install --omit=dev --audit=false \
    && echo "Installed NPM packages:" \
    && (npm list --omit=dev --all || true) \
    && echo "Node.js version:" \
    && node --version \
    && echo "NPM version:" \
    && npm --version

COPY --chown=myuser:myuser . ./

CMD ["npm", "start"]
