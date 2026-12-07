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

-- 3) 校验（跑完可自查）
--    select count(*) from pg_tables where tablename = 'progress';  -- 应为 1
