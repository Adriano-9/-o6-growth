import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/app/offer-book/_lib/supabase";
import { isExpressAnswersInput } from "@/app/_lib/diagnostico-express/fronts";
import { buildExpressReport, formatExpressReport } from "@/app/_lib/diagnostico-express/report";
import { DIAGNOSTICO_EXPRESS_VERSION } from "@/app/_lib/diagnostico-express/config";
import { qualifyDiagnosis } from "@/app/_lib/diagnostico-express/qualification";
import { notifyTelegram } from "@/app/_lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/diagnostico/express/intake
 *
 * Formulário do Diagnóstico Express para quem pagou pelo link fixo do
 * Mercado Pago (sem checkout automático). Recebe as mesmas 5 frentes x 25
 * perguntas do fluxo verificado, gera o relatório interno, grava em
 * diagnostico_express_runs (RLS: só INSERT público) e avisa no Telegram
 * para o Adriano conferir o pagamento e aprovar.
 */

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!isExpressAnswersInput(raw)) {
    return NextResponse.json(
      { error: "Preencha contato, negócio, as cinco frentes e a autorização de uso dos dados." },
      { status: 400 },
    );
  }
  const body = raw;
  const record = raw as Record<string, unknown>;
  const operacaoMp = typeof record.operacaoMp === "string" ? record.operacaoMp.trim().slice(0, 40) : "";

  const report = buildExpressReport(body);
  const markdown = formatExpressReport(report);
  const qualification = qualifyDiagnosis(body, report);
  const runId = randomUUID();

  const sb = getSupabase();
  if (!sb) return NextResponse.json({ error: "Supabase não configurado" }, { status: 503 });
  const { error: insErr } = await sb
    .from("diagnostico_express_runs")
    .insert({
      id: runId,
      contact_name: body.contact.name.trim(),
      contact_email: body.contact.email.trim().toLowerCase(),
      contact_phone: body.contact.phone?.trim() || null,
      business_name: body.business.name.trim(),
      segment: body.business.segment.trim(),
      input_json: { ...body, payment_mode: "link_manual", operacao_mp: operacaoMp || null },
      report_json: report,
      report_markdown: markdown,
      status: "submitted",
      consent: true,
      qualification_score: qualification.score,
      qualification_json: qualification,
      recommended_offer: qualification.recommendedOffer,
      approval_status: "pending",
      method_version: DIAGNOSTICO_EXPRESS_VERSION,
      payment_gateway: "mercadopago",
    });
  if (insErr) {
    console.error("[express/intake] insert falhou", insErr.message);
    return NextResponse.json(
      { error: "Não conseguimos registrar agora. Tente de novo ou fale no WhatsApp." },
      { status: 502 },
    );
  }

  const weakest = (report.suggestions ?? []).map((s) => `${s.front} → ${s.service}`).join("; ");
  const msg = [
    "<b>Diagnóstico Express recebido (link manual)</b>",
    "",
    `Negócio: <b>${escapeHtml(body.business.name)}</b> (${escapeHtml(body.business.segment)})`,
    `Contato: ${escapeHtml(body.contact.name)} · ${escapeHtml(body.contact.phone ?? "-")} · ${escapeHtml(body.contact.email)}`,
    `Operação Mercado Pago: <b>${escapeHtml(operacaoMp || "não informada")}</b>`,
    `Score interno: <b>${qualification.score}/100</b>`,
    weakest ? `Frentes mais fracas: ${escapeHtml(weakest)}` : "",
    "",
    "Confira o pagamento no Mercado Pago antes de aprovar. Prazo: até 48h úteis.",
  ].filter(Boolean).join("\n");
  await notifyTelegram(msg.slice(0, 3900), {
    inlineKeyboard: [[
      { text: "Aprovar para CRM", callbackData: `diag:approve:${runId}` },
      { text: "Rejeitar", callbackData: `diag:reject:${runId}` },
    ]],
  });

  return NextResponse.json({ ok: true, id: runId, status: "submitted", reviewStatus: "pending" });
}

export async function GET() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
