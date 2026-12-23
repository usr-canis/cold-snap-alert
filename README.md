# Cold Snap Alert

For anyone about to walk out of the door: see at a glance whether to take a sweater, and whether a cold snap is coming.

Pick a city, or share your location. You get one answer first ("Don't forget your sweater!"), then the hours and days behind it. No account and no key. Forecasts come from [Open-Meteo](https://open-meteo.com/).

## How it decides

Everything uses the feels-like temperature.

- **Sweater:** it reaches your sweater line now or within the next 12 hours. The line starts at 12°C (54°F) and you can move it.
- **Cold snap:** the first day in the seven-day forecast whose high is at least 5°C (9°F) below today's, and whose low reaches your sweater line.
- **What to wear:** a coat from 5°C under your line, a hat and gloves from 12°C under it, and something waterproof when rain or snow is at least 50% likely.

## Use it

It is a plain static page with no build step. Publish the folder on GitHub Pages, or run it locally:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Test

With Node 20 or later:

```sh
node --test
```

The tests cover the decisions in `logic.js` with made-up forecasts. They do not call the live service.

## Limits

- Notifications work only while the page is open. It checks every 30 minutes, and the browser may slow that down in a background tab. Some phone browsers do not let web pages send them at all.
- Open-Meteo's free service is for non-commercial use and limits requests per network. The page says so when the limit is reached, and shows the last saved forecast if it still can.
- This is a sweater reminder, not a severe weather warning. For dangerous cold, follow your national weather service.

## Privacy

Your place, settings and last forecast stay in your browser. The city name or coordinates go to Open-Meteo to get the forecast. Your own location is asked for only when you press the button, and is rounded to about 1 km first.

## Credits

[Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Place names from [GeoNames](https://www.geonames.org/).
