import React, { useState } from 'react';
import { Bot, Play, Send } from 'lucide-react';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const numberBeforeUnit = (text, unit) => {
  const match = text.match(new RegExp(`([+-]?\\d+(?:\\.\\d+)?)\\s*${unit}`, 'i'));
  return match ? Number(match[1]) : null;
};

function forecastDayOffset(text) {
  const input = text.toLowerCase();
  if (/day after tomorrow/.test(input)) return 2;
  const inDays = input.match(/(?:(?:in|after)\s+(\d+)\s+days?|([0-9]+)\s+days?\s+from\s+now)/);
  if (inDays) return Number(inDays[1] || inDays[2]);
  if (/tomorrow|tmrw/.test(input)) return 1;
  return 0;
}

async function answerForecastQuestion(text, city) {
  if (!city) return null;
  const input = text.toLowerCase();
  const asksDust = /dust|air quality|pollution|pm\s*10|pm\s*2/.test(input);
  const asksWeather = /rain|precip|weather|outside|go out|temperature|hot|cold|wind|sun|forecast|chance/.test(input);
  if (!asksDust && !asksWeather) return null;

  const offset = forecastDayOffset(input);
  const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
  weatherUrl.search = new URLSearchParams({
    latitude: city.lat,
    longitude: city.lon,
    daily: 'precipitation_probability_max,precipitation_sum,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,weather_code',
    forecast_days: '7',
    timezone: 'auto',
  });
  const airUrl = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  airUrl.search = new URLSearchParams({
    latitude: city.lat,
    longitude: city.lon,
    hourly: 'pm10,pm2_5',
    forecast_days: '5',
    timezone: 'auto',
  });

  try {
    const weatherResponse = await fetch(weatherUrl);
    if (!weatherResponse.ok) throw new Error('Weather forecast request failed');
    const weather = await weatherResponse.json();
    const day = weather.daily;
    const date = day?.time?.[offset];
    if (!date) return `I can only check the next 7 days for ${city.name}. Try asking about a nearer date.`;
    const label = offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : `in ${offset} days (${date})`;
    const chance = day.precipitation_probability_max?.[offset];
    const rainMm = day.precipitation_sum?.[offset];
    const high = day.temperature_2m_max?.[offset];
    const low = day.temperature_2m_min?.[offset];
    const wind = day.wind_speed_10m_max?.[offset];

    if (asksDust) {
      const airResponse = await fetch(airUrl);
      if (!airResponse.ok) throw new Error('Air quality forecast request failed');
      const air = await airResponse.json();
      const averageFor = (dateKey, series) => {
        const values = (air.hourly?.time || []).reduce((found, time, index) => {
          if (time.startsWith(dateKey) && Number.isFinite(series?.[index])) found.push(series[index]);
          return found;
        }, []);
        return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
      };
      const pm10 = averageFor(date, air.hourly?.pm10);
      const pm25 = averageFor(date, air.hourly?.pm2_5);
      if (pm10 === null) return `I couldn’t get a PM₁₀ forecast for ${city.name} ${label}. The air-quality forecast may not cover that date.`;
      if (/when|settle|clear|improv/.test(input) && !/(?:tomorrow|day after|in\s+\d+\s+days?|after\s+\d+\s+days?|\d+\s+days?\s+from\s+now)/.test(input)) {
        for (let index = 1; index < Math.min(5, day.time.length); index += 1) {
          const candidate = averageFor(day.time[index], air.hourly?.pm10);
          const prior = averageFor(day.time[index - 1], air.hourly?.pm10);
          if (candidate !== null && prior !== null && candidate < prior - 2) {
            const dateLabel = new Date(`${day.time[index]}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
            return `The PM₁₀ forecast for ${city.name} first trends down on ${dateLabel} (${prior.toFixed(0)} → ${candidate.toFixed(0)} µg/m³ versus the prior day). That suggests lower coarse-particle levels, but PM₁₀ does not isolate dust and a forecast decline cannot confirm that dust has settled. Source: Open-Meteo air-quality forecast / CAMS Global.`;
          }
        }
        return `I don’t see a clear downward PM₁₀ trend for ${city.name} in the next few days. PM₁₀ is only a coarse-particle proxy, not a dust-specific forecast. Source: Open-Meteo air-quality forecast / CAMS Global.`;
      }
      const previousDate = day.time?.[Math.max(0, offset - 1)];
      const previousPm10 = previousDate ? averageFor(previousDate, air.hourly?.pm10) : null;
      let trend = 'There is no earlier forecast day available for comparison.';
      if (previousPm10 !== null) {
        const difference = pm10 - previousPm10;
        trend = Math.abs(difference) < 2
          ? `PM₁₀ is roughly steady versus ${previousDate} (${previousPm10.toFixed(0)} µg/m³).`
          : `PM₁₀ is forecast ${difference < 0 ? 'lower' : 'higher'} than ${previousDate} (${previousPm10.toFixed(0)} → ${pm10.toFixed(0)} µg/m³).`;
      }
      const dustNote = 'PM₁₀ measures particles up to 10 µm and is only a rough dust proxy; this forecast does not isolate dust. A downward PM₁₀ trend alone cannot confirm that dust has settled.';
      return `${city.name}, ${label}: forecast daily-average PM₁₀ is about ${pm10.toFixed(0)} µg/m³${pm25 === null ? '' : ` and PM₂.₅ about ${pm25.toFixed(0)} µg/m³`}. ${trend} ${dustNote} Source: Open-Meteo air-quality forecast / CAMS Global.`;
    }

    if (asksWeather && (chance !== undefined || high !== undefined)) {
      const rainText = chance == null ? 'precipitation chance is unavailable' : `${chance}% maximum chance of precipitation`;
      const amountText = rainMm == null ? '' : `, about ${rainMm.toFixed(1)} mm forecast`;
      const tempText = low == null || high == null ? '' : `Low/high ${Math.round(low)}°/${Math.round(high)}°C`;
      const windText = wind == null ? '' : `maximum wind around ${Math.round(wind)} km/h`;
      if (/outside|go out|should i/.test(input)) {
        const advice = chance >= 60 || (wind !== null && wind >= 40)
          ? 'Consider carrying rain protection or choosing a sheltered plan.'
          : chance >= 30
            ? 'Conditions look mixed; a light rain layer would be sensible.'
            : 'The forecast looks reasonably favorable for going out, though local conditions can change.';
        return `${city.name}, ${label}: ${rainText}${amountText}. ${[tempText, windText].filter(Boolean).join('; ')}. ${advice} This is a forecast, not a guarantee. Source: Open-Meteo weather forecast.`;
      }
      return `${city.name}, ${label}: ${rainText}${amountText}. ${[tempText, windText].filter(Boolean).join('; ')}. Source: Open-Meteo weather forecast.`;
    }
  } catch {
    return `I couldn’t reach the live forecast service just now. Please try again in a moment. The forecast uses the selected city (${city.name}).`;
  }
  return null;
}

function parseScenario(text, current) {
  const input = text.toLowerCase();
  let next = { ...current };
  let changed = false;

  if (/stubble elimination|zero fires/.test(input)) {
    next = { deltaTemp: 0, deltaPrecip: 0, deltaFire: -100, deltaEmissions: 0 };
    changed = true;
  } else if (/clean air act/.test(input)) {
    next = { deltaTemp: 0, deltaPrecip: 0, deltaFire: -50, deltaEmissions: -30 };
    changed = true;
  } else if (/climate shock/.test(input)) {
    next = { deltaTemp: 2, deltaPrecip: -15, deltaFire: 0, deltaEmissions: 0 };
    changed = true;
  } else {
    const temp = numberBeforeUnit(input, '(?:°\\s*)?c') ?? numberBeforeUnit(input, 'degrees?');
    if (temp !== null) {
      next.deltaTemp = /cooler|colder/.test(input) ? -Math.abs(temp) : /warmer|hotter/.test(input) ? Math.abs(temp) : temp;
      changed = true;
    }
    for (const [key, terms, direction] of [
      ['deltaPrecip', '(?:rain(?:fall)?|precip(?:itation)?)', /less|reduce|decrease|cut|drop|down/.test(input) ? -1 : /more|increase|raise|boost|up/.test(input) ? 1 : 0],
      ['deltaFire', '(?:fires?|stubble(?:\\s+burning)?)', /reduce|decrease|cut|eliminat|abat|fewer|less|down/.test(input) ? -1 : /increase|raise|boost|more|up/.test(input) ? 1 : 0],
      ['deltaEmissions', 'emissions?', /reduce|decrease|cut|lower|less|down/.test(input) ? -1 : /increase|raise|boost|higher|more|up/.test(input) ? 1 : 0],
    ]) {
      const match = input.match(new RegExp(`(?:${terms})[^%\\d]{0,32}([+-]?\\d+(?:\\.\\d+)?)\\s*%|([+-]?\\d+(?:\\.\\d+)?)\\s*%[^a-z]{0,8}(?:${terms})`, 'i'));
      if (match) {
        const amount = Number(match[1] || match[2]);
        next[key] = direction === -1 ? -Math.abs(amount) : direction === 1 ? Math.abs(amount) : amount;
        changed = true;
      }
    }
  }

  if (!changed) return null;
  return {
    deltaTemp: clamp(next.deltaTemp, -2, 5),
    deltaPrecip: clamp(next.deltaPrecip, -50, 50),
    deltaFire: clamp(next.deltaFire, -100, 50),
    deltaEmissions: clamp(next.deltaEmissions, -50, 50),
  };
}

export default function ScenarioAssistant({ values, onApply, onRun, isLoading, error, selectedCity }) {
  const [draft, setDraft] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  const [messages, setMessages] = useState([
    { role: 'assistant', text: `Ask about rain, air quality, or going outside over the next few days${selectedCity ? ` in ${selectedCity.name}` : ''}; you can also describe a what-if policy scenario.` },
  ]);

  const submit = async (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || isLoading || isReplying) return;
    setDraft('');
    setMessages((items) => [...items, { role: 'user', text }]);
    setIsReplying(true);
    const forecastAnswer = await answerForecastQuestion(text, selectedCity);
    if (forecastAnswer) {
      setMessages((items) => [...items, { role: 'assistant', text: forecastAnswer }]);
      setIsReplying(false);
      return;
    }
    const next = parseScenario(text, values);
    if (!next) {
      const help = /what|explain|mean|control|help|how/.test(text.toLowerCase())
        ? 'Temperature shifts range from −2 to +5°C. Precipitation, fires, and emissions shift from −50 to +50%, except fire reduction can reach −100%. Negative fire or emissions values represent reductions. Ask me to set a scenario in plain language.'
        : 'I can answer forecast questions about rain, temperature, air quality and going outside, or set scenario controls. Try “What’s the chance of rain tomorrow?”, “Will PM₁₀ go down in 3 days?”, or “Reduce fires by 40%.”';
      setMessages((items) => [...items, { role: 'assistant', text: help }]);
      setIsReplying(false);
      return;
    }
    onApply(next);
    const summary = `Controls set: temperature ${next.deltaTemp > 0 ? '+' : ''}${next.deltaTemp}°C, precipitation ${next.deltaPrecip > 0 ? '+' : ''}${next.deltaPrecip}%, fires ${next.deltaFire > 0 ? '+' : ''}${next.deltaFire}%, emissions ${next.deltaEmissions > 0 ? '+' : ''}${next.deltaEmissions}%.`;
    if (/\b(run|simulate|apply)\b/i.test(text)) {
      setMessages((items) => [...items, { role: 'assistant', text: `${summary} Running the scenario…` }]);
      const result = await onRun(next);
      const metrics = result?.summary_metrics;
      const response = metrics
        ? `Simulation complete: mean PM₂.₅ changed ${metrics.mean_pm25_delta > 0 ? '+' : ''}${metrics.mean_pm25_delta} µg/m³, mean AQI changed ${metrics.mean_aqi_delta > 0 ? '+' : ''}${metrics.mean_aqi_delta} points, and net severe cells avoided were ${metrics.net_severe_cells_avoided}. This is a statistical surrogate estimate.`
        : 'The controls are set, but the simulation service could not be reached. Start the FastAPI backend and try again.';
      setMessages((items) => [...items, { role: 'assistant', text: response }]);
      setIsReplying(false);
      return;
    }
    setMessages((items) => [...items, { role: 'assistant', text: `${summary} Press “Run scenario” when you’re ready to calculate the model response.` }]);
    setIsReplying(false);
  };

  return (
    <section className="glass-panel rounded-xl border border-[#DDE7E4] bg-white shadow-sm overflow-hidden" aria-label="What-if scenario assistant">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-[#DDE7E4]">
        <div className="rounded-lg bg-[#E4F2EE] p-2 text-[#278E7B]"><Bot className="w-5 h-5" /></div>
        <div><h3 className="font-bold text-sm text-[#133B34]">Weather & Scenario Assistant</h3><p className="text-xs text-[#527E75]">Everyday forecasts for {selectedCity?.name || 'your selected city'}, plus what-if controls</p></div>
        <button onClick={() => onRun()} disabled={isLoading} className="ml-auto inline-flex items-center gap-2 rounded-lg bg-[#278E7B] px-4 py-2 text-xs font-bold text-white hover:bg-[#1D6C5D] disabled:opacity-60"><Play className="w-3.5 h-3.5" />{isLoading ? 'Running…' : 'Run scenario'}</button>
      </div>
      <div className="max-h-64 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.map((item, index) => <div key={index} className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}><p className={`max-w-[88%] rounded-xl px-3 py-2 text-sm leading-relaxed ${item.role === 'user' ? 'bg-[#278E7B] text-white' : 'bg-[#F2F7F5] text-[#244A42]'}`}>{item.text}</p></div>)}
        {error && <p role="alert" className="text-xs text-[#B44235]">{error}</p>}
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-[#DDE7E4] p-3">
        <label htmlFor="scenario-chat-input" className="sr-only">Describe a scenario</label>
        <input id="scenario-chat-input" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ask: chance of rain tomorrow? Will dust settle this week?" className="min-w-0 flex-1 rounded-lg border border-[#DDE7E4] bg-[#FAFCFB] px-3 py-2 text-sm outline-none focus:border-[#5CB7A8]" />
        <button type="submit" disabled={!draft.trim() || isLoading || isReplying} aria-label="Send message" className="rounded-lg bg-[#133B34] p-2.5 text-white hover:bg-[#1D6C5D] disabled:opacity-50">{isReplying ? <span className="px-1 text-xs">…</span> : <Send className="h-4 w-4" />}</button>
      </form>
      <p className="px-4 pb-3 text-[11px] text-[#718A84]">Weather: Open-Meteo live forecast. Scenario controls use local command matching; impact estimates are statistical surrogates, not atmospheric forecasts.</p>
    </section>
  );
}
