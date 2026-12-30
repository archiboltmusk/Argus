import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { useMemo } from "react";
import type { Meta } from "../src/lib/cinemeta.ts";
import { json } from "./helpers/flaky-service.ts";
import { openHarbor } from "./helpers/harbor-page.tsx";
import { act } from "./helpers/picker-dom.tsx";
import { wholePage } from "./helpers/whole-page.tsx";
import { settle } from "./helpers/window-keys.tsx";

const { buildDefaultFilename } = await import("@/lib/download/filename");
const { useNamedTitle } = await import("@/lib/named-title");
const { useView } = await import("@/lib/view");
const { DetailView } = await import("@/views/detail");
const { KidsDetailView } = await import("@/views/kids-detail");

let films = 9100000;

/** The page of a film that was opened from a link, which only knows its id. */
async function linkedFilm(
  t: TestContext,
  { kids = false, answer = Promise.resolve() }: { kids?: boolean; answer?: Promise<void> } = {},
) {
  // Answers are kept, so every test has a film of its own.
  const id = `tt${++films}`;
  globalThis.fetch = (async (input: string) => {
    if (!String(input).includes(`/meta/movie/${id}`)) return json({ result: [], metas: [] });
    await answer;
    return json({ meta: { id, type: "movie", name: "A film" } });
  }) as typeof fetch;
  let shown!: Meta;
  let view!: ReturnType<typeof useView>;
  function Page() {
    view = useView();
    const link = useMemo<Meta>(() => ({ id, type: "movie", name: "" }), []);
    return (
      <>
        {kids ? <KidsDetailView meta={link} /> : <DetailView meta={link} active />}
        {view.picker && <List opened={view.picker.meta} />}
      </>
    );
  }
  // The list of sources reads its title this way.
  function List({ opened }: { opened: Meta }) {
    shown = useNamedTitle(opened, "");
    return null;
  }
  const page = await openHarbor(wholePage(<Page />), () => {
    localStorage.clear();
    const settings = JSON.stringify({ profilePromptInterval: "never" });
    localStorage.setItem("harbor.settings.shared", settings);
  });
  t.after(page.unmount);
  await settle(600);
  return {
    plays: () => view.picker?.meta.name,
    presses: async (name: string) => {
      const buttons = [...document.querySelectorAll<HTMLElement>("button")].filter(
        (button) => (button.ariaLabel ?? button.textContent)?.trim() === name,
      );
      assert.ok(buttons.length > 0, `no button "${name}"`);
      await act(() => buttons.at(-1)!.click());
      await settle();
    },
    /** The name of the file that a source from the open list would be saved as. */
    savesAs: () => {
      assert.equal(view.picker?.intent, "download");
      return buildDefaultFilename(shown, undefined, "https://films.example/1.mkv");
    },
  };
}

test("a film opened from a link is downloaded under its own name", async (t) => {
  const film = await linkedFilm(t);
  await film.presses("Download for offline");
  assert.equal(film.savesAs(), "A film.mkv");
});

test("so it is from the menu of a page that is too narrow for the button", async (t) => {
  const { scrollWidth } = Object.getOwnPropertyDescriptors(window.Element.prototype);
  Object.defineProperty(window.Element.prototype, "scrollWidth", {
    configurable: true,
    get: () => 1_000,
  });
  t.after(() => Object.defineProperty(window.Element.prototype, "scrollWidth", scrollWidth!));
  const film = await linkedFilm(t);
  await film.presses("More actions");
  await film.presses("Download for offline");
  assert.equal(film.savesAs(), "A film.mkv");
});

test("a child sees the name of a linked film, and plays it under that name", async (t) => {
  const film = await linkedFilm(t, { kids: true });
  assert.equal(document.querySelector("h1")?.textContent, "A film");
  await film.presses("Play");
  assert.equal(film.plays(), "A film");
});

test("a download that is quicker than the details gets the name as soon as it is there", async (t) => {
  let arrive!: () => void;
  const film = await linkedFilm(t, { answer: new Promise((done) => (arrive = done)) });
  await film.presses("Download for offline");
  assert.match(film.savesAs(), /^tt91\d+\.mkv$/, "without a name, the id says which film it is");
  arrive();
  await settle();
  assert.equal(film.savesAs(), "A film.mkv");
});
