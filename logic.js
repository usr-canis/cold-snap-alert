// Every decision the page makes, with no page in sight. Tested in test/.
(function (root) {
  'use strict';

  const SOON_HOURS = 12;               // "take it with you" covers this many hours
  const SNAP_DROP = { c: 5, f: 9 };    // a day this much colder than today is a cold snap
  const LINE_LIMITS = { c: [-10, 25], f: [14, 77] };

  const toUnit = (celsius, unit) => Math.round(unit === 'f' ? celsius * 9 / 5 + 32 : celsius);
  const toCelsius = (value, unit) => (unit === 'f' ? (value - 32) * 5 / 9 : value);
  const deg = (value) => `${value < 0 ? '\u2212' : ''}${Math.abs(value)}\u00B0`;

  function stepLine(lineC, unit, by) {
    const [low, high] = LINE_LIMITS[unit];
    return toCelsius(Math.min(high, Math.max(low, toUnit(lineC, unit) + by)), unit);
  }

  // Open-Meteo sends times as the place's own wall clock, without an offset.
  // Keeping them as strings avoids mixing them up with the visitor's clock.
  const wallClock = (offsetSeconds, ms) => new Date(ms + offsetSeconds * 1000).toISOString().slice(0, 16);
  const asDate = (iso) => new Date(iso.length === 10 ? `${iso}T12:00Z` : `${iso}Z`);
  const addDay = (date) => new Date(Date.parse(`${date}T12:00Z`) + 86400000).toISOString().slice(0, 10);

  function timeOf(iso, locale) {
    return asDate(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  }
  function dayName(date, now) {
    const today = now.slice(0, 10);
    if (date === today) return 'today';
    if (date === addDay(today)) return 'tomorrow';
    return asDate(date).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' });
  }
  function whenOf(iso, now, locale) {
    const day = dayName(iso.slice(0, 10), now);
    return `${day === 'today' ? '' : `${day} `}at ${timeOf(iso, locale)}`;
  }

  // Raw API answer in, only what we use out. Returns null if it makes no sense.
  function readForecast(raw) {
    const h = raw && raw.hourly, d = raw && raw.daily, c = raw && raw.current;
    const num = Number.isFinite;
    if (!h || !d || !num(raw.utc_offset_seconds)) return null;
    if (![h.time, h.apparent_temperature, d.time, d.apparent_temperature_max, d.apparent_temperature_min].every(Array.isArray)) return null;
    const rain = Array.isArray(h.precipitation_probability) ? h.precipitation_probability : [];
    const hours = h.time
      .map((time, i) => ({ time, feels: h.apparent_temperature[i], rain: num(rain[i]) ? rain[i] : null }))
      .filter((x) => typeof x.time === 'string' && num(x.feels));
    const days = d.time
      .map((date, i) => ({ date, max: d.apparent_temperature_max[i], min: d.apparent_temperature_min[i] }))
      .filter((x) => typeof x.date === 'string' && num(x.max) && num(x.min));
    if (!hours.length || !days.length) return null;
    const current = c && typeof c.time === 'string' && num(c.apparent_temperature)
      ? { time: c.time, feels: c.apparent_temperature } : null;
    return { offset: raw.utc_offset_seconds, current, hours, days };
  }

  // Everything below works in whole degrees of the chosen unit, so the advice
  // can never disagree with the numbers on screen.
  // Returns null when the forecast is too old to say anything about now.
  function assess(forecast, lineC, unit, ms) {
    const now = wallClock(forecast.offset, ms);
    const line = toUnit(lineC, unit);
    const hours = forecast.hours
      .filter((h) => h.time.slice(0, 13) >= now.slice(0, 13))
      .map((h) => ({ ...h, feels: toUnit(h.feels, unit) }));
    const days = forecast.days.filter((d) => d.date >= now.slice(0, 10));
    if (hours.length < SOON_HOURS || !days.length || days[0].date !== now.slice(0, 10)) return null;

    // The live reading beats the hourly value, unless we are showing a saved forecast.
    const live = forecast.current && Math.abs(asDate(now) - asDate(forecast.current.time)) <= 3600000;
    if (live) hours[0].feels = toUnit(forecast.current.feels, unit);

    const isCold = (h) => h.feels <= line;
    const coldNow = isCold(hours[0]);
    const firstCold = hours.find(isCold) || null;
    const soon = hours.slice(0, SOON_HOURS);
    const today = toUnit(days[0].max, unit);
    const outlook = days.map((d) => {
      const max = toUnit(d.max, unit), min = toUnit(d.min, unit);
      return { date: d.date, max, min, change: max - today, cold: min <= line };
    });
    return {
      now, line, unit, hours, coldNow, firstCold, soon,
      feels: hours[0].feels,
      sweater: soon.some(isCold),
      warmsAt: coldNow ? hours.slice(0, 24).find((h) => !isCold(h)) || null : null,
      days: outlook,
      snap: outlook.find((d) => d.cold && -d.change >= SNAP_DROP[unit]) || null,
    };
  }

  function answer(a, locale) {
    const line = `your ${deg(a.line)} sweater line`;
    let title, detail;
    if (a.coldNow) {
      title = 'Don\u2019t forget your sweater!';
      detail = `It feels like ${deg(a.feels)} now, ${a.feels === a.line ? 'right at' : 'under'} ${line}. `
        + (a.warmsAt ? `It gets warmer than that ${whenOf(a.warmsAt.time, a.now, locale)}.` : 'It stays that way for the next 24 hours.');
    } else if (a.sweater) {
      title = 'Don\u2019t forget your sweater!';
      detail = `It feels like ${deg(a.feels)} now, but it turns cold ${whenOf(a.firstCold.time, a.now, locale)}, when it will feel like ${deg(a.firstCold.feels)}.`;
    } else if (a.firstCold) {
      title = 'No sweater yet.';
      detail = `It feels like ${deg(a.feels)} now. It first turns cold ${whenOf(a.firstCold.time, a.now, locale)}, when it will feel like ${deg(a.firstCold.feels)}.`;
    } else {
      title = 'No sweater needed.';
      detail = `It feels like ${deg(a.feels)} now, and nothing in this forecast reaches ${line}.`;
    }
    const snap = a.snap
      ? `Cold snap coming ${dayName(a.snap.date, a.now)}: a high of ${deg(a.snap.max)}, ${deg(-a.snap.change)} colder than today.`
      : 'No cold snap in this forecast.';
    return { title, detail, snap };
  }

  // Layers follow how far the next hours fall below the person's own line.
  function wear(a) {
    const coldest = Math.min(...a.soon.map((h) => h.feels));
    const below = (a.line - coldest) / (a.unit === 'f' ? 1.8 : 1);
    const items = below < 0 ? ['Whatever you like'] : ['Sweater'];
    if (below >= 5) items.push('coat');
    if (below >= 12) items.push('hat and gloves');
    const wet = Math.max(0, ...a.soon.map((h) => h.rain || 0));
    if (wet >= 50) items.push(`something waterproof (${wet}% chance of rain or snow)`);
    return items.join(', ');
  }

  // Names the cold we are warning about, so one warning is given only once.
  function alertKey(a, place) {
    const where = `${place.latitude},${place.longitude}`;
    if (a.sweater) return `${where}|sweater|${a.firstCold.time.slice(0, 10)}`;
    if (a.snap) return `${where}|snap|${a.snap.date}`;
    return null;
  }

  // Open-Meteo refuses with {"error": true, "reason": "..."}.
  function problemFor(status, body) {
    const reason = body && typeof body.reason === 'string' ? body.reason : '';
    if (status === 429 || /limit exceeded/i.test(reason)) {
      const wait = /daily/i.test(reason) ? 'Try again tomorrow.'
        : /hourly/i.test(reason) ? 'Try again in an hour.'
        : /minutely/i.test(reason) ? 'Try again in a minute.' : 'Try again later.';
      return `The free weather service has had too many requests from your network. ${wait}`;
    }
    if (status >= 500) return 'The weather service is having trouble. Try again in a few minutes.';
    return 'The weather service sent an answer this page can\u2019t use. Try again, or pick another place.';
  }

  root.ColdSnap = {
    toUnit, deg, stepLine, timeOf, dayName, readForecast, assess, answer, wear, alertKey, problemFor,
  };
})(globalThis);
