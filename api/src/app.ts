import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from 'express';
import { ServiceError, type DriverStatus, type Service } from '@mile-proof/core';

export interface AppOptions {
  /** Origins allowed to call the API from a browser (the dashboard). */
  corsOrigins?: string[];
  /** When set, ops routes (driver pipeline, transitions, case studies) need this in x-ops-key. */
  opsKey?: string;
}

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Express 5 forwards rejected promises, but wrapping keeps the JSON shape in one place. */
const json =
  (fn: Handler, status = 200) =>
  async (req: Request, res: Response) => {
    const body = await fn(req, res);
    if (!res.headersSent) res.status(status).json(body);
  };

const STATUSES = new Set(['applied', 'approved', 'rejected', 'wrap_scheduled', 'active', 'offboarded']);

export function createApp(service: Service, opts: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && opts.corsOrigins?.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'content-type, x-ops-key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return void res.status(204).end();
    next();
  });

  const ops = (req: Request, _res: Response, next: NextFunction) => {
    if (opts.opsKey && req.header('x-ops-key') !== opts.opsKey) return next(new ServiceError(401, 'unauthorized', 'Ops key required'));
    next();
  };

  const device = async (req: Request, _res: Response, next: NextFunction) => {
    const ok = await service.verifyDevice(String(req.params.id), req.header('x-device-key'));
    next(ok ? undefined : new ServiceError(401, 'unauthorized', 'Unknown device or wrong key'));
  };

  app.get('/healthz', (_req, res) => void res.json({ ok: true }));

  // Drivers (the mobile app)
  app.post('/v1/drivers', json((req) => service.signup(req.body), 201));
  app.get('/v1/drivers/:id', json((req) => service.getDriver(String(req.params.id))));
  app.get('/v1/drivers/:id/earnings', json((req) => service.earnings(String(req.params.id))));
  app.get('/v1/drivers/:id/notifications', json((req) => service.notificationsFor(String(req.params.id))));
  app.post('/v1/drivers/:id/push-tokens', json((req) => service.registerPushToken(String(req.params.id), req.body), 201));

  // Ops
  app.get(
    '/v1/drivers',
    ops,
    json(async (req) => {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      if (status && !STATUSES.has(status)) throw new ServiceError(422, 'invalid_input', 'Unknown status', { status: ['Unknown status'] });
      return service.listDrivers(status as DriverStatus | undefined);
    }),
  );
  app.post('/v1/drivers/:id/transitions', ops, json((req) => service.transition(String(req.params.id), req.body)));

  // Devices
  app.get('/v1/devices', ops, json(() => service.listDevices()));
  app.post('/v1/devices/:id/pings', device, json((req) => service.ingest(String(req.params.id), req.body), 202));

  // Brand dashboards
  app.get('/v1/campaigns', json(() => service.listCampaigns()));
  app.get('/v1/campaigns/:id/summary', json((req) => service.summary(String(req.params.id))));
  app.get('/v1/campaigns/:id/cells', json((req) => service.cells(String(req.params.id))));
  app.get(
    '/v1/campaigns/:id/tracks',
    json((req) => {
      const minutes = Math.min(240, Math.max(1, Number(req.query.minutes ?? 30) || 30));
      return service.tracks(String(req.params.id), minutes);
    }),
  );
  app.get(
    '/v1/campaigns/:id/case-study',
    json(async (req) => {
      const cs = await service.latestCaseStudy(String(req.params.id));
      if (!cs) throw new ServiceError(404, 'not_found', 'No case study yet');
      return cs;
    }),
  );
  app.post(
    '/v1/campaigns/:id/case-studies',
    ops,
    json((req) => service.generateCaseStudy(String(req.params.id), typeof req.body?.template === 'string' ? req.body.template : undefined), 201),
  );

  app.use((_req, _res, next) => next(new ServiceError(404, 'not_found', 'No such route')));

  // RFC 9457 problem details for every error.
  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof ServiceError) {
      res.status(err.status).type('application/problem+json').json({ type: `about:blank`, title: err.message, status: err.status, code: err.code, errors: err.details, instance: req.originalUrl });
      return;
    }
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      const status = err.type === 'entity.too.large' ? 413 : 400;
      res.status(status).type('application/problem+json').json({ type: 'about:blank', title: err.type === 'entity.too.large' ? 'Body too large' : 'Body is not valid JSON', status, code: err.type, instance: req.originalUrl });
      return;
    }
    console.error(err);
    res.status(500).type('application/problem+json').json({ type: 'about:blank', title: 'Something went wrong', status: 500, code: 'internal' });
  };
  app.use(onError);
  return app;
}
