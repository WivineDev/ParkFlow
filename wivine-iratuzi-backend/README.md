# ParkFlow backend

Node.js 22+, Express and MySQL API for the ParkFlow frontend. MySQL/InnoDB
provides relational storage, transactions and database-enforced constraints.
The database is named `parkflow`.

## Setup

From this directory:

```powershell
npm ci
Copy-Item .env.example .env
```

Set `JWT_SECRET` in `.env` to a unique random value of at least 24 characters.
Configure `DB_HOST`, `DB_PORT`, `DB_USER` and `DB_PASSWORD` for your MySQL
server. On first startup, the MySQL account must be allowed to create the
database. Do not commit `.env`. The backend creates the database, schema and
sample records automatically; then start the server:

```powershell
npm start
```

## Deploy to Railway

The repository is a monorepo; deploy its three services separately:

1. Create a Railway project and add a MySQL service.
2. Add a GitHub service for this repository named `Backend`, with root
   directory `/wivine-iratuzi-backend`, build command `npm ci`, and start
   command `npm start`.
3. Add a second GitHub service named `Frontend`, with root directory
   `/frontend`, build command `npm run build`, and start command `npm start`.
4. Generate a public domain for both the backend and frontend.
5. In `Backend` variables, set:

   ```text
   DB_HOST=${{MySQL.MYSQLHOST}}
   DB_PORT=${{MySQL.MYSQLPORT}}
   DB_USER=${{MySQL.MYSQLUSER}}
   DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
   DB_NAME=parkflow
   DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true
   FRONTEND_ORIGIN=https://${{Frontend.RAILWAY_PUBLIC_DOMAIN}}
   JWT_SECRET=<generate a unique random value of at least 32 bytes>
   NODE_ENV=production
   SEED_DEMO_DATA=true
   ```

   The Railway setting above is for the private MySQL connection when the
   server uses `caching_sha2_password` without TLS. It permits RSA public-key
   retrieval over that trusted internal network; leave it disabled for other
   database connections unless their network is trusted.

6. In `Frontend` variables, set
   `VITE_API_URL=https://${{Backend.RAILWAY_PUBLIC_DOMAIN}}/api`.
   Vite embeds this value during the frontend build, so redeploy `Frontend`
   after changing it.
7. Deploy the services and verify
   `https://<backend-domain>/api/health`, then open the frontend domain.

Keep all database passwords and the JWT secret in Railway variables only. The
seeded accounts are demo credentials; use fake data only and disable/remove
them before using real customer information. Railway may charge for running
services; check its current plan and usage before deploying.

The API listens on `http://localhost:4000`; `GET /api/health` checks both the
server and database. Set `PORT`, `DB_NAME`, `DB_CONNECTION_LIMIT`,
`FRONTEND_ORIGIN`, `JWT_EXPIRES_IN` and `SEED_DEMO_DATA` in `.env` to configure
the service. Set `SEED_DEMO_DATA=false` to create only the database and schema.

### Development account

| Email | Password | Role |
| --- | --- | --- |
| `aline@parkflow.rw` | `parkflow123` | Manager |
| `owner@parkflow.rw` | `parkflow123` | Owner |

This account and its credentials are for local assessment/demo use only.
Change/remove them before deployment; never use the seeded password in
production. An Owner or Manager can create facility staff via `POST /api/auth/users`.

## Import the SQL file manually

[`db/schema.sql`](./db/schema.sql) is a complete, idempotent MySQL script. It
creates and selects the `parkflow` database, then creates all tables, indexes,
constraints and sample facility, accounts, slots, vehicles and active sessions.
From this directory, import it with the MySQL command-line client:

```powershell
mysql -u root -p -e "source db/schema.sql"
```

The same file can be opened and executed in MySQL Workbench. Set
`SEED_DEMO_DATA=false` in the backend `.env` to skip sample inserts on startup;
the SQL file itself includes them for manual setup.

## Features

- Password hashing, signed expiring JWTs, authentication middleware and
  Owner/Manager/Attendant/Cashier role checks.
- Facility-scoped records, parameter validation, foreign keys, unique active
  vehicle/slot constraints, indexes and MySQL transactions.
- Vehicle entry, unique ticket generation, active session search and checkout.
- Backend pricing; cash and simulated Mobile Money payments with receipt
  references. Successful payment, session completion and slot release are one
  transaction. No real payment is initiated.
- Facility/slot listing, reservations, dashboard metrics, date-filtered reports
  and auditable login, entry, checkout and reservation operations.
- Staff account CRUD, with delete implemented as deactivation so related
  records and audit history remain intact.
- Helmet security headers, restricted CORS, JSON request size limit,
  authentication rate limit, centralized errors and a health endpoint.

## API

All endpoints are prefixed with `/api`. Except for `/health` and `/auth/login`,
send `Authorization: Bearer <token>`. Request and response shapes are described
in [docs/openapi.yaml](./docs/openapi.yaml).

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | API/database health |
| POST | `/auth/login` | Sign in |
| GET | `/auth/me` | Current account |
| GET, POST | `/users` | List/create staff accounts |
| PUT, PATCH, DELETE | `/users/:id` | Update or deactivate/reactivate staff accounts |
| GET | `/facilities`, `/slots` | Facilities and space availability |
| GET, POST | `/sessions` | Search sessions / register vehicle entry |
| POST | `/sessions/:id/checkout` | Simulated payment and checkout |
| GET | `/dashboard`, `/reports` | Summary and date-range data |
| GET | `/payments`, `/audit-logs` | Payment receipts and audit trail |
| GET, POST | `/reservations` | List/create reservations |
| DELETE | `/reservations/:id` | Cancel reservation |

## Tests

```powershell
npm test
```

The SQL schema assertion runs without a database. To run API integration tests,
configure a MySQL test server and set `MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`,
`MYSQL_TEST_USER` and `MYSQL_TEST_PASSWORD`. The test suite creates/uses a
separate `MYSQL_TEST_DATABASE` (default `parkflow_test`), so the test account
must be allowed to create databases. Integration tests cover authentication,
authorization, facility boundaries, duplicate entry, slot occupancy and atomic
checkout/payment.
