FROM node:22-alpine

WORKDIR /opt/doumark
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
RUN chmod +x src/index.js && ln -s /opt/doumark/src/index.js /bin/doumark
WORKDIR /
ENTRYPOINT ["/bin/doumark"]
