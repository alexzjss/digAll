"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { safeNext, supabase } from "@/lib/supabase";
import { Mark } from "@/components/icons";

const ERRORS: Record<string, string> = {
  link_invalido: "O link expirou ou já foi usado. Peça um novo.",
  access_denied: "O acesso foi cancelado. Tente de novo quando quiser.",
};

function friendly(msg: string) {
  const m = msg.toLowerCase();
  if (ERRORS[msg]) return ERRORS[msg];
  if (m.includes("rate limit") || m.includes("too many")) return "Muitas tentativas. Espere um minuto e tente de novo.";
  if (m.includes("invalid") && m.includes("email")) return "Esse e-mail não parece válido.";
  if (m.includes("pkce") || m.includes("code verifier")) return "Abra o link no mesmo navegador em que você pediu o acesso.";
  if (m.includes("signups not allowed") || m.includes("database error")) return "Não foi possível criar a conta com esse e-mail.";
  return `Não deu certo: ${msg}`;
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [sending, setSending] = useState(false);

  // Voltando do Google com "voltar" (página restaurada do cache), os botões não podem ficar travados.
  useEffect(() => {
    const reset = () => { setGoogleBusy(false); setSending(false); };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  useEffect(() => {
    const err = params.get("error");
    if (err) setStatus(friendly(err));
  }, [params]);

  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function google() {
    setGoogleBusy(true);
    setStatus(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectTo(), queryParams: { prompt: "select_account" } },
    });
    if (error) { setStatus(friendly(error.message)); setGoogleBusy(false); }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setStatus("Enviando…");
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
    setStatus(error ? friendly(error.message) : "Pronto. Abra o link que chegou no seu e-mail, neste mesmo navegador.");
    setSending(false);
  }

  return (
    <main className="page login">
      <div className="login-mark"><Mark size={148} /></div>
      <h1 className="login-title">digAll</h1>
      <p className="lede">Uma notícia, um paper, um vídeo e um trecho de livro por dia, escolhidos para você.</p>

      <button className="btn primary wide google" type="button" onClick={google} disabled={googleBusy}>
        <GoogleG /> Continuar com Google
      </button>

      <div className="login-or" aria-hidden="true"><span>ou</span></div>

      <form onSubmit={send}>
        <label htmlFor="email">E-mail</label>
        <input id="email" type="email" required autoComplete="email" placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="form-actions"><button className="btn wide" type="submit" disabled={sending}>Receber link de acesso</button></div>
      </form>
      {status && <p className="muted" role="status" style={{ marginTop: 16 }}>{status}</p>}
    </main>
  );
}

export default function Login() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}
