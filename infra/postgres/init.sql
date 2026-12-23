-- Local/self-hosted only: roles, schemas and search_path that Supabase Cloud already provides.
create schema if not exists extensions;
create schema if not exists auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
alter database postgres set search_path = public, extensions;
