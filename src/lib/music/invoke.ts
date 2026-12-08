import { invoke, isTauri } from "@tauri-apps/api/core";
import { webMusicInvoke } from "./web-bridge";

export function isTauriMusicEnv(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window || isTauri())
  );
}

export async function musicInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (isTauriMusicEnv()) {
    return invoke<T>(command, args);
  }
  return webMusicInvoke<T>(command, args);
}
