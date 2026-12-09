# HOWTO: Snap Cloud (Supabase backend for SPECS)

CLAD skill `specs-snap-cloud`. Sources: CLAD 1.2.0 skill + references, developers.snap.com Snap Cloud pages
(Getting Started, Realtime, Usage limits). "(unverified)" = not yet tested by us.

## What it is
Snap Cloud = a **hosted Supabase** run by Snap (cloud.snap.com): Postgres DB + Row Level Security, Auth (sign in
with the Snap account), Storage buckets, Edge Functions (Deno), Realtime (Broadcast / Postgres Changes / Presence).
The Lens uses a Lens Studio build of `supabase-js` from the **SupabaseClient** package. Standard supabase-js API.

## ⚠️ Access: gated alpha
- Docs: "Snap Cloud … is currently in **alpha**. **Apply for the alpha program**" (https://snap-ar.com/SnapCloudApplication).
  The account also needs finished email verification. The approval time is not documented.
- **Ask the organizers/mentors first.** There's a Snap Cloud quick-start on the schedule (Thu 15:30, CAPABILITIES.md),
  so they probably have hack access or a ready project. Don't plan your core loop on it until someone has created a project.
- Limits (free alpha tier): 2 projects, 50k MAU, 500 MB DB/project, 1 GB storage, **50 MB max file**,
  **200 peak realtime connections**, **250 KB max realtime msg**, 2 M realtime msgs/month, 500k edge invocations.

## Setup from Lens Studio (human path, ~15 min if access works)
1. Asset Library → install **SupabaseClient** (package) and **Supabase Plugin** (editor plugin). LS ≥ 5.15.
2. Window → Supabase (plugin) → log in → **Create a New Project** (name + DB password) and wait for it to initialize.
3. In the plugin, under the project: **Import Credentials**. This creates a `SupabaseProject` asset in Assets.
4. Script: `@input supabaseProject: SupabaseProject`, then drag the asset in.
5. In the Snap Cloud dashboard: create tables, **enable RLS + policies**, and for realtime-on-table enable
   "Broadcast changes on this table" (or add the table to the `supabase_realtime` publication).
6. Optional: SnapCloudExamples package (global leaderboard, realtime cursor, storage, media upload) with backend SQL.

## Agent path (CLI)
- `brew install supabase/tap/supabase` (not installed on this Mac; installing it is a human decision).
- `supabase --profile snap login` (browser login, once) → `supabase --profile snap projects list`.
- Credentials asset without LS UI: `<skill>/references/scripts/setup-credentials.sh --project-ref <ref>`
  writes `Assets/SnapCloud_<ref>.supabaseProject`.
- Schema = migrations: `supabase migration new scores` → edit SQL → `supabase db push --project-ref <ref>`.
- CLAD write-safety: the agent must name the target project and ask before the first remote write; destructive changes need individual confirmation.
- Never put the service-role key in a Lens. Privileged logic goes in an edge function or a `SECURITY DEFINER` RPC.

## Minimal client: auth + read/write + realtime
```ts
import { createClient, SupabaseClient } from "SupabaseClient.lspkg/supabase-snapcloud";

@component
export class Cloud extends BaseScriptComponent {
  @input supabaseProject: SupabaseProject;
  private client: SupabaseClient;
  private channel: any;

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.init());
    this.createEvent("OnDestroyEvent").bind(() => this.client?.removeAllChannels());
  }

  async init() {
    if (!this.supabaseProject) { print("Cloud: no SupabaseProject assigned"); return; }
    this.client = createClient(this.supabaseProject.url, this.supabaseProject.publicToken, {
      realtime: { heartbeatIntervalMs: 2500 }, // documented alpha workaround, set it BEFORE createClient
    });
    // Snap-account sign-in. The token is filled in at runtime. Retry: the OIDC token may not be ready at startup.
    for (let i = 0; i < 5; i++) {
      const { data, error } = await this.client.auth.signInWithIdToken({ provider: "snapchat", token: "" });
      if (!error) { print("signed in " + data.user.id); break; }
      print("sign-in retry: " + JSON.stringify(error)); await this.sleep(1000); // AuthRetryableFetchError
    }
    await this.submitScore(42);
    await this.top10();
    this.subscribe();
  }

  async submitScore(score: number) {
    const uid = (await this.client.auth.getUser()).data.user?.id;
    const { error } = await this.client.from("scores").insert({ user_id: uid, score });
    if (error) print("insert err " + JSON.stringify(error)); // 401/403/silent: not signed in or RLS policy missing
  }

  async top10() {
    const { data, error } = await this.client.from("scores")
      .select("user_id, score").order("score", { ascending: false }).limit(10);
    if (error) { print("select err " + JSON.stringify(error)); return; }
    print("top: " + JSON.stringify(data));
  }

  subscribe() {
    this.channel = this.client.channel("room-1")
      .on("broadcast", { event: "hit" }, (msg: any) => print("hit " + JSON.stringify(msg.payload)))
      .on("postgres_changes", { event: "*", schema: "public", table: "scores" },
          (p: any) => print("db change " + JSON.stringify(p.new)))
      .subscribe((status: string) => print("realtime " + status)); // SUBSCRIBED | CHANNEL_ERROR | TIMED_OUT | CLOSED
  }

  sendHit(x: number) {
    this.channel?.send({ type: "broadcast", event: "hit", payload: { x, t: Date.now() } });
  }

  private sleep(ms: number) {
    return new Promise<void>(r => { const e = this.createEvent("DelayedCallbackEvent"); e.bind(() => r()); e.reset(ms / 1000); });
  }
}
```

SQL for the leaderboard (migration or dashboard SQL editor):
```sql
create table public.scores (id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(), score int not null, created_at timestamptz default now());
alter table public.scores enable row level security;
create policy "read all"   on public.scores for select to authenticated using (true);
create policy "insert own" on public.scores for insert to authenticated with check (auth.uid() = user_id);
alter publication supabase_realtime add table public.scores;  -- only if you need postgres_changes
```

## Hack use cases (ranked by value/effort)
| Use case | How | Effort |
|---|---|---|
| Global leaderboard / high-score wall | `scores` table + top-10 select (or the SnapCloudExamples leaderboard) | 1–2 h |
| Phone/web "spectator" or controller | Realtime Broadcast channel shared by the Lens + a small web page (supabase-js) | 2–3 h |
| **Remote** multiplayer (2–4 players in different places) | **SnapCloudConnected** package (room code, per-player origin, synced transforms) or Broadcast | 3–5 h, medium-high risk |
| Persist across sessions (SyncKit can't) | table keyed by `auth.uid()` | 1 h |
| Upload a capture / AI image | Storage bucket + policy on `storage.objects`; path prefix = user id; ≤ 50 MB | 1–2 h |
| Server logic / secret API keys | Edge function (`Deno.env.get`), `supabase secrets set` | 1–2 h |

Rule of thumb: **colocated, same room → SyncKit. Remote or persistent → Snap Cloud.**
Broadcast suits poses/cursors (throttle to ~10–20 Hz, < 250 KB). Postgres Changes suits durable rows.

## Pitfalls
- **Sign in before any table/storage/function/realtime call.** Check `error` before `data`. Most 401/403/empty results = not signed in or a missing RLS policy.
- `postgres_changes` never fires → the table isn't in the `supabase_realtime` publication.
- Storage 401/403 → no policy on `storage.objects`. A public URL doesn't make a bucket public.
- `requireAsset` needs an **inline string literal** path, or the asset isn't bundled ("Cannot find asset").
- Release channels in `OnDestroyEvent` (`removeAllChannels`).
- Auth providers (e.g. Anonymous) are enabled in the dashboard. `supabase config push` doesn't work for Snap Cloud.
- No `projects pause` CLI command; pause from the dashboard.
- Permissions: `SupabaseModule` = Internet + Managed Backend descriptors. With Camera/Mic/Location → Transparent
  Permission prompt (publishable). Docs: user-sensitive data allowed with user consent "may change in future releases".

## Preview vs device
| | Preview | Device |
|---|---|---|
| createClient + table CRUD | expected to work (HTTP works in Preview, verified for fetch) (unverified for Supabase) | yes |
| `signInWithIdToken({provider:"snapchat"})` | depends on the LS login session (unverified). With no project assigned, the guard should print, not throw | yes, retry the first second |
| Realtime channels | expected (unverified). Heartbeat workaround required | yes |
| A web page + Lens on one channel | the best way to test "multiplayer" with one device | yes |

## Time / risk (2-day hack)
- Access approved + project created: **unknown. This is the main risk.** Resolve it on day 1 morning with the mentors.
- Leaderboard end-to-end: 1–2 h once you have access. Realtime broadcast between a Lens and a web page: 2–3 h.
- Fallback with no access: plain `InternetModule` fetch to any REST endpoint you control (`specs-internet`),
  or a `wss://` WebSocket server (`specs-websocket`, device-only, `ws://` needs Experimental).
