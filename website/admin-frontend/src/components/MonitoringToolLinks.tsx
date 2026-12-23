const tools = [
  { name: 'Grafana', configured: import.meta.env.VITE_MONITORING_GRAFANA_URL, port: 3005 },
  { name: 'Prometheus', configured: import.meta.env.VITE_MONITORING_PROMETHEUS_URL, port: 9095 },
  { name: 'Alertmanager', configured: import.meta.env.VITE_MONITORING_ALERTMANAGER_URL, port: 9096 },
];

function toolUrl(configured: string | undefined, port: number): string | null {
  const local = import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const value = configured?.trim() || (local ? `http://127.0.0.1:${port}` : '');
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.protocol !== 'https:' && !(import.meta.env.DEV && url.protocol === 'http:')) return null;
    return url.href;
  } catch { return null; }
}

export function MonitoringToolLinks({ disabled = false }: { disabled?: boolean }) {
  return <section aria-label="Monitoring tools" className="rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-sm font-semibold">Monitoring tools</h2><p className="text-xs text-muted-foreground">{disabled ? 'External monitoring stack is disabled on this environment.' : 'Open detailed dashboards in a new tab. Separate tool login may be required.'}</p></div>
      <div className="flex flex-wrap gap-2">{tools.map(tool => {
        const href = disabled ? null : toolUrl(tool.configured, tool.port);
        return href ? <a key={tool.name} href={href} target="_blank" rel="noopener noreferrer" className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-accent" aria-label={`Open ${tool.name} in a new tab`}>{tool.name} ↗</a>
          : <span key={tool.name} className="rounded-lg border px-4 py-2 text-sm text-muted-foreground" title={disabled ? 'External monitoring is disabled on this environment' : 'An approved monitoring URL has not been configured'}>{tool.name} · {disabled ? 'Disabled' : 'Not configured'}</span>;
      })}</div>
    </div>
  </section>;
}
