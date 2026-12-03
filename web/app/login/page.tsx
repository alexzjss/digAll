"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { Mark } from "@/components/icons";

export default function Login() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setStatus("Enviando…");
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: false },
    });
    setStatus(error ? `Erro: ${error.message}` : "Pronto. Abra o link que chegou no seu e-mail.");
  }

  return (
    <main className="page login">
      <div className="login-mark"><Mark size={148} /></div>
      <h1 className="login-title">digAll</h1>
      <p className="lede">Uma notícia, um paper, um vídeo e um trecho de livro por dia, escolhidos para você. O acesso é por convite: use o e-mail que recebeu.</p>
      <form onSubmit={send}>
        <label htmlFor="email">E-mail</label>
        <input id="email" type="email" required autoComplete="email" placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="form-actions"><button className="btn primary wide" type="submit">Receber link de acesso</button></div>
      </form>
      {status && <p className="muted" role="status" style={{ marginTop: 16 }}>{status}</p>}
    </main>
  );
}
