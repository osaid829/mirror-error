<div align="center">

# MIRROR / ERROR

### An interactive observatory for dimensions, physics, and mathematical worlds.

Explore eleven gateways in a real-time 3D environment. Ask ECHO to navigate and explain. Describe an idea to MANIFEST and turn it into a bounded, interactive mathematical scene.

[Source](https://github.com/osaid829/mirror-error) · **Live demo: not linked; the current deployment URL could not be verified.**

</div>

> MIRROR / ERROR is an exploratory experience. Its theoretical-model scenes are explicitly labeled and are not presented as established physics.

## At a glance

- **MIRROR** — a Three.js observatory with eleven navigable gateways, guided entry, and hands-on mathematical and physics explorations.
- **ECHO** — an optional voice companion for navigation, explanations, and supported scene actions. Manual exploration remains available when voice is offline.
- **MANIFEST** — describe a mathematical intention and generate a constrained specification for an interactive surface, wave, curve, or parametric surface. Choose offline deterministic generation or a server provider.
- **Safety boundaries** — MANIFEST specifications are validated on the server and again in the browser; mathematical expressions use a bounded parser rather than dynamic code evaluation.

## Screens from the experience

These are genuine application captures from the local visual review on December 1, 2026. ECHO is shown offline in these captures; voice access depends on server configuration.

<p align="center">
  <img src="docs/images/hero.png" alt="MIRROR / ERROR invitation and 3D observatory" width="720" />
</p>

<p align="center"><em>The invitation into the observatory.</em></p>

<p align="center">
  <img src="docs/images/nexus-echo.png" alt="The Sea of Doors nexus with eleven gateways and the ECHO panel" width="900" />
</p>

<p align="center"><em>The Nexus presents eleven gateways; ECHO can be opened alongside manual exploration.</em></p>

<p align="center">
  <img src="docs/images/manifest-echo.png" alt="MANIFEST interactive wave scene with parameters and ECHO panel" width="900" />
</p>

<p align="center"><em>MANIFEST turns a bounded mathematical specification into an interactive scene.</em></p>

## How it fits together

```mermaid
flowchart LR
  Visitor["Visitor"]
  App["React experience<br/>Three.js scenes"]
  Echo["ECHO interface<br/>voice and tool adapter"]
  EchoToken["/api/echo/token<br/>Vercel function"]
  Gemini["Gemini Live"]
  Manifest["MANIFEST UI"]
  Offline["Deterministic translator"]
  Api["/api/manifest/generate"]
  Server["Manifest server<br/>mock or Gemini provider"]
  Guard["Schema and math validation<br/>request budgets"]
  Scene["Validated specification<br/>Three.js geometry"]
  Redis["Upstash Redis<br/>shared budgets"]

  Visitor --> App
  App --> Echo
  Echo --> EchoToken --> Gemini
  Echo --> App
  App --> Manifest
  Manifest --> Offline
  Manifest --> Api --> Server --> Guard --> Scene
  Guard --> Redis
```

### Runtime pipeline

```mermaid
sequenceDiagram
  participant V as Visitor
  participant UI as Browser app
  participant E as ECHO token function
  participant G as Gemini Live
  participant M as MANIFEST API
  participant S as Validator and scene builder

  V->>UI: Explore a gateway or open MANIFEST
  opt Voice is configured
    UI->>E: Request a session token
    E->>E: Reserve shared issuance budget
    E-->>UI: Return a short-lived, single-use token
    UI->>G: Connect with the ephemeral token
    G-->>UI: Voice response and supported tool calls
    UI->>UI: Check the requested action against current scene context
  end
  V->>UI: Describe a mathematical scene
  alt Offline deterministic mode
    UI->>UI: Translate locally
  else Server provider mode
    UI->>M: POST bounded prompt
    M->>S: Produce and validate constrained specification
    S-->>M: Validated JSON specification
    M-->>UI: Specification or bounded error
  end
  UI->>UI: Validate again and render scene
```

## Gate index

| Gate | Exploration | Classification |
| --- | --- | --- |
| G01 · The Line | Coordinates and observation | Mathematics |
| G02 · Flatland | Slicing a sphere with a plane | Mathematics |
| G03 · Volume | Projection and depth | Mathematics |
| G04 · Frozen Moment | Proper time along spacetime paths | Established physics |
| G05 · Impossible Direction | A rotating tesseract projection | Mathematics |
| G06 · Projection Error | Comparing views of a higher-dimensional point set | Mathematics |
| G07 · Threshold | Exact cross-section and projected image | Mathematics |
| G08 · Lattice | n-cube adjacency and growth | Mathematics |
| G09 · Symmetry | Distance and symmetry in eight dimensions | Mathematics |
| G10 · Five Descriptions | Momentum/winding duality in a theoretical model | Theoretical model |
| G11 · Unification | The Type IIA strong-coupling circle in a theoretical model | Theoretical model |

## Run locally

### Requirements

- Node.js 26 (declared by `package.json`)
- Python 3.14 for the ECHO function and Python unit tests

### Browser experience and MANIFEST

```bash
npm ci
MANIFEST_PROVIDER=mock npm run server
```

In another terminal:

```bash
npm run dev
```

The local MANIFEST server defaults to the mock provider. The app also has an offline deterministic mode. To use Gemini-backed MANIFEST generation, configure `MANIFEST_PROVIDER=gemini` and `MANIFEST_GEMINI_API_KEY` in the server environment.

ECHO voice requires the `/api/echo/token` serverless function and server-side credentials. The Vite proxy expects a local token-function listener at `127.0.0.1:8000` exposing `/api/token`; this repository does not include a standalone local ECHO function launcher. No browser-side provider key is required or supported.

### Environment variables

Set credentials only in the trusted server or deployment environment. Never place provider or Redis credentials in browser code.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | ECHO function | Server-side credential used to mint ephemeral voice tokens. |
| `MANIFEST_PROVIDER` | MANIFEST server | Selects `mock` (default) or `gemini`. |
| `MANIFEST_GEMINI_API_KEY` | MANIFEST server | Separate server-side key for Gemini generation. |
| `MANIFEST_GEMINI_MODEL` | MANIFEST server | Optional Gemini model override. |
| `UPSTASH_REDIS_REST_URL` | ECHO and MANIFEST functions | HTTPS endpoint for shared request budgets. |
| `UPSTASH_REDIS_REST_TOKEN` | ECHO and MANIFEST functions | Server-side authentication for shared budgets. |
| `MIRROR_EMERGENCY_STOP` | ECHO and MANIFEST functions | Set to `true` to deny new budget reservations. |
| `MIRROR_REQUIRE_INGRESS_TOKEN` | MANIFEST server | Require the backend ingress token when set to `true`. |
| `MANIFEST_BACKEND_INGRESS_TOKEN` | MANIFEST server | Expected value for the protected ingress header. |
| `MANIFEST_AI_TIMEOUT_MS` | MANIFEST server | Provider request timeout. |
| `MANIFEST_SERVER_HOST`, `MANIFEST_SERVER_PORT` | Local MANIFEST server | Local bind address and port. |
| `ECHO_GLOBAL_TOKENS_PER_MINUTE`, `ECHO_GLOBAL_TOKENS_PER_DAY`, `ECHO_PEER_TOKENS_PER_MINUTE`, `ECHO_MAX_CONCURRENT_TOKEN_ISSUANCE` | ECHO function | Optional issuance budget limits. |
| `MANIFEST_GLOBAL_GENERATIONS_PER_MINUTE`, `MANIFEST_GLOBAL_GENERATIONS_PER_DAY`, `MANIFEST_PEER_REQUESTS_PER_MINUTE`, `MANIFEST_MAX_CONCURRENT_GENERATIONS` | MANIFEST function | Optional generation budget limits. |

`MANIFEST_MAX_RATE_PEERS` is also accepted by the MANIFEST server. Redis-backed request budgets fail closed when their service or identity cannot be established.

## Security boundaries

- ECHO receives a short-lived, single-use token from a server function; `GEMINI_API_KEY` stays server-side.
- ECHO and MANIFEST share atomic Redis-backed admission budgets in production. If the budget service is unavailable, requests are denied.
- MANIFEST accepts constrained JSON specifications, applies bounded structural and mathematical validation on the server, and validates returned specifications again in the browser.
- The expression grammar does not evaluate JavaScript or permit member access, assignments, or statement execution.
- CI runs mocked and local tests. It does not make live provider calls and needs no API or Redis secrets.

## Checks and deployment

Run the same checks used in GitHub Actions:

```bash
npm ci
npm run typecheck
npm test
npm run build
python3 -m unittest discover -s tests -v
```

The workflow runs those commands on pushes and pull requests to `main`. Vercel configuration is included in `vercel.json`; deployments require the project’s own Vercel settings and server-side variables. This repository does not change or claim ownership of the existing deployment. A live demo link is omitted until the active deployment URL can be independently verified.

## Stack

React 19 · TypeScript 5.9 · Three.js 0.187 · Vite 8 · Vitest 5 · Node.js 26 · Python 3.14 · Gemini APIs · Vercel Functions

## License

No project license is included. Unless a license is added, the source is published for inspection and all rights remain with the copyright holder.
