/*
  The games this dashboard can show, and which one it is showing.

  The list comes from the API, which adds a game the first time one of its servers connects.
  The choice is remembered in localStorage (the universe ID: nothing secret), which can be
  unavailable (private windows, blocked storage), so every access is wrapped and a failure only
  means the choice isn't remembered.
*/
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, setRequestGame, type GameInfo } from "../api/client";

const STORAGE_KEY = "roculus.game";

function remembered(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function remember(universeId: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(universeId));
  } catch {
    // Not remembered across reloads; the dashboard still works.
  }
}

export function useGames() {
  const [games, setGames] = useState<GameInfo[]>();
  const [error, setError] = useState<string>();
  const [current, setCurrent] = useState<number>();

  useEffect(() => {
    const controller = new AbortController();
    api
      .games(controller.signal)
      .then((list) => {
        const saved = remembered();
        const pick = (list.find((g) => String(g.universeId) === saved) ?? list[0])?.universeId;
        // Before the screens mount, so their very first requests are already for this game.
        if (pick !== undefined) setRequestGame(pick);
        setGames(list);
        setCurrent(pick);
      })
      .catch((err: Error) => !controller.signal.aborted && setError(err.message));
    return () => controller.abort();
  }, []);

  const select = useCallback((universeId: number) => {
    setRequestGame(universeId);
    remember(universeId);
    setCurrent(universeId);
  }, []);

  return { games, error, current: games?.find((g) => g.universeId === current), select };
}

// The game on screen, for components deep in a page (the key screen checks the admin key's
// game against it). Always set inside <main>.
export const CurrentGame = createContext<GameInfo | null>(null);

export function useCurrentGame(): GameInfo | null {
  return useContext(CurrentGame);
}
