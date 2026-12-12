-- A case study is a frozen snapshot: numbers do not move after it is shared.
CREATE TABLE case_studies (
  id            bigserial PRIMARY KEY,
  campaign_id   text NOT NULL REFERENCES campaigns(id),
  version       integer NOT NULL,
  generated_at  timestamptz NOT NULL DEFAULT now(),
  stats         jsonb NOT NULL,
  markdown      text NOT NULL,
  UNIQUE (campaign_id, version)
);

-- Track queries for the live map read the newest pings per device.
CREATE INDEX pings_device_time_idx ON pings (device_id, recorded_at DESC);
