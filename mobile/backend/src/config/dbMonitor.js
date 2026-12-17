const createDbMonitor = ({ serviceName, logger = console } = {}) => {
  const attachedConnections = new WeakSet();
  const attachedClients = new WeakSet();

  const state = {
    serviceName: serviceName || 'backend',
    maxPoolSize: 0,
    connectionsCreatedTotal: 0,
    connectionsClosedTotal: 0,
    activeConnections: 0,
    checkoutsTotal: 0,
    checkoutFailuresTotal: 0,
    connectionsCheckedOut: 0,
    waitQueueDepth: 0,
    poolSaturationTotal: 0,
    waitQueueTimeoutsTotal: 0,
    operationTimeoutsTotal: 0,
    checkoutWaitMsTotal: 0,
    maxCheckoutWaitMs: 0,
    lastCheckoutWaitMs: 0,
    available: false,
    availabilityChangesTotal: 0,
    lastAvailabilityChangeAt: null,
    lastAvailabilityReason: 'initializing',
  };

  const setAvailable = (nextAvailable, reason) => {
    const normalized = Boolean(nextAvailable);
    if (state.available !== normalized) {
      state.available = normalized;
      state.availabilityChangesTotal += 1;
      state.lastAvailabilityChangeAt = new Date().toISOString();
      state.lastAvailabilityReason = reason || (normalized ? 'connected' : 'unavailable');
      const level = normalized ? 'info' : 'warn';
      logger[level]?.(`[dbMonitor:${state.serviceName}] database availability changed: ${normalized ? 'available' : 'unavailable'} (${state.lastAvailabilityReason})`);
    }
  };

  const attachClient = (client) => {
    if (!client || typeof client.on !== 'function' || attachedClients.has(client)) return;
    attachedClients.add(client);
    const waitStarts = [];

    client.on('connectionPoolCreated', (event) => {
      if (typeof event?.options?.maxPoolSize === 'number') {
        state.maxPoolSize = event.options.maxPoolSize;
      }
    });

    client.on('connectionPoolCleared', () => {
      waitStarts.length = 0;
      state.connectionsCheckedOut = 0;
      state.waitQueueDepth = 0;
      setAvailable(false, 'pool_cleared');
    });

    client.on('connectionPoolClosed', () => {
      waitStarts.length = 0;
      state.connectionsCheckedOut = 0;
      state.waitQueueDepth = 0;
      state.activeConnections = 0;
      setAvailable(false, 'pool_closed');
    });

    client.on('connectionCreated', () => {
      state.connectionsCreatedTotal += 1;
      state.activeConnections += 1;
    });

    client.on('connectionClosed', () => {
      state.connectionsClosedTotal += 1;
      state.activeConnections = Math.max(0, state.activeConnections - 1);
    });

    client.on('connectionCheckOutStarted', () => {
      waitStarts.push(performance.now());
      state.waitQueueDepth += 1;
      if (state.waitQueueDepth > 1 || (state.maxPoolSize > 0 && state.connectionsCheckedOut >= state.maxPoolSize)) {
        state.poolSaturationTotal += 1;
      }
    });

    client.on('connectionCheckedOut', () => {
      const started = waitStarts.shift();
      if (typeof started === 'number') {
        const waitMs = Math.max(0, performance.now() - started);
        state.lastCheckoutWaitMs = Number(waitMs.toFixed(3));
        state.checkoutWaitMsTotal += waitMs;
        if (waitMs > state.maxCheckoutWaitMs) state.maxCheckoutWaitMs = Number(waitMs.toFixed(3));
      }
      state.waitQueueDepth = Math.max(0, state.waitQueueDepth - 1);
      state.checkoutsTotal += 1;
      state.connectionsCheckedOut += 1;
      if (state.maxPoolSize > 0 && state.connectionsCheckedOut >= state.maxPoolSize) {
        state.poolSaturationTotal += 1;
      }
    });

    client.on('connectionCheckedIn', () => {
      state.connectionsCheckedOut = Math.max(0, state.connectionsCheckedOut - 1);
    });

    client.on('connectionCheckOutFailed', (event) => {
      const started = waitStarts.shift();
      if (typeof started === 'number') {
        const waitMs = Math.max(0, performance.now() - started);
        state.lastCheckoutWaitMs = Number(waitMs.toFixed(3));
        state.checkoutWaitMsTotal += waitMs;
        if (waitMs > state.maxCheckoutWaitMs) state.maxCheckoutWaitMs = Number(waitMs.toFixed(3));
      }
      state.waitQueueDepth = Math.max(0, state.waitQueueDepth - 1);
      state.checkoutFailuresTotal += 1;
      if (event?.reason === 'timeout') {
        state.waitQueueTimeoutsTotal += 1;
      }
    });

    client.on('commandFailed', (event) => {
      const failure = event?.failure;
      const name = failure?.name || '';
      const message = failure?.message || '';
      if (failure?.code === 50 || /MaxTimeMSExpired|ExecutionTimeout|NetworkTimeout/i.test(`${name} ${message}`)) {
        state.operationTimeoutsTotal += 1;
      }
    });

    client.on('serverHeartbeatFailed', () => {
      setAvailable(false, 'heartbeat_failed');
    });

    client.on('serverHeartbeatSucceeded', () => {
      setAvailable(true, 'heartbeat_succeeded');
    });
  };

  const attachConnection = (connection, { maxPoolSize } = {}) => {
    if (!connection) return;
    if (typeof maxPoolSize === 'number') state.maxPoolSize = maxPoolSize;

    const existingClient = connection.getClient?.();
    if (existingClient) attachClient(existingClient);

    if (attachedConnections.has(connection)) return;
    attachedConnections.add(connection);

    connection.on('connecting', () => {
      queueMicrotask(() => attachClient(connection.getClient?.()));
    });

    connection.on('connected', () => {
      attachClient(connection.getClient?.());
      setAvailable(true, 'connected');
    });

    connection.on('reconnected', () => {
      attachClient(connection.getClient?.());
      setAvailable(true, 'reconnected');
    });

    connection.on('disconnected', () => {
      setAvailable(false, 'disconnected');
    });

    connection.on('close', () => {
      state.connectionsCheckedOut = 0;
      state.waitQueueDepth = 0;
      setAvailable(false, 'closed');
    });

    connection.on('error', (error) => {
      // Never log connection strings or error internals carrying URIs/credentials.
      setAvailable(false, error?.code === 50 ? 'operation_timeout' : (error?.name || 'connection_error'));
    });
  };

  const recordOperationTimeout = () => {
    state.operationTimeoutsTotal += 1;
  };

  const recordWaitQueueTimeout = () => {
    state.waitQueueTimeoutsTotal += 1;
  };

  const getMetrics = () => {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    return {
      service: state.serviceName,
      available: state.available,
      availabilityChangesTotal: state.availabilityChangesTotal,
      lastAvailabilityChangeAt: state.lastAvailabilityChangeAt,
      lastAvailabilityReason: state.lastAvailabilityReason,
      pool: {
        maxPoolSize: state.maxPoolSize,
        activeConnections: state.activeConnections,
        checkedOutConnections: state.connectionsCheckedOut,
        waitQueueDepth: state.waitQueueDepth,
        saturationRatio: state.maxPoolSize > 0 ? Number((state.connectionsCheckedOut / state.maxPoolSize).toFixed(4)) : 0,
        connectionsCreatedTotal: state.connectionsCreatedTotal,
        connectionsClosedTotal: state.connectionsClosedTotal,
        checkoutsTotal: state.checkoutsTotal,
        checkoutFailuresTotal: state.checkoutFailuresTotal,
        poolSaturationTotal: state.poolSaturationTotal,
        waitQueueTimeoutsTotal: state.waitQueueTimeoutsTotal,
        operationTimeoutsTotal: state.operationTimeoutsTotal,
        checkoutWaitMsTotal: Number(state.checkoutWaitMsTotal.toFixed(3)),
        avgCheckoutWaitMs: (state.checkoutsTotal + state.checkoutFailuresTotal) > 0
          ? Number((state.checkoutWaitMsTotal / (state.checkoutsTotal + state.checkoutFailuresTotal)).toFixed(3))
          : 0,
        maxCheckoutWaitMs: state.maxCheckoutWaitMs,
      },
      process: {
        uptimeSeconds: Number(process.uptime().toFixed(3)),
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        heapTotalBytes: mem.heapTotal,
        cpuUserSeconds: Number((cpu.user / 1e6).toFixed(6)),
        cpuSystemSeconds: Number((cpu.system / 1e6).toFixed(6)),
      },
    };
  };

  const toPrometheus = () => {
    const m = getMetrics();
    const label = `service="${m.service}"`;
    const lines = [
      '# HELP mongo_available Whether MongoDB is currently available (1=up, 0=down)',
      '# TYPE mongo_available gauge',
      `mongo_available{${label}} ${m.available ? 1 : 0}`,
      '# HELP mongo_availability_changes_total Total database availability transitions',
      '# TYPE mongo_availability_changes_total counter',
      `mongo_availability_changes_total{${label}} ${m.availabilityChangesTotal}`,
      '# HELP mongo_pool_max_size Configured MongoDB maxPoolSize',
      '# TYPE mongo_pool_max_size gauge',
      `mongo_pool_max_size{${label}} ${m.pool.maxPoolSize}`,
      '# HELP mongo_pool_connections_active Current open MongoDB connections in pool',
      '# TYPE mongo_pool_connections_active gauge',
      `mongo_pool_connections_active{${label}} ${m.pool.activeConnections}`,
      '# HELP mongo_pool_checked_out_connections Currently checked-out MongoDB connections',
      '# TYPE mongo_pool_checked_out_connections gauge',
      `mongo_pool_checked_out_connections{${label}} ${m.pool.checkedOutConnections}`,
      '# HELP mongo_pool_wait_queue_depth Current operations waiting for a pool connection',
      '# TYPE mongo_pool_wait_queue_depth gauge',
      `mongo_pool_wait_queue_depth{${label}} ${m.pool.waitQueueDepth}`,
      '# HELP mongo_pool_connections_created_total Total MongoDB connections created',
      '# TYPE mongo_pool_connections_created_total counter',
      `mongo_pool_connections_created_total{${label}} ${m.pool.connectionsCreatedTotal}`,
      '# HELP mongo_pool_connections_closed_total Total MongoDB connections closed',
      '# TYPE mongo_pool_connections_closed_total counter',
      `mongo_pool_connections_closed_total{${label}} ${m.pool.connectionsClosedTotal}`,
      '# HELP mongo_pool_checkouts_total Total successful MongoDB connection checkouts',
      '# TYPE mongo_pool_checkouts_total counter',
      `mongo_pool_checkouts_total{${label}} ${m.pool.checkoutsTotal}`,
      '# HELP mongo_pool_checkout_failures_total Total failed MongoDB connection checkouts',
      '# TYPE mongo_pool_checkout_failures_total counter',
      `mongo_pool_checkout_failures_total{${label}} ${m.pool.checkoutFailuresTotal}`,
      '# HELP mongo_pool_saturation_events_total Total times pool checkout reached saturation or queued',
      '# TYPE mongo_pool_saturation_events_total counter',
      `mongo_pool_saturation_events_total{${label}} ${m.pool.poolSaturationTotal}`,
      '# HELP mongo_pool_wait_queue_timeouts_total Total MongoDB pool wait queue timeouts',
      '# TYPE mongo_pool_wait_queue_timeouts_total counter',
      `mongo_pool_wait_queue_timeouts_total{${label}} ${m.pool.waitQueueTimeoutsTotal}`,
      '# HELP mongo_operation_timeouts_total Total MongoDB operation maxTimeMS/network timeouts',
      '# TYPE mongo_operation_timeouts_total counter',
      `mongo_operation_timeouts_total{${label}} ${m.pool.operationTimeoutsTotal}`,
      '# HELP process_resident_memory_bytes Process resident set size in bytes',
      '# TYPE process_resident_memory_bytes gauge',
      `process_resident_memory_bytes{${label}} ${m.process.rssBytes}`,
      '# HELP process_heap_used_bytes Process V8 heap used in bytes',
      '# TYPE process_heap_used_bytes gauge',
      `process_heap_used_bytes{${label}} ${m.process.heapUsedBytes}`,
      '# HELP process_cpu_user_seconds_total Total user CPU time in seconds',
      '# TYPE process_cpu_user_seconds_total counter',
      `process_cpu_user_seconds_total{${label}} ${m.process.cpuUserSeconds}`,
      '# HELP process_cpu_system_seconds_total Total system CPU time in seconds',
      '# TYPE process_cpu_system_seconds_total counter',
      `process_cpu_system_seconds_total{${label}} ${m.process.cpuSystemSeconds}`,
    ];
    return `${lines.join('\n')}\n`;
  };

  return {
    attachConnection,
    attachClient,
    setAvailable,
    recordOperationTimeout,
    recordWaitQueueTimeout,
    getMetrics,
    toPrometheus,
  };
};

module.exports = { createDbMonitor };
