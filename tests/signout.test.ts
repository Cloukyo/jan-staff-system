// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { validAnswer } from "@/lib/kiosk/signout";

it("only accepts the three kiosk answers", () => {
  expect(["none","reported","outstanding"].every(validAnswer)).toBe(true);
  expect([null,undefined,"","other","toString"].some(validAnswer)).toBe(false);
});

it("records successful clock-outs once and restricts follow-up to managers", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
      create function public.current_staff_role() returns text language sql as $$select current_setting('test.role')$$;
      create table staff_profiles(id text primary key);
      insert into staff_profiles values ('test');
      create function public.perform_device_kiosk_attendance_action(text,text,text,text,text,uuid)
      returns jsonb language sql as $$
        select jsonb_build_object('ok',$3='valid' and $4='clock_out','eventId',$6,'recordedAt',now())
      $$;
    `);
    await db.exec(readFileSync("supabase/migrations/20261214121000_signout_checks.sql","utf8"));
    const id = "00000000-0000-4000-8000-000000000002";
    const check = async (answer:string,pin="valid",key=id) =>
      (await db.query<{ ok:boolean }>("select (checked_kiosk_clock_out('device','test',$1,'v',$2,$3)->>'ok')::boolean as ok",[pin,key,answer])).rows[0].ok;
    await db.exec("set role anon");
    expect(await check("unknown")).toBe(false);
    expect(await check("reported","invalid")).toBe(false);
    expect(await check("outstanding")).toBe(true);
    expect(await check("outstanding")).toBe(true);
    expect(await check("none")).toBe(false);
    expect(await check("none","valid",id.slice(0,-1)+"3")).toBe(true);
    expect(await check("reported","valid",id.slice(0,-1)+"4")).toBe(true);
    await expect(db.query("select * from signout_checks")).rejects.toThrow();
    await db.exec("reset role; set role authenticated; set test.role='staff'");
    const rows = async () => (await db.query("select answer,reviewed_at from signout_checks order by event_id")).rows;
    expect(await rows()).toHaveLength(0);
    const review = () => db.query("select review_signout_check($1)",[id]);
    await review();
    await db.exec("set test.role='manager'");
    expect(await rows()).toHaveLength(3);
    expect((await rows())[0]).toEqual({answer:"outstanding",reviewed_at:null});
    await review();
    expect((await rows())[0].reviewed_at).toBeTruthy();
  } finally { await db.close(); }
},30000);
