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
    setStatus(error ? `Erro: ${error.message}` : "Pronto! Abra o link que chegou no seu e-mail.");
  }

  return (
    <main>
      <h1>digAll</h1>
      <p className="muted">Entre com o seu e-mail (só pessoas convidadas).</p>
      <form onSubmit={send}>
        <input type="email" required placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <p><button className="primary" type="submit">Receber link de acesso</button></p>
      </form>
      {status && <p className="muted">{status}</p>}
    </main>
  );
}
