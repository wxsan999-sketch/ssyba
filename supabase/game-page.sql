-- =====================================================================
-- game-page.sql — ข้อมูลของหน้าเล่นเกม (play.html)
--
-- วิธีใช้: Supabase Dashboard → SQL Editor → New query
--          → คัดลอกไฟล์นี้ทั้งหมดไปวาง → กด Run   (รันหลัง schema.sql / กด Run ซ้ำได้ ไม่พัง)
--
-- สร้าง 3 ตาราง:
--   game_comments   ความคิดเห็นใต้เกม ตอบกลับกันได้ (ตอบได้ 1 ชั้น เหมือนคอมเมนต์ YouTube)
--   game_play_time  เวลาเล่นรวมของผู้ใช้แต่ละคนในแต่ละเกม (วินาที)
--   game_scores     คะแนนดีที่สุดของผู้ใช้แต่ละคน (เฉพาะเกมที่มีคะแนน)
--
-- และฟังก์ชัน 2 ตัวที่หน้าเว็บเรียกใช้ (ห้ามเขียนตารางเวลาเล่น/คะแนนตรง ๆ เพื่อกันโกง):
--   add_play_time(game_id, seconds)  บวกเวลาเล่นเพิ่ม (บวกได้ไม่เกินเวลาจริงที่ผ่านไป)
--   submit_score(game_id, score)     ส่งคะแนน เก็บไว้เฉพาะคะแนนที่ดีที่สุด
--
-- คะแนนของ Sea Farm ใช้ตาราง sea_farm_scores ของเกมเอง (ดู sea-farm.sql) ไม่ได้ใช้ game_scores
-- =====================================================================

begin;


-- ---------- 0) บอกว่าเกมไหนมีคะแนน ----------
-- score_order: 'high' = คะแนนมากยิ่งดี, 'low' = คะแนนน้อยยิ่งดี, ว่าง (null) = เกมนี้ไม่มีคะแนน
-- max_score:   คะแนนสูงสุดที่เป็นไปได้ (ส่งมาเกินนี้ = ไม่รับ)

alter table public.games add column if not exists score_order text check (score_order in ('high', 'low'));
alter table public.games add column if not exists max_score bigint check (max_score > 0);

-- ให้ทุกเกมมีแถวในตาราง games (add_play_time รับเฉพาะเกมที่มีในตารางนี้)
insert into public.games (id, title) values
  (1, 'Submarine vs Fish'),
  (2, 'Fishaviour'),
  (3, 'Sea Farm'),
  (4, 'Abyssal Garden'),
  (5, 'FEED-FISH')
on conflict (id) do nothing;

insert into public.games (id, title, score_order, max_score) values
  (2, 'Fishaviour', 'low',  1000),       -- นับปลาที่โดนจับใน 60 วินาที ยิ่งน้อยยิ่งดี
  (5, 'FEED-FISH',  'high', 100000000)   -- แต้มยิ่งมากยิ่งดี
on conflict (id) do update set score_order = excluded.score_order, max_score = excluded.max_score;


-- ---------- 1) ตาราง game_comments (ความคิดเห็น) ----------

create table if not exists public.game_comments (
  id         bigint      generated always as identity primary key,                  -- เลขที่ความคิดเห็น (ฐานข้อมูลนับให้เอง)
  game_id    integer     not null,                                                  -- อยู่ใต้เกมไหน
  user_id    uuid        not null references public.profiles (id) on delete cascade, -- ใครเขียน (ลบบัญชี = ลบความคิดเห็นด้วย)
  parent_id  bigint      references public.game_comments (id) on delete cascade,    -- ตอบกลับความคิดเห็นไหน (ว่าง = ความคิดเห็นหลัก)
  body       text        not null check (char_length(body) <= 500 and body ~ '[^[:space:]]'), -- ข้อความ 1–500 ตัว ห้ามว่าง
  created_at timestamptz not null default now()                                     -- เขียนเมื่อไร
);

create index if not exists game_comments_game_idx on public.game_comments (game_id, created_at);
create index if not exists game_comments_parent_idx on public.game_comments (parent_id);

alter table public.game_comments enable row level security;

-- ทุกคนอ่านความคิดเห็นได้ (ไม่ต้องล็อกอิน)
drop policy if exists "game_comments_select_all" on public.game_comments;
create policy "game_comments_select_all" on public.game_comments
  for select to anon, authenticated using (true);

-- เขียนได้เฉพาะในชื่อตัวเอง และถ้าเป็นการตอบกลับ ต้องตอบ "ความคิดเห็นหลัก" ของเกมเดียวกันเท่านั้น
drop policy if exists "game_comments_insert_own" on public.game_comments;
create policy "game_comments_insert_own" on public.game_comments
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      parent_id is null
      or exists (
        select 1 from public.game_comments parent
        where parent.id = game_comments.parent_id
          and parent.game_id = game_comments.game_id
          and parent.parent_id is null
      )
    )
  );

-- ลบได้เฉพาะของตัวเอง (ลบความคิดเห็นหลัก → การตอบกลับใต้มันหายไปด้วย)
drop policy if exists "game_comments_delete_own" on public.game_comments;
create policy "game_comments_delete_own" on public.game_comments
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.game_comments from anon, authenticated;
grant select on public.game_comments to anon, authenticated;
grant insert (game_id, user_id, parent_id, body) on public.game_comments to authenticated;
grant delete on public.game_comments to authenticated;


-- ---------- 2) ตาราง game_play_time (เวลาเล่น) ----------

create table if not exists public.game_play_time (
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  game_id    integer     not null,
  seconds    bigint      not null default 0 check (seconds >= 0),   -- เวลาเล่นรวม (วินาที)
  updated_at timestamptz not null default now(),                    -- บันทึกครั้งล่าสุดเมื่อไร
  primary key (user_id, game_id)                                    -- 1 คน 1 เกม = 1 แถว
);

alter table public.game_play_time enable row level security;

-- ทุกคนดูได้ (ไว้ทำกระดานอันดับ) แต่เขียนตรง ๆ ไม่ได้ ต้องผ่านฟังก์ชัน add_play_time
drop policy if exists "game_play_time_select_all" on public.game_play_time;
create policy "game_play_time_select_all" on public.game_play_time
  for select to anon, authenticated using (true);

revoke all on public.game_play_time from anon, authenticated;
grant select on public.game_play_time to anon, authenticated;

-- บวกเวลาเล่นเพิ่ม p_seconds วินาที → คืนค่าเวลาเล่นรวมล่าสุด
-- กันโกง: ครั้งหนึ่งส่งได้ 1–300 วินาที และบวกได้ไม่เกินเวลาจริงที่ผ่านไปตั้งแต่บันทึกครั้งก่อน
create or replace function public.add_play_time(p_game_id integer, p_seconds integer)
returns bigint
language plpgsql
security definer set search_path = ''   -- ทำงานด้วยสิทธิ์เจ้าของฐานข้อมูล จึงเขียนตารางได้ แม้ผู้ใช้เขียนตรง ๆ ไม่ได้
as $$
declare
  player uuid := (select auth.uid());
  total bigint;
begin
  if player is null then
    raise exception 'Sign in to record play time' using errcode = '42501';
  end if;
  if p_seconds is null or p_seconds < 1 or p_seconds > 300
     or not exists (select 1 from public.games where id = p_game_id) then
    raise exception 'Invalid play time' using errcode = '22023';
  end if;

  insert into public.game_play_time as t (user_id, game_id, seconds)
    values (player, p_game_id, least(p_seconds, 120))            -- ครั้งแรก รับไม่เกิน 2 นาที
  on conflict (user_id, game_id) do update set
    seconds = t.seconds + least(
      p_seconds,
      ceil(extract(epoch from now() - t.updated_at))::bigint + 2  -- ไม่เกินเวลาที่ผ่านไปจริง (+2 วินาทีเผื่อเน็ตช้า)
    ),
    updated_at = now()
  returning seconds into total;

  return total;
end;
$$;

revoke all on function public.add_play_time(integer, integer) from public, anon;
grant execute on function public.add_play_time(integer, integer) to authenticated;


-- ---------- 3) ตาราง game_scores (คะแนนดีที่สุด) ----------

create table if not exists public.game_scores (
  user_id    uuid        not null references public.profiles (id) on delete cascade,
  game_id    integer     not null,
  best_score bigint      not null check (best_score >= 0),   -- คะแนนที่ดีที่สุด
  updated_at timestamptz not null default now(),             -- ทำคะแนนนี้ได้เมื่อไร (คะแนนเท่ากัน ใครทำก่อนได้อันดับดีกว่า)
  primary key (user_id, game_id)
);

alter table public.game_scores enable row level security;

drop policy if exists "game_scores_select_all" on public.game_scores;
create policy "game_scores_select_all" on public.game_scores
  for select to anon, authenticated using (true);

revoke all on public.game_scores from anon, authenticated;
grant select on public.game_scores to anon, authenticated;

-- ส่งคะแนน 1 รอบ → เก็บไว้เฉพาะคะแนนที่ดีกว่าเดิม → คืนค่าคะแนนดีที่สุดของผู้ใช้
create or replace function public.submit_score(p_game_id integer, p_score bigint)
returns bigint
language plpgsql
security definer set search_path = ''
as $$
declare
  player uuid := (select auth.uid());
  rule_order text;
  rule_max bigint;
  best bigint;
begin
  if player is null then
    raise exception 'Sign in to submit a score' using errcode = '42501';
  end if;

  select score_order, max_score into rule_order, rule_max from public.games where id = p_game_id;
  if rule_order is null then
    raise exception 'This game has no score' using errcode = '22023';
  end if;
  if p_score is null or p_score < 0 or p_score > coalesce(rule_max, 9007199254740991) then
    raise exception 'Invalid score' using errcode = '22023';
  end if;

  insert into public.game_scores as s (user_id, game_id, best_score)
    values (player, p_game_id, p_score)
  on conflict (user_id, game_id) do update set
    best_score = case when rule_order = 'low'
                      then least(s.best_score, excluded.best_score)
                      else greatest(s.best_score, excluded.best_score) end,
    updated_at = case when (rule_order = 'low' and excluded.best_score < s.best_score)
                        or (rule_order = 'high' and excluded.best_score > s.best_score)
                      then now() else s.updated_at end
  returning best_score into best;

  return best;
end;
$$;

revoke all on function public.submit_score(integer, bigint) from public, anon;
grant execute on function public.submit_score(integer, bigint) to authenticated;

commit;

-- ให้ API ของ Supabase เห็นตารางใหม่ทันที
notify pgrst, 'reload schema';
