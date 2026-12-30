import assert from "node:assert/strict";
import test from "node:test";
import type { AccountProvider } from "../src/lib/settings/types.ts";
import type { SettingsOption } from "../src/views/settings/nav.tsx";
import * as paired from "../src/views/settings/paired-navigation.ts";
import * as search from "../src/views/settings/search-match.ts";
import * as registry from "../src/views/settings/tab-registry.ts";
import { evaluateModule, quietImports, withDomPage } from "./helpers/module-dom.ts";

const identity = (key: string) => key;
const settings = { accountProvider: "stremio" as AccountProvider };
let mobile = false;
const { useNavSearch } = evaluateModule(
  "src/views/settings/nav.tsx",
  quietImports({
    "@/lib/i18n": { useT: () => identity },
    "@/lib/settings": { useSettings: () => ({ settings }) },
    "@/lib/platform": { isMobilePhoneLayout: () => mobile },
    "@/lib/features/install": { useInstallFeatures: () => ({}) },
    "./paired-navigation": paired,
    "./search-match": search,
    "./tab-registry": registry,
  }),
);

for (const phone of [false, true]) {
  test(`account search follows the active provider on ${phone ? "phone" : "desktop"}`, () =>
    withDomPage(async ({ render, window }) => {
      Object.assign(window, { __TAURI_INTERNALS__: {} });
      mobile = phone;
      let results: SettingsOption[] = [];
      function Results({ query }: { query: string }) {
        results = useNavSearch(query).optionMatches;
        return null;
      }
      const find = async (provider: AccountProvider, query: string) => {
        settings.accountProvider = provider;
        await render(<Results query={query} />);
        return results.filter((o) => o.section === "account");
      };

      // Keep the query and component mounted when switching providers.
      for (const provider of ["stremio", "nuvio", "stremio"] as const) {
        const sync = await find(provider, "sync this device");
        assert.equal(
          sync.some((o) => o.tab === "sync"),
          provider === "stremio",
        );
      }
      for (const provider of ["stremio", "nuvio"] as const) {
        const install = await find(provider, "stremio install links");
        assert.equal(
          install.some((o) => o.tab === "stremio"),
          provider === "stremio",
        );
        const nuvio = await find(provider, "connect nuvio");
        assert.equal(
          nuvio.some((o) => o.tab === "nuvio"),
          provider === "nuvio",
        );
        const avatars = await find(provider, "reset avatar");
        assert.deepEqual(
          avatars.map((o) => o.provider),
          [provider],
        );
        const addons = await find(provider, "synced addons");
        const shared = addons.filter((o) => o.anchorTitle === "Synced addons");
        assert.equal(shared.length, 3);
        assert.ok(shared.every((o) => o.tab === provider));
        for (const name of ["stremio", "nuvio"]) {
          const matches = await find(provider, `${name} addons`);
          assert.equal(
            matches.some((o) => o.anchorTitle === "Synced addons"),
            name === provider,
          );
        }
        for (const [query, anchor] of [
          ["switch profile", "Profiles"],
          ["start as", "Startup & default"],
          ["profile picker background", "Who's watching background"],
        ]) {
          const [result] = await find(provider, query);
          assert.equal(result.tab, "profiles", query);
          assert.equal(result.anchorTitle, anchor, query);
        }
        await find(provider, "subtitle auto-sync");
        assert.ok(results.some((o) => o.section === "subtitles" && o.tab === "sync"));
      }
    }));
}
