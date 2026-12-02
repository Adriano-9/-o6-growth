"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Intake } from "@/app/produto/diagnostico/DiagnosticoExpress";

/**
 * Formulário do Diagnóstico Express para quem pagou pelo link fixo do
 * Mercado Pago. Mesmas 5 frentes x 25 perguntas do checkout automático;
 * o pagamento é conferido pela O6 antes da entrega.
 */
export default function FormularioExpress() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  return (
    <Intake
      mode="manual"
      buyer={{ email: "", phone: "" }}
      paymentId=""
      externalReference=""
      loading={loading}
      error={error}
      onSubmitStart={() => {
        setError("");
        setLoading(true);
      }}
      onSuccess={() => router.push("/obrigado?tipo=express")}
      onError={(message) => {
        setError(message);
        setLoading(false);
      }}
    />
  );
}
