# Badminton Coach Tracker

A responsive web app for my badminton coach and his club. It tracks session bookings and attendance, and works out exactly what each trainee owes. This is a rebuild from scratch: the previous version was lost, so the rules below are written from memory and are the source of truth.

**Main user: the coach.** In practice this is mostly the coach's own tracker. Players can sign up and use it, but most input (adding people to sessions, marking attendance, recording payments) comes from the coach. Design and build the coach side first and make it fast to use on a phone.

## Stack

- SvelteKit (Svelte 5, TypeScript)
- Supabase: Postgres, Auth, Row Level Security
- Tailwind CSS for styling
- Vitest for unit tests
- All database changes go through Supabase migrations committed to the repo (`supabase/migrations`), never only through the dashboard

## Users and roles

- **Coach (admin):** manages members, squads, sessions, attendance, payments and credits for everyone. Does most of the work in the app.
- **Member (trainee):** can sign up on the website, book sessions, join waitlists, and see their own balance and history. Can only ever see their own data.
- **Members without accounts:** many players will never log in. The coach must be able to create a member record with no login, and do everything on their behalf. If that player signs up later, the coach links their account to the existing member record so their history is kept.

## Core features

### Coach (priority)
- Add, edit and deactivate members (with or without a login)
- Link a new sign-up to an existing member record
- Create and manage squads and their members
- Set up recurring weekly sessions (generate individual sessions from a series)
- Add members to sessions on their behalf
- Mark attendance after a session, quickly, from a phone
- Mark a no-show, or excuse one with a reason
- Record payments, including partial and lump-sum payments, with method (cash or bank transfer)
- Post credits with a note, recording who made them
- Dashboard showing who owes what at a glance, so he only follows up people who haven't paid
- Confirmation when a payment is recorded

### Members (secondary, keep simple)
- Sign up on the website
- Book a session
- Join an automatic waitlist when a session is full, and get promoted automatically when a spot opens
- Cancel a booking
- See live balance and a full history of charges, payments and credits

### Deliberately NOT included
- No automatic reminder messages to trainees. The coach rejected this: too many reminders and people stop reading them. He prefers to ask people himself.

## Pricing rules

Trainees pay different amounts, so pricing is per member, not global.

1. **Per-member rate.** Each member has their own session rate.
   - **Session price overrides it.** A session can have one price for everyone (`sessions.price_cents`, e.g. Friday night $50 whatever your usual rate). Null means each player pays their own rate. A weekly series can carry a price that its sessions copy; changing a series price updates its upcoming sessions. Like rates, the price is locked into the charge at booking, so changing it never affects existing bookings. The 4-for-5 deal still makes a Saturday free.
2. **Coaching deductions.** Some trainees also coach for him. Their coaching pay is posted as a credit against what they owe.
   - Each coach has a usual hourly coaching rate (`member_pricing.coaching_rate_cents`, null if they don't coach). The rate can be changed for an individual session when they're added as its coach.
   - Pay is always the full session length × the hourly rate, rounded to the cent. A session can have several coaches, each paid their own rate.
   - The credit is posted as soon as they're added as a coach (everyone settles up at the end of the week), and recorded in `session_coaches`. Removing them reverses it with an adjustment. Changing their usual rate later never changes past pay.
   - A person can't coach and play in the same session (enforced in the database both ways).
3. **4-for-5 weekly deal.** Some long-time students are on a deal: if they attend all 4 weekday sessions in a week, that week's Saturday session is free. This is a per-member setting, off by default. The Saturday is only free if all 4 weekday sessions that week were actually attended.
4. **No standing discounts.** There are no percentage or per-session discounts. A member who pays less simply has a lower rate. One-off reductions are credits with a note: for example, if a trainee buys food for the coach (say $16.67), that amount is credited to the buyer's balance.
5. **Time zone.** The club is in Melbourne/Sydney time (`Australia/Melbourne`). Session days and weeks (Monday to Sunday) are worked out in that zone, not UTC.
6. **Payment methods.** Payments can be cash or bank transfer. Cash often arrives late or as a lump sum covering several sessions, so payments are never tied to a single session. They just go into the ledger.

## Cancellations, no-shows and the waitlist

- **Cancelling more than 24 hours before the session:** not charged. The original charge is reversed with an adjustment entry (never deleted).
- **Cancelling within 24 hours of the session:** charged in full. The charge stays.
- **No-show:** charged in full. The charge stays.
- **Excused no-show:** the coach can excuse a no-show with a reason, which waives the charge via an adjustment entry. Excusing is always the coach's decision.
- **Waitlist:** a waitlisted member is not charged. They are only charged when they are promoted into a spot, and the charge is created at that moment at their current rate.
- **Coach cancels a session** (e.g. not running that week): the session is kept and marked cancelled (so re-creating weekly sessions never brings it back). In one locked step everyone with a charge on it is refunded in full with an adjustment (the 24-hour rule doesn't apply, late cancellations included), everyone comes off it including the waitlist, and coaching pay for it is reversed. Nobody can be booked onto a cancelled session (database trigger). Restoring reopens it but doesn't re-add anyone.
- **Deleting:** only a cancelled session can be deleted. Because money records point at it, deleting hides it everywhere (`sessions.deleted_at`) and keeps the row; balances are unaffected and re-creating weekly sessions never brings it back. Deleting a weekly session removes it and its never-booked sessions; sessions with booking history stay (unlinked). It's refused while an upcoming session of it still has people on it.
- **Changing spots:** the coach can change a session's spots (or a weekly session's, which updates its upcoming sessions). More spots moves people up off the waitlist in order, charging them then, in the same locked transaction as booking. Fewer spots is allowed only down to the number already booked; nobody booked is removed.

## Money and ledger design

- **All money is stored as integer cents.** Convert to dollars only for display. Never use floats for money.
- **One ledger is the single source of truth.** Table `ledger_entries` with a `type` column and a consistent sign rule: charges positive, payments, credits and reversals negative. A member's balance is the sum of their entries. Do not store a separate balance column that can drift.
- **Charges are locked in when a spot is confirmed** (booking, or promotion off the waitlist). Changing a member's rate later must never change past charges.
- **The 4-for-5 deal** is applied once the week's attendance is known: when the 4th weekday session is marked attended, post a credit equal to that week's Saturday charge (or skip the Saturday charge if it hasn't been created yet). Make this idempotent so it can never be applied twice for the same week.
- Every ledger entry records `created_by`, `created_at` and an optional `note`.
- Corrections are new entries (adjustments), never edits or deletes of old ones.
- **Unpaid sessions** (shown on a member's page) are worked out, not stored: payments and credits pay off the oldest sessions first (by session date), and whatever is left is unpaid. The unpaid amounts always add up to exactly the balance owed (`src/lib/billing/unpaid.ts`).

## Suggested schema (starting point)

- `members` (id, user_id nullable → auth.users, full_name, phone, active, created_at)
- `profiles` (user_id = auth user id, role: 'member' | 'coach')
- `member_pricing` (member_id, rate_cents, weekly_deal boolean)
- `squads` (id, name)
- `squad_members` (squad_id, member_id)
- `session_series` (id, squad_id, weekday, start_time, end_time, capacity, location, active)
- `sessions` (id, series_id nullable, squad_id, starts_at, ends_at, capacity)
- `bookings` (id, session_id, member_id, status: 'booked' | 'waitlisted' | 'cancelled' | 'late_cancelled' | 'attended' | 'no_show' | 'excused', waitlist_position, excuse_reason, cancelled_at, created_by, created_at)
- `ledger_entries` (id, member_id, booking_id nullable, type: 'charge' | 'payment' | 'credit' | 'adjustment', amount_cents, payment_method nullable: 'cash' | 'transfer', note, created_by, created_at)
- `weekly_deal_applied` (member_id, week_start, primary key on both) to stop the deal being applied twice

## Problems the old version hit (solve these from the start)

1. **Two people booking the last spot at once.** Booking must happen in one Postgres function (called via Supabase RPC) inside a transaction that locks the session row (`SELECT ... FOR UPDATE`), counts current bookings, then either books or waitlists. Never check capacity in the client. Waitlist promotion on cancel happens in the same kind of locked transaction.
2. **Members seeing other people's debts.** Enable RLS on every table. A logged-in member can only read rows for the member record linked to their own `user_id`. Only the coach role can read everything and write attendance, payments, credits and adjustments. Test this by logging in as a fake member and trying to read someone else's balance.
3. **Balances drifting by a cent.** Integer cents everywhere (see above).

## Testing

- Pricing and charging logic lives in pure TypeScript functions so it can be unit tested with Vitest.
- Write tests for each rule before building the UI:
  - standard member, one session
  - members on different rates are charged their own rate
  - food bought for the coach is credited to the buyer
  - weekly deal: attends Mon to Thu (all 4 weekday sessions) → Saturday free
  - weekly deal: attends only 3 weekday sessions → Saturday charged
  - weekly deal: attendance marked twice / edited → deal still applied only once
  - member without the deal attends all 5 → all 5 charged
  - trainee who also coaches: coaching credit offsets charges
  - lump-sum cash payment covering several sessions
  - partial payment leaving a remaining balance
  - cancel 48 hours before → charge reversed
  - cancel 2 hours before → still charged
  - no-show → charged; excused no-show → charge waived
  - waitlisted, never promoted → never charged
  - waitlisted, then promoted → charged once at promotion
  - rate changed after bookings were made → old charges unchanged
- RLS test: a member cannot read another member's ledger.
- Concurrency test: two simultaneous bookings for the last spot result in one booked, one waitlisted.

## Build order

1. Supabase project, migrations for the schema, RLS policies, auth (email login, coach role)
2. Pricing and charging functions with their tests
3. Coach screens: members, squads, recurring sessions, adding people to sessions, attendance, payments, credits, who-owes dashboard
4. Booking RPC with locking, waitlist and promotion on cancel
5. Member screens: sign up, link to existing record, book, waitlist, balance and history
6. Mobile check: the coach uses this on his phone at the hall, so large text, big tap targets, good contrast, and never colour alone to show "owes money" (show the amount too)
7. Deploy

## Later

- Per-member fitness log with coach assessments and test results

## Working rules for Claude Code

- Commit to git often and push to GitHub, so the project is never lost again.
- Keep secrets in `.env`, never commit them.
- Ask before changing the ledger design or any pricing rule.
