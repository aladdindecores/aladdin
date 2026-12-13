-- pgTAP: a person's own projects are readable and writable by their owner only, and only through the RPCs.
create extension if not exists pgtap;
begin;
select plan(9);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok($$ select public.personal_project_save(null, ' My flat ', 'apartment', 'Nasr City') $$, 'owner creates a project');
select is((select title || '/' || stage from public.personal_projects), 'My flat/planning', 'trimmed, starts at planning');
select throws_ok($$ insert into public.personal_projects (owner_id, title, space_type) values ('11111111-1111-4111-8111-111111111111', 'direct', 'villa') $$,
  '42501', null, 'no direct insert');
select throws_ok($$ select public.personal_project_save(null, 'x', 'apartment') $$, '23514', null, 'title too short is refused');
select id as project_id from public.personal_projects \gset

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is((select count(*)::int from public.personal_projects), 0, 'another user sees nothing');
select throws_ok(format($$ select public.personal_project_save(%L, 'taken', 'villa') $$, :'project_id'), '42501', null, 'another user cannot edit');
select throws_ok(format($$ select public.personal_project_delete(%L) $$, :'project_id'), '42501', null, 'another user cannot delete');

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';
select lives_ok(format($$ select public.personal_project_delete(%L) $$, :'project_id'), 'owner deletes');

reset role;
set local role anon;
select throws_ok($$ select * from public.personal_projects $$, '42501', null, 'anon cannot read');

select * from finish();
rollback;
