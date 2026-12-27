import { createContext, useContext } from "react";
import type { Me } from "../api/account";

// Who is signed in. null in local dev, where there is no login in front of the dashboard.
// This only decides what to show: the server checks every request itself.
export const CurrentMe = createContext<Me | null>(null);

export const useMe = () => useContext(CurrentMe);
