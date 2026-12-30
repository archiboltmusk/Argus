import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { useState } from "react";
import { act, renderElement } from "./helpers/picker-dom.tsx";

const { useReadyEpisodeNotices, watchEpisodes } = await import("@/lib/auto-download/ready");
const { closingWorkDone } = await import("@/lib/auto-download/closing-work");
const { downloadsSnapshot, enqueueDownload, retryDownload } =
  await import("@/lib/download/downloads-store");
const { ListToastHost } = await import("@/components/lists/list-toast");
const { addAutoDownload } = await import("@/lib/auto-download");
const { getConfirmActionState, resolveConfirmAction } = await import("@/lib/confirm-action");

const sent: { title: string; body: string; deepLink: string }[] = [];
const ending = new Map<string, (ok: boolean) => void>();
let permission = true;
let asked = 0;

const settle = (ms = 20) => act(() => new Promise((done) => setTimeout(done, ms)));

/** Android, where the permission question exists too. The platform is read once for the whole file. */
function app() {
  const callbacks: ((event: unknown) => void)[] = [];
  Object.assign(window, {
    __TAURI_OS_PLUGIN_INTERNALS__: { platform: "android" },
    __TAURI_INTERNALS__: {
      transformCallback: (receive: (event: unknown) => void) => callbacks.push(receive) - 1,
      unregisterCallback() {},
      invoke: async (command: string, args: Record<string, never>) => {
        if (command === "plugin:notification|is_permission_granted") return permission;
        if (command === "plugin:notification|request_permission") asked += 1;
        if (command === "send_clickable_notification") sent.push(args as never);
        if (command === "download_start")
          await new Promise<void>((done, fail) =>
            ending.set(args.url, (ok) => {
              const { id } = args.onEvent as { id: number };
              if (!ok) return fail(new Error("cut off"));
              callbacks[id]({ index: 0, message: { kind: "done", received: 1 } });
              done();
            }),
          );
      },
    },
  });
}

async function start(show: string, episode: number, auto = true) {
  const url = `https://example.test/${show}/${episode}.mkv`;
  const id = await enqueueDownload({
    meta: { id: show, type: "series", name: `Show ${show}` },
    episode: { season: 1, episode, name: "A name that tells too much" } as never,
    url,
    destinationPath: `/downloads/${show}-${episode}.mkv`,
    auto,
  });
  await settle();
  return { id, end: (ok = true) => (ending.get(url)!(ok), settle()) };
}

const news = () => sent.splice(0).map(({ title, body, deepLink }) => [title, body, deepLink]);

let setFilm = (_playing: boolean) => {};

function Notices() {
  const [playing, setPlaying] = useState(false);
  setFilm = setPlaying;
  useReadyEpisodeNotices(playing);
  return <ListToastHost />;
}

let focused = false;
let view: Awaited<ReturnType<typeof renderElement>>;
before(async () => {
  document.hasFocus = () => focused;
  // Drawn first: Harbor's settings do desktop work when they start inside the app.
  view = await renderElement(<Notices />);
  app();
});
after(() => view.unmount());

test("only an automatic download is announced, with its episode, and before Harbor closes", async () => {
  const byHarbor = await start("tt1", 5);
  const byHand = await start("tt2", 6, false);
  assert.deepEqual(news(), [], "nothing is finished yet");
  await byHarbor.end();
  await byHand.end();
  await act(() => closingWorkDone());
  assert.deepEqual(news(), [
    ["Show tt1", "S1E5 is ready to watch", "argus://detail/series/tt1/tt1%3A1%3A5"],
  ]);
});

test("a season that finishes together is one message", async () => {
  const first = await start("tt3", 1);
  const second = await start("tt3", 2);
  const third = await start("tt3", 3);
  await first.end();
  await second.end();
  await third.end();
  await act(() => closingWorkDone());
  assert.deepEqual(news(), [
    ["Show tt3", "New episodes ready to watch: 3", "argus://detail/series/tt3"],
  ]);
});

test("an episode that breaks off says so once, and is announced when a retry works", async () => {
  const download = await start("tt4", 1);
  await download.end(false);
  await act(() => closingWorkDone());
  assert.deepEqual(
    news().map(([, body]) => body),
    ["Could not be downloaded: S1E1"],
  );

  await act(() => retryDownload(download.id));
  await settle();
  await download.end(false);
  await act(() => closingWorkDone());
  assert.deepEqual(news(), [], "the same failure again is not news");

  await act(() => retryDownload(download.id));
  await settle();
  await download.end();
  await act(() => closingWorkDone());
  assert.deepEqual(
    news().map(([, body]) => body),
    ["S1E1 is ready to watch"],
  );
});

test("a film is not disturbed, and a Harbor in front says it inside the app", async () => {
  const toast = () => document.querySelector('[role="status"], [role="alert"]')?.textContent;
  await act(() => setFilm(true));
  try {
    const download = await start("tt5", 1);
    await download.end();
    await act(() => closingWorkDone());
    assert.deepEqual(news(), []);
    assert.equal(toast(), undefined);

    focused = true;
    await act(() => setFilm(false));
    await settle();
    assert.equal(toast(), "Show tt5: S1E1 is ready to watch");
    assert.deepEqual(news(), [], "not twice");
  } finally {
    focused = false;
  }
});

test("a show waits for its other downloads, but not for those of another show", async () => {
  const reports: string[][] = [];
  const stop = watchEpisodes(async ({ ready }) => {
    reports.push(ready.map((item) => `${item.metaId}:${item.episode}`));
  }, 5);
  const [a1, a2, b1] = [await start("tt6", 1), await start("tt6", 2), await start("tt7", 1)];
  await a1.end();
  await settle(40);
  assert.deepEqual(reports, []);
  await b1.end();
  await settle(40);
  assert.deepEqual(reports, [["tt7:1"]]);
  await a2.end();
  await settle(40);
  assert.deepEqual(reports, [["tt7:1"], ["tt6:1", "tt6:2"]]);
  stop();
  assert.ok(downloadsSnapshot().every((item) => item.status === "done"));
});

test("on Android the first series asks for notifications, the second does not", async () => {
  permission = false;
  try {
    await act(async () => void addAutoDownload({ id: "tt8", type: "series", name: "First" }));
    await settle();
    assert.ok(getConfirmActionState().open);
    assert.equal(asked, 0, "Android's own question comes after the answer");
    await act(async () => resolveConfirmAction(true));
    await settle();
    assert.equal(asked, 1);

    await act(async () => void addAutoDownload({ id: "tt9", type: "series", name: "Second" }));
    await settle();
    assert.ok(!getConfirmActionState().open);
  } finally {
    permission = true;
  }
});
