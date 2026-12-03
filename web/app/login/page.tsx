"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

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
    <main style={{ maxWidth: 440 }}>
      <header className="topbar"><span className="wordmark">dig<b>All</b></span></header>
      <h1>Entrar</h1>
      <p className="lede">Seu digest diário, escolhido para você. O acesso é só por convite: use o e-mail que recebeu.</p>
      <form onSubmit={send}>
        <label htmlFor="email" style={{ marginTop: 0 }}>E-mail</label>
        <input id="email" type="email" required autoComplete="email" placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="form-actions"><button className="primary" type="submit">Receber link de acesso</button></div>
      </form>
      {status && <p className="muted" role="status" style={{ marginTop: 16 }}>{status}</p>}
    </main>
  );
}
