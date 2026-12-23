const test = require('node:test');
const assert = require('node:assert/strict');
require('../logic.js');
const S = globalThis.ColdSnap;

// 09:00 on Monday 2 November 2026 in a place two hours ahead of UTC.
const NOW = Date.UTC(2026, 10, 2, 7, 0);
// feels(day, hour) gives the temperature; the shape is Open-Meteo's.
function forecast(feels, { current, rain = 0 } = {}) {
  const hourly = { time: [], apparent_temperature: [], precipitation_probability: [] };
  const daily = { time: [], apparent_temperature_max: [], apparent_temperature_min: [] };
  for (let d = 0; d < 7; d++) {
    const date = `2026-11-0${d + 2}`;
    const temps = Array.from({ length: 24 }, (_, h) => feels(d, h));
    temps.forEach((t, h) => {
      hourly.time.push(`${date}T${String(h).padStart(2, '0')}:00`);
      hourly.apparent_temperature.push(t);
      hourly.precipitation_probability.push(rain);
    });
    daily.time.push(date);
    daily.apparent_temperature_max.push(Math.max(...temps));
    daily.apparent_temperature_min.push(Math.min(...temps));
  }
  return S.readForecast({
    utc_offset_seconds: 7200, hourly, daily,
    current: { time: '2026-11-02T09:00', apparent_temperature: current ?? feels(0, 9) },
  });
}
const look = (f, line = 12, unit = 'c', ms = NOW) => S.assess(f, line, unit, ms);

test('warm all week: no sweater, no snap, no alert', () => {
  const a = look(forecast(() => 20));
  assert.equal(S.answer(a).title, 'No sweater needed.');
  assert.equal(a.snap, null);
  assert.equal(S.alertKey(a, { latitude: 1, longitude: 2 }), null);
  assert.equal(S.wear(a), 'Whatever you like');
});

test('cold now: says so, and when it warms up', () => {
  const words = S.answer(look(forecast((d, h) => (h < 13 ? 8 : 16))), 'en-GB');
  assert.equal(words.title, 'Don\u2019t forget your sweater!');
  assert.match(words.detail, /8° now.*warmer than that at 13:00/);
});

test('turning cold tonight counts; turning cold after 12 hours does not', () => {
  const tonight = look(forecast((d, h) => (h >= 18 ? 9 : 18)));
  assert.equal(tonight.sweater, true);
  assert.match(S.answer(tonight, 'en-GB').detail, /turns cold at 18:00, when it will feel like 9°/);
  const later = look(forecast((d, h) => (d === 1 && h < 6 ? 9 : 18)));
  assert.equal(later.sweater, false);
  assert.match(S.answer(later, 'en-GB').detail, /tomorrow at 0?0:00/);
});

test('a cold snap needs both a real drop and a day under the line', () => {
  assert.equal(look(forecast((d) => (d === 3 ? 15 : 24))).snap, null, 'drops, but stays warm');
  assert.equal(look(forecast((d) => (d === 3 ? 9 : 13))).snap, null, 'cold, but a 4 degree drop');
  const a = look(forecast((d) => (d >= 3 ? 9 : 14)));
  assert.equal(a.snap.date, '2026-11-05');
  assert.equal(S.answer(a).snap, 'Cold snap coming Thursday: a high of 9°, 5° colder than today.');
});

test('advice agrees with the rounded numbers shown', () => {
  assert.equal(look(forecast(() => 12.4)).coldNow, true);
  assert.equal(look(forecast(() => 12.6)).coldNow, false);
});

test('Fahrenheit: converts, and steps by one shown degree', () => {
  const a = look(forecast((d) => (d === 2 ? 5 : 15)), 12, 'f');
  assert.equal(a.line, 54);
  assert.equal(a.feels, 59);
  assert.equal(a.snap.change, -18);
  assert.equal(S.toUnit(S.stepLine(12, 'f', 1), 'f'), 55);
  assert.equal(S.stepLine(25, 'c', 1), 25);
});

test('layers and rain gear build up', () => {
  assert.equal(S.wear(look(forecast(() => 11))), 'Sweater');
  assert.equal(S.wear(look(forecast(() => 7))), 'Sweater, coat');
  assert.equal(S.wear(look(forecast(() => -3))), 'Sweater, coat, hat and gloves');
  assert.match(S.wear(look(forecast(() => 20, { rain: 70 }))), /waterproof \(70%/);
});

test('the live reading is used only while fresh', () => {
  const f = forecast(() => 18, { current: 10 });
  assert.equal(look(f).feels, 10);
  assert.equal(look(f, 12, 'c', NOW + 3 * 3600000).feels, 18);
});

test('a forecast that has run out gives no answer', () => {
  assert.equal(look(forecast(() => 18), 12, 'c', NOW + 8 * 86400000), null);
});

test('nonsense from the API is rejected', () => {
  for (const raw of [null, {}, { hourly: {}, daily: {}, utc_offset_seconds: 0 }]) assert.equal(S.readForecast(raw), null);
});

test('rate limits are explained, whatever the status code', () => {
  const body = { error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' };
  for (const status of [200, 400, 429]) assert.match(S.problemFor(status, body), /too many requests.*tomorrow/);
  assert.match(S.problemFor(503, null), /having trouble/);
});
