-- SAT Math 账号与进度同步 —— Supabase 表结构
-- 用法：Supabase 控制台 → SQL Editor → 整段粘贴执行。执行一次即可（幂等）。

-- 1) 学习档案：一人一行，只有本人（auth.uid()）能读写
create table if not exists public.progress (
  user_id    uuid primary key,
  payload    jsonb not null default '{}',
  nickname   text,
  email      text,
  updated_at timestamptz not null default now()
);

alter table public.progress enable row level security;

drop policy if exists progress_own on public.progress;
create policy progress_own on public.progress
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2) 旧版用户名 ↔ 邮箱映射表已废弃：代码不再引用，登录也不再用它查邮箱。
--    若旧项目里还留着这张表，这里收回 anon/authenticated 的读权限，避免
--    「知道用户名就能拿到邮箱」；不删表，保留历史数据供管理员自行处置。
do $$
begin
  if to_regclass('public.usernames') is not null then
    revoke all on table public.usernames from anon, authenticated;
    drop policy if exists usernames_read on public.usernames;
    drop policy if exists usernames_insert on public.usernames;
  end if;
end $$;

-- 3) 意见箱持久层：ntfy 的消息只留 12 小时，巡检读晚了就没了；同一份内容
--    再写一行到这里，巡检跟缓存窗口脱钩。anon 只能写；最近 30 天的行可读
--    （与 ntfy 公共频道同等公开程度），更早的行只在控制台可见。
create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  sent_at     text,
  page        text,
  body        text not null default '',
  image       boolean not null default false,
  attachment  text,
  check (char_length(body) <= 1200),
  check (body <> '' or image)
);

alter table public.feedback enable row level security;

drop policy if exists feedback_anon_insert on public.feedback;
create policy feedback_anon_insert on public.feedback
  for insert
  to anon, authenticated
  with check (char_length(body) <= 1200 and (body <> '' or image));

drop policy if exists feedback_recent_read on public.feedback;
create policy feedback_recent_read on public.feedback
  for select
  to anon, authenticated
  using (created_at > now() - interval '30 days');

create index if not exists feedback_created_idx on public.feedback (created_at desc);

-- 2026-04-28 起 public 新表不再自动暴露给 Data API：必须显式 GRANT，anon /
-- authenticated 才能经 REST 读写；行级读写条件仍由上面两条 RLS policy 把关。
grant insert, select on public.feedback to anon, authenticated;

-- 4) 校验（跑完可自查）
--    select count(*) from pg_tables where tablename = 'progress';  -- 应为 1
--    select count(*) from pg_tables where tablename = 'feedback';  -- 应为 1
--    select polname from pg_policy where polrelid = 'public.feedback'::regclass;
