export type FunscriptAction = {
  at: number; // milliseconds
  pos: number; // 0..100
};

export type FunscriptData = {
  version?: string;
  inverted?: boolean;
  range?: number;
  actions: FunscriptAction[];
};

export function parseFunscript(raw: string): FunscriptData | null {
  try {
    const parsed = JSON.parse(raw) as Partial<FunscriptData>;
    if (!parsed || !Array.isArray(parsed.actions)) return null;
    const actions = parsed.actions
      .filter(
        (a): a is FunscriptAction =>
          Boolean(a) && typeof a.at === "number" && Number.isFinite(a.at) && typeof a.pos === "number" && Number.isFinite(a.pos),
      )
      .map((a) => ({
        at: Math.max(0, a.at),
        pos: Math.max(0, Math.min(100, a.pos)),
      }))
      .sort((a, b) => a.at - b.at);
    if (actions.length === 0) return null;
    return {
      version: typeof parsed.version === "string" ? parsed.version : "1.0",
      inverted: Boolean(parsed.inverted),
      range: typeof parsed.range === "number" ? parsed.range : 100,
      actions,
    };
  } catch {
    return null;
  }
}

export function interpolateFunscriptPosition(
  actions: readonly FunscriptAction[],
  timeMs: number,
): number | null {
  if (actions.length === 0) return null;
  if (timeMs <= actions[0].at) return actions[0].pos;
  const last = actions[actions.length - 1];
  if (timeMs >= last.at) return last.pos;

  let lo = 0;
  let hi = actions.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (actions[mid].at <= timeMs) lo = mid;
    else hi = mid;
  }
  const a = actions[lo];
  const b = actions[hi];
  const span = b.at - a.at;
  if (span <= 0) return b.pos;
  const t = (timeMs - a.at) / span;
  return a.pos + (b.pos - a.pos) * t;
}

export class IntifaceClient {
  private ws: WebSocket | null = null;
  private msgId = 1;
  private deviceIndex: number | null = null;

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  async connect(url = "ws://127.0.0.1:12345"): Promise<boolean> {
    if (typeof WebSocket === "undefined") return false;
    this.disconnect();
    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        const timer = window.setTimeout(() => {
          this.disconnect();
          resolve(false);
        }, 3000);

        ws.onopen = () => {
          window.clearTimeout(timer);
          this.send([
            {
              RequestServerInfo: {
                Id: this.msgId++,
                ClientName: "Argus Adult Hub",
                MessageVersion: 3,
              },
            },
          ]);
          this.send([{ StartScanning: { Id: this.msgId++ } }]);
          this.send([{ RequestDeviceList: { Id: this.msgId++ } }]);
          resolve(true);
        };

        ws.onmessage = (ev) => {
          try {
            const list = JSON.parse(String(ev.data)) as Array<Record<string, any>>;
            for (const msg of list) {
              if (msg.DeviceList?.Devices?.[0]) {
                this.deviceIndex = msg.DeviceList.Devices[0].DeviceIndex ?? 0;
              } else if (msg.DeviceAdded) {
                this.deviceIndex = msg.DeviceAdded.DeviceIndex ?? 0;
              }
            }
          } catch {
            /* ignore malformed server frames */
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timer);
          resolve(false);
        };
        ws.onclose = () => {
          this.ws = null;
          this.deviceIndex = null;
        };
      } catch {
        resolve(false);
      }
    });
  }

  sendPosition(pos0to100: number, durationMs = 100): void {
    if (!this.connected || this.deviceIndex == null) return;
    const position = Math.max(0, Math.min(1, pos0to100 / 100));
    this.send([
      {
        LinearCmd: {
          Id: this.msgId++,
          DeviceIndex: this.deviceIndex,
          Vectors: [{ Index: 0, Duration: Math.max(20, Math.round(durationMs)), Position: position }],
        },
      },
    ]);
  }

  disconnect(): void {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.deviceIndex = null;
  }

  private send(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }
}
