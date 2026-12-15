import { error } from "@sveltejs/kit";
import { attempt } from "#lib/server/actions.js";
import { integer, optionalDollars, requiredText } from "#lib/server/forms.js";
import {
  addToSession,
  cancelBooking,
  CoachError,
  excuseNoShow,
  markAttendance,
  maybe,
} from "#lib/server/coach.js";
import { formatCents } from "#lib/billing/money.js";
import type { Actions, PageServerLoad } from "./$types";

const LIVE = ["booked", "waitlisted", "attended", "no_show", "excused"];

export const load: PageServerLoad = async ({
  params,
  locals: { supabase },
}) => {
  const session = await supabase
    .from("sessions")
    .select(
      "id, starts_at, ends_at, capacity, location, price_cents, cancelled_at, cancel_reason, squad_id, squads(name)",
    )
    .eq("id", params.id)
    .maybeSingle();
  if (!session.data) error(404, "Session not found");

  const [bookings, members, squadMembers, coaches, coachRates] =
    await Promise.all([
      supabase
        .from("bookings")
        .select(
          "id, status, waitlist_position, excuse_reason, members(id, full_name)",
        )
        .eq("session_id", params.id)
        .order("created_at"),
      supabase
        .from("members")
        .select("id, full_name")
        .eq("active", true)
        .order("full_name"),
      session.data.squad_id
        ? supabase
            .from("squad_members")
            .select("member_id")
            .eq("squad_id", session.data.squad_id)
        : Promise.resolve({ data: [] as { member_id: string }[] }),
      supabase
        .from("session_coaches")
        .select(
          "member_id, minutes, hourly_rate_cents, pay_cents, members(full_name)",
        )
        .eq("session_id", params.id)
        .order("created_at"),
      supabase
        .from("member_pricing")
        .select("member_id, coaching_rate_cents")
        .not("coaching_rate_cents", "is", null),
    ]);

  const all = (bookings.data ?? []).map((b) => ({
    ...b,
    name: b.members?.full_name ?? "Unknown",
  }));
  const here = new Set(
    all.filter((b) => LIVE.includes(b.status)).map((b) => b.members?.id),
  );
  const squadIds = new Set((squadMembers.data ?? []).map((m) => m.member_id));
  const coachIds = new Set((coaches.data ?? []).map((c) => c.member_id));
  const rateOf = new Map(
    (coachRates.data ?? []).map((r) => [r.member_id, r.coaching_rate_cents]),
  );

  return {
    session: { ...session.data, squad: session.data.squads?.name ?? null },
    roster: all.filter((b) =>
      ["booked", "attended", "no_show", "excused"].includes(b.status),
    ),
    waitlist: all
      .filter((b) => b.status === "waitlisted")
      .sort((a, b) => (a.waitlist_position ?? 0) - (b.waitlist_position ?? 0)),
    cancelled: all.filter(
      (b) => b.status === "cancelled" || b.status === "late_cancelled",
    ),
    addable: (members.data ?? []).filter(
      (m) => !here.has(m.id) && !coachIds.has(m.id),
    ),
    squadToAdd: (members.data ?? []).filter(
      (m) => squadIds.has(m.id) && !here.has(m.id) && !coachIds.has(m.id),
    ),
    coaches: (coaches.data ?? []).map((c) => ({
      ...c,
      name: c.members?.full_name ?? "Unknown",
    })),
    // Anyone active can coach; people with a usual coaching rate come first, with it filled in.
    coachable: (members.data ?? [])
      .filter((m) => !here.has(m.id) && !coachIds.has(m.id))
      .map((m) => ({ ...m, rate_cents: rateOf.get(m.id) ?? null }))
      .sort(
        (a, b) =>
          Number(b.rate_cents !== null) - Number(a.rate_cents !== null) ||
          a.full_name.localeCompare(b.full_name),
      ),
  };
};

export const actions: Actions = {
  cancelSession: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const reason = String(
        (await request.formData()).get("reason") ?? "",
      ).trim();
      const r = maybe(
        await supabase.rpc("cancel_session", {
          p_session_id: params.id,
          ...(reason ? { p_reason: reason } : {}),
        }),
      ) as {
        refunded_people: number;
        refunded_cents: number;
        removed_people: number;
        coaches_reversed: number;
      };
      const parts = ["Session cancelled."];
      if (r.refunded_people)
        parts.push(
          `${r.refunded_people} refunded (${formatCents(r.refunded_cents)} in total).`,
        );
      if (r.coaches_reversed)
        parts.push(`Coaching pay reversed for ${r.coaches_reversed}.`);
      return { ok: parts.join(" ") };
    }),

  restore: ({ params, locals: { supabase } }) =>
    attempt(async () => {
      maybe(await supabase.rpc("restore_session", { p_session_id: params.id }));
      return {
        ok: "Session restored and open for bookings again. Add people back if they are still coming.",
      };
    }),

  spots: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const capacity = integer(
        await request.formData(),
        "capacity",
        "the number of spots",
        { min: 1, max: 200 },
      );
      const r = maybe(
        await supabase.rpc("set_session_capacity", {
          p_session_id: params.id,
          p_capacity: capacity,
        }),
      ) as { promoted: number };
      const moved = r.promoted
        ? ` ${r.promoted} ${r.promoted === 1 ? "person" : "people"} moved up off the waitlist and ${r.promoted === 1 ? "was" : "were"} charged.`
        : "";
      return { ok: `Now ${capacity} spots.${moved}` };
    }),

  price: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const price_cents = optionalDollars(
        await request.formData(),
        "price",
        "a price",
      );
      const r = await supabase
        .from("sessions")
        .update({ price_cents })
        .eq("id", params.id);
      if (r.error) throw new CoachError(r.error.message);
      return {
        ok:
          price_cents === null
            ? "This session now charges each player their own rate."
            : `This session now costs ${formatCents(price_cents)} for everyone. Existing bookings keep their price.`,
      };
    }),

  addCoach: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const form = await request.formData();
      const member = requiredText(form, "member_id", "who coached");
      const rate = optionalDollars(form, "rate", "an hourly rate");
      const pay = maybe(
        await supabase.rpc("add_session_coach", {
          p_session_id: params.id,
          p_member_id: member,
          ...(rate ? { p_hourly_rate_cents: rate } : {}),
        }),
      ) as number;
      return {
        ok: `Coach added. ${formatCents(pay)} credited to their balance.`,
      };
    }),

  removeCoach: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const member = requiredText(await request.formData(), "member_id");
      const back = maybe(
        await supabase.rpc("remove_session_coach", {
          p_session_id: params.id,
          p_member_id: member,
        }),
      ) as number;
      return {
        ok: `Coach removed. ${formatCents(back)} coaching pay reversed.`,
      };
    }),

  add: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const result = await addToSession(
        supabase,
        params.id,
        requiredText(await request.formData(), "member_id", "a member"),
      );
      return {
        ok:
          result === "booked"
            ? "Booked and charged."
            : "Session is full: added to the waitlist (not charged).",
      };
    }),

  addSquad: ({ request, params, locals: { supabase } }) =>
    attempt(async () => {
      const ids = (await request.formData()).getAll("member_id").map(String);
      let booked = 0;
      let waitlisted = 0;
      for (const id of ids) {
        if ((await addToSession(supabase, params.id, id)) === "booked")
          booked++;
        else waitlisted++;
      }
      return {
        ok: `Booked ${booked}${waitlisted ? `, ${waitlisted} on the waitlist` : ""}.`,
      };
    }),

  attended: ({ request, locals: { supabase } }) =>
    attempt(async () => {
      await markAttendance(
        supabase,
        requiredText(await request.formData(), "booking_id"),
        "attended",
      );
    }),

  noShow: ({ request, locals: { supabase } }) =>
    attempt(async () => {
      await markAttendance(
        supabase,
        requiredText(await request.formData(), "booking_id"),
        "no_show",
      );
    }),

  excuse: ({ request, locals: { supabase } }) =>
    attempt(async () => {
      const form = await request.formData();
      await excuseNoShow(
        supabase,
        requiredText(form, "booking_id"),
        requiredText(form, "reason", "a reason"),
      );
      return { ok: "No-show excused: charge waived." };
    }),

  cancel: ({ request, locals: { supabase } }) =>
    attempt(async () => {
      const result = await cancelBooking(
        supabase,
        requiredText(await request.formData(), "booking_id"),
      );
      const what =
        result.status === "cancelled"
          ? "Cancelled more than 24 hours ahead: not charged."
          : "Late cancellation (within 24 hours): still charged.";
      return {
        ok: result.promoted_member_id
          ? `${what} The next person on the waitlist got the spot.`
          : what,
      };
    }),
};
