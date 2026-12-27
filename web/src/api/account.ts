// Signing in and managing people (/auth/*). Types mirror api/src/repo/accounts.ts.

export type Role = "owner" | "admin" | "viewer";

export interface Me {
  id: string;
  username: string;
  role: Role;
  dashboardUrl: string;
  homeUrl: string | null; // the home site on the login domain, if there is one
}

export interface Person {
  id: string;
  username: string;
  role: Role;
  createdAt: string;
  lastSignInAt: string | null;
}

async function authFetch(method: "GET" | "POST" | "DELETE", path: string, body?: object): Promise<Response> {
  const res = await fetch(`/auth${path}`, {
    method,
    headers: body && { "content-type": "application/json" },
    body: body && JSON.stringify(body),
    cache: "no-store",
  }).catch(() => {
    throw new Error("Can't reach the server. Try again in a moment.");
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    throw new Error(json.message ?? `Something went wrong (${res.status}). Try again in a moment.`);
  }
  return res;
}

const person = (id: string) => `/people/${encodeURIComponent(id)}`;

export const accountApi = {
  // null: not signed in. On the deployed site that never reaches the dashboard, only the login page.
  me: async (): Promise<Me | null> => {
    const res = await fetch("/auth/me", { cache: "no-store" });
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`request failed (${res.status})`);
    return res.json();
  },
  signIn: async (username: string, password: string): Promise<{ dashboardUrl: string }> =>
    (await authFetch("POST", "/login", { username, password })).json(),
  signOut: () => authFetch("POST", "/logout"),
  changePassword: (current: string, next: string) => authFetch("POST", "/password", { current, next }),

  people: async (): Promise<Person[]> => (await (await authFetch("GET", "/people")).json()).items,
  addPerson: async (username: string, role: Role): Promise<{ password: string }> =>
    (await authFetch("POST", "/people", { username, role })).json(),
  setRole: (id: string, role: Role) => authFetch("POST", `${person(id)}/role`, { role }),
  resetPassword: async (id: string): Promise<{ password: string }> => (await authFetch("POST", `${person(id)}/reset-password`)).json(),
  removePerson: (id: string) => authFetch("DELETE", person(id)),
};
