(() => {
  'use strict';

  const S = globalThis.ColdSnap;
  const $ = (id) => document.getElementById(id);
  const FORECAST = 'https://api.open-meteo.com/v1/forecast';
  const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
  const REFRESH_MS = 30 * 60 * 1000;
  const TIMEOUT_MS = 15000;

  // ---- Remembered in this browser -----------------------------------------
  const KEY = 'cold-snap-alert';
  const saved = { place: null, unit: null, lineC: 12, notify: false, seen: null, told: null, forecast: null, fetchedAt: 0 };
  try {
    const old = JSON.parse(localStorage.getItem(KEY));
    if (old && typeof old === 'object') for (const k of Object.keys(saved)) if (k in old) saved[k] = old[k];
  } catch { /* first visit, or storage is blocked */ }
  if (!['c', 'f'].includes(saved.unit)) saved.unit = /-(US|LR|BS|BZ|KY|PW)\b/.test(navigator.language) ? 'f' : 'c';
  if (!Number.isFinite(saved.lineC)) saved.lineC = 12;
  const validPlace = (p) => p && typeof p.name === 'string' && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);
  if (!validPlace(saved.place)) saved.place = saved.forecast = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* still works, just forgets */ } };

  let view = null;      // the latest assessment on screen
  let picking = !saved.place;
  let latest = 0;       // number of the newest request; older answers are ignored

  // ---- Talking to Open-Meteo ----------------------------------------------
  async function ask(base, params) {
    if (navigator.onLine === false) throw new Error('You\u2019re offline. Connect to the internet and try again.');
    let response, body;
    try {
      response = await fetch(`${base}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw new Error(e.name === 'TimeoutError'
        ? 'The weather service took too long to answer. Try again.'
        : 'Couldn\u2019t reach the weather service. Check your connection and try again.');
    }
    try { body = await response.json(); } catch { body = null; }
    if (!response.ok || !body || body.error) throw new Error(S.problemFor(response.status, body));
    return body;
  }

  async function refresh() {
    if (!saved.place) return;
    const turn = ++latest;
    if (!view) say('Checking the forecast\u2026');
    $('retry').disabled = true;
    try {
      const raw = await ask(FORECAST, {
        latitude: saved.place.latitude,
        longitude: saved.place.longitude,
        current: 'apparent_temperature',
        hourly: 'apparent_temperature,precipitation_probability',
        daily: 'apparent_temperature_max,apparent_temperature_min',
        timezone: 'auto',
        forecast_days: 7,
      });
      if (turn !== latest) return;
      const forecast = S.readForecast(raw);
      if (!forecast) throw new Error(S.problemFor(200, raw));
      saved.forecast = forecast;
      saved.fetchedAt = Date.now();
      save();
      say('');
      render();
      if (!view) throw new Error(S.problemFor(200, raw));
      tell();
    } catch (e) {
      if (turn !== latest) return;
      render();
      say(view ? `${e.message} Showing the forecast saved ${ago(saved.fetchedAt)}.` : e.message, refresh);
    } finally {
      if (turn === latest) $('retry').disabled = false;
    }
  }

  // ---- Choosing a place ---------------------------------------------------
  async function search(name) {
    const turn = ++latest;
    showResults([]);
    say('Looking for that city\u2026');
    try {
      const body = await ask(GEOCODE, { name, count: 6, language: 'en', format: 'json' });
      if (turn !== latest) return;
      const found = (Array.isArray(body.results) ? body.results : []).filter(validPlace);
      if (!found.length) say(`No city called \u201C${name}\u201D found. Check the spelling, or try a bigger city nearby.`);
      else {
        say(found.length === 1 ? 'Found one place. Choose it to see the forecast.' : `Found ${found.length} places. Which one is yours?`);
        showResults(found);
      }
    } catch (e) {
      if (turn === latest) say(e.message, () => search(name));
    }
  }

  function showResults(found) {
    $('results').hidden = !found.length;
    $('results').replaceChildren(...found.map((p) => {
      const region = [p.admin1, p.country].filter((x) => x && x !== p.name).join(', ');
      const button = el('button', { type: 'button' }, p.name, ' ', el('span', {}, region));
      button.addEventListener('click', () => choose({ name: [p.name, p.country].filter(Boolean).join(', '), latitude: p.latitude, longitude: p.longitude }));
      return el('li', {}, button);
    }));
  }

  function locate() {
    if (!navigator.geolocation) { say('This browser can\u2019t share your location. Search for your city instead.'); return; }
    const turn = ++latest;
    say('Finding your location\u2026');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (turn !== latest) return;
      const rough = (x) => Math.round(x * 100) / 100;
      choose({ name: 'Your location', latitude: rough(coords.latitude), longitude: rough(coords.longitude) });
    }, (error) => {
      if (turn !== latest) return;
      say(error.code === 1
        ? 'Location is turned off for this page. Search for your city instead, or allow it in your browser\u2019s site settings.'
        : 'Couldn\u2019t find your location. Search for your city instead.');
      $('city').focus();
    }, { timeout: 12000, maximumAge: 600000 });
  }

  function choose(place) {
    Object.assign(saved, { place, forecast: null, fetchedAt: 0, seen: null, told: null });
    save();
    picking = false;
    $('city').value = '';
    showResults([]);
    render();
    $('change').focus();
    refresh();
  }

  function setPicking(on) {
    latest++;
    picking = on;
    say('');
    showResults([]);
    render();
    (on ? $('city') : $('change')).focus();
    if (!on && !view) refresh();
  }

  // ---- Drawing the page ---------------------------------------------------
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  }
  function svg(tag, attrs = {}, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function ago(ms) {
    const minutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }

  let retryWith = null;
  function say(message, retry = null) {
    $('notice').hidden = !message;
    $('status').textContent = message;
    $('retry').hidden = !retry;
    retryWith = retry;
  }

  function render() {
    view = saved.place && saved.forecast ? S.assess(saved.forecast, saved.lineC, saved.unit, Date.now()) : null;

    $('where').hidden = !saved.place || picking;
    $('place-name').textContent = saved.place ? saved.place.name : '';
    $('picker').hidden = !picking;
    // Messages belong next to whatever the person is doing.
    if (picking) $('search').after($('notice')); else $('forecast').before($('notice'));
    $('cancel').hidden = !saved.place;
    $('forecast').hidden = !view;
    $('snap').hidden = $('wear').hidden = !view;
    $('updated').textContent = view ? `Forecast updated ${ago(saved.fetchedAt)}.` : '';

    if (view) {
      const words = S.answer(view);
      $('title').textContent = words.title;
      $('detail').textContent = words.detail;
      $('snap').textContent = words.snap;
      $('snap').classList.toggle('coming', !!view.snap);
      $('wear-list').textContent = S.wear(view);
      document.title = `${words.title} Cold Snap Alert`;
      drawChart();
      drawHours();
      drawDays();
    } else {
      $('title').textContent = 'Do you need a sweater?';
      $('detail').textContent = saved.place && !picking
        ? `The forecast for ${saved.place.name} will show here.`
        : 'Pick a place to find out, and to see if a cold snap is coming.';
      document.title = 'Cold Snap Alert';
    }
    const key = view && S.alertKey(view, saved.place);
    $('sweater').classList.toggle('off', !!view && !view.sweater);
    $('got-it').hidden = !key || saved.seen === key;
    $('stay-warm').hidden = !key || saved.seen !== key;

    $('line').textContent = `${S.deg(S.toUnit(saved.lineC, saved.unit))}${saved.unit.toUpperCase()}`;
    $('colder').disabled = S.stepLine(saved.lineC, saved.unit, -1) >= saved.lineC;
    $('warmer').disabled = S.stepLine(saved.lineC, saved.unit, 1) <= saved.lineC;
    for (const radio of document.getElementsByName('unit')) radio.checked = radio.value === saved.unit;
    renderNotify();
  }

  function drawChart() {
    const box = $('chart');
    const hours = view.hours.slice(0, 25);
    const W = box.clientWidth, H = 220, L = 36, R = 12, T = 24, B = 28;
    if (!W || hours.length < 2) return;
    const temps = hours.map((h) => h.feels);
    const low = Math.min(...temps, view.line) - 2, high = Math.max(...temps, view.line) + 2;
    const x = (i) => L + (W - L - R) * i / (hours.length - 1);
    const y = (t) => T + (H - T - B) * (high - t) / (high - low);
    const path = temps.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(t).toFixed(1)}`).join('');
    const lineY = y(view.line);

    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `Feels-like temperature for the next 24 hours, from ${S.deg(Math.min(...temps))} to ${S.deg(Math.max(...temps))}. Your sweater line is ${S.deg(view.line)}.` });
    const clip = svg('clipPath', { id: 'below' });
    clip.append(svg('rect', { x: 0, y: lineY, width: W, height: H }));
    chart.append(clip);

    const step = [2, 5, 10, 20].find((s) => (high - low) / s <= 5) || 40;
    for (let t = Math.ceil(low / step) * step; t <= high; t += step) {
      chart.append(svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(t), y2: y(t) }));
      chart.append(svg('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end' }, S.deg(t)));
    }
    const every = W < 560 ? 6 : 3;
    for (let i = 0; i < hours.length; i += every) {
      const anchor = i === 0 ? 'start' : i === hours.length - 1 ? 'end' : 'middle';
      chart.append(svg('text', { x: x(i), y: H - 6, 'text-anchor': anchor }, i ? S.timeOf(hours[i].time) : 'Now'));
    }
    chart.append(svg('path', { class: 'under', 'clip-path': 'url(#below)', d: `${path}L${x(hours.length - 1)} ${lineY}L${x(0)} ${lineY}Z` }));
    chart.append(svg('line', { class: 'limit', x1: L, x2: W - R, y1: lineY, y2: lineY }));
    chart.append(svg('path', { class: 'temp', d: path }));
    // Put the label over the end where the curve is furthest from the line.
    const gap = (part) => Math.min(...part.map((t) => Math.abs(y(t) - lineY)));
    const atEnd = gap(temps.slice(-8)) > gap(temps.slice(0, 8));
    const curveAbove = (atEnd ? temps.at(-1) : temps[0]) > view.line;
    chart.append(svg('text', { class: 'strong', x: atEnd ? W - R : L + 4, y: lineY + (curveAbove ? 17 : -7), 'text-anchor': atEnd ? 'end' : 'start' }, `Sweater line ${S.deg(view.line)}`));

    const cursor = svg('line', { class: 'cursor', y1: T, y2: H - B, visibility: 'hidden' });
    const dot = svg('circle', { r: 5, cx: x(0), cy: y(temps[0]) });
    chart.append(cursor, dot);

    const rest = 'Feels-like temperature, with wind and damp counted in.';
    $('readout').textContent = rest;
    box.onpointermove = box.onpointerdown = (e) => {
      const at = (e.clientX - box.getBoundingClientRect().left - L) / (W - L - R) * (hours.length - 1);
      const i = Math.max(0, Math.min(hours.length - 1, Math.round(at)));
      for (const k of ['x1', 'x2']) cursor.setAttribute(k, x(i));
      cursor.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i));
      dot.setAttribute('cy', y(temps[i]));
      $('readout').textContent = `${i ? S.timeOf(hours[i].time) : 'Now'}: feels like ${S.deg(temps[i])}${hours[i].rain === null ? '' : `, ${hours[i].rain}% chance of rain or snow`}`;
    };
    box.onpointerleave = () => {
      cursor.setAttribute('visibility', 'hidden');
      dot.setAttribute('cx', x(0));
      dot.setAttribute('cy', y(temps[0]));
      $('readout').textContent = rest;
    };
    box.replaceChildren(chart);
  }

  function drawHours() {
    $('hours').replaceChildren(...view.hours.slice(0, 25).map((h, i) => el('tr', {},
      el('th', { scope: 'row' }, i ? S.timeOf(h.time) : 'Now'),
      el('td', {}, `${S.deg(h.feels)}${h.feels <= view.line ? ' (sweater)' : ''}`),
      el('td', {}, h.rain === null ? 'No data' : `${h.rain}%`))));
  }

  function drawDays() {
    const low = Math.min(view.line, ...view.days.map((d) => d.min));
    const high = Math.max(view.line, ...view.days.map((d) => d.max));
    const pos = (t) => (t - low) / (high - low || 1) * 100;
    $('days').replaceChildren(...view.days.map((d, i) => {
      const bar = el('i'), mark = el('b'), track = el('span', { class: 'track', 'aria-hidden': 'true' }, bar, mark);
      bar.style.left = `min(${pos(d.min)}%, 100% - 8px)`;
      bar.style.width = `${pos(d.max) - pos(d.min)}%`;
      mark.style.left = `${pos(view.line)}%`;
      const snap = d === view.snap;
      const change = i === 0 ? '' : d.change === 0 ? 'Same high as today'
        : `${S.deg(Math.abs(d.change))} ${d.change < 0 ? 'colder' : 'warmer'} than today`;
      return el('li', {},
        el('span', { class: 'day' }, S.dayName(d.date, view.now)),
        el('span', { class: 'span' }, el('span', {}, S.deg(d.min)), track, el('span', {}, S.deg(d.max))),
        el('span', { class: snap ? 'change snap' : 'change' }, snap ? `Cold snap: ${change}` : change));
    }));
  }

  // ---- Notifications (only while this page is open) -------------------------
  const canNotify = 'Notification' in window;
  function renderNotify(problem) {
    const denied = canNotify && Notification.permission === 'denied';
    const on = canNotify && saved.notify && Notification.permission === 'granted';
    $('notify').hidden = !canNotify || denied;
    $('notify').textContent = on ? 'Turn off' : 'Turn on';
    $('notify-note').textContent = problem
      || (!canNotify ? 'This browser doesn\u2019t offer notifications on web pages.'
        : denied ? 'Your browser is blocking notifications for this page. You can allow them in its site settings.'
        : on ? 'On. Keep this page open: it checks every 30 minutes and can\u2019t warn you once it is closed.'
        : 'Get a nudge when it is about to turn cold. Works only while this page is open.');
  }
  async function toggleNotify() {
    if (saved.notify && Notification.permission === 'granted') saved.notify = false;
    else {
      saved.notify = await Notification.requestPermission() === 'granted';
      // What is on screen right now is not news.
      saved.told = view && S.alertKey(view, saved.place);
    }
    save();
    renderNotify();
  }
  function tell() {
    const key = view && S.alertKey(view, saved.place);
    if (!key || !saved.notify || !canNotify || Notification.permission !== 'granted') return;
    if (key === saved.told || key === saved.seen) return;
    const words = S.answer(view);
    try {
      new Notification(view.sweater ? words.title : 'Cold snap coming', {
        body: view.sweater ? words.detail : words.snap, tag: 'cold-snap', icon: 'icon.svg',
      });
      saved.told = key;
      save();
    } catch {
      saved.notify = false;
      save();
      renderNotify('This browser doesn\u2019t let web pages send notifications directly.');
    }
  }

  // ---- Buttons and timers ---------------------------------------------------
  $('search').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('city').value.trim();
    if (name.length < 2) say('Type at least two letters of the city\u2019s name.');
    else search(name);
  });
  $('locate').addEventListener('click', locate);
  $('change').addEventListener('click', () => setPicking(true));
  $('cancel').addEventListener('click', () => setPicking(false));
  $('retry').addEventListener('click', () => retryWith && retryWith());
  $('got-it').addEventListener('click', () => {
    saved.seen = S.alertKey(view, saved.place);
    save();
    render();
    $('stay-warm').focus();
  });
  const step = (by) => { saved.lineC = S.stepLine(saved.lineC, saved.unit, by); save(); render(); };
  $('colder').addEventListener('click', () => step(-1));
  $('warmer').addEventListener('click', () => step(1));
  for (const radio of document.getElementsByName('unit')) {
    radio.addEventListener('change', () => { saved.unit = radio.value; save(); render(); });
  }
  $('notify').addEventListener('click', toggleNotify);

  let width = innerWidth;
  addEventListener('resize', () => {
    if (innerWidth !== width) { width = innerWidth; if (view) drawChart(); }
  });
  const refreshIfOld = () => { if (saved.place && !picking && Date.now() - saved.fetchedAt >= REFRESH_MS) refresh(); };
  addEventListener('online', () => { if (saved.place && !picking) refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshIfOld(); });
  setInterval(() => {
    if (view) $('updated').textContent = `Forecast updated ${ago(saved.fetchedAt)}.`;
    refreshIfOld();
  }, 60000);

  render();
  if (saved.place) { if (view) refreshIfOld(); else refresh(); }
})();
