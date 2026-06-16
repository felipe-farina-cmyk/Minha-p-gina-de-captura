// POST /api/mark-deal-won
// Dispara o evento Purchase. Chamado de duas formas:
//  (a) Webhook do Kommo "status_lead" -> body (form-urlencoded com chaves em
//      colchetes) traz leads[status][0][id]/[status_id]/[price]. Só dispara
//      Purchase quando a NOVA etapa (status_id) está em KOMMO_WON_STATUS_IDS;
//  (b) Manualmente / bootstrap: body { lead_id, value? } direto (sem guard).
// Idempotente via carimbo purchase_event_sent_at.
import { buildUserData } from "./_lib/hash.js";
import { sendMetaEvent } from "./_lib/meta.js";
import { getLead, updateLead } from "./_lib/db.js";

// Status do Kommo que contam como "Ganho" (dispara Purchase). Configurável por
// env (CSV). Default 142 = "Venda ganha" (status de sistema, igual em todo funil).
const WON_STATUS_IDS = (process.env.KOMMO_WON_STATUS_IDS || "142")
  .split(",").map((s) => s.trim()).filter(Boolean);

// Kommo envia webhook como form-urlencoded com chaves aninhadas em colchetes,
// ex.: "leads[status][0][id]". A Vercel entrega isso como chaves planas — aqui
// reconstruímos o objeto aninhado (índices viram chaves string, ok p/ [0]).
function unflatten(flat) {
  const out = {};
  for (const [rawKey, value] of Object.entries(flat)) {
    const path = rawKey.replace(/\]/g, "").split("[");
    let node = out;
    for (let i = 0; i < path.length; i++) {
      const key = path[i];
      if (i === path.length - 1) node[key] = value;
      else node = node[key] ??= {};
    }
  }
  return out;
}

// Extrai o lead do nosso banco a partir do corpo da requisição.
async function resolveLead(body) {
  if (body.lead_id) return { lead: await getLead(body.lead_id), value: body.value };

  // Formato de webhook do Kommo: leads[status][0][id] / [price]
  const kommoId =
    body?.leads?.status?.[0]?.id ||
    body?.leads?.update?.[0]?.id ||
    body?.lead_id_kommo ||
    null;
  const kommoPrice = Number(body?.leads?.status?.[0]?.price ?? body?.leads?.update?.[0]?.price ?? 0) || null;
  if (!kommoId) return { lead: null };

  const { getLeadByKommoId } = await import("./_lib/db.js");
  const lead = await getLeadByKommoId(kommoId);
  return { lead, value: kommoPrice };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    // O Kommo manda webhook como form-urlencoded; aceitamos ambos.
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = Object.fromEntries(new URLSearchParams(body)); }
    }
    body = body || {};
    // Reconstrói chaves aninhadas do Kommo (leads[status][0][id]).
    if (Object.keys(body).some((k) => k.includes("["))) body = unflatten(body);

    // Vindo do webhook do Kommo? (sem lead_id e com bloco de status). Quando é
    // webhook, respondemos sempre 200 nos casos "não-acionáveis" — o Kommo
    // desabilita webhooks que retornam erro. Chamada manual com lead_id mantém
    // os códigos de erro úteis (404/422).
    const statusEntry = body?.leads?.status?.[0];
    const isWebhook = !body.lead_id && !!statusEntry;

    // Guard: só prossegue se a nova etapa é "Ganho".
    if (isWebhook) {
      const newStatus = String(statusEntry.status_id ?? "");
      if (!WON_STATUS_IDS.includes(newStatus)) {
        return res.status(200).json({ ignored: true, reason: `status ${newStatus} não é Ganho` });
      }
    }

    const { lead, value: incomingValue } = await resolveLead(body);
    if (!lead) {
      // Negócio ganho que não veio da landing (sem registro no nosso banco): ignora.
      if (isWebhook) return res.status(200).json({ ignored: true, reason: "lead não é da landing" });
      return res.status(404).json({ error: "Lead não encontrado" });
    }

    // Idempotência: não dispara duas vezes.
    if (lead.purchase_event_sent_at) {
      return res.status(200).json({ already_sent: true, sent_at: lead.purchase_event_sent_at });
    }

    // Valor do contrato fechado. Semântica confirmada: valor do negócio no Kommo.
    const value = Number(incomingValue ?? lead.closed_value ?? 0);
    if (!value || value <= 0) {
      if (isWebhook) return res.status(200).json({ skipped: true, reason: "valor do negócio zerado no Kommo" });
      return res.status(422).json({ error: "Valor fechado zerado — preencher antes de fechar" });
    }

    const userData = buildUserData({
      phone: lead.phone,
      email: lead.email,
      name: lead.client_name,
      externalId: lead.id, // MESMO sha256(lead.id) do Lead -> liga a jornada
      fbp: lead.fbp,
      fbc: lead.fbc,
      ip: lead.ip,        // IP REAL do lead (salvo no intake), não o de quem fecha
      userAgent: lead.user_agent,
    });

    const result = await sendMetaEvent({
      eventName: "Purchase",
      eventId: `${lead.id}-purchase`,
      userData,
      eventSourceUrl: lead.landing_page_url,
      customData: { value, currency: "BRL", content_name: "Contrato ADV Leads" },
    });

    if (!result.ok && !result.skipped) {
      return res.status(502).json({ error: "Meta rejeitou", detail: result });
    }

    // Carimba (race-safe: só atualiza se ainda null).
    await updateLead(
      lead.id,
      { purchase_event_sent_at: new Date().toISOString(), deal_status: "Ganho", closed_value: value },
      "&purchase_event_sent_at=is.null",
    );

    return res.status(200).json({ success: true, event_id: `${lead.id}-purchase`, value });
  } catch (err) {
    console.error("mark-deal-won error:", err);
    return res.status(500).json({ error: "Falha ao processar fechamento", detail: String(err) });
  }
}
