-- Brands buy campaigns; drivers carry the wrap; a device inside the decal reports pings.
CREATE TABLE brands (
  id   text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE campaigns (
  id                   text PRIMARY KEY,
  brand_id             text NOT NULL REFERENCES brands(id),
  name                 text NOT NULL,
  market               text NOT NULL,
  starts_at            timestamptz NOT NULL,
  ends_at              timestamptz NOT NULL,
  rate_cents_per_mile  integer NOT NULL CHECK (rate_cents_per_mile >= 0),
  impression_goal      integer NOT NULL CHECK (impression_goal > 0),
  budget_cents         integer NOT NULL CHECK (budget_cents >= 0),
  CHECK (ends_at > starts_at)
);

CREATE TABLE drivers (
  id             text PRIMARY KEY,
  email          text NOT NULL,
  full_name      text NOT NULL,
  phone          text NOT NULL,
  market         text NOT NULL,
  vehicle_make   text NOT NULL,
  vehicle_model  text NOT NULL,
  vehicle_year   integer NOT NULL,
  status         text NOT NULL DEFAULT 'applied'
                 CHECK (status IN ('applied', 'approved', 'rejected', 'wrap_scheduled', 'active', 'offboarded')),
  wrap_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- One application per email, whatever the casing.
CREATE UNIQUE INDEX drivers_email_key ON drivers (lower(email));
CREATE INDEX drivers_status_idx ON drivers (status, created_at);

-- Onboarding history: every status change, who made it and why.
CREATE TABLE driver_events (
  id           bigserial PRIMARY KEY,
  driver_id    text NOT NULL REFERENCES drivers(id),
  from_status  text,
  to_status    text NOT NULL,
  actor        text NOT NULL,
  note         text,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX driver_events_driver_idx ON driver_events (driver_id, id);

CREATE TABLE devices (
  id           text PRIMARY KEY,
  secret_hash  text NOT NULL,
  driver_id    text UNIQUE REFERENCES drivers(id),
  campaign_id  text REFERENCES campaigns(id),
  -- Last in-order ping, so a new batch can extend the track without rereading history.
  last_seq     bigint,
  last_at      timestamptz,
  last_lat     double precision,
  last_lng     double precision
);

-- Raw telemetry. (device_id, seq) makes retried uploads harmless.
CREATE TABLE pings (
  device_id     text NOT NULL REFERENCES devices(id),
  seq           bigint NOT NULL,
  recorded_at   timestamptz NOT NULL,
  lat           double precision NOT NULL,
  lng           double precision NOT NULL,
  speed_mps     real,
  accuracy_m    real,
  impressions   integer NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  received_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, seq)
);

CREATE TABLE push_tokens (
  token       text PRIMARY KEY,
  driver_id   text NOT NULL REFERENCES drivers(id),
  platform    text NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Transactional outbox: written in the same transaction as the change it announces.
CREATE TABLE notifications (
  id          bigserial PRIMARY KEY,
  driver_id   text NOT NULL REFERENCES drivers(id),
  kind        text NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX notifications_unsent_idx ON notifications (id) WHERE sent_at IS NULL;
