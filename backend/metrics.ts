type MetricTicket = {
  id: string;
  requesterId?: string;
  createdAt: string;
  finishedAt?: string | null;
  status: string;
  sla?: number | null;
  incidentName?: string;
  departmentName?: string;
  equipmentName?: string;
  technician?: string;
  requester?: string;
  branchName?: string;
};

const isResolved = (ticket: MetricTicket) => ['Resolvido', 'Fechado', 'Encerrado'].includes(ticket.status);

function rank(names: (string | undefined)[], limit = Infinity) {
  const counts = new Map<string, number>();
  for (const name of names) {
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return Array.from(counts, ([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function rankings(tickets: MetricTicket[]) {
  return {
    incidents: rank(tickets.map(ticket => ticket.incidentName || 'Outros'), 10),
    sectors: rank(tickets.map(ticket => ticket.departmentName || 'Não informado'), 10),
    equipment: rank(tickets.map(ticket => ticket.equipmentName), 10),
    requesters: rank(tickets.map(ticket => ticket.requester || 'Anônimo'), 20),
  };
}

function technicians(tickets: MetricTicket[], separator: RegExp, limit?: number) {
  return rank(tickets.filter(isResolved).flatMap(ticket =>
    (ticket.technician ?? '').split(separator).map(name => name.trim())
  ), limit);
}

export function ticketReport(tickets: MetricTicket[], type: string, start: string, end: string, branch: string) {
  const filtered = tickets.filter(ticket => {
    const date = ticket.createdAt.slice(0, 10);
    return (!start || date >= start) && (!end || date <= end) && (!branch || ticket.branchName === branch);
  });
  const groups = rankings(filtered);
  switch (type) {
    case 'Chamados Resolvidos por Técnico':
      return technicians(filtered, /, | e /).map(({ name, value }) => ({ name, resolvidos: value }));
    case 'Incidentes por setor': return groups.sectors;
    case 'Incidentes por equipamento': return groups.equipment;
    case 'Incidentes': return groups.incidents;
    case 'Chamados abertos por solicitante': return groups.requesters;
    case 'Relatório Geral': return [
      { title: 'Incidentes', data: groups.incidents },
      { title: 'Incidentes por Setor', data: groups.sectors },
      { title: 'Incidentes por Equipamento', data: groups.equipment },
      { title: 'Chamados por Solicitante', data: groups.requesters },
    ];
    default: return [];
  }
}

type NetworkUsage = { id: string; name: string; usedIps: number };
type SubnetUsage = NetworkUsage & { networkId: string; startSuffix: number; endSuffix: number };

function counts(tickets: MetricTicket[]) {
  return {
    total: tickets.length,
    open: tickets.filter(ticket => ticket.status === 'Aberto').length,
    inProgress: tickets.filter(ticket => ticket.status === 'Em Andamento').length,
    resolved: tickets.filter(isResolved).length,
  };
}

function trend(current: number, previous: number) {
  if (!previous) return current ? '+100%' : '0%';
  const change = (current - previous) / previous * 100;
  return (change >= 0 ? '+' : '') + change.toFixed(0) + '%';
}

const percentage = (value: number, total: number) => total ? Math.round(value / total * 100) : 0;

export function dashboard(tickets: MetricTicket[], networks: NetworkUsage[], subnets: SubnetUsage[], now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const monthStart = new Date(year, month, 1);
  const previousStart = new Date(year, month - 1, 1);
  const createdIn = (start: Date, end: Date) => tickets.filter(ticket => {
    const created = new Date(ticket.createdAt);
    return created >= start && created < end;
  });
  const finishedIn = (start: Date, end: Date) => tickets.filter(ticket => {
    const finished = new Date(ticket.finishedAt ?? '');
    return finished >= start && finished < end;
  }).length;
  const monthEnd = new Date(year, month + 1, 1);
  const current = counts(createdIn(monthStart, monthEnd));
  const previous = counts(createdIn(previousStart, monthStart));
  const sla = { onTime: 0, alert: 0, violated: 0 };
  for (const ticket of tickets) {
    const created = new Date(ticket.createdAt);
    const finished = ticket.finishedAt ? new Date(ticket.finishedAt) : null;
    const finishedThisMonth = finished && finished >= monthStart && finished < monthEnd;
    if (!finishedThisMonth && (finished || created < monthStart || created >= monthEnd)) continue;
    if (!ticket.sla) {
      if (finishedThisMonth) sla.onTime++;
      continue;
    }
    const elapsed = (finished ?? now).getTime() - created.getTime();
    const limit = ticket.sla * 3_600_000;
    if (elapsed > limit) sla.violated++;
    else if (elapsed > limit * 0.8) sla.alert++;
    else sla.onTime++;
  }
  const slaTotal = sla.onTime + sla.alert + sla.violated;
  const dailyTrendData = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, index) => {
    const day = index + 1;
    const start = new Date(year, month, day);
    const end = new Date(year, month, day + 1);
    const daily = counts(createdIn(start, end));
    const resolved = finishedIn(start, end);
    return {
      day: String(day).padStart(2, '0') + '/' + String(month + 1).padStart(2, '0'),
      ...daily, resolved, efficiency: percentage(resolved, daily.total),
    };
  });
  const elapsedDays = now.getDate();
  const metricKeys = ['total', 'open', 'inProgress', 'resolved', 'efficiency'] as const;
  const dailySummary = Object.fromEntries(metricKeys.map(key => {
    const values = dailyTrendData.map(day => day[key]);
    const total = values.reduce((sum, value) => sum + value, 0);
    return [key, {
      total,
      average: (total / elapsedDays).toFixed(1),
      minimum: Math.min(...values.slice(0, elapsedDays)),
      maximum: Math.max(...values),
    }];
  }));
  const usage = (name: string, used: number, total: number, type: string) => ({
    name, used, total, type, occupancy: Number((used / total * 100).toFixed(1)),
  });
  const parentIds = new Set(subnets.map(subnet => subnet.networkId));
  const networkUsage = [
    ...networks.filter(network => !parentIds.has(network.id))
      .map(network => usage(network.name, network.usedIps, 256, 'Rede')),
    ...subnets.map(subnet => usage(subnet.name, subnet.usedIps, subnet.endSuffix - subnet.startSuffix + 1, 'Sub-rede')),
  ];
  const recentStart = new Date(now);
  recentStart.setDate(recentStart.getDate() - 30);
  const groups = rankings(tickets.filter(ticket => new Date(ticket.createdAt) >= recentStart));
  return {
    statsData: {
      ...current,
      totalTrend: trend(current.total, previous.total),
      openTrend: trend(current.open, previous.open),
      inProgressTrend: trend(current.inProgress, previous.inProgress),
      resolvedTrend: trend(current.resolved, previous.resolved),
      efficiency: percentage(finishedIn(monthStart, monthEnd), current.total),
      slaOnTime: percentage(sla.onTime, slaTotal),
      slaAlert: percentage(sla.alert, slaTotal),
      slaViolated: percentage(sla.violated, slaTotal),
    },
    dailyTrendData,
    dailySummary,
    networkCapacity: networkUsage.reduce((total, network) => total + network.total, 0),
    recentTicketsList: tickets.filter(ticket => ['Aberto', 'Em Andamento'].includes(ticket.status)).slice(0, 10),
    networkUsage,
    topIncidentsData: groups.incidents,
    topSectorsData: groups.sectors,
    topEquipmentsData: groups.equipment,
    topTechniciansData: technicians(tickets, /, /, 10),
  };
}

export function networkOccupancy(entries: { deviceType?: string }[]) {
  const data = rank(entries.map(entry => entry.deviceType));
  const usedCount = entries.filter(entry => entry.deviceType).length;
  const capacity = 256;
  return { data, usedCount, available: capacity - usedCount, percentage: (usedCount / capacity * 100).toFixed(1) };
}
