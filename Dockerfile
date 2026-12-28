FROM cloudron/base:6.0.1

RUN mkdir -p /app/code /app/data

# Install Node.js 22 LTS
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y nodejs \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/code

# Install all dependencies and build production SvelteKit bundle
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG GIT_SHA
ARG BUILD_ID
ENV GIT_SHA=$GIT_SHA BUILD_ID=$BUILD_ID
RUN npm run build

# Prune dev dependencies for a smaller runtime image
RUN npm prune --omit=dev && npm cache clean --force

RUN chmod +x /app/code/start.sh

EXPOSE 3000

CMD ["/app/code/start.sh"]
