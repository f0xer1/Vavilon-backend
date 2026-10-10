create table login_lockout (
  id smallint primary key default 1 check (id = 1),
  failed_logins integer not null default 0,
  locked_until bigint
);

insert into login_lockout default values;

alter table users
  drop column failed_logins,
  drop column locked_until;
