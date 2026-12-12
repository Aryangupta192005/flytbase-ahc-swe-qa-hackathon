import { describe, expect, it } from 'vitest';
import { IncidentService } from '../src/incidents/service.js';

describe('IncidentService', () => {
  it('creates an incident with its creator as the first participant', () => {
    const service = new IncidentService();
    const incident = service.create('Drone emergency', 'user-1', 'Alex');

    expect(incident.title).toBe('Drone emergency');
    expect(incident.status).toBe('active');
    expect(incident.createdBy).toBe('user-1');
    expect(incident.participants).toHaveLength(1);
    expect(incident.participants[0].displayName).toBe('Alex');
    expect(incident.events[0].type).toBe('incident.created');
  });

  it('rejects empty incident details', () => {
    const service = new IncidentService();

    expect(() => service.create('', 'user-1', 'Alex')).toThrow();
    expect(() => service.create('Emergency', '', 'Alex')).toThrow();
  });

  it('allows another responder to join', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    const updated = service.join(incident.id, 'user-2', 'Sam');

    expect(updated.participants).toHaveLength(2);
    expect(updated.participants[1].userId).toBe('user-2');
    expect(updated.events.some((event) => event.type === 'participant.joined')).toBe(true);
  });

  it('does not add duplicate participants when joining again', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    service.join(incident.id, 'user-2', 'Sam');
    const updated = service.join(incident.id, 'user-2', 'Sam');

    expect(updated.participants.filter((p) => p.userId === 'user-2')).toHaveLength(1);
  });

  it('allows participants to exchange chat messages', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    service.join(incident.id, 'user-2', 'Sam');
    const updated = service.addChat(incident.id, 'user-2', 'Sam', 'Drone located');

    expect(updated.chat).toHaveLength(1);
    expect(updated.chat[0].message).toBe('Drone located');
    expect(updated.events.some((event) => event.type === 'chat.message')).toBe(true);
  });

  it('rejects chat messages from non-participants', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    expect(() =>
      service.addChat(incident.id, 'outsider', 'Unknown', 'Hello'),
    ).toThrow('You must join the incident first');
  });

  it('records observations with valid map coordinates', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    const updated = service.addObservation(
      incident.id,
      'user-1',
      'Alex',
      'Drone spotted',
      21.2514,
      81.6296,
    );

    expect(updated.observations[0].latitude).toBe(21.2514);
    expect(updated.observations[0].longitude).toBe(81.6296);
  });

  it('rejects invalid observation coordinates', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    expect(() =>
      service.addObservation(incident.id, 'user-1', 'Alex', 'Invalid', 100, 0),
    ).toThrow('Invalid observation coordinates');
  });

  it('allows participants to leave an incident', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');
    service.join(incident.id, 'user-2', 'Sam');

    const updated = service.leave(incident.id, 'user-2');

    expect(updated.participants).toHaveLength(1);
    expect(updated.events.some((event) => event.type === 'participant.left')).toBe(true);
  });

  it('allows only the creator to end an incident', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');
    service.join(incident.id, 'user-2', 'Sam');

    expect(() => service.end(incident.id, 'user-2')).toThrow(
      'Only the incident creator can end this incident',
    );

    const ended = service.end(incident.id, 'user-1');
    expect(ended.status).toBe('ended');
    expect(ended.endedAt).toBeDefined();
  });

  it('rejects changes after an incident has ended', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');
    service.end(incident.id, 'user-1');

    expect(() => service.join(incident.id, 'user-2', 'Sam')).toThrow(
      'Incident has ended',
    );
  });

  it('returns copies so callers cannot mutate stored incident state', () => {
    const service = new IncidentService();
    const incident = service.create('Emergency', 'user-1', 'Alex');

    incident.title = 'Tampered title';

    expect(service.get(incident.id)?.title).toBe('Emergency');
  });
});
