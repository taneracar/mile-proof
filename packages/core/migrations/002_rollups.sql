-- Dashboards read rollups, not raw pings: a week of a 40-car campaign is a few
-- thousand hourly rows instead of millions of pings. Ingest keeps them current.
CREATE TABLE campaign_hourly (
  campaign_id          text NOT NULL REFERENCES campaigns(id),
  device_id            text NOT NULL REFERENCES devices(id),
  hour                 timestamptz NOT NULL,
  meters               double precision NOT NULL DEFAULT 0,
  moving_impressions   bigint NOT NULL DEFAULT 0,
  parked_impressions   bigint NOT NULL DEFAULT 0,
  pings                integer NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, hour, device_id)
);

-- About 500 m squares, for the coverage map.
CREATE TABLE campaign_cells (
  campaign_id   text NOT NULL REFERENCES campaigns(id),
  cell_lat      integer NOT NULL,
  cell_lng      integer NOT NULL,
  impressions   bigint NOT NULL DEFAULT 0,
  pings         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, cell_lat, cell_lng)
);

-- What ingest threw away and why, so a brand can see the data was checked.
CREATE TABLE campaign_quality (
  campaign_id  text NOT NULL REFERENCES campaigns(id),
  reason       text NOT NULL,
  count        bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, reason)
);
