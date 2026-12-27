// pengo.cc serves its pages at short addresses (caddy/Caddyfile); in dev they are Vite's own files.
export const HOME_PATH = import.meta.env.DEV ? "/home.html" : "/";
export const LOGIN_PATH = import.meta.env.DEV ? "/login.html" : "/login";
