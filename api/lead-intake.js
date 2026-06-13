// POST /api/lead-intake
// Recebe o submit do formulário, persiste o lead, cria no Kommo e dispara
// os eventos Lead + SubmitApplication (MQL) via CAPI. event_id gerado aqui
// no servidor (zero race condition).
import { randomUUID } from "node:crypto";
import { buildUserData } from "./_lib/hash.js";
import { sendMetaEvent } from "./_lib/meta.js";
import { insertLead, updateLead } from "./_lib/db.js";
import { createKommoLead } from "./_lib/kommo.js";

// ───────────────────────────────────────────────────────────────────────────
// [ADAPTAR — ADVOGADOS] Regra de qualificação (MQL = dispara SubmitApplication).
// Felipe definiu: advogado com faturamento > R$ 30k. As faixas do form não têm
// corte exato em 30k, então o padrão abaixo considera MQL TODAS as faixas acima
// de "Até R$ 15.000". ⚠️ CONFIRMAR: a faixa "De R$ 15.000 a R$ 50.000" deve
// contar como MQL? Se não, mova-a para NON_MQL_FATURAMENTO.
const NON_MQL_FATURAMENTO = new Set(["Até R$ 15.000"]);

function decideMql({ faturamento }) {
  if (!faturamento) return false;
  return !NON_MQL_FATURAMENTO.has(faturamento);
}
// ───────────────────────────────────────────────────────────────────────────

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    return res.status(204).end();
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});

    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim() || null;
    const phone = (body.phone ?? "").trim();
    const area = body.area ?? null;
    const faturamento = body.faturamento ?? null;
    const investimento = body.investimento ?? null;

    if (!name || !phone) {
      return res.status(422).json({ error: "Nome e telefone são obrigatórios" });
    }

    // IP real do lead (a landing chama isso direto do browser).
    const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || null;
    const userAgent = body.user_agent || req.headers["user-agent"] || null;
    const landingPageUrl = body.landing_page_url || null;

    // fbc: usa o cookie _fbc; se ausente mas houver fbclid, monta o formato padrão.
    let fbc = body.fbc || null;
    if (!fbc && body.fbclid) fbc = `fb.1.${Date.now()}.${body.fbclid}`;
    const fbp = body.fbp || null;

    const isMql = decideMql({ faturamento, investimento });
    const eventId = randomUUID();
    const mqlEventId = isMql ? `${eventId}-sa` : null;

    // 1) Persiste o lead (guarda atribuição p/ o Purchase reusar depois).
    const lead = await insertLead({
      client_name: name,
      email,
      phone,
      especialidade: area,
      faturamento,
      is_mql: isMql,
      event_id: eventId,
      mql_event_id: mqlEventId,
      fbp,
      fbc,
      ip,
      user_agent: userAgent,
      landing_page_url: landingPageUrl,
      utm_source: body.utm_source ?? null,
      utm_medium: body.utm_medium ?? null,
      utm_campaign: body.utm_campaign ?? null,
      utm_content: body.utm_content ?? null,
      utm_term: body.utm_term ?? null,
    });

    // 2) Advanced Matching (compartilhado entre Lead e SubmitApplication).
    const userData = buildUserData({
      phone, email, name, externalId: lead.id, fbp, fbc, ip, userAgent,
    });

    // 3) CAPI Lead — para TODOS.
    const leadResult = await sendMetaEvent({
      eventName: "Lead",
      eventId,
      userData,
      eventSourceUrl: landingPageUrl,
      customData: { value: 0, currency: "BRL", area, faturamento, is_mql: isMql },
    });

    // 4) CAPI SubmitApplication — só se MQL.
    let mqlResult = null;
    if (isMql) {
      mqlResult = await sendMetaEvent({
        eventName: "SubmitApplication",
        eventId: mqlEventId,
        userData,
        eventSourceUrl: landingPageUrl,
        customData: { value: 0, currency: "BRL" },
      });
    }

    // 5) Cria no Kommo (CRM) e guarda o kommo_lead_id.
    const kommo = await createKommoLead({ name, phone, email, area, faturamento, isMql });
    if (kommo?.leadId) {
      await updateLead(lead.id, { kommo_lead_id: kommo.leadId }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      lead_id: lead.id,
      event_id: eventId,
      mql_event_id: mqlEventId,
      is_mql: isMql,
      redirect_url: "obrigado/",
      _debug: { lead: leadResult, mql: mqlResult, kommo },
    });
  } catch (err) {
    console.error("lead-intake error:", err);
    return res.status(500).json({ error: "Falha ao processar lead", detail: String(err) });
  }
}
