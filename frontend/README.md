# ParkFlow frontend

React + Vite parking management application. The app uses the Express API in
`../wivine-iratuzi-backend`; parking records are stored in MySQL, not browser storage.

## Run

Start the backend first by following `../wivine-iratuzi-backend/README.md`, then:

```powershell
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` requests to `http://localhost:4000`. To use another API URL,
set `VITE_API_URL` in a frontend `.env` file.

## Seeded demo account

The backend seeds the following account on first startup:

| Field | Value |
| --- | --- |
| Email | `aline@parkflow.rw` |
| Password | `parkflow123` |
| Role | `Manager` |

Replace this account and the default development secrets before deploying.
