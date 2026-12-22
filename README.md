## Live Demo & Judges' Test Account
- **Live URL:** https://tick-todo.onrender.com
- **Email:** `judge@example.com`
- **Password:** `judge@example.com`



# Tick: a to-do list with user accounts

## What was built
Email and password sign-up, log in and log out; lists (create, rename, delete with confirmation); items (add, edit, done/not done, delete); open-item counts; All/Open/Done filter; "Clear completed"; dark mode; labelled controls; automated tests in CI.

## Stack and hosting
- Node.js, Express, plain HTML/CSS/JavaScript (no build step)
- SQLite via libSQL: a local file in development, [Turso](https://turso.tech) in production
- Intended host: [Render](https://render.com) (`render.yaml` included)

## Run locally
Needs Node.js 20 or later. No database setup or environment variables.

    npm ci
    npm start        # http://localhost:3000
    npm test

## Deploy
1. Create a Turso database. Copy its `libsql://` URL and an auth token.
2. Push this repository to GitHub.
3. In Render choose New > Blueprint, select the repository, and enter `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.
4. Create the judges' account from your machine (tables are created automatically):

       DATABASE_URL=... DATABASE_AUTH_TOKEN=... SEED_PASSWORD='choose-one' npm run seed

   The login is `judge@example.com` (override with `SEED_EMAIL`).

## Environment variables
| Name | Purpose |
|---|---|
| `DATABASE_URL` | libSQL URL. Required in production. Defaults to `file:local.db` |
| `DATABASE_AUTH_TOKEN` | Turso token |
| `NODE_ENV` | `production` turns on secure cookies and the HTTPS redirect |
| `PORT` | Defaults to 3000 |

## Security
bcrypt password hashes; random session tokens stored hashed, in HttpOnly SameSite cookies that expire after 7 days; every query scoped to the signed-in user; parameterised SQL; CSRF header check; security headers; rate limit on sign-up and log in.

## Known issues
- No password reset or email verification.
- Editing and renaming use the browser's prompt dialog.
- Changes made on another device appear after a page refresh.
- The rate limit is kept in memory, so it resets on restart and is shared by users behind one IP address.
- Render's free tier sleeps when idle, so the first request can take about a minute.
