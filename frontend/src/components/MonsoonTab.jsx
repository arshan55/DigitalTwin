import React, { useEffect, useMemo, useState } from 'react';
import { CloudRain, Droplets, TrendingUp, CalendarDays, RefreshCw, AlertTriangle } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const START_DATE = '2022-01-01';
const END_DATE = '2023-12-31';
const MONSOON_MONTHS = [5, 6, 7, 8]; // June through September
const MONTHS = Array.from({ length: 12 }, (_, index) => new Date(Date.UTC(2022, index, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }));

function summarizeByMonth(data) {
  const totals = Object.fromEntries([2022, 2023].map((year) => [year, Array(12).fill(0)]));
  const counts = Object.fromEntries([2022, 2023].map((year) => [year, Array(12).fill(0)]));
  const dates = data.daily?.time || [];
  const rainfall = data.daily?.precipitation_sum || [];

  dates.forEach((date, index) => {
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7)) - 1;
    const value = rainfall[index];
    if (totals[year] && Number.isFinite(value)) {
      totals[year][month] += value;
      counts[year][month] += 1;
    }
  });

  return MONTHS.map((month, index) => ({
    month,
    monthIndex: index,
    observed2022: counts[2022][index] ? Number(totals[2022][index].toFixed(1)) : null,
    observed2023: counts[2023][index] ? Number(totals[2023][index].toFixed(1)) : null,
    // Transparent baseline projection: same month's prior-year total.
    predictor2023: counts[2022][index] ? Number(totals[2022][index].toFixed(1)) : null,
  }));
}

function sumMonths(monthly, yearKey) {
  return MONSOON_MONTHS.reduce((total, month) => total + (monthly[month]?.[yearKey] ?? 0), 0);
}

function MetricCard({ icon: Icon, label, value, detail, tone = 'teal' }) {
  const color = tone === 'amber' ? '#B7791F' : '#278E7B';
  return (
    <div className="glass-panel rounded-xl border border-[#DDE7E4] bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[#527E75]"><Icon className="h-4 w-4" style={{ color }} />{label}</div>
      <div className="font-orbitron text-2xl font-extrabold" style={{ color }}>{value}</div>
      <div className="mt-1 text-[11px] text-[#718A84]">{detail}</div>
    </div>
  );
}

export default function MonsoonTab({ selectedCity, selectedDate }) {
  const [monthly, setMonthly] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const selectedYear = Number(selectedDate?.slice(0, 4)) || 2023;
  const forecastYear = selectedYear === 2023;

  useEffect(() => {
    if (!selectedCity) return undefined;
    const controller = new AbortController();
    const url = new URL('https://archive-api.open-meteo.com/v1/archive');
    url.search = new URLSearchParams({
      latitude: selectedCity.lat,
      longitude: selectedCity.lon,
      start_date: START_DATE,
      end_date: END_DATE,
      daily: 'precipitation_sum',
      timezone: 'auto',
      models: 'era5',
      precipitation_unit: 'mm',
    }).toString();

    setIsLoading(true);
    setError('');
    setMonthly(null);
    fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Historical rainfall data could not be loaded.');
        return response.json();
      })
      .then((data) => {
        if (!data.daily?.time || !data.daily?.precipitation_sum) throw new Error('The historical rainfall response is incomplete.');
        setMonthly(summarizeByMonth(data));
      })
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setError('Could not load ERA5 rainfall history. Check the connection and retry.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [selectedCity, reloadKey]);

  const stats = useMemo(() => {
    if (!monthly) return null;
    const selectedKey = `observed${selectedYear}`;
    const baselineKey = selectedYear === 2023 ? 'predictor2023' : null;
    const selectedMonsoon = sumMonths(monthly, selectedKey);
    const baselineMonsoon = baselineKey ? sumMonths(monthly, baselineKey) : null;
    const monthlyErrors = baselineKey
      ? monthly.filter((row) => row.observed2023 !== null && row.predictor2023 !== null).map((row) => Math.abs(row.observed2023 - row.predictor2023))
      : [];
    const mae = monthlyErrors.length ? monthlyErrors.reduce((sum, value) => sum + value, 0) / monthlyErrors.length : null;
    const change = baselineMonsoon > 0 ? ((selectedMonsoon - baselineMonsoon) / baselineMonsoon) * 100 : null;
    return { selectedMonsoon, baselineMonsoon, mae, change };
  }, [monthly, selectedYear]);

  const chartRows = useMemo(() => monthly?.map((row) => ({
    ...row,
    predictor: forecastYear ? row.predictor2023 : null,
  })) || [], [monthly, forecastYear]);

  return (
    <div className="space-y-6">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDE7E4] bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-[#E4F2EE] p-2.5 text-[#278E7B]"><CloudRain className="h-5 w-5" /></div>
          <div>
            <h2 className="font-orbitron text-base font-bold text-[#133B34]">Monsoon Rainfall Explorer</h2>
            <p className="text-xs text-[#527E75]">{selectedCity?.name} · Monthly rainfall, history, and a transparent baseline predictor</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-[#DDE7E4] bg-[#F6F4EE] px-3 py-2 text-xs font-mono text-[#527E75]">
          <CalendarDays className="h-4 w-4 text-[#278E7B]" />
          <span>Shared date window: {START_DATE} to {END_DATE}</span>
        </div>
      </div>

      {isLoading && <div className="glass-panel rounded-xl p-8 text-center text-sm text-[#527E75]">Loading monthly ERA5 rainfall for {selectedCity?.name}…</div>}
      {error && <div className="glass-panel flex items-center justify-between gap-4 rounded-xl border border-[#F1C6B8] bg-white p-4 text-sm text-[#9B3D2B]" role="alert"><span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{error}</span><button onClick={() => setReloadKey((key) => key + 1)} className="inline-flex items-center gap-2 rounded-lg bg-[#F6F4EE] px-3 py-2 text-xs font-bold"><RefreshCw className="h-3.5 w-3.5" />Retry</button></div>}

      {monthly && stats && <>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <MetricCard icon={Droplets} label={`${selectedYear} MONSOON TOTAL`} value={`${stats.selectedMonsoon.toFixed(0)} mm`} detail="June–September accumulated reanalysis precipitation" />
          <MetricCard icon={TrendingUp} label="VS PRIOR-YEAR BASELINE" value={stats.change === null ? '—' : `${stats.change > 0 ? '+' : ''}${stats.change.toFixed(1)}%`} detail={forecastYear ? '2023 observed total compared with the 2022 monthly analogue' : 'A prior-year baseline is unavailable for 2022'} tone="amber" />
          <MetricCard icon={CalendarDays} label="MONTHLY BASELINE MAE" value={stats.mae === null ? '—' : `${stats.mae.toFixed(0)} mm`} detail={forecastYear ? '2023 hindcast error against known monthly totals' : 'Select 2023 in the shared date picker to see the backtest'} />
        </div>

        <div className="glass-panel rounded-xl border border-[#DDE7E4] bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div><h3 className="font-orbitron text-sm font-bold text-[#133B34]">Monthly Rainfall · {selectedCity?.name}</h3><p className="mt-1 text-xs text-[#718A84]">Daily ERA5 precipitation summed by calendar month (mm)</p></div>
            <span className="rounded-full bg-[#E4F2EE] px-3 py-1 text-[11px] font-bold text-[#278E7B]">Monsoon season: Jun–Sep</span>
          </div>
          <div className="h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartRows} margin={{ top: 8, right: 20, left: 5, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DDE7E4" />
                <XAxis dataKey="month" stroke="#9BCDC2" tick={{ fill: '#527E75', fontSize: 11 }} />
                <YAxis unit=" mm" stroke="#9BCDC2" tick={{ fill: '#527E75', fontSize: 10 }} />
                <Tooltip formatter={(value, name) => [`${Number(value).toFixed(1)} mm`, name]} contentStyle={{ borderColor: '#278E7B', borderRadius: 8, fontFamily: 'Comfortaa', fontSize: 12 }} />
                <Legend />
                <Bar name="2022 historical" dataKey="observed2022" fill="#9BCDC2" radius={[3, 3, 0, 0]} />
                <Bar name="2023 historical" dataKey="observed2023" fill="#278E7B" radius={[3, 3, 0, 0]} />
                {forecastYear && <Line name="2023 prior-year baseline" dataKey="predictor" type="monotone" stroke="#D59B39" strokeWidth={2} dot={{ r: 3 }} connectNulls />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel overflow-x-auto rounded-xl border border-[#DDE7E4] bg-white p-5 shadow-sm">
          <h3 className="mb-3 font-orbitron text-sm font-bold text-[#133B34]">Month-by-Month Summary</h3>
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead><tr className="border-b border-[#DDE7E4] text-[#527E75]"><th className="py-2 pr-4">Month</th><th className="py-2 pr-4">2022 observed</th><th className="py-2 pr-4">2023 baseline predictor</th><th className="py-2 pr-4">2023 observed</th><th className="py-2">Difference</th></tr></thead>
            <tbody>{monthly.map((row) => <tr key={row.month} className={`border-b border-[#EEF2F0] ${MONSOON_MONTHS.includes(row.monthIndex) ? 'bg-[#F1F8F6]' : ''}`}><td className="py-2 pr-4 font-bold text-[#133B34]">{row.month}{MONSOON_MONTHS.includes(row.monthIndex) ? ' · Monsoon' : ''}</td><td className="py-2 pr-4">{row.observed2022?.toFixed(1) ?? '—'} mm</td><td className="py-2 pr-4">{forecastYear ? `${row.predictor2023?.toFixed(1) ?? '—'} mm` : '—'}</td><td className="py-2 pr-4">{row.observed2023?.toFixed(1) ?? '—'} mm</td><td className="py-2">{forecastYear && row.observed2023 !== null && row.predictor2023 !== null ? `${row.observed2023 - row.predictor2023 > 0 ? '+' : ''}${(row.observed2023 - row.predictor2023).toFixed(1)} mm` : '—'}</td></tr>)}</tbody>
          </table>
        </div>

        <div className="rounded-xl border border-[#E8D6AD] bg-[#FFF9EB] p-4 text-xs leading-relaxed text-[#6E5A31]">
          <b>How to read the predictor:</b> The app’s shared historical window is 2022–2023. For 2023, this tab uses the same month’s 2022 ERA5 total as a simple prior-year analogue, then compares it with 2023 reanalysis. This is a transparent baseline/backtest, not a trained or current-season forecast. Choose a date in 2022 or 2023 using the app’s shared date picker; all tabs retain the existing 2022–2023 range. Source: Open-Meteo Historical Weather API (ERA5, ~25 km grid).
        </div>
      </>}
    </div>
  );
}
