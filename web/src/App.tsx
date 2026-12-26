import { useState } from "react";
import type { GameInfo } from "./api/client";
import { CurrentGame, useGames } from "./hooks/useGames";
import { Ingestion } from "./pages/Ingestion";
import { Overview } from "./pages/Overview";
import { Players } from "./pages/Players";
import { Remotes } from "./pages/Remotes";
import { Violations } from "./pages/Violations";

const PAGES = {
  overview: { label: "Overview", Component: Overview },
  violations: { label: "Violations", Component: Violations },
  players: { label: "Players", Component: Players },
  remotes: { label: "Remotes", Component: Remotes },
  ingestion: { label: "Ingestion & keys", Component: Ingestion },
};
type PageId = keyof typeof PAGES;

export function App() {
  const [page, setPage] = useState<PageId>("overview");
  const { games, error, current, select } = useGames();
  const { Component } = PAGES[page];

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-start">
            <div className="brand">
              <span className="brand-mark" aria-hidden />
              Roculus
            </div>
            <nav aria-label="Dashboard screens">
              {(Object.keys(PAGES) as PageId[]).map((id) => (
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
          {games && current && <GamePicker games={games} current={current} onChange={select} />}
        </div>
      </header>
      <main className="content">
        {error ? (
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
  );
}

function GamePicker({ games, current, onChange }: { games: GameInfo[]; current: GameInfo; onChange: (universeId: number) => void }) {
  return (
    <label className="game-picker">
      <span className="sr-only">Game</span>
      <select value={current.universeId} onChange={(e) => onChange(Number(e.target.value))}>
        {games.map((g) => (
          <option key={g.universeId} value={g.universeId}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  );
}
