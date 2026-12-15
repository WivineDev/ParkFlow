# ParkFlow Frontend

React + Vite parking management frontend using HTML5, CSS3 and JavaScript.

## Run
- Install Node.js LTS
- Run `npm install`
- Run `npm run dev`
- Build with `npm run build`

Demo only: sign in with any non-empty email and password. Choose Owner, Manager, Attendant or Cashier. Data is simulated and saved in LocalStorage. No backend, database or real payment integration is included.

## Demo data

Use these credentials to start with the frontend demo:

| Field | Value |
| --- | --- |
| Email | `aline@parkflow.rw` |
| Password | `parkflow123` |
| Demo role | `Manager` |

The initial workspace is for **Kigali City Tower** and contains 16 parking spaces in Zone A.

### Active vehicles

| Plate number | Vehicle type | Slot | Ticket |
| --- | --- | --- | --- |
| RAC 808 D | Car | A01 | PF-24001 |
| RAH 214 E | Motorbike | A03 | PF-24002 |
| RAG 901 D | Car | A05 | PF-24003 |
| RAJ 620 A | Truck | A08 | PF-24004 |
| RAE 456 B | Car | A10 | PF-24005 |
| RAK 074 B | Car | A12 | PF-24006 |
| RAD 518 C | Motorbike | A14 | PF-24007 |
| RAB 123 C | Car | A16 | PF-24008 |

### Demo slot status

- **Occupied:** A01, A03, A05, A08, A10, A12, A14, A16
- **Reserved:** A06, A13
- **Available:** A02, A04, A07, A09, A11, A15

Vehicle registrations, exits, reservations and activity updates are stored in the browser's LocalStorage.
