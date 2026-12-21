import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { registerExpoPushToken } from "@/lib/push";
import { supabase } from "@/lib/supabase";

type AuthState = {
  session: Session | null;
  userId: string | null;
  loading: boolean;
};

const AuthContext = createContext<AuthState>({ session: null, userId: null, loading: true });

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const registeredUser = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!userId) {
      registeredUser.current = null;
      return;
    }
    if (registeredUser.current === userId) return;
    registeredUser.current = userId;
    void registerExpoPushToken(userId);
  }, [userId]);

  return <AuthContext.Provider value={{ session, userId, loading }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
