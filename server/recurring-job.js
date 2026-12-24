export function startRecurringJob(run, onError, interval) {
  let stopped = false, timer;
  let running = Promise.resolve();
  function tick() {
    running = Promise.resolve().then(run).catch(onError).finally(() => {
      if (!stopped) timer = setTimeout(tick, interval);
    });
  }
  tick();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
