"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { StreakState } from "@digall/core";
import CompletionConfetti from "./CompletionConfetti";
import { FlameIcon } from "./icons";

export default function StreakModal({
  streak,
  open,
  onClose,
}: {
  streak: StreakState | null;
  open: boolean;
  onClose: () => void;
}) {
  const milestone = streak && [3, 7, 14, 30, 50, 100, 365].includes(streak.current);
  return (
    <>
      <AnimatePresence>
        {open && streak && (
          <>
            <motion.button
              className="modal-scrim"
              onClick={onClose}
              aria-label="Fechar sequência"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.section
              className="streak-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="streak-title"
              initial={{ y: "100%", opacity: 0.7 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0 }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
            >
              <div className="modal-handle" aria-hidden="true" />
              <button className="modal-close" onClick={onClose} aria-label="Fechar">×</button>
              <p className="eyebrow">{milestone ? "Conquista de sequência" : "Sua sequência"}</p>
              <h2 id="streak-title"><span aria-hidden="true"><FlameIcon size={26} /></span> {streak.current} dias</h2>
              <p className="streak-caption">
                {streak.today_done ? "Você já contou para hoje." : "Veja mais cinco itens ou conclua as histórias para manter a sequência."}
              </p>
              <div className="streak-stats">
                <div><strong>{streak.best}</strong><span>melhor sequência</span></div>
                <div><strong>{streak.freezes}</strong><span>{streak.freezes === 1 ? "proteção guardada" : "proteções guardadas"}</span></div>
              </div>
              {streak.next_milestone && (
                <div className="streak-next">
                  <span>Próxima conquista</span>
                  <strong>{streak.next_milestone} dias</strong>
                  <div className="streak-progress" aria-label={`${streak.current} de ${streak.next_milestone} dias`}>
                    <i style={{ width: `${Math.min(100, (streak.current / streak.next_milestone) * 100)}%` }} />
                  </div>
                </div>
              )}
              <p className="streak-footnote">Uma proteção é guardada a cada 7 dias seguidos, até o limite de 2.</p>
              <button className="btn primary" onClick={onClose}>Continuar</button>
            </motion.section>
          </>
        )}
      </AnimatePresence>
      <CompletionConfetti active={!!(open && milestone)} />
    </>
  );
}
