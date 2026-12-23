import { useState, useEffect, useCallback, useRef, createContext, useContext, ReactNode } from "react";
import type { User, Session } from "@supabase/supabase-js";

interface AuthContext {
  user: User | null;
  session: Session | null;
  loading: boolean;
  /** Load the auth client and start listening. The sign-in dialog calls it; a returning visitor gets it on load. */
  connect: () => void;
  signOut: () => Promise<void>;
}

const AuthCtx = createContext<AuthContext>({
  user: null,
  session: null,
  loading: true,
  connect: () => {},
  signOut: async () => {},
});

const SESSION_KEY = /^sb-.+-auth-token/;

/**
 * Is there anything for the auth client to do on load? A stored session, a
 * redirect back from a sign-in or confirmation link, or a framed editor preview
 * (its session lives in the parent window, so localStorage cannot tell).
 * Everyone else is anonymous and never downloads the client.
 */
export function mayHaveSession(win: Window = window): boolean {
  try {
    if (win.parent !== win) return true;
    if (/[#&?](access_token|refresh_token|code|error|error_description|token_hash)=/.test(win.location.hash + win.location.search)) return true;
    for (let i = 0; i < win.localStorage.length; i++) {
      if (SESSION_KEY.test(win.localStorage.key(i) ?? "")) return true;
    }
    return false;
  } catch {
    return true; // storage blocked: let the client decide
  }
}

const loadClient = () => import("@/integrations/supabase/client").then((m) => m.supabase);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const connection = useRef<{ stop: () => void } | null>(null);

  const connect = useCallback(() => {
    if (connection.current) return;
    let stopped = false;
    let unsubscribe = () => {};
    const mine = { stop: () => { stopped = true; unsubscribe(); } };
    connection.current = mine;
    const apply = (next: Session | null) => {
      if (stopped) return;
      setSession(next);
      setLoading(false);
    };
    loadClient()
      .then(async (supabase) => {
        if (stopped) return;
        const { data } = supabase.auth.onAuthStateChange((_event, next) => apply(next));
        unsubscribe = () => data.subscription.unsubscribe();
        apply((await supabase.auth.getSession()).data.session);
      })
      .catch(() => {
        // The chunk did not load (offline, a deploy in between): anonymous for now, and the next call may retry.
        if (connection.current === mine) connection.current = null;
        apply(null);
      });
  }, []);

  useEffect(() => {
    if (mayHaveSession()) connect();
    else setLoading(false);
    // Signed in from another tab.
    const onStorage = (e: StorageEvent) => {
      if (e.newValue && SESSION_KEY.test(e.key ?? "")) connect();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      connection.current?.stop();
      connection.current = null;
    };
  }, [connect]);

  const signOut = useCallback(async () => {
    await (await loadClient()).auth.signOut();
  }, []);

  return (
    <AuthCtx.Provider value={{ user: session?.user ?? null, session, loading, connect, signOut }}>
      {children}
    </AuthCtx.Provider>
  );
};

export const useAuth = () => useContext(AuthCtx);
