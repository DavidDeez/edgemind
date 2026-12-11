FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

EXPOSE 3000
CMD ["npx", "serve", "out", "-l", "3000"]
