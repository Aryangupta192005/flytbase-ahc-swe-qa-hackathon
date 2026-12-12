import { io } from 'socket.io-client';

const BASE = process.env.QA_BASE_URL || 'http://localhost:4000';
const results = [];

function report(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function get(path) {
  const response = await fetch(`${BASE}${path}`, {
    signal: AbortSignal.timeout(5000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return body;
}

async function post(path, data) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${body.error || ''}`);
  return body;
}

async function main() {
  console.log(`\nFlytBase QA Agent\nTarget: ${BASE}\n`);

  let health;
  try {
    health = await get('/api/health');
    report('Backend health', health.status === 'ok', `status=${health.status}`);
    report('Simulator connection', health.simulator === 'connected', `status=${health.simulator}`);
    if (health.video !== 'up') {
      console.log(`WARN  Video service — status=${health.video}; video infrastructure may not be running`);
    } else {
      report('Video service', true, 'up');
    }
  } catch (error) {
    report('Backend health', false, error.message);
    console.log('\nBackend is unreachable. Start the backend and rerun this agent.');
    process.exitCode = 1;
    return;
  }

  let devices;
  try {
    devices = await get('/api/devices');
    const list = devices.devices || [];
    const drones = list.filter((d) => d.type === 'drone');
    const docks = list.filter((d) => d.type === 'dock');
    report('Device inventory', drones.length > 0 && docks.length > 0,
      `${drones.length} drones, ${docks.length} docks`);

    const relationshipsValid = drones.every((d) =>
      docks.some((dock) => dock.id === d.dockId && dock.droneId === d.id),
    );
    report('Drone-dock relationships', relationshipsValid);

    if (drones.length > 0) {
      const drone = drones[0];
      const topic = `${devices.orgId || 'flytbase'}/${drone.id}/telemetry/global_position`;

      const socket = io(BASE, {
        reconnection: false,
        timeout: 5000,
        transports: ['websocket'],
      });

      try {
        await new Promise((resolve, reject) => {
          socket.once('connect', resolve);
          socket.once('connect_error', reject);
        });

        report('Realtime socket connection', true);

        const telemetry = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('No telemetry received within 5 seconds')), 5000);
          socket.once(topic, (payload) => {
            clearTimeout(timer);
            resolve(payload);
          });
          socket.emit('Subscribe', { topic });
        });

        const validPosition =
          typeof telemetry?.position?.latitude === 'number' &&
          typeof telemetry?.position?.longitude === 'number' &&
          typeof telemetry?.timestamp === 'number';

        report('Live global-position telemetry', validPosition,
          validPosition ? `received from ${drone.id}` : 'invalid telemetry payload');

        if (validPosition) {
          const age = Date.now() - telemetry.timestamp;
          report('Telemetry freshness', age >= -2000 && age < 1500, `age=${age}ms`);
        }
      } catch (error) {
        report('Realtime telemetry', false, error.message);
      } finally {
        socket.close();
      }
    }
  } catch (error) {
    report('Device inventory', false, error.message);
  }

  try {
    const first = await get('/api/control/state');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const second = await get('/api/control/state');

    const advanced = second.tick > first.tick;
    report('Simulator progression', advanced,
      `tick ${first.tick} → ${second.tick}`);
  } catch (error) {
    report('Simulator state/progression', false, error.message);
  }

  // Exercise a complete incident workflow through the public HTTP API.
  try {
    const created = await post('/api/incidents', {
      title: `QA Agent Test ${Date.now()}`,
      userId: 'qa-agent',
      displayName: 'QA Agent',
    });

    const id = created.incident?.id;
    if (!id) throw new Error('Incident creation returned no ID');

    await post(`/api/incidents/${id}/join`, {
      userId: 'qa-observer',
      displayName: 'QA Observer',
    });

    await post(`/api/incidents/${id}/chat`, {
      userId: 'qa-observer',
      displayName: 'QA Observer',
      message: 'Automated QA test message',
    });

    await post(`/api/incidents/${id}/observations`, {
      userId: 'qa-agent',
      displayName: 'QA Agent',
      text: 'Automated QA observation',
      latitude: 21.2514,
      longitude: 81.6296,
    });

    await post(`/api/incidents/${id}/end`, { userId: 'qa-agent' });

    const finalState = await get(`/api/incidents/${id}`);
    const incident = finalState.incident;

    const valid =
      incident?.status === 'ended' &&
      incident.participants?.length === 2 &&
      incident.chat?.some((m) => m.message === 'Automated QA test message') &&
      incident.observations?.some((o) => o.text === 'Automated QA observation');

    report('Incident create/join/chat/observation/end', Boolean(valid));
  } catch (error) {
    report('Incident lifecycle', false, error.message);
  }

  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;

  console.log('\n------------------------------');
  console.log(`QA RESULT: ${passed} passed, ${failed.length} failed`);
  console.log('------------------------------\n');

  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error('QA agent crashed:', error);
  process.exitCode = 1;
});
