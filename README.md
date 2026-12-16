# ParkFlow

ParkFlow is a parking operations application with a React/Vite frontend and an
Express/MySQL backend. The frontend source is in `frontend/`; backend source,
database schema, tests and API documentation are in
`wivine-iratuzi-backend/`.

## Quick start

Requirements: Node.js 22 or newer, npm and MySQL.

1. Configure and start the backend (see
   [backend setup](./wivine-iratuzi-backend/README.md)):

   ```powershell
   cd wivine-iratuzi-backend
   npm ci
   Copy-Item .env.example .env
   npm start
   ```

2. In a second terminal, start the frontend:

   ```powershell
   cd frontend
   npm ci
   npm run dev
   ```

3. Open the Vite URL (normally `http://localhost:5173`). The seeded development
   login is `aline@parkflow.rw` / `parkflow123`.

Payments in this project are simulated only. No real payment provider or
credentials are used.

See the [Railway deployment guide](./wivine-iratuzi-backend/README.md#deploy-to-railway)
for the frontend, API and MySQL service configuration.
