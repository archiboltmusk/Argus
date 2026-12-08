export const SERIALIZE_TO_IPC_FN = "__TAURI_TO_IPC_KEY__";

export class DesktopRequiredError extends Error {
  readonly command: string;
  constructor(command: string) {
    super(`"${command}" requires the Argus desktop app.`);
    this.name = "DesktopRequiredError";
    this.command = command;
  }
}

type TauriInternals = {
  invoke?: <T>(cmd: string, args?: unknown, options?: unknown) => Promise<T>;
  transformCallback?: (callback?: (response: unknown) => void, once?: boolean) => number;
  convertFileSrc?: (filePath: string, protocol?: string) => string;
};

function internals(): TauriInternals | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
}

export function isTauri(): boolean {
  return Boolean(internals()?.invoke);
}

export function transformCallback<T = unknown>(
  callback?: (response: T) => void,
  once = false,
): number {
  const fn = internals()?.transformCallback;
  if (fn) return fn(callback as (response: unknown) => void, once);
  return 0;
}

export class Channel<T = unknown> {
  id: number;
  onmessage: (response: T) => void;

  constructor(onmessage?: (response: T) => void) {
    this.onmessage = onmessage ?? (() => {});
    this.id = transformCallback((msg: T) => this.onmessage(msg), false);
  }

  toJSON(): string {
    return `__CHANNEL__:${this.id}`;
  }
}

export class Resource {
  readonly rid: number;
  constructor(rid: number) {
    this.rid = rid;
  }
  async close(): Promise<void> {
    if (!isTauri()) return;
    await invoke("plugin:resources|close", { rid: this.rid });
  }
}

export class PluginListener {
  readonly plugin: string;
  readonly event: string;
  readonly channelId: number;

  constructor(plugin: string, event: string, channelId: number) {
    this.plugin = plugin;
    this.event = event;
    this.channelId = channelId;
  }

  async unregister(): Promise<void> {
    if (!isTauri()) return;
    await invoke(`plugin:${this.plugin}|remove_listener`, {
      event: this.event,
      channelId: this.channelId,
    });
  }
}

export function convertFileSrc(filePath: string, protocol = "asset"): string {
  const fn = internals()?.convertFileSrc;
  if (fn) return fn(filePath, protocol);
  return filePath;
}

export async function invoke<T>(
  cmd: string,
  args?: Record<string, unknown>,
  options?: unknown,
): Promise<T> {
  const fn = internals()?.invoke;
  if (!fn) {
    throw new DesktopRequiredError(cmd);
  }
  return fn<T>(cmd, args, options);
}

export async function addPluginListener<T>(
  plugin: string,
  event: string,
  cb: (payload: T) => void,
): Promise<PluginListener> {
  if (!isTauri()) {
    return new PluginListener(plugin, event, 0);
  }
  const channel = new Channel<T>(cb);
  await invoke(`plugin:${plugin}|register_listener`, { event, handler: channel });
  return new PluginListener(plugin, event, channel.id);
}

export async function checkPermissions<T>(plugin: string): Promise<T> {
  return invoke<T>(`plugin:${plugin}|check_permissions`);
}

export async function requestPermissions<T>(plugin: string): Promise<T> {
  return invoke<T>(`plugin:${plugin}|request_permissions`);
}
