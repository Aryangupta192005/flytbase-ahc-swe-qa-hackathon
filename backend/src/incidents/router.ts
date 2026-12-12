import { Router } from 'express';
import type { IncidentService, Incident } from './service.js';

export function incidentRouter(
  service: IncidentService,
  broadcast: (incident: Incident) => void,
) {
  const router = Router();

  function handle(
    res: import('express').Response,
    action: () => Incident,
  ) {
    try {
      const incident = action();
      broadcast(incident);
      res.json({ incident });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      const status = message === 'Incident not found' ? 404 : 400;
      res.status(status).json({ error: message });
    }
  }

  router.get('/', (_req, res) => {
    res.json({ incidents: service.list() });
  });

  router.post('/', (req, res) => {
    handle(res, () =>
      service.create(req.body.title, req.body.userId, req.body.displayName),
    );
  });

  router.get('/:id', (req, res) => {
    const incident = service.get(req.params.id);
    if (!incident) return res.status(404).json({ error: 'Incident not found' });
    res.json({ incident });
  });

  router.post('/:id/join', (req, res) => {
    handle(res, () =>
      service.join(req.params.id, req.body.userId, req.body.displayName),
    );
  });

  router.post('/:id/leave', (req, res) => {
    handle(res, () => service.leave(req.params.id, req.body.userId));
  });

  router.post('/:id/end', (req, res) => {
    handle(res, () => service.end(req.params.id, req.body.userId));
  });

  router.post('/:id/chat', (req, res) => {
    handle(res, () =>
      service.addChat(
        req.params.id,
        req.body.userId,
        req.body.displayName,
        req.body.message,
      ),
    );
  });

  router.post('/:id/observations', (req, res) => {
    handle(res, () =>
      service.addObservation(
        req.params.id,
        req.body.userId,
        req.body.displayName,
        req.body.text,
        req.body.latitude,
        req.body.longitude,
      ),
    );
  });

  return router;
}
