import { createSupabaseServerClient } from "@/lib/auth/supabase-server";
import { requireAccount } from "@/lib/auth/permissions";
import { answers, type SignoutAnswer } from "@/lib/kiosk/signout";
import { revalidatePath } from "next/cache";

async function reviewed(id: string) {
  "use server";
  await requireAccount(["manager"]);
  const db = await createSupabaseServerClient();
  const { error } = await db.rpc("review_signout_check", { check_id: id });
  if (error) throw new Error("Could not save follow-up. Refresh and try again.");
  revalidatePath("/attendance");
}

type Check = { event_id: string; recorded_at: string; answer: SignoutAnswer;
  reviewed_at: string | null; staff_profiles: { full_name: string } | null };
const time = (value: string) => new Date(value).toLocaleString("en-GB", {
  timeZone: "Europe/London", dateStyle: "short", timeStyle: "short",
});
export async function SignoutChecks() {
  const db = await createSupabaseServerClient();
  const fields = "event_id,recorded_at,answer,reviewed_at,staff_profiles(full_name)";
  const [open, recent] = await Promise.all([
    db.from("signout_checks").select(fields).eq("answer","outstanding").is("reviewed_at",null)
      .order("recorded_at").returns<Check[]>(),
    db.from("signout_checks").select(fields).order("recorded_at",{ ascending: false }).limit(50).returns<Check[]>(),
  ]);
  if (open.error || recent.error) return <p role="alert">Sign-out checks unavailable. Refresh and check with staff directly.</p>;
  return <section className="mb-4 rounded-xl border bg-white p-4">
    {open.data.length > 0 && <div role="alert" className="mb-3 rounded-lg bg-amber-100 p-3">
      <h2 className="font-bold">Outstanding accident reports · {open.data.length}</h2>
      <p>Speak to the practitioner and check the accident record and parent contact before closing.</p>
      {open.data.map(row => <form key={row.event_id} action={reviewed.bind(null,row.event_id)}
        className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
        <span>{row.staff_profiles?.full_name} · {time(row.recorded_at)}</span>
        <button className="min-h-11 rounded-lg bg-purple-900 px-3 font-bold text-white">Mark follow-up complete</button>
      </form>)}
    </div>}
    <details><summary className="cursor-pointer font-bold">Accident reporting at sign-out · latest 50 checks</summary>
      {!recent.data.length && <p>No sign-out checks recorded yet.</p>}
      {recent.data.map(row => <p key={row.event_id} className="border-t py-2">
        {time(row.recorded_at)} · {row.staff_profiles?.full_name} · {answers[row.answer]}
        {row.reviewed_at && " · Followed up " + time(row.reviewed_at)}
      </p>)}
    </details>
  </section>;
}
