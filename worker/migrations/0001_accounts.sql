-- Accounts, in Cloudflare D1. What people store lives in SurrealDB, under the "space" of their membership.
-- The first part is what Better Auth needs, printed by `pnpm --filter worker auth:schema`.

create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");


-- Who may use the app. An account without a row here can sign in, but nothing else.
create table "member" (
  "user_id"    text not null primary key references "user" ("id") on delete cascade,
  "space"      text not null unique,
  "role"       text not null default 'member' check ("role" in ('owner', 'member')),
  "joined_at"  text not null,
  "blocked_at" text
);

-- Codes that turn an account into a member, each good for one person. Only a hash is kept.
create table "invite" (
  "id"         text not null primary key,
  "code_hash"  text not null unique,
  "name"       text not null default '',
  "role"       text not null default 'member' check ("role" in ('owner', 'member')),
  -- Set when the code hands over data that existed before accounts did.
  "space"      text,
  "made_at"    text not null,
  "expires_at" text not null,
  "used_by"    text,
  "used_at"    text
);

-- Daily counts: answers of the assistant, and tries at guessing a code.
create table "tally" (
  "who" text not null,
  "day" text not null,
  "n"   integer not null,
  primary key ("who", "day")
) without rowid;
