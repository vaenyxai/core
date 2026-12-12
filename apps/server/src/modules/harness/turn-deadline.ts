// Research may still be making real progress at three minutes. A completed
// search or new answer text can renew its idle window, never the total budget.
export function turnDeadline(expire: () => void, research: boolean) {
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stop();
    expire();
  };
  const idle = setTimeout(finish, 180_000);
  const cap = research ? setTimeout(finish, 600_000) : undefined;
  function stop() {
    stopped = true;
    clearTimeout(idle);
    clearTimeout(cap);
  }
  return {
    progress() {
      if (research && !stopped) idle.refresh();
    },
    stop,
  };
}
