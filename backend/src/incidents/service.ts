import { randomUUID } from 'node:crypto';

export type IncidentStatus = 'active' | 'ended';

export interface IncidentParticipant {
  userId: string;
  displayName: string;
  joinedAt: number;
  lastSeenAt: number;
}

export interface IncidentChatMessage {
  id: string;
  userId: string;
  displayName: string;
  message: string;
  timestamp: number;
}

export interface IncidentObservation {
  id: string;
  userId: string;
  displayName: string;
  text: string;
  latitude?: number;
  longitude?: number;
  timestamp: number;
}

export interface IncidentEvent {
  id: string;
  type: string;
  userId: string;
  timestamp: number;
  data: unknown;
}

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  createdBy: string;
  createdAt: number;
  endedAt?: number;
  participants: IncidentParticipant[];
  chat: IncidentChatMessage[];
  observations: IncidentObservation[];
  events: IncidentEvent[];
}

export class IncidentService {
  private incidents = new Map<string, Incident>();

  private record(
    incident: Incident,
    type: string,
    userId: string,
    data: unknown,
  ): void {
    incident.events.push({
      id: randomUUID(),
      type,
      userId,
      timestamp: Date.now(),
      data,
    });
  }

  list(): Incident[] {
    return [...this.incidents.values()].map((i) => structuredClone(i));
  }

  get(id: string): Incident | undefined {
    const incident = this.incidents.get(id);
    return incident ? structuredClone(incident) : undefined;
  }

  create(title: string, userId: string, displayName: string): Incident {
    if (!title.trim()) throw new Error('Incident title is required');
    if (!userId.trim() || !displayName.trim()) {
      throw new Error('User ID and display name are required');
    }

    const now = Date.now();
    const incident: Incident = {
      id: randomUUID(),
      title: title.trim(),
      status: 'active',
      createdBy: userId,
      createdAt: now,
      participants: [{
        userId,
        displayName: displayName.trim(),
        joinedAt: now,
        lastSeenAt: now,
      }],
      chat: [],
      observations: [],
      events: [],
    };

    this.record(incident, 'incident.created', userId, { title: incident.title });
    this.incidents.set(incident.id, incident);
    return structuredClone(incident);
  }

  join(id: string, userId: string, displayName: string): Incident {
    const incident = this.requireActive(id);
    if (!userId.trim() || !displayName.trim()) {
      throw new Error('User ID and display name are required');
    }

    const existing = incident.participants.find((p) => p.userId === userId);
    const now = Date.now();

    if (existing) {
      existing.lastSeenAt = now;
    } else {
      incident.participants.push({
        userId,
        displayName: displayName.trim(),
        joinedAt: now,
        lastSeenAt: now,
      });
      this.record(incident, 'participant.joined', userId, {
        displayName: displayName.trim(),
      });
    }

    return structuredClone(incident);
  }

  leave(id: string, userId: string): Incident {
    const incident = this.requireActive(id);
    const index = incident.participants.findIndex((p) => p.userId === userId);
    if (index === -1) throw new Error('You are not a participant');

    incident.participants.splice(index, 1);
    this.record(incident, 'participant.left', userId, {});
    return structuredClone(incident);
  }

  end(id: string, userId: string): Incident {
    const incident = this.requireActive(id);
    if (incident.createdBy !== userId) {
      throw new Error('Only the incident creator can end this incident');
    }

    incident.status = 'ended';
    incident.endedAt = Date.now();
    this.record(incident, 'incident.ended', userId, {});
    return structuredClone(incident);
  }

  addChat(
    id: string,
    userId: string,
    displayName: string,
    message: string,
  ): Incident {
    const incident = this.requireParticipant(id, userId);
    const text = message.trim();
    if (!text) throw new Error('Message cannot be empty');
    if (text.length > 2000) throw new Error('Message is too long');

    const item: IncidentChatMessage = {
      id: randomUUID(),
      userId,
      displayName,
      message: text,
      timestamp: Date.now(),
    };

    incident.chat.push(item);
    this.record(incident, 'chat.message', userId, item);
    return structuredClone(incident);
  }

  addObservation(
    id: string,
    userId: string,
    displayName: string,
    text: string,
    latitude?: number,
    longitude?: number,
  ): Incident {
    const incident = this.requireParticipant(id, userId);
    if (!text.trim()) throw new Error('Observation text is required');

    if (
      (latitude !== undefined && !Number.isFinite(latitude)) ||
      (longitude !== undefined && !Number.isFinite(longitude)) ||
      (latitude !== undefined && (latitude < -90 || latitude > 90)) ||
      (longitude !== undefined && (longitude < -180 || longitude > 180))
    ) {
      throw new Error('Invalid observation coordinates');
    }

    const item: IncidentObservation = {
      id: randomUUID(),
      userId,
      displayName,
      text: text.trim(),
      latitude,
      longitude,
      timestamp: Date.now(),
    };

    incident.observations.push(item);
    this.record(incident, 'observation.created', userId, item);
    return structuredClone(incident);
  }

  private requireActive(id: string): Incident {
    const incident = this.incidents.get(id);
    if (!incident) throw new Error('Incident not found');
    if (incident.status !== 'active') throw new Error('Incident has ended');
    return incident;
  }

  private requireParticipant(id: string, userId: string): Incident {
    const incident = this.requireActive(id);
    if (!incident.participants.some((p) => p.userId === userId)) {
      throw new Error('You must join the incident first');
    }
    return incident;
  }
}
