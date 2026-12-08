import type { ReactNode } from "react";
import { AuthProvider } from "@/lib/auth";
import { AnilistProvider } from "@/lib/anilist/provider";
import { CharacterFavoritesProvider } from "@/lib/character-favorites";
import { ContextMenuProvider } from "@/lib/context-menu";
import { DvrProvider } from "@/lib/dvr/provider";
import { FavoritesProvider } from "@/lib/iptv/favorites";
import { ListenTogetherProvider } from "@/lib/listen-together/provider";
import { LocalWatchlistProvider } from "@/lib/local-watchlist";
import { MalProvider } from "@/lib/mal/provider";
import { MangaFavoritesProvider } from "@/lib/manga-favorites";
import { MediaFavoritesProvider } from "@/lib/media-favorites";
import { OnboardingProvider } from "@/lib/onboarding";
import { ParentalProvider } from "@/lib/parental";
import { ProfilesProvider } from "@/lib/profiles";
import { PublicMetaDbProvider } from "@/lib/publicmetadb/provider";
import { RankingsProvider } from "@/lib/rankings";
import { SearchProvider } from "@/lib/search-context";
import { SettingsProvider } from "@/lib/settings";
import { SimklProvider } from "@/lib/simkl/provider";
import { LetterboxdProvider } from "@/lib/stremboxd/provider";
import { TogetherProvider } from "@/lib/together/provider";
import { TopRankModalProvider } from "@/lib/top-rank-modal";
import { TraktProvider } from "@/lib/trakt/provider";
import { ViewProvider } from "@/lib/view";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SettingsProvider syncTorrentEnginePolicy>
      <ProfilesProvider>
        <ParentalProvider>
          <TraktProvider>
            <AnilistProvider>
              <MalProvider>
                <SimklProvider>
                  <PublicMetaDbProvider>
                    <LetterboxdProvider>
                      <RankingsProvider>
                        <AuthProvider>
                          <OnboardingProvider>
                            <TogetherProvider>
                              <ViewProvider>
                                <ListenTogetherProvider>
                                  <SearchProvider>
                                    <DvrProvider>
                                      <FavoritesProvider>
                                        <MediaFavoritesProvider>
                                          <CharacterFavoritesProvider>
                                            <MangaFavoritesProvider>
                                              <LocalWatchlistProvider>
                                                <ContextMenuProvider>
                                                  <TopRankModalProvider>
                                                    {children}
                                                  </TopRankModalProvider>
                                                </ContextMenuProvider>
                                              </LocalWatchlistProvider>
                                            </MangaFavoritesProvider>
                                          </CharacterFavoritesProvider>
                                        </MediaFavoritesProvider>
                                      </FavoritesProvider>
                                    </DvrProvider>
                                  </SearchProvider>
                                </ListenTogetherProvider>
                              </ViewProvider>
                            </TogetherProvider>
                          </OnboardingProvider>
                        </AuthProvider>
                      </RankingsProvider>
                    </LetterboxdProvider>
                  </PublicMetaDbProvider>
                </SimklProvider>
              </MalProvider>
            </AnilistProvider>
          </TraktProvider>
        </ParentalProvider>
      </ProfilesProvider>
    </SettingsProvider>
  );
}
