// Acesso ao Supabase via PostgREST (sem dependência npm — só fetch).
// Usa a service_role key (acesso total, server-side only).
function base() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL/SUPABASE_SERVICE_KEY ausentes");
  return { url: url.replace(/\/$/, ""), key };
}

function headers(extra = {}) {
  const { key } = base();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

// Insere um lead e devolve a linha criada.
export async function insertLead(row) {
  const { url } = base();
  const res = await fetch(`${url}/rest/v1/leads`, {
    method: "POST",
    headers: headers({ Prefer: "return=representation" }),
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`insertLead ${res.status}: ${await res.text()}`);
  const [lead] = await res.json();
  return lead;
}

// Carrega um lead por id.
export async function getLead(id) {
  const { url } = base();
  const res = await fetch(`${url}/rest/v1/leads?id=eq.${encodeURIComponent(id)}&limit=1`, {
    headers: headers(),
  });
  if (!res.ok) throw new Error(`getLead ${res.status}: ${await res.text()}`);
  const [lead] = await res.json();
  return lead ?? null;
}

// Carrega o lead mais recente por kommo_lead_id (usado pelo webhook do Kommo).
export async function getLeadByKommoId(kommoId) {
  const { url } = base();
  const res = await fetch(
    `${url}/rest/v1/leads?kommo_lead_id=eq.${encodeURIComponent(kommoId)}&order=created_at.desc&limit=1`,
    { headers: headers() },
  );
  if (!res.ok) throw new Error(`getLeadByKommoId ${res.status}: ${await res.text()}`);
  const [lead] = await res.json();
  return lead ?? null;
}

// Atualiza campos de um lead. Aceita filtros extras (ex.: idempotência).
export async function updateLead(id, patch, extraFilter = "") {
  const { url } = base();
  const res = await fetch(
    `${url}/rest/v1/leads?id=eq.${encodeURIComponent(id)}${extraFilter}`,
    {
      method: "PATCH",
      headers: headers({ Prefer: "return=representation" }),
      body: JSON.stringify(patch),
    },
  );
  if (!res.ok) throw new Error(`updateLead ${res.status}: ${await res.text()}`);
  return res.json();
}
