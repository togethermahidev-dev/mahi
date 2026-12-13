-- Undo 20261213200700: the clean-up goes back to counting only files a post uses.
create or replace function public.unused_post_files(p_limit integer default 100)
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  with used as (
    select image_path as name from public.posts where image_path is not null
    union
    select pov_image_path from public.posts where pov_image_path is not null
    union
    select substring(image_url from '/posts/([^?#]+)') from public.posts where image_url like '%/posts/%'
    union
    select substring(pov_image_url from '/posts/([^?#]+)') from public.posts where pov_image_url like '%/posts/%'
  )
  select o.name
  from storage.objects o
  where o.bucket_id = 'posts'
    and o.created_at < now() - interval '24 hours'
    and not exists (select 1 from used u where u.name = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;
revoke execute on function public.unused_post_files(integer) from public, anon, authenticated;
grant execute on function public.unused_post_files(integer) to service_role;
