import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { socketClient } from '../socket/socket-client';

interface Participant {
  userId: string;
  displayName: string;
}

interface ChatMessage {
  id: string;
  userId: string;
  displayName: string;
  message: string;
  timestamp: number;
}

interface Observation {
  id: string;
  displayName: string;
  text: string;
  latitude?: number;
  longitude?: number;
  timestamp: number;
}

interface Incident {
  id: string;
  title: string;
  status: 'active' | 'ended';
  createdBy: string;
  participants: Participant[];
  chat: ChatMessage[];
  observations: Observation[];
}

const userId =
  sessionStorage.getItem('incident-user-id') ??
  (() => {
    const id = crypto.randomUUID();
    sessionStorage.setItem('incident-user-id', id);
    return id;
  })();

const displayName =
  sessionStorage.getItem('incident-display-name') ?? 'Responder';

export function IncidentPanel() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [active, setActive] = useState<Incident | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [observation, setObservation] = useState('');
  const [name, setName] = useState(displayName);
  const [error, setError] = useState('');

  async function loadIncidents() {
    try {
      const result = await apiFetch<{ incidents: Incident[] }>('/api/incidents');
      setIncidents(result.incidents);
    } catch {
      setError('Could not load incidents');
    }
  }

  useEffect(() => {
    void loadIncidents();

    const unsubscribe = socketClient.on<Incident>(
      'incident:update',
      (updated) => {
        setIncidents((previous) => {
          const exists = previous.some((item) => item.id === updated.id);
          return exists
            ? previous.map((item) =>
                item.id === updated.id ? updated : item,
              )
            : [updated, ...previous];
        });

        setActive((current) =>
          current?.id === updated.id ? updated : current,
        );
      },
    );

    const unsubscribeError = socketClient.on<{ message: string }>(
      'incident:error',
      (payload) => setError(payload.message),
    );

    return () => {
      unsubscribe();
      unsubscribeError();
    };
  }, []);

  useEffect(() => {
    if (!active || active.status !== 'active') return;

    return socketClient.onStatus((status) => {
      if (status === 'connected') {
        socketClient.emit('incident:join', {
          incidentId: active.id,
          userId,
        });
      }
    });
  }, [active?.id, active?.status]);

  async function createIncident() {
    if (!title.trim()) return;

    try {
      const result = await apiFetch<{ incident: Incident }>('/api/incidents', {
        method: 'POST',
        body: JSON.stringify({
          title,
          userId,
          displayName: name,
        }),
      });

      setTitle('');
      setActive(result.incident);
      socketClient.emit('incident:join', {
        incidentId: result.incident.id,
        userId,
      });
      setError('');
      await loadIncidents();
    } catch {
      setError('Could not create incident');
    }
  }

  async function joinIncident(incident: Incident) {
    try {
      const result = await apiFetch<{ incident: Incident }>(
        `/api/incidents/${incident.id}/join`,
        {
          method: 'POST',
          body: JSON.stringify({ userId, displayName: name }),
        },
      );

      setActive(result.incident);
      socketClient.emit('incident:join', {
        incidentId: incident.id,
        userId,
      });
      setError('');
    } catch {
      setError('Could not join incident');
    }
  }

  async function leaveIncident() {
    if (!active) return;

    try {
      await apiFetch(`/api/incidents/${active.id}/leave`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });

      socketClient.emit('incident:leave', {
        incidentId: active.id,
      });

      setActive(null);
      await loadIncidents();
    } catch {
      setError('Could not leave incident');
    }
  }

  async function endIncident() {
    if (!active) return;

    try {
      const result = await apiFetch<{ incident: Incident }>(
        `/api/incidents/${active.id}/end`,
        {
          method: 'POST',
          body: JSON.stringify({ userId }),
        },
      );

      setActive(result.incident);
      socketClient.emit('incident:leave', {
        incidentId: active.id,
      });
      await loadIncidents();
    } catch {
      setError('Only the creator can end this incident');
    }
  }

  async function sendMessage() {
    if (!active || !message.trim()) return;

    try {
      const result = await apiFetch<{ incident: Incident }>(
        `/api/incidents/${active.id}/chat`,
        {
          method: 'POST',
          body: JSON.stringify({
            userId,
            displayName: name,
            message,
          }),
        },
      );

      setActive(result.incident);
      setMessage('');
    } catch {
      setError('Could not send message');
    }
  }

  async function addObservation() {
    if (!active || !observation.trim()) return;

    try {
      const result = await apiFetch<{ incident: Incident }>(
        `/api/incidents/${active.id}/observations`,
        {
          method: 'POST',
          body: JSON.stringify({
            userId,
            displayName: name,
            text: observation,
          }),
        },
      );

      setActive(result.incident);
      setObservation('');
    } catch {
      setError('Could not add observation');
    }
  }

  return (
    <section style={{
      padding: '14px',
      marginTop: '16px',
      borderTop: '1px solid #334155',
      color: 'inherit',
      fontSize: '13px',
    }}>
      <h3 style={{ margin: '0 0 12px' }}>Live Incidents</h3>

      <input
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          sessionStorage.setItem('incident-display-name', event.target.value);
        }}
        placeholder="Your display name"
        style={{ width: '100%', marginBottom: '8px', padding: '7px' }}
      />

      {!active && (
        <>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="New incident title"
            style={{ width: '100%', padding: '7px', marginBottom: '8px' }}
          />

          <button onClick={() => void createIncident()}>
            Create incident
          </button>

          <div style={{ marginTop: '12px' }}>
            {incidents.map((incident) => (
              <div
                key={incident.id}
                style={{
                  padding: '9px',
                  marginBottom: '7px',
                  border: '1px solid #475569',
                  borderRadius: '6px',
                }}
              >
                <strong>{incident.title}</strong>
                <div>{incident.status}</div>
                <div>{incident.participants.length} participants</div>

                {incident.status === 'active' && (
                  <button onClick={() => void joinIncident(incident)}>
                    Join
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {active && (
        <>
          <div style={{ marginBottom: '10px' }}>
            <strong>{active.title}</strong>
            <div>Status: {active.status}</div>
            <div>{active.participants.length} participants</div>
          </div>

          <h4>Participants</h4>
          {active.participants.map((participant) => (
            <div key={participant.userId}>
              {participant.displayName}
            </div>
          ))}

          {active.status === 'active' && (
            <>
              <h4>Incident Chat</h4>

              <div style={{
                maxHeight: '150px',
                overflowY: 'auto',
                padding: '8px',
                background: 'rgba(100,116,139,0.12)',
              }}>
                {active.chat.map((item) => (
                  <div key={item.id} style={{ marginBottom: '8px' }}>
                    <strong>{item.displayName}: </strong>
                    {item.message}
                  </div>
                ))}
              </div>

              <input
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void sendMessage();
                }}
                placeholder="Type a message"
                style={{ width: '100%', padding: '7px', marginTop: '8px' }}
              />

              <button onClick={() => void sendMessage()}>
                Send
              </button>

              <h4>Observations</h4>

              {active.observations.map((item) => (
                <div key={item.id} style={{ marginBottom: '6px' }}>
                  <strong>{item.displayName}: </strong>
                  {item.text}
                </div>
              ))}

              <input
                value={observation}
                onChange={(event) => setObservation(event.target.value)}
                placeholder="Add field observation"
                style={{ width: '100%', padding: '7px', marginTop: '8px' }}
              />

              <button onClick={() => void addObservation()}>
                Add observation
              </button>

              <div style={{ marginTop: '12px' }}>
                <button onClick={() => void leaveIncident()}>
                  Leave incident
                </button>

                {active.createdBy === userId && (
                  <button
                    onClick={() => void endIncident()}
                    style={{ marginLeft: '8px' }}
                  >
                    End incident
                  </button>
                )}
              </div>
            </>
          )}

          {active.status === 'ended' && (
            <button onClick={() => setActive(null)}>
              Back to incidents
            </button>
          )}
        </>
      )}

      {error && (
        <p style={{ color: '#ef4444' }}>{error}</p>
      )}
    </section>
  );
}
