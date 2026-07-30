# Chart the Stock Market

A full-stack, real-time stock board. Add a symbol, watch its trend line
appear on a shared chart, remove it whenever you like, and see every other
connected viewer's changes land instantly through a WebSocket.

Built for the freeCodeCamp "Chart the Stock Market" take-home project.

## User stories covered

- **View a graph** of recent trend lines for every added stock (rendered as
  an SVG line chart, normalized to % change so different price ranges stay
  comparable on one graph).
- **Add stocks** by symbol name.
- **Remove stocks**.
- **See changes in real time** when any other connected user adds or removes
  a stock, or when prices tick - all pushed over a **WebSocket** (`/ws`) to
  every open browser tab.

## Price data: Alpha Vantage API

Quotes and daily history come from the
[Alpha Vantage API](https://www.alphavantage.co/) when `ALPHA_VANTAGE_API_KEY`
is set. **Without a key, the server generates a deterministic simulated price
series per symbol** (same symbol always starts at the same "price"), plus a
small live tick every few seconds, so the whole app - including the
real-time sync - still works end to end without any external credentials.
The UI's status line tells you which mode is active.

## Running locally

```bash
npm install
cp .env.example .env   # then add your ALPHA_VANTAGE_API_KEY (optional)
npm start
```

Then open http://localhost:3000 in two browser tabs to see the real-time
sync in action - add or remove a symbol in one tab and watch it appear in
the other.

## Environment variables

| Variable                | Required | Description                                             |
|--------------------------|----------|-----------------------------------------------------------|
| `ALPHA_VANTAGE_API_KEY`  | No       | Alpha Vantage API key. Without it, simulated data is used. |
| `PORT`                   | No       | Port to listen on (default `3000`).                       |

## Tech

- Node.js + Express + `ws` (shared WebSocket server, mounted at `/ws`)
- Vanilla HTML/CSS/JS frontend (hand-rolled SVG chart, no charting library or build step)
- In-memory shared state (swap in a real database if you need persistence)

## Deploying

Any Node host that supports WebSockets works (Render, Railway, Fly.io, a VPS,
etc. - note that some serverless/edge platforms don't support long-lived
WebSocket connections):

1. Push this project to its own git repo.
2. Set `ALPHA_VANTAGE_API_KEY` in the host's environment variable settings (optional).
3. Set the start command to `npm start`.
