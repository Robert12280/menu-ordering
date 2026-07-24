const DEFAULT_PACKET_LOSS_SEED = 0x5eed1234;

interface PacketDropInput {
  clientIndex: number;
  roomVersion: number;
  packetLoss: number;
  seed?: number;
}

export interface CoalescedTrigger {
  run(): void;
  cancel(): void;
}

export function createSerialTask<T>(task: () => Promise<T>) {
  let tail = Promise.resolve<unknown>(undefined);
  return () => {
    const result = tail.then(task, task);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

function mixUint32(hash: number, value: number) {
  let mixed = hash ^ (value >>> 0);
  mixed = Math.imul(mixed, 0x85ebca6b);
  mixed ^= mixed >>> 13;
  return mixed >>> 0;
}

export function shouldDropInvalidation({
  clientIndex,
  roomVersion,
  packetLoss,
  seed = DEFAULT_PACKET_LOSS_SEED,
}: PacketDropInput) {
  if (packetLoss <= 0) return false;
  if (packetLoss >= 1) return true;
  let hash = mixUint32(seed, clientIndex + 1);
  hash = mixUint32(hash, roomVersion);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 0x1_0000_0000 < packetLoss;
}

export function createCoalescedTrigger(
  task: () => Promise<void>,
  { delayMs = 20 }: { delayMs?: number } = {},
): CoalescedTrigger {
  let active = true;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;

  const schedule = () => {
    if (!active || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!active) return;
      const pending = task();
      running = pending;
      const settle = () => {
        if (running !== pending) return;
        running = undefined;
        if (queued && active) {
          queued = false;
          schedule();
        }
      };
      void pending.then(settle, settle);
    }, delayMs);
  };

  return {
    run() {
      if (!active) return;
      if (running) {
        queued = true;
        return;
      }
      schedule();
    },
    cancel() {
      active = false;
      queued = false;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}
