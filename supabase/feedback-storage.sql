-- 意见箱图片的永久落点（在 Supabase SQL Editor 里执行一次即可）
-- 站点用的是 publishable/anon key，只能 insert，读不了；看图请在 Storage 控制台里看。

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

-- 匿名访客（含站点自动建的 anon 账号）可以往 feedback/ 里写，但读不到、改不了、删不了。
drop policy if exists feedback_insert on storage.objects;
create policy feedback_insert on storage.objects
  for insert
  to anon, authenticated
  with check (bucket_id = 'feedback');

-- 注意：故意不给 select / update / delete 策略。
-- 站长在 Dashboard → Storage → feedback 里能看到全部图片；
-- 归档仓库 SAT-Math-feedback 继续存文字与 ntfy 临时图，两条腿互不依赖。
