# Badminton Coach Tracker

Bookings, attendance and what each trainee owes. See `CLAUDE.md` for the rules and build order.

Stack: SvelteKit 3 (Svelte 5, TypeScript), Supabase (Postgres, Auth, RLS), Tailwind CSS, Vitest.

## Setup

1. Install Node.js 22+.
2. `npm install`
3. Copy `.env.example` to `.env` and fill in the Supabase URL and publishable key.
4. `npm run dev` and open http://localhost:5173

## Database

All schema changes are migrations in `supabase/migrations`. Never change the schema only in the dashboard.

**Hosted project (no Docker needed):**

```sh
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

In the dashboard, set Authentication > URL Configuration: Site URL to your app's URL, and add
`<app-url>/auth/confirm` to the redirect URLs. If email confirmation is on, set the "Confirm signup"
email template link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`.

**Local stack (needs Docker Desktop):** `npx supabase start`, then `npx supabase db reset` to re-apply migrations.

### Making the coach account

Everyone who signs up is a `member`. To make the coach, sign up in the app with the coach's email, then run
this once in the Supabase SQL editor:

```sql
update public.profiles set role = 'coach' where email = 'coach@example.com';
```

## Tests

```sh
npm test
```

- `src/**/*.spec.ts`: app unit tests.
- `supabase/tests/*.test.ts`: runs the real migrations in an in-memory Postgres (PGlite) with a stand-in for
  Supabase's `auth` schema, and checks constraints and RLS (for example, a member cannot read another
  member's ledger), plus the booking/cancel functions. Needs no Docker or network.
- `supabase/tests/concurrency.test.ts`: starts a throwaway real Postgres 17 (`embedded-postgres`) and fires
  bookings and cancellations at the same moment from separate connections, to prove two people can never
  both get the last spot.

## Deploy (Netlify)

Live at https://bad-tracker.netlify.app. The app is built for Netlify with `@sveltejs/adapter-netlify`; build settings are in `netlify.toml`.
Every push to `main` on GitHub redeploys automatically once the site is connected.

1. On netlify.com: **Add new project > Import an existing project > GitHub**, and pick this repository.
   Netlify reads the build command and folder from `netlify.toml`.
2. Before the first deploy, add two environment variables (Site configuration > Environment variables),
   with the same values as your local `.env`:
   - `PUBLIC_SUPABASE_URL`
   - `PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. In Supabase: **Authentication > URL Configuration**
   - Site URL: the Netlify address, e.g. `https://your-site.netlify.app`
   - Redirect URLs: add `https://your-site.netlify.app/auth/confirm` (keep the localhost ones for development)
