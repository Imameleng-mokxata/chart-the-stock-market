(() => {
  const PALETTE = [
    '#8b5e3c', '#2f6f6f', '#b8862f', '#3a5a78',
    '#7a3b46', '#4c6b3a', '#8a6d9b', '#a15c2b'
  ];

  const state = {
    stocks: new Map(), // symbol -> { symbol, history, source }
    colors: new Map(), // symbol -> hex
    simulated: true,
    ws: null
  };

  const connStatus = document.getElementById('conn-status');
  const tapeRow = document.getElementById('tape-row');
  const addForm = document.getElementById('add-form');
  const symbolInput = document.getElementById('symbol-input');
  const addStatus = document.getElementById('add-status');
  const legend = document.getElementById('legend');
  const legendItemTemplate = document.getElementById('legend-item-template');
  const chartGrid = document.getElementById('chart-grid');
  const chartLines = document.getElementById('chart-lines');

  const CHART_W = 800;
  const CHART_H = 420;
  const MARGIN = { top: 20, bottom: 20, left: 10, right: 10 };

  function colorFor(symbol) {
    if (!state.colors.has(symbol)) {
      state.colors.set(symbol, PALETTE[state.colors.size % PALETTE.length]);
    }
    return state.colors.get(symbol);
  }

  function setStatus(text, mode) {
    connStatus.textContent = text;
    connStatus.classList.remove('is-live', 'is-down');
    if (mode) connStatus.classList.add(mode);
  }

  function setStocks(list) {
    state.stocks = new Map(list.map((s) => [s.symbol, s]));
    list.forEach((s) => colorFor(s.symbol));
    renderAll();
  }

  function upsertStock(stock) {
    state.stocks.set(stock.symbol, stock);
    colorFor(stock.symbol);
    renderAll();
  }

  function dropStock(symbol) {
    state.stocks.delete(symbol);
    renderAll();
  }

  function renderAll() {
    renderTape();
    renderLegend();
    renderChart();
  }

  function pctChange(history) {
    const base = history[0].price;
    return history.map((p) => ({ t: p.t, pct: base ? ((p.price - base) / base) * 100 : 0, price: p.price }));
  }

  // ------------------------------------------------------------ Ticker tape ------------------------------------------------------------
  function renderTape() {
    const stocks = Array.from(state.stocks.values());
    tapeRow.innerHTML = '';
    if (!stocks.length) {
      const span = document.createElement('span');
      span.className = 'tape__empty';
      span.textContent = "Add a symbol below to start the tape\u2026";
      tapeRow.appendChild(span);
      return;
    }

    const makeItems = () => stocks.map((s) => {
      const series = pctChange(s.history);
      const last = series[series.length - 1];
      const up = last.pct >= 0;
      const item = document.createElement('span');
      item.className = 'tape__item';
      item.innerHTML = `<span class="tape__sym">${s.symbol}</span>$${last.price.toFixed(2)} <span class="${up ? 'tape__up' : 'tape__down'}">${up ? '\u25B2' : '\u25BC'} ${Math.abs(last.pct).toFixed(2)}%</span>`;
      return item;
    });
    // duplicate the run so the CSS marquee (-50%) loops seamlessly
    makeItems().forEach((el) => tapeRow.appendChild(el));
    makeItems().forEach((el) => tapeRow.appendChild(el));
  }

  // ------------------------------------------------------------ Legend ------------------------------------------------------------
  function renderLegend() {
    const stocks = Array.from(state.stocks.values());
    legend.innerHTML = '';
    if (!stocks.length) {
      const li = document.createElement('li');
      li.className = 'legend__empty';
      li.textContent = 'No stocks on the board yet.';
      legend.appendChild(li);
      return;
    }
    stocks.forEach((s) => {
      const series = pctChange(s.history);
      const last = series[series.length - 1];
      const up = last.pct >= 0;
      const node = legendItemTemplate.content.cloneNode(true);
      node.querySelector('.legend__swatch').style.background = colorFor(s.symbol);
      node.querySelector('.legend__symbol').textContent = s.symbol;
      node.querySelector('.legend__price').textContent = `$${last.price.toFixed(2)}`;
      const change = node.querySelector('.legend__change');
      change.textContent = `${up ? '+' : ''}${last.pct.toFixed(2)}%`;
      change.classList.add(up ? 'is-up' : 'is-down');
      node.querySelector('.legend__remove').addEventListener('click', () => removeSymbol(s.symbol));
      legend.appendChild(node);
    });
  }

  // ------------------------------------------------------------ Chart ------------------------------------------------------------
  function renderChart() {
    const stocks = Array.from(state.stocks.values());
    chartGrid.innerHTML = '';
    chartLines.innerHTML = '';

    if (!stocks.length) {
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', CHART_W / 2);
      text.setAttribute('y', CHART_H / 2);
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('fill', '#5b564c');
      text.setAttribute('font-family', 'IBM Plex Mono, monospace');
      text.setAttribute('font-size', '16');
      text.textContent = 'Add a stock to see its trend line here.';
      chartGrid.appendChild(text);
      return;
    }

    const seriesList = stocks.map((s) => ({ symbol: s.symbol, series: pctChange(s.history) }));
    const allPts = seriesList.flatMap((s) => s.series);
    const minT = Math.min(...allPts.map((p) => p.t));
    const maxT = Math.max(...allPts.map((p) => p.t));
    const maxAbsPct = Math.max(5, ...allPts.map((p) => Math.abs(p.pct)));

    const innerW = CHART_W - MARGIN.left - MARGIN.right;
    const innerH = CHART_H - MARGIN.top - MARGIN.bottom;

    const xFor = (t) => MARGIN.left + (maxT === minT ? innerW / 2 : ((t - minT) / (maxT - minT)) * innerW);
    const yFor = (pct) => MARGIN.top + innerH / 2 - (pct / maxAbsPct) * (innerH / 2);

    // grid: zero line + two guide lines above/below
    [-maxAbsPct, 0, maxAbsPct].forEach((pct) => {
      const y = yFor(pct);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', MARGIN.left);
      line.setAttribute('x2', CHART_W - MARGIN.right);
      line.setAttribute('y1', y);
      line.setAttribute('y2', y);
      line.setAttribute('stroke', pct === 0 ? '#23262b' : '#cabf9f');
      line.setAttribute('stroke-width', pct === 0 ? '1.4' : '1');
      line.setAttribute('stroke-dasharray', pct === 0 ? '' : '4 4');
      chartGrid.appendChild(line);

      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', MARGIN.left + 4);
      label.setAttribute('y', y - 4);
      label.setAttribute('font-family', 'IBM Plex Mono, monospace');
      label.setAttribute('font-size', '11');
      label.setAttribute('fill', '#5b564c');
      label.textContent = `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
      chartGrid.appendChild(label);
    });

    seriesList.forEach(({ symbol, series }) => {
      const d = series
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(p.t).toFixed(2)} ${yFor(p.pct).toFixed(2)}`)
        .join(' ');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', colorFor(symbol));
      path.setAttribute('stroke-width', '2.5');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      chartLines.appendChild(path);

      const last = series[series.length - 1];
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', xFor(last.t));
      dot.setAttribute('cy', yFor(last.pct));
      dot.setAttribute('r', '3.5');
      dot.setAttribute('fill', colorFor(symbol));
      chartLines.appendChild(dot);
    });
  }

  // ------------------------------------------------------------ Networking ------------------------------------------------------------
  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws`);
    state.ws = ws;

    ws.addEventListener('open', () => {
      setStatus(state.simulated ? 'live \u2014 simulated feed' : 'live \u2014 alpha vantage feed', 'is-live');
    });

    ws.addEventListener('close', () => {
      setStatus('disconnected \u2014 reconnecting\u2026', 'is-down');
      setTimeout(connect, 2000);
    });

    ws.addEventListener('error', () => ws.close());

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.type === 'init') {
        state.simulated = msg.simulated;
        setStatus(state.simulated ? 'live \u2014 simulated feed' : 'live \u2014 alpha vantage feed', 'is-live');
        setStocks(msg.stocks);
      } else if (msg.type === 'added') {
        upsertStock(msg.stock);
      } else if (msg.type === 'removed') {
        dropStock(msg.symbol);
      } else if (msg.type === 'tick') {
        setStocks(msg.stocks);
      } else if (msg.type === 'error') {
        addStatus.textContent = msg.message;
      }
    });
  }

  function addSymbol(symbol) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      addStatus.textContent = "Not connected yet \u2014 try again in a moment.";
      return;
    }
    addStatus.textContent = '';
    state.ws.send(JSON.stringify({ type: 'add', symbol }));
  }

  function removeSymbol(symbol) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    state.ws.send(JSON.stringify({ type: 'remove', symbol }));
  }

  addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const symbol = symbolInput.value.trim().toUpperCase();
    if (!symbol) return;
    addSymbol(symbol);
    symbolInput.value = '';
  });

  renderAll();
  connect();
})();
