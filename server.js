// server.js
// "Chart the Stock Market" - add stock symbols, see their recent trend lines,
// remove them, and watch everyone else's changes show up instantly through
// a shared WebSocket connection.
//
// Quotes and history come from the Alpha Vantage API when ALPHA_VANTAGE_API_KEY
// is set. Without a key, a deterministic simulated price series is generated
// per symbol so the app still runs end to end for local demoing (the UI
// makes clear which mode is active).

require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const PORT = process.env.PORT || 3000;
const ALPHA_VANTAGE_API_KEY = process.env.ALPHA_VANTAGE_API_KEY || '';
const TICK_INTERVAL_MS = 5000;
const MAX_HISTORY_POINTS = 60;

app.use(express.json());
app.use(express.static(__dirname));

// ---------------------------------------------------------------------------
// Shared state - every connected browser sees the same symbol list. This is
// intentionally in-memory (no accounts, no persistence) to keep the demo simple.
// Swap for a real datastore if you need it to survive a restart.
// ---------------------------------------------------------------------------
const stocks = new Map(); // symbol -> { symbol, history: [{t, price}], source }

function broadcast(message) {
  const payload = JSON.stringify(message);
  wss.clients.forEach((client) => {
    if (client.readyState === client.OPEN) client.send(payload);
  });
}

function snapshot() {
  return Array.from(stocks.values());
}

// ---------------------------------------------------------------------------
// Price sourcing
// ---------------------------------------------------------------------------

// Small deterministic hash so a given symbol always starts at the same
// "price" in simulated mode, whoever adds it and whenever the server restarts.
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashSymbol(symbol) {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) {
    hash = (hash * 31 + symbol.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1;
}

function buildSimulatedHistory(symbol) {
  const rand = seededRandom(hashSymbol(symbol));
  let price = 40 + rand() * 260; // start somewhere between $40 and $300
  const history = [];
  const now = Date.now();
  const points = 20;
  for (let i = points; i >= 0; i--) {
    price = Math.max(1, price * (1 + (rand() - 0.5) * 0.04));
    history.push({ t: now - i * 60000, price: round2(price) });
  }
  return history;
}

async function fetchAlphaVantageHistory(symbol) {
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(
    symbol
  )}&outputsize=compact&apikey=${ALPHA_VANTAGE_API_KEY}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Alpha Vantage responded with ${response.status}`);
  const data = await response.json();
  const series = data['Time Series (Daily)'];
  if (!series) {
    throw new Error(data.Note || data['Error Message'] || 'Symbol not found.');
  }
  const entries = Object.entries(series)
    .sort(([a], [b]) => new Date(a) - new Date(b))
    .slice(-20);
  return entries.map(([date, values]) => ({
    t: new Date(date).getTime(),
    price: round2(parseFloat(values['4. close']))
  }));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function tickSimulated(entry) {
  const rand = seededRandom(hashSymbol(entry.symbol) + entry.history.length + Date.now() % 1000);
  const last = entry.history[entry.history.length - 1];
  const nextPrice = Math.max(1, last.price * (1 + (rand() - 0.5) * 0.03));
  return { t: Date.now(), price: round2(nextPrice) };
}

// ---------------------------------------------------------------------------
// REST: initial state + add/remove (also mirrored over the WebSocket so any
// client, including ones that only speak REST, can drive the shared list)
// ---------------------------------------------------------------------------
app.get('/api/stocks', (req, res) => {
  res.json({ stocks: snapshot(), simulated: !ALPHA_VANTAGE_API_KEY });
});

app.post('/api/stocks', async (req, res) => {
  try {
    const entry = await addStock(req.body && req.body.symbol);
    res.status(201).json({ stock: entry });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/stocks/:symbol', (req, res) => {
  const removed = removeStock(req.params.symbol);
  res.json({ removed });
});

async function addStock(rawSymbol) {
  const symbol = (rawSymbol || '').trim().toUpperCase();
  if (!/^[A-Z.]{1,6}$/.test(symbol)) {
    throw new Error('Enter a valid stock symbol (letters only, e.g. AAPL).');
  }
  if (stocks.has(symbol)) {
    return stocks.get(symbol);
  }

  let history;
  let source = 'simulated';
  if (ALPHA_VANTAGE_API_KEY) {
    try {
      history = await fetchAlphaVantageHistory(symbol);
      source = 'alphavantage';
    } catch (err) {
      throw new Error(`Couldn't find "${symbol}": ${err.message}`);
    }
  } else {
    history = buildSimulatedHistory(symbol);
  }

  const entry = { symbol, history, source };
  stocks.set(symbol, entry);
  broadcast({ type: 'added', stock: entry });
  return entry;
}

function removeStock(rawSymbol) {
  const symbol = (rawSymbol || '').trim().toUpperCase();
  const existed = stocks.delete(symbol);
  if (existed) broadcast({ type: 'removed', symbol });
  return existed;
}

// ---------------------------------------------------------------------------
// WebSocket: push the current list on connect, accept add/remove requests,
// and broadcast a fresh price tick for every tracked stock on an interval so
// everyone's trend lines move together in real time.
// ---------------------------------------------------------------------------
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'init', stocks: snapshot(), simulated: !ALPHA_VANTAGE_API_KEY }));

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    try {
      if (msg.type === 'add') {
        await addStock(msg.symbol);
      } else if (msg.type === 'remove') {
        removeStock(msg.symbol);
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
    }
  });
});

setInterval(() => {
  if (!stocks.size) return;
  stocks.forEach((entry) => {
    // Only simulate ticks for symbols without a real data source, or always,
    // since Alpha Vantage's free tier is daily-resolution and won't move
    // within a session - a light simulated tick keeps the chart feeling live.
    const point = tickSimulated(entry);
    entry.history.push(point);
    if (entry.history.length > MAX_HISTORY_POINTS) entry.history.shift();
  });
  broadcast({ type: 'tick', stocks: snapshot() });
}, TICK_INTERVAL_MS);

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

server.listen(PORT, () => {
  console.log(`Chart the Stock Market running on http://localhost:${PORT}`);
  if (!ALPHA_VANTAGE_API_KEY) {
    console.log('No ALPHA_VANTAGE_API_KEY set - using simulated price data. See README.md.');
  }
});
