# SIMITA Frontend

Vue 3 frontend for SIMITA, built with Vite and Pinia. Shared types and
utilities are included in `packages/shared`.

## Requirements

- Node.js 20 or newer

## Setup

```sh
npm install
```

## Run

```sh
npm run dev
```

The development server listens on port `5173` and proxies API, file, and
Socket.IO requests to `http://127.0.0.1:3001`. To create a production build:

```sh
npm run build
```

The API is maintained separately in the
[simitrsudundata-be repository](https://github.com/itrsudundata-ops/simitrsudundata-be).
