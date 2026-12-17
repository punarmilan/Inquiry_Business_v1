const { isIP } = require('node:net');

function discoverBackends(rows, network, known = new Map()) {
  const result = [];
  for (const row of rows.slice(0, 32)) {
    const service = row.Config?.Labels?.['com.docker.compose.service'];
    const number = row.Config?.Labels?.['com.docker.compose.container-number'];
    if (!['mobile-backend', 'website-backend'].includes(service) || !/^\d{1,2}$/.test(number || '') || Number(number) < 1 || Number(number) > 32) continue;
    const replica = service + '-' + number;
    const ip = row.NetworkSettings?.Networks?.[network]?.IPAddress;
    if (isIP(ip || '') === 4) known.set(replica, ip);
    const address = known.get(replica);
    if (!address) continue;
    result.push({ targets: [address + ':' + (service === 'mobile-backend' ? 5000 : 5001)], labels: { service, instance: replica, platform: 'linux_container' } });
  }
  return result.sort((a, b) => a.labels.instance.localeCompare(b.labels.instance));
}

function mergeLocalDevBackends(dockerTargets, localServices = []) {
  const existingServices = new Set(dockerTargets.map((t) => t?.labels?.service).filter(Boolean));
  const merged = [...dockerTargets];
  for (const item of localServices) {
    if (!item || !['mobile-backend', 'website-backend'].includes(item.service)) continue;
    if (existingServices.has(item.service)) continue;
    const port = item.service === 'mobile-backend' ? 5000 : 5001;
    merged.push({
      targets: [`host.docker.internal:${port}`],
      labels: { service: item.service, instance: `${item.service}-dev`, platform: 'windows_dev' },
    });
  }
  return merged.sort((a, b) => a.labels.instance.localeCompare(b.labels.instance));
}

module.exports = { discoverBackends, mergeLocalDevBackends };
