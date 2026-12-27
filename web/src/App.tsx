import { useEffect, useState } from "react";
import { accountApi, type Me } from "./api/account";
import { AccountButton } from "./components/AccountButton";
import { Dropdown } from "./components/Dropdown";
import { CurrentGame, useGames } from "./hooks/useGames";
import { CurrentMe } from "./hooks/useMe";
import { Ingestion } from "./pages/Ingestion";
import { Overview } from "./pages/Overview";
import { People } from "./pages/People";
import { Players } from "./pages/Players";
import { Remotes } from "./pages/Remotes";
import { Violations } from "./pages/Violations";

const PAGES = {
  overview: { label: "Overview", Component: Overview },
  violations: { label: "Violations", Component: Violations },
  players: { label: "Players", Component: Players },
  remotes: { label: "Remotes", Component: Remotes },
  ingestion: { label: "Ingestion & keys", Component: Ingestion },
  people: { label: "People", Component: People },
};
type PageId = keyof typeof PAGES;

export function App() {
  const [page, setPage] = useState<PageId>("overview");
  const { games, error, current, select } = useGames();
  const { Component } = PAGES[page];
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    accountApi.me().then(setMe, () => undefined); // without it, only your name and People are missing
  }, []);
  const pages = (Object.keys(PAGES) as PageId[]).filter((id) => id !== "people" || me?.role === "owner");

  return (
    <CurrentMe.Provider value={me}>
      <div className="app">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="topbar-start">
              <div className="brand">
                {me?.homeUrl && (
                  <>
                    <a className="brand-home" href={me.homeUrl}>
                      {new URL(me.homeUrl).hostname.split(".")[0]}
                    </a>
                    <span className="brand-slash" aria-hidden>
                      /
                    </span>
                  </>
                )}
                <span className="brand-mark" aria-hidden />
                Roculus
              </div>
              <nav aria-label="Dashboard screens">
                {pages.map((id) => (
                  <button
                    key={id}
                    className={id === page ? "tab tab-active" : "tab"}
                    aria-current={id === page ? "page" : undefined}
                    onClick={() => setPage(id)}
                  >
                    {PAGES[id].label}
                    <span className="tab-line" aria-hidden />
                  </button>
                ))}
              </nav>
            </div>
            <div className="topbar-end">
              {games && current && (
                <Dropdown
                  label="Game"
                  options={games.map((g) => ({ value: g.universeId, label: g.name }))}
                  value={current.universeId}
                  onChange={select}
                />
              )}
              {me && <AccountButton me={me} />}
            </div>
          </div>
        </header>
        <main className="content">
          {page === "people" ? (
            <People />
          ) : error ? (
            <div className="banner">Couldn&apos;t load the list of games: {error}</div>
          ) : !games ? (
            <div className="skeleton" />
          ) : !current ? (
            <div className="banner">
              No games yet. A game appears here once one of its servers connects with your ingest key; reload to check.
            </div>
          ) : (
            // Keyed by game: switching remounts every screen, so no filter, open drawer, request
            // in flight or unlocked admin key carries over from one game to the next.
            <CurrentGame.Provider value={current} key={current.universeId}>
              <Component />
            </CurrentGame.Provider>
          )}
        </main>
      </div>
    </CurrentMe.Provider>
  );
}
