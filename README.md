# Medical Center Management System

Node.js + PostgreSQL app for patients, dentistry/podiatry cases, appointments, finance, and edit locks.

## Run

```bash
npm run setup
npm start
```

Open http://localhost:3000

## Logins

Password for all: `DemoPass123!`

| Username | Role |
|---|---|
| receptionist | Reception |
| dr.brown | Dentist |
| dr.wilson | Podiatrist |
| finance | Finance |
| sysadmin | Admin |

## John Smith (PAT-0001)

Budget 500, estimate 340, actual 300, paid 250, outstanding 50.  
Payouts 108 and 72 at 60%.

## Useful commands

```bash
npm test
npm run db:reset
```

## Folders

- `db/schema.sql`, `db/seed.sql`
- `src/` API
- `public/` UI
- `tests/`
- `docs/` guide, test notes, design diagrams
