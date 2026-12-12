# FlytBase Live Incident Response — Design & QA

## 1. Architecture and implementation

### Objective
Provide a shared live workspace where drone-response participants can coordinate around an incident, exchange observations, and monitor operational telemetry.

### System architecture
The application uses the supplied simulator and cockpit, with an incident-management layer added to the backend and frontend.

- **Simulator:** Generates drone and dock state, including position, attitude, battery, flight status, and heartbeat telemetry.
- **Backend REST API:** Exposes incident creation, listing, retrieval, joining, leaving, chat, observations, and incident ending.
- **Socket.IO:** Distributes incident updates to participants in an incident room. Membership is checked before a client joins a room. Telemetry subscriptions continue to use the existing topic-based mechanism.
- **Frontend:** The Incident Panel allows users to create or join incidents, view participants, exchange messages, add observations, and end incidents.
- **QA agent:** Runs black-box checks against the live HTTP and Socket.IO interfaces without depending on internal application objects.

### Incident lifecycle
An incident is created by a participant and begins in the active state. Other participants can join or leave. Active participants can send chat messages and submit observations, optionally including geographic coordinates. Only the creator can end the incident. Mutations are broadcast to the incident's Socket.IO room so connected participants can receive updated state.

Incident state currently resides in backend memory. It is therefore not durable across backend restarts.

## 2. QA strategy and fault detection

The QA agent (`backend/scripts/qa-agent.mjs`) tests the running application from the outside. Run it using:

    npm run qa

It checks:
1. Backend health and simulator connectivity.
2. Drone and dock inventory and their relationships.
3. Socket.IO connectivity.
4. Live GPS telemetry structure and freshness.
5. Simulator tick progression.
6. Complete incident workflow: create, join, chat, observation, and end.

The agent reports PASS/FAIL results and returns a non-zero exit code when checks fail. Video availability is reported separately as a warning when the video service is unavailable.

### Fault-injection experiment
A simulator outage was injected through the supplied fault API:

    POST /api/control/fault
    {"kind":"sim-offline","seconds":20}

The QA agent independently detected the simulator as disconnected. After clearing the fault using `DELETE /api/control/fault`, the healthy checks passed again.

Observed results:
- Healthy baseline: 9 passed, 0 failed.
- During simulator outage: 8 passed, 1 failed.
- After recovery: 9 passed, 0 failed.

This demonstrates detection of an injected failure without telling the QA agent which fault was active.

## 3. Validation and limitations

Automated validation currently includes backend incident tests, API integration tests, simulator tests, frontend tests, protocol tests, and TypeScript type checking. The latest recorded test total is 49 passing tests.

Known limitations:
- Incident data is in-memory and is lost on backend restart.
- User identity is supplied by the client; production authentication and authorization are not implemented.
- Video infrastructure was unavailable in the Codespaces environment, so live video behavior could not be fully demonstrated.
- The QA agent currently performs a focused set of health, telemetry, and incident workflow checks. It is not an exhaustive UI, multi-browser, load, or video-stream test suite.

### Future improvements
- Persist incidents, messages, observations, and event history in a database.
- Add authenticated identities and role-based permissions.
- Add durable event history and reconnect synchronization.
- Expand automated UI, multi-user concurrency, video, and network fault tests.
- Add configurable freshness thresholds and richer diagnostic reports.
